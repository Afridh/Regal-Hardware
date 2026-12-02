/* regal-bridge.js — connects the Regal front-end to the SePOS Node + PostgreSQL server.
   Loaded before the app's own script.  It provides:
     window.storage      the get/set/delete store the app already looks for (books live in PostgreSQL)
     window.regalBridge  sign-in against the server, SMS relay, and a poll that pulls changes made on other tills
   Nothing here touches the app's business logic. */
(function () {
  'use strict';
  var API = '/api';
  var KEY = 'regal';                       // books document key on the server
  var TOKEN_KEY = 'regal_token';
  var TERMINAL_KEY = 'regal_terminal';
  var POLL_MS = 2000;                      // the tick; how often the server is actually asked is pollGap()
  /* Every till, the print helper and the cameras in the shop reach regalhw.lk from the one internet
     address. Asking every 2 seconds from each of them was ~3 requests a second, all day, and the
     hosting's firewall blocked the shop as a bot (30 Oct 2026). So: every 10 s while someone is using
     this till, every 60 s once nobody has touched it for 5 minutes, and further apart while the server
     is failing — never hammering it. A save, coming back to the window or a key pressed catches up at once. */
  var ACTIVE_GAP = 10000, IDLE_GAP = 60000, IDLE_AFTER = 300000, MAX_GAP = 180000;
  // a server on this machine (the tests, a shop's own PC) has no such firewall: the old quick pace there,
  // unless asked for the live one (localStorage regal_pace = 'live') to measure it
  try { if (/^(localhost|127\.|\[::1\])/.test(location.hostname) && localStorage.getItem('regal_pace') !== 'live') ACTIVE_GAP = IDLE_GAP = 2000; } catch (e) {}
  var lastPollAt = 0, lastInputAt = Date.now(), failStreak = 0;
  /* Nothing is saved until this till has heard the books from the server at least once (or been told there are
     none, or opened its own offline copy). A till just opened holds an empty shop until they come down; a save
     before then wrote that empty shop over the real one (found 1 Nov 2026, on a small test shop the server's
     product guard does not cover). The save waits, and goes the moment the books are in. */
  var heard = false;
  function nowHeard() { if (heard) return; heard = true; if (typeof window.persist === 'function') setTimeout(function () { window.persist(true); }, 0); }
  function pollGap() {
    // the Action centre on the screen is somebody waiting for a request to come in, touching the till or not
    var gap = Date.now() - lastInputAt > IDLE_AFTER && !(window.S && window.S.view === 'actions') ? IDLE_GAP : ACTIVE_GAP;
    return failStreak ? Math.min(MAX_GAP, gap * Math.pow(2, failStreak)) : gap;
  }
  ['keydown', 'pointerdown', 'touchstart'].forEach(function (ev) {
    window.addEventListener(ev, function () { var wasIdle = Date.now() - lastInputAt > IDLE_AFTER; lastInputAt = Date.now();
      if (wasIdle && pollTimer && !failStreak) { lastPollAt = 0; setTimeout(poll, 50); } }, { passive: true, capture: true });
  });
  // per-device state that must never travel between tills
  /* What stays on the machine it was typed on. The bill being keyed right now (pos) does:
     nobody wants half a bill appearing on the next till. Bills put ON HOLD do not, and used
     to — so a bill held at the counter could not be picked up on a phone, and was lost
     outright when the page was reloaded, because nothing ever wrote it down. */
  var LOCAL_KEYS = ['user', 'pos', 'view', 'terminal', 'portal', 'cportal', 'phoneOpen', 'phoneMode', 'notifOpen', 'signedOut', 'drawer', '_fromStore', 'locId'];

  var rev = 0, token = localStorage.getItem(TOKEN_KEY) || '', busy = false, lastPushAt = 0, pollTimer = null, offlineSince = 0, build = '', toldBuild = false;

  function isDemoSession() {
    return !!(window.isDemo || (typeof sessionStorage !== 'undefined' && sessionStorage.getItem('regal_is_demo') === '1'));
  }

  function headers(json) {
    var h = {};
    if (json) h['Content-Type'] = 'application/json';
    if (token) h['Authorization'] = 'Bearer ' + token;
    return h;
  }
  /* The books are about 3.5 MB of text; a weak line or a busy host gave up on a save that size again and again
     (7-8 Nov 2026: one till's bills did not get through for 18 hours). Packed with gzip they are a tenth of that.
     The server unpacks them itself (express.json). Should the host ever refuse a packed body, it is sent as it
     is, and this till stops packing. */
  var gzipOff = false; try { gzipOff = localStorage.getItem('regal_gzip_off') === '1'; } catch (e) {}
  async function packed(txt) {
    var stream = new Blob([txt]).stream().pipeThrough(new CompressionStream('gzip'));
    return await new Response(stream).arrayBuffer();
  }
  async function call(method, path, body) {
    try {
      var txt = body ? (typeof body.__raw === 'string' ? body.__raw : JSON.stringify(body)) : undefined, h = headers(!!body), send = txt, zipped = false;
      if (txt && txt.length > 65536 && !gzipOff && typeof CompressionStream === 'function') {
        try { send = await packed(txt); h['Content-Encoding'] = 'gzip'; zipped = true; } catch (e) { send = txt; zipped = false; }
      }
      var r = await fetch(API + path, { method: method, headers: h, body: send });
      if (zipped && (r.status === 400 || r.status === 413 || r.status === 415)) {
        gzipOff = true; try { localStorage.setItem('regal_gzip_off', '1'); } catch (e) {}
        delete h['Content-Encoding'];
        r = await fetch(API + path, { method: method, headers: h, body: txt });
      }
      var j = null; try { j = await r.json(); } catch (e) { j = {}; }
      j.__status = r.status;
      if (r.status === 401 && token) { token = ''; localStorage.removeItem(TOKEN_KEY); onSignedOut(j.error || ''); }
      return j;
    } catch (e) {
      return { __status: 0, error: e.message || 'Server unreachable' };
    }
  }
  function strip(data) {
    // the document as saved: shared books only, no per-till state
    var d = JSON.parse(JSON.stringify(data));
    if (d && d.S) LOCAL_KEYS.forEach(function (k) { delete d.S[k]; });
    if (d) delete d._sent;
    return d;
  }
  /* 9 Nov 2026: bill 20207 was in the books twice, its outstanding and stock counted twice. A save had reached the
     server, but its answer did not come back (the host restarts the app every few minutes: "503", or a dropped line).
     The till took it as not saved, and its next save, meeting the newer books, put them together with its own from
     the old starting point: the bill, new on both sides, went in twice, with its journal entries and stock moves.
     Now every save carries a tag of its own and this PC's id; the server notes the last tag it wrote from each PC.
     A save whose answer was lost is kept here (unacked); when the books come back with its tag on them, that save
     went in, and what it sent is the starting point for putting the books together, not the older one. */
  var TERM = (function () { try { var u = localStorage.getItem('regal_till_uid'); if (!u) { u = 'T' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); localStorage.setItem('regal_till_uid', u); } return u; } catch (e) { return 'T-' + Math.random().toString(36).slice(2, 10); } })();
  var unacked = [];
  function newSid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
  function lostAnswer(sid, doc) { unacked.push({ sid: sid, doc: doc }); if (unacked.length > 3) unacked.shift(); idb.put('unacked', unacked); }
  function answered() { if (unacked.length) { unacked = []; idb.put('unacked', []); } }
  // the books as this PC last sent them, if that save went in after all; otherwise null
  function landedFrom(data) {
    var tag = data && data._sent && data._sent[TERM];
    if (!tag) return null;
    for (var i = unacked.length - 1; i >= 0; i--) if (unacked[i].sid === tag) return unacked[i].doc;
    return null;
  }
  /* ---------------- two tills saving at once ----------------
     base   the books as this till last had them from the server
     mine   this till's books now (base + what was done here)
     theirs the server's books now (base + what other tills did)
     The result keeps both sides' work: a bill made here and a bill made there are both kept, stock sold
     on both tills comes off twice (numbers changed on both sides add their changes), entries added to the
     journal or the stock movements on either side are all kept, and of two changes to one attendance
     record the newer stands. Only where both sides changed the same text does this till's version win. */
  var base = null;
  /* ---------------- this PC's own copy, for working without the internet ----------------
     books    the books as they are on this PC now — written on every save, whether or not it reached the server
     base     the books as last shared with the server, and their revision: what a merge needs
     unsynced work done here that the server has not taken yet
     Kept in IndexedDB, which has room for the whole shop (localStorage does not). With these, a till that
     starts with no internet opens the real books, bills, and puts its work together with the other tills'
     when the internet is back — instead of refusing to save, or worse. */
  var unsynced = false, lastRetryAt = 0, lastSyncAt = 0;   // lastSyncAt: the books last saved to, or brought from, the shop
  var idb = (function () {
    var dbp = null;
    function db() {
      if (!dbp) dbp = new Promise(function (res, rej) {
        if (!window.indexedDB) return rej(new Error('no IndexedDB'));
        var r = indexedDB.open('regal-offline', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('kv'); };
        r.onsuccess = function () { res(r.result); }; r.onerror = function () { rej(r.error); };
      });
      return dbp;
    }
    function put(k, v) { return db().then(function (d) { return new Promise(function (res) { var t = d.transaction('kv', 'readwrite'); t.objectStore('kv').put(v, KEY + ':' + k); t.oncomplete = function () { res(true); }; t.onerror = t.onabort = function () { res(false); }; }); }).catch(function () { return false; }); }
    function get(k) { return db().then(function (d) { return new Promise(function (res) { var q = d.transaction('kv', 'readonly').objectStore('kv').get(KEY + ':' + k); q.onsuccess = function () { res(q.result); }; q.onerror = function () { res(undefined); }; }); }).catch(function () { return undefined; }); }
    return { put: put, get: get };
  })();
  /* 28 Nov 2026 (the till froze for a moment, often): the books are several MB. Kept as the object, IndexedDB copied the whole
     of it on every save and every pull (~0.2 s on a fast PC, more on the counter's). Kept as text it is one quick copy, and
     the text is usually there already. Read back with readBase. */
  function keepBase(txt) { if (base) idb.put('base', { rev: rev, baseTxt: typeof txt === 'string' ? txt : JSON.stringify(base), at: Date.now() }); }
  function clean(d) { if (d && d.S) LOCAL_KEYS.forEach(function (k) { delete d.S[k]; }); if (d) delete d._sent; return d; }
  function readBase(b) { if (!b) return null; if (b.base) return b.base; if (typeof b.baseTxt === 'string') { try { return clean(JSON.parse(b.baseTxt)); } catch (e) { return null; } } return null; }
  /* since when this till has had work the server has not taken, and the last answer it got: shown on the till
     (the sync light and its window) so nobody has to guess, and so a till that cannot get through says so loudly */
  var unsentSince = 0, lastErr = null, lastIn = null, lastOut = 0;   // lastIn: the last time the other tills' work came in, and whose
  function setUnsynced(v) {
    if (unsynced !== v) { unsynced = v; idb.put('unsynced', v); }
    if (v && !unsentSince) { unsentSince = Date.now(); idb.put('since', unsentSince); }
    if (!v) { if (unsentSince) idb.put('since', 0); unsentSince = 0; lastErr = null; }
  }
  function noteErr(j) { lastErr = { status: j && j.__status || 0, msg: (j && j.error) || '', at: Date.now() }; }
  /* The books this PC was holding when it last closed, for a start with no internet. Only books a real
     till saved are ever written here (the demo and a till that could not read the books never save), so
     this is never sample data. */
  /* 2 Dec 2026 (two weeks of payments, purchases and price changes went out of the books): this PC keeps two copies,
     "books" = what this till last SAVED and "base" = the newest books it last RECEIVED. They are the same only right
     after a save. A till that mostly looks (and so receives) holds an old "books" beside a new "base" — and a start
     with no internet, or with the "unsent work" mark left on, sent that old copy up as if every difference were new
     work: prices went back, deleted people came back, everything newer was taken out. So the kept "books" are trusted
     only when they are unsent work made on top of that very base: the mark is on, they were written at the base's
     revision, and none of their counters is behind the base's. Anything else, and the base is what this till holds. */
  var COUNTERS = ['RCT', 'PAY', 'PUR', 'JE', 'VCH', 'QTN', 'EXP', 'STK', 'BF', 'DN', 'PO'];
  function behind(mine, than) {
    var a = (than && than.S) || {}, b = (mine && mine.S) || {}, sa = a.seq || {}, sb = b.seq || {};
    for (var i = 0; i < COUNTERS.length; i++) if ((+sa[COUNTERS[i]] || 0) > (+sb[COUNTERS[i]] || 0)) return COUNTERS[i];
    var ks = ['payments', 'purchases', 'journal', 'movements'];
    for (var j = 0; j < ks.length; j++) { var la = Array.isArray(a[ks[j]]) ? a[ks[j]].length : 0, lb = Array.isArray(b[ks[j]]) ? b[ks[j]].length : 0; if (la >= 20 && lb < Math.floor(la * 0.9)) return ks[j]; }
    return '';
  }
  async function keptIsUnsentWork(mineDoc, baseRec, baseDoc) {
    var uns = await idb.get('unsynced'), on = await idb.get('booksOn');
    if (uns !== true || !mineDoc || !baseDoc) return false;
    if (on && baseRec && Number(on.rev) !== Number(baseRec.rev)) return false;     // written on other books than the base kept
    return !behind(mineDoc, baseDoc);
  }
  // a kept copy that could not be trusted is not thrown away: "Find a missing bill" reads it
  function setAside(txt, why) { try { idb.put('orphan', { books: txt, at: Date.now(), why: why }); } catch (e) {} setTimeout(function () { say('This PC was holding an older copy of the books. It was not sent; the shop\'s books are used.'); }, 2500); }
  async function offlineBooks() {
    var books = await idb.get('books'), b = await idb.get('base');
    var bb = readBase(b);
    if (!bb) return null;
    var d = null; try { d = books ? JSON.parse(books) : null; } catch (e) { d = null; }
    var mine = !!(d && d.S && Array.isArray(d.S.products) && Array.isArray(d.S.users) && d.S.users.length) && await keptIsUnsentWork(d, b, bb);
    if (!mine) {
      // nothing unsent that can be trusted: open on the newest books this PC received, with nothing to send
      if (d && (await idb.get('unsynced')) === true) setAside(books, 'offline start');
      d = JSON.parse(JSON.stringify(bb));
      if (!d || !d.S || !Array.isArray(d.S.products) || !Array.isArray(d.S.users) || !d.S.users.length) return null;
    }
    LOCAL_KEYS.forEach(function (k) { delete d.S[k]; });
    rev = b.rev; base = bb; unsynced = mine; if (!mine) idb.put('unsynced', false);        // only real unsent work goes up when the server answers
    offlineSince = Date.now(); window.workingOffline = true;
    setTimeout(function () { badge('no internet — billing on this PC'); say('No internet — the till is working from this PC. Everything is sent when the internet is back.'); }, 1500);
    return { value: JSON.stringify(d) };
  }
  var same = function (a, b) { return a === b || JSON.stringify(a) === JSON.stringify(b); };
  var isObj = function (v) { return v && typeof v === 'object' && !Array.isArray(v); };
  function keyOf(arrs) {
    var cand = ['id', 'no', 'code', 'name'];   // the staff list has no id: by name, or two saves at once kept both copies of a person
    for (var c = 0; c < cand.length; c++) {
      var k = cand[c], ok = true, any = false;
      for (var a = 0; a < arrs.length && ok; a++) {
        var seen = {};
        for (var i = 0; i < arrs[a].length; i++) {
          var x = arrs[a][i];
          if (!isObj(x) || x[k] === undefined || x[k] === null || x[k] === '') { ok = false; break; }
          var kk = String(x[k]); if (seen[kk]) { ok = false; break; } seen[kk] = 1; any = true;
        }
      }
      if (ok && any) return k;
    }
    return null;
  }
  function mergeArr(b, m, t) {
    var k = keyOf([b, m, t]);
    var out = [], front = [], end = [];
    if (k) {
      var B = Object.create(null), M = Object.create(null), T = Object.create(null);
      b.forEach(function (x) { B[x[k]] = x; }); m.forEach(function (x) { M[x[k]] = x; }); t.forEach(function (x) { T[x[k]] = x; });
      // what both knew, in the server's order, each merged
      var order = t.filter(function (x) { return x[k] in B; }).map(function (x) { return x[k]; });
      b.forEach(function (x) { if (!(x[k] in T) && x[k] in M) order.push(x[k]); });
      order.forEach(function (id) {
        var bb = B[id], mm = M[id], tt = T[id];
        if (mm === undefined && tt === undefined) return;
        if (mm === undefined) { if (!same(tt, bb)) out.push(tt); return; }           // deleted here, unless changed there
        if (tt === undefined) { if (!same(mm, bb)) out.push(mm); return; }           // deleted there, unless changed here
        out.push(merge3(bb, mm, tt, true));
      });
      // new on either side: those added before the first known item go first, the rest at the end
      var addNew = function (arr) {
        var firstKnown = arr.findIndex(function (x) { return x[k] in B; });
        arr.forEach(function (x, i) {
          if (x[k] in B) return;
          if (arr === m && x[k] in T) { if (!same(x, T[x[k]])) (firstKnown >= 0 && i < firstKnown ? front : end).push(x); return; }
          (firstKnown >= 0 && i < firstKnown ? front : end).push(x);
        });
      };
      addNew(t); addNew(m);
      return front.concat(out, end);
    }
    // no key (journal lines, stock movements): as a bag — the server's, less what was taken out here,
    // plus what was added here
    var count = function (arr) { var c = {}; arr.forEach(function (x) { var s = JSON.stringify(x); c[s] = (c[s] || 0) + 1; }); return c; };
    var cb = count(b), cm = count(m);
    var gone = {}; Object.keys(cb).forEach(function (s) { var d = cb[s] - (cm[s] || 0); if (d > 0) gone[s] = d; });
    var res = t.filter(function (x) { var s = JSON.stringify(x); if (gone[s]) { gone[s]--; return false; } return true; });
    var extra = {}; Object.keys(cm).forEach(function (s) { var d = cm[s] - (cb[s] || 0); if (d > 0) extra[s] = d; });
    m.forEach(function (x) { var s = JSON.stringify(x); if (extra[s]) { extra[s]--; res.push(x); } });
    return res;
  }
  // figures that are set, not counted: two tills changing one price must not add the two changes together
  // (100 made 120 on both tills came out as 140) — this till's figure stands (1 Dec 2026)
  var SET_KEYS = { mrp: 1, cost: 1, retail: 1, wholesale: 1, priceA: 1, priceB: 1, priceC: 1, webPrice: 1, price: 1, min: 1, limit: 1, warrantyMonths: 1 };
  function merge3(b, m, t, deep, key) {
    if (same(m, b)) return t;
    if (same(t, b)) return m;
    if (key && SET_KEYS[key] === 1 && typeof m === 'number' && typeof t === 'number') return m;
    // the same books on both sides: nothing to put together (a save that went through twice)
    if (!deep && same(m, t)) return m;
    // a number both sides moved (stock, a balance, a counter): both moves — even when they moved it
    // by the same amount (both tills sold one of the same thing)
    if (typeof m === 'number' && typeof t === 'number' && typeof b === 'number') return t + (m - b);
    if (Array.isArray(m) && Array.isArray(t)) return mergeArr(Array.isArray(b) ? b : [], m, t);
    if (isObj(m) && isObj(t)) {
      // one record changed on both sides (an attendance day): the newer whole record
      if (m.updatedAt && t.updatedAt) return Number(m.updatedAt) >= Number(t.updatedAt) ? m : t;
      var bo = isObj(b) ? b : {}, o = {};
      Object.keys(Object.assign({}, bo, m, t)).forEach(function (key) {
        var inM = key in m, inT = key in t, inB = key in bo;
        if (!inM && !inT) return;
        if (!inM) { if (inB && same(t[key], bo[key])) return; o[key] = t[key]; return; }
        if (!inT) { if (inB && same(m[key], bo[key])) return; o[key] = m[key]; return; }
        o[key] = merge3(bo[key], m[key], t[key], true, key);
      });
      return o;
    }
    return m;                                                          // text changed on both: this till's
  }

  function keepLocal() {
    var S = window.S; if (!S) return null;
    var k = {}; LOCAL_KEYS.forEach(function (n) { if (S[n] !== undefined) k[n] = S[n]; });
    return k;
  }
  function restoreLocal(k) { if (k && window.S) Object.keys(k).forEach(function (n) { window.S[n] = k[n]; }); }
  // someone is mid-entry when the focused box holds something (an empty search box a page focused by itself does not count)
  function typing() { var a = document.activeElement; return !!(a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && (a.tagName === 'SELECT' || a.type === 'checkbox' || String(a.value || '').length > 0)); }
  /* Whether pulling the books now would get in somebody's way. A bill being rung up on the till screen,
     or a popup somebody is filling in, does. A popup that only shows something (a print preview, an
     order being looked at) does not: one left open used to stop the till hearing anything at all, so
     orders from the suppliers never arrived. The two order popups are drawn again from what is kept for
     them, so they do not count either. strict: about to reload the page, when any popup counts. */
  // the last time anybody pressed a key or touched the screen here
  ['keydown', 'pointerdown', 'input'].forEach(function (t) { document.addEventListener(t, function () { lastInputAt = Date.now(); }, true); });
  var IDLE_MS = 4000;
  function tillBusy(strict) {
    var S = window.S;
    var filling = Array.prototype.some.call(document.querySelectorAll('.modal'), function (m) {
      return strict || (m.id !== 'ordModal' && m.id !== 'poModal' && !!m.querySelector('input,textarea,select'));
    });
    // A bill open on the till screen is this till's own and is kept whatever comes in, so the books can
    // be brought up to date under it — the other tills' held bills, customers, stock. Only not while
    // somebody is in the middle of keying it: the screen is redrawn when they stop for a moment.
    var billing = S && S.view === 'pos' && S.pos && S.pos.lines && S.pos.lines.length && (strict || Date.now() - lastInputAt < IDLE_MS);
    return !!(filling || document.querySelector('.lock') || billing);
  }
  function say(msg) { if (typeof window.toast === 'function') window.toast(msg); }
  function badge(txt) { ['savedAt', 'csSync'].forEach(function (id) { var el = document.getElementById(id); if (el) el.textContent = txt; }); }

  /** Apply a books document that came from the server, keeping this till's own screen state. */
  function applyRemote(doc, own) {
    if (!doc || typeof window.applyKept !== 'function') return;
    var local = keepLocal();
    window.keptLocalPunches = false;
    /* The till gets a copy of its own, never the object kept here as `base`. After two tills' saves were put together,
       `base = merged` and this was handed `merged` itself: the till's bill list WAS the base's, so every bill made
       afterwards was in the base too — and the next merge read it as one the server had taken out, and dropped it
       from the server and from this till (8 Nov 2026: bill 10176, printed on two PCs, only one kept). */
    window.applyKept(own ? doc : JSON.parse(JSON.stringify(doc)));   // own: nothing else holds it (pull)
    restoreLocal(local);
    if (typeof window.refreshMe === 'function') window.refreshMe();
    if (typeof window.markSaved === 'function') window.markSaved();
    // punches made here that the server copy did not have yet: marked saved above, so send them up now
    // or they stay on this till only
    if (window.keptLocalPunches && typeof window.persist === 'function') { window.keptLocalPunches = false; setTimeout(function () { window.persist(true); }, 0); }
    if (window.S) { window.S._fromStore = true; window.S.terminal = localStorage.getItem(TERMINAL_KEY) || window.S.terminal || 'T1'; }
    if (typeof window.applyLayout === 'function') window.applyLayout();
    if (window.S && window.S.view === 'payroll' && typeof window.refreshAttendanceBoard === 'function') {
      window.refreshAttendanceBoard();
    }
    if (typeof window.render === 'function') window.render();
    if (typeof window.drawPhone === 'function') window.drawPhone();
    if (typeof window.drawBell === 'function') window.drawBell();
  }

  /** Punches made on /shift that the server laid over our last save: hold them, so the next save keeps them. */
  function takeShiftDays(days) {
    var S = window.S; if (!S || !days) return;
    S.shift = S.shift || {}; S.shift.days = S.shift.days || {};
    Object.keys(days).forEach(function (ds) {
      S.shift.days[ds] = S.shift.days[ds] || {};
      Object.keys(days[ds] || {}).forEach(function (id) { S.shift.days[ds][id] = days[ds][id]; });
    });
    if (S.view === 'payroll' && typeof window.refreshAttendanceBoard === 'function') window.refreshAttendanceBoard();
    else if (typeof window.render === 'function' && !typing() && !tillBusy()) window.render();
  }

  async function pull(quiet) {
    if (isDemoSession()) return false;
    if (!token || busy) return false;
    if (Date.now() - lastPushAt < 3000) return false;
    // a bill or an edit made here and not saved yet would be wiped by the server's copy: save first
    if (heard && !window.booksUnreadable && ((typeof window.hasUnsaved === 'function' && window.hasUnsaved()) || unsynced)) { if (typeof window.persist === 'function') window.persist(true); return false; }
    var pushedAt = lastPushAt;
    var j = await call('GET', '/books/' + KEY);
    // A bill made while these books were on their way is not in them, and laying them over this till wiped it: printed,
    // gone from the list, the customer owing nothing, its number given out again. Worse, the till then counted that as
    // saved, so its next save took the bill out of the server's books too (5 Nov 2026: Rohana Stores, bill 20029).
    // So look again now they are here: any work since asking, and these books are out of date. The next poll asks again.
    if (heard && !window.booksUnreadable && (busy || pendingSet || unsynced || lastPushAt !== pushedAt || (typeof window.hasUnsaved === 'function' && window.hasUnsaved()))) {
      if (!busy && !pendingSet && typeof window.hasUnsaved === 'function' && window.hasUnsaved() && typeof window.persist === 'function') window.persist(true);
      return false;
    }
    // the books are there but would not come down: nothing may be saved until they do
    if (j.__status !== 200) { window.booksUnreadable = true; return false; }
    window.booksUnreadable = false;
    if (j.data) {
      var pTxt = JSON.stringify(j.data); rev = j.rev; base = clean(JSON.parse(pTxt)); keepBase(pTxt); lastSyncAt = Date.now(); applyRemote(j.data, true); nowHeard();
      if (!quiet) say('Books picked up from the server');
      // orders from the shop site ride in with the books; saving is what hands them to the shop for good
      if (j.inbox > 0) { say(j.inbox === 1 ? 'A new order from the website' : j.inbox + ' new orders from the website'); if (typeof window.persist === 'function') window.persist(true); }
      return true;
    }
    rev = j.rev || 0; nowHeard(); return false;           // the server answered: it has no books yet — this till's are the first
  }

  /* ---------------- window.storage : what the app calls ---------------- */
  window.storage = {
    get: async function () {
      if (isDemoSession()) {
        try {
          var d = sessionStorage.getItem('regal_demo_store');
          return d ? { value: d } : null;
        } catch(e){ return null; }
      }
      if (!token) return null;
      var j = await call('GET', '/books/' + KEY);
      // a shop with no books yet answers 200 with nothing, and that is fine \u2014 the till seeds itself.
      // Anything else means the books are there but could not be read, which the till must not paper over.
      if (j.__status === 200 && !j.data) { window.booksUnreadable = false; nowHeard(); return null; }
      // the server could not be reached at all (no internet) — not the same as the server refusing: open
      // this PC's own copy of the real books, if it has one
      if (j.__status === 0) { var off = await offlineBooks(); if (off) { window.booksUnreadable = false; setTimeout(nowHeard, 0); return off; } }
      if (j.__status !== 200) {
        // the books are on the server but would not come down. Whoever asked, the till must not now
        // save what it is holding \u2014 that is sample data, and it would wipe the real shop.
        window.booksUnreadable = true;
        throw new Error('the books could not be read (' + j.__status + ')');
      }
      rev = j.rev;
      window.booksUnreadable = false;                    // they came down: saving is safe again
      setTimeout(nowHeard, 0);                           // once the till has laid them in, not before
      var d = j.data; if (d && d.S) LOCAL_KEYS.forEach(function (k) { delete d.S[k]; });
      /* Work this PC never got to the server: it closed, or lost its connection, with bills waiting. Opening it
         used to lay the server's books over them, and the next save took them out for good (8 Nov 2026: 26 bills
         and 5 quotations on one till). Now they are put together with the server's books first, the same way
         two tills' saves are, and sent before anything else comes down. Read before keepBase() below writes the
         new base over the old one, which the merge needs. */
      var waiting = null;
      try {
        if ((await idb.get('unsynced')) === true) {
          var mineTxt = await idb.get('books'), was = await idb.get('base');
          try { unacked = (await idb.get('unacked')) || []; } catch (e) { unacked = []; }
          var wasB = readBase(was), mineDoc = mineTxt && wasB ? strip(JSON.parse(mineTxt)) : null;
          // only unsent work made on the base kept, and never a copy that is behind the shop's books (see offlineBooks)
          if (mineDoc && await keptIsUnsentWork(mineDoc, was, wasB)) waiting = { mine: mineDoc, base: landedFrom(d) || wasB };
          else { if (mineTxt) setAside(mineTxt, 'start'); unsynced = false; idb.put('unsynced', false); }
        }
      } catch (e) { waiting = null; }
      if (d) delete d._sent;
      var dTxt = JSON.stringify(d); base = JSON.parse(dTxt); keepBase(dTxt);
      if (window.workingOffline) { window.workingOffline = false; }
      if (waiting) {
        var merged = merge3(waiting.base, waiting.mine, strip(d));
        merged.at = new Date().toISOString();
        unsynced = true;                                   // it goes up before anything comes down (see poll and pull)
        try { var was0 = await idb.get('since'); unsentSince = +was0 || Date.now(); } catch (e) { unsentSince = Date.now(); }
        setTimeout(function () {
          say('Work kept on this PC is put together with the shop\'s books and sent now.');
          if (typeof window.persist === 'function') window.persist(true);
        }, 1500);
        return { value: JSON.stringify(merged) };
      }
      return { value: JSON.stringify(d) };
    },
    set: async function (_k, txt) {
      if (isDemoSession()) {
        try { sessionStorage.setItem('regal_demo_store', txt); } catch(e){}
        badge('demo trial · not shared');
        return true;
      }
      if (!token) throw new Error('not signed in');
      // Last gate before anything reaches the server. If the books would not come down, whatever this
      // till is holding is the sample data the page starts with, and writing it would wipe the shop.
      if (window.booksUnreadable) {
        badge('not saved \u2014 the books did not load');
        return false;
      }
      if (!heard) { badge('waiting for the books\u2026'); return false; }   // see nowHeard: never before they are in
      var onRev = rev;
      setTimeout(function () { idb.put('books', txt); idb.put('booksOn', { rev: onRev, at: Date.now() }); }, 0);   // this PC's own copy, internet or not, and which books it was made on; a task of its own, so the save is not one long freeze
      if (busy) { pendingSet = txt; return true; }
      busy = true;
      lastPushAt = Date.now();
      try {
        /* 28 Nov 2026: this used to parse the text, copy it again, then turn it into text again to send — three
           passes over several MB on every save. Now: parsed once (the base for merging), the till's own text sent. */
        var doc = JSON.parse(txt), docTxt = txt;
        // last gate on this side: what is about to go up must not be behind the books this till last received
        if (base && !(window._allowWipeOnce && Date.now() - window._allowWipeOnce < 120000)) { var lag = behind(doc, base);
          if (lag) {
            setAside(txt, 'save behind on ' + lag); setUnsynced(false);
            var jj = await call('GET', '/books/' + KEY);
            if (jj.__status === 200 && jj.data) { var rTxt = JSON.stringify(jj.data); rev = jj.rev; base = clean(JSON.parse(rTxt)); keepBase(rTxt); applyRemote(jj.data, true); }
            say('This till was holding an old copy of the books. Nothing was sent; the shop\'s books have been loaded again.');
            badge('old copy not sent — the shop\'s books loaded');
            return false;
          } }
        if ((doc && doc.S && LOCAL_KEYS.some(function (k) { return k in doc.S; })) || (doc && '_sent' in doc)) { clean(doc); docTxt = null; }
        if (window._allowWipeOnce && Date.now() - window._allowWipeOnce < 120000) { doc._allowWipe = window._allowWipeOnce; docTxt = null; }
        window._allowWipeOnce = 0;
        var sid = newSid();
        if (docTxt === null) docTxt = JSON.stringify(doc);
        var j = await call('PUT', '/books/' + KEY, { __raw: '{"data":' + docTxt + ',"rev":' + JSON.stringify(rev) + ',"sid":' + JSON.stringify(sid) + ',"term":' + JSON.stringify(TERM) + '}' });
        if (j.__status === 0 || j.__status >= 500) lostAnswer(sid, doc);
        if (j.__status === 200) {
          answered();
          rev = j.rev; lastPushAt = Date.now(); lastSyncAt = Date.now(); base = doc; keepBase(docTxt); setUnsynced(false);
          // the server kept bills this save had lost (see keepBills there): one revision behind, so the next poll brings them back here
          if (j.keptBills && j.keptBills.length) { rev = j.rev - 1; lastPushAt = 0; }
          if (offlineSince) { offlineSince = 0; window.workingOffline = false; say('Back online — the work done on this PC is with the shop now'); }
          if (j.shiftDays) takeShiftDays(j.shiftDays);
          lastOut = Date.now(); badge('saved ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + ' · shared');
          return true;
        }
        if (j.blocked) { rev = j.rev; base = strip(j.data); keepBase(); setUnsynced(false); applyRemote(j.data); say(j.error || 'Save blocked — the real books were reloaded'); return true; }
        if (j.__status === 409 && base) {
          // another till saved first: put both tills' work together and save that (again, if yet another
          // till gets in between)
          var b = landedFrom(j.data) || base, mine = doc, theirs = strip(j.data), srvRev = j.rev;
          for (var tries = 0; tries < 4; tries++) {
            var merged = merge3(b, mine, theirs);
            merged.at = new Date().toISOString();
            var sid2 = newSid();
            var r2 = await call('PUT', '/books/' + KEY, { data: merged, rev: srvRev, sid: sid2, term: TERM });
            if (r2.__status === 0 || r2.__status >= 500) lostAnswer(sid2, merged);
            if (r2.__status === 200) {
              answered();
              rev = r2.rev; base = merged; keepBase(); setUnsynced(false); lastPushAt = Date.now(); lastSyncAt = Date.now();
              if (r2.keptBills && r2.keptBills.length) { rev = r2.rev - 1; lastPushAt = 0; }   // as above: they come back on the next poll
              if (offlineSince) { offlineSince = 0; window.workingOffline = false; say('Back online — the work done on this PC is put together with the other tills\' and saved'); }
              // work done here while this was saving is laid over the merged books, not lost
              var show = merged;
              if (pendingSet) { show = merge3(doc, strip(JSON.parse(pendingSet)), merged); pendingSet = JSON.stringify(show); }
              applyRemote(show);
              if (r2.shiftDays) takeShiftDays(r2.shiftDays);
              lastOut = Date.now(); badge('saved ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + ' · shared');
              return true;
            }
            if (r2.__status !== 409) { j = r2; break; }
            b = landedFrom(r2.data) || theirs; mine = merged; theirs = strip(r2.data); srvRev = r2.rev;
          }
          if (j.__status === 409) {
            // the tills are very busy: this used to reload the books over this till's work and ask the cashier to
            // check it. The work stays: base is left as it was, so the next try merges it the same way, and
            // nothing comes down over it until it has gone up (see unsynced in poll and pull).
            setUnsynced(true); lastRetryAt = 0; noteErr({ __status: 409, error: 'the other tills kept saving first' });
            badge('not saved yet — the tills are busy, trying again');
            return false;
          }
        }
        if (j.__status === 409) {
          rev = j.rev; base = strip(j.data); keepBase(); setUnsynced(false); applyRemote(j.data);
          say('Another till saved first — the books were reloaded. Please re-enter what you were doing.');
          return true;
        }
        noteErr(j);
        if (j.__status === 0 || j.__status >= 500) { offlineSince = offlineSince || Date.now(); badge(j.maintenance ? 'the shop system is being updated — kept on this PC' : 'server unreachable — kept on this PC'); }
        setUnsynced(true);                                   // not with the shop yet: it goes up, and is merged, before anything comes down
        throw new Error(j.error || ('save failed ' + j.__status));
      } finally {
        busy = false;
        if (pendingSet) { var t = pendingSet; pendingSet = null; window.storage.set(_k, t); }
      }
    },
    delete: async function () {
      if (isDemoSession()) {
        try { sessionStorage.removeItem('regal_demo_store'); } catch(e){}
        return;
      }
      if (!token) return;
      await call('DELETE', '/books/' + KEY);
      rev = 0;
    }
  };
  var pendingSet = null;

  /* ---------------- sign in ---------------- */
  async function login(name, password) {
    var j = await call('POST', '/books/login', { user: name, password: password });
    if (j.__status !== 200 || !j.ok) return { ok: false, status: j.__status, error: j.error || 'Could not sign in' };
    token = j.token; localStorage.setItem(TOKEN_KEY, token);
    await pull(true);
    startPolling();
    return { ok: true, user: j.user, bootstrap: !!j.bootstrap };
  }
  /* the lock screen's user code and PIN: who the code is, then the PIN itself */
  async function pinWho(code) {
    var j = await call('POST', '/books/pin-who', { code: code });
    return j.__status === 200 && j.ok ? { ok: true, name: j.name, role: j.role, uid: j.uid, pinLen: j.pinLen, phone: j.phone || null } : { ok: false, status: j.__status, error: j.error || 'Could not check that code' };
  }
  /* a code texted to the mobile on their user, for anyone without their PIN */
  async function otpSend(code) {
    var j = await call('POST', '/books/otp-send', { code: code });
    return j.__status === 200 && j.ok ? { ok: true, sent: j.sent, phone: j.phone, code: j.code, note: j.note } : { ok: false, status: j.__status, error: j.error || 'Could not send a code' };
  }
  async function otpLogin(code, otp) {
    var j = await call('POST', '/books/otp-login', { code: code, otp: otp });
    if (j.__status !== 200 || !j.ok) return { ok: false, status: j.__status, error: j.error || 'Could not sign in' };
    token = j.token; localStorage.setItem(TOKEN_KEY, token);
    await pull(true);
    startPolling();
    return { ok: true, user: j.user };
  }
  async function pinLogin(code, pin) {
    var j = await call('POST', '/books/pin-login', { code: code, pin: pin });
    if (j.__status !== 200 || !j.ok) return { ok: false, status: j.__status, error: j.error || 'Could not sign in' };
    token = j.token; localStorage.setItem(TOKEN_KEY, token);
    await pull(true);
    startPolling();
    return { ok: true, user: j.user };
  }
  function onSignedOut(why) {
    stopPolling();
    badge('signed out of the server');
    // the till must not go on as if nothing happened: nothing it does would reach the server
    if (typeof window.serverSignedOut === 'function') { try { window.serverSignedOut(why || ''); } catch (e) {} }
  }
  /* when the sign-in was made: renewed once it is an hour old, so a till in use never runs out */
  function tokenAge() {
    try { var p = JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))); return Date.now() / 1000 - (p.iat || 0); }
    catch (e) { return 0; }
  }
  var renewTried = 0;
  async function renew() {
    if (!token || isDemoSession() || tokenAge() < 3600 || Date.now() - renewTried < 600000) return;
    renewTried = Date.now();
    var j = await call('POST', '/books/refresh', {});
    if (j.__status === 200 && j.token) { token = j.token; localStorage.setItem(TOKEN_KEY, token); }
  }
  function logout() { token = ''; localStorage.removeItem(TOKEN_KEY); onSignedOut(); }

  /** Names for the lock screen from the server, so a fresh browser lists the real staff. */
  async function serverUsers() {
    if (isDemoSession()) return [];
    var j = await call('GET', '/books/users');
    if (j.__status === 200 && Array.isArray(j.users)) {
      return j.users.filter(function (u) {
        var n = String(u.name || '').toLowerCase().trim();
        return n !== 'demo' && n !== 'demo user';
      });
    }
    return [];
  }

  /* ---------------- other tills ---------------- */
  var toldOld = false;
  async function poll() {
    if (isDemoSession()) return;
    if (!token || busy || document.hidden) return;       // a tab nobody is looking at does not poll
    if (window.privacyOn) return;                          // the privacy screen is up: nothing moves until it is taken down
    if (Date.now() - lastPushAt < 3000) return;          // our own save is still settling
    if (Date.now() - lastPollAt < pollGap()) return;     // not yet: see pollGap
    lastPollAt = Date.now();
    renew();                                              // keeps the sign-in alive while the till is in use
    var j = await call('GET', '/books/' + KEY + '/rev');
    if (j.__status !== 200) { if (j.__status !== 401) failStreak = Math.min(failStreak + 1, 6); return; }
    failStreak = 0;
    if (j.rev === rev && !unsynced) lastSyncAt = Date.now();
    // the server answers again and this PC has work it never took: send it now (merged with whatever the
    // other tills did meanwhile), before pulling anything over it
    if (unsynced && !window.booksUnreadable) {
      if (Date.now() - lastRetryAt > 15000 && typeof window.persist === 'function') { lastRetryAt = Date.now(); window.persist(true); }
      return;
    }
    // the server has not been restarted since the pages were updated: things this page shares (held
    // bills) are thrown away by it on every save. Said once, on the screen, so nobody has to guess.
    if (!(j.server && (j.server.features || []).indexOf('held') >= 0)) {
      badge('not shared — server needs a restart');           // every poll, so a save does not hide it
      if (!toldOld) { toldOld = true; say('The server is running an older version — restart the Node.js app in cPanel. Until then held bills do not reach the other tills.'); }
    }
    // A till that could not read the books refuses to save, so that it never writes its sample data
    // over a real shop. The books are only pulled when the revision moves, though — and a till that is
    // not saving cannot move it. That deadlocked: one failed read and the till went quiet for good.
    // While the flag is up, read the books outright to see whether the server is answering again.
    if (window.booksUnreadable) {
      try { await window.storage.get(STORE_KEY); } catch (e) { return; }   // get() clears the flag if it works
      if (!window.booksUnreadable) say('The books are readable again — this till is saving once more');
      return;
    }
    // a newer version of the app on the server: never loaded by itself (1 Nov 2026) — a button says an update
    // is there, and it loads when somebody presses it
    if (j.build) {
      if (!build) build = j.build;
      else if (j.build !== build) {
        if (typeof window.updateReady === 'function') window.updateReady();
        else if (!toldBuild) { toldBuild = true; say('An update is ready — press F5 to load it'); }
      }
    }
    if (j.rev > rev || j.inbox > 0) {
      if (typing() || tillBusy()) return;                  // never pull the rug while someone is keying a bill
      var who = j.updated_by ? ' by ' + j.updated_by : '', newer = j.rev > rev;
      // another till saving is the normal run of the day: said quietly in the status line, never popped up
      if (await pull(true) && newer) { lastIn = { at: Date.now(), by: j.updated_by || '' }; } if (lastIn && lastIn.at > Date.now() - 1000) badge('updated ' + new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) + who + ' · shared');
    }
  }
  /* The Check now button: ask the server this moment, whatever the pace. Somebody pressed it, so a box left
     with words in it does not hold it back. This till's own work goes up first, as it does before any pull. */
  async function checkNow() {
    if (isDemoSession()) return { ok: true, got: false };
    if (!token) return { ok: false };
    if (heard && !window.booksUnreadable && typeof window.hasUnsaved === 'function' && window.hasUnsaved() && typeof window.persist === 'function') window.persist(true);
    for (var i = 0; i < 16 && (busy || pendingSet || Date.now() - lastPushAt < 3000); i++) await new Promise(function (r) { setTimeout(r, 500); });
    lastPollAt = Date.now();
    var j = await call('GET', '/books/' + KEY + '/rev');
    if (j.__status !== 200) return { ok: false };
    failStreak = 0;
    if (unsynced) return { ok: false, saving: true };
    if (j.rev > rev || j.inbox > 0) return { ok: true, got: await pull(true), moved: true };
    lastSyncAt = Date.now();
    return { ok: true, got: false };
  }
  /* The bills, quotations and expenses on this till the server has not had yet: in the books here, not in the
     copy last shared with the server. */
  function waitingList() {
    var S = window.S, B = base && base.S, out = { sales: [], docs: [], expenses: [] };
    if (!S || !B) return out;
    var missing = function (a, b) { var have = new Set((b || []).map(function (x) { return String(x && x.no); })); return (a || []).filter(function (x) { return x && x.no != null && !have.has(String(x.no)); }); };
    out.sales = missing(S.sales, B.sales); out.docs = missing(S.docs, B.docs); out.expenses = missing(S.expenses, B.expenses);
    return out;
  }
  /* Sync now (the button): this till's own work goes up first, however long it has waited, then whatever the
     other tills did comes down. Says plainly how it went. */
  var syncing = false;
  async function syncNow() {
    if (isDemoSession()) return { ok: true };
    if (!token) return { ok: false, error: 'This till is not signed in to the server. Sign out and in again.' };
    if (syncing) return { ok: false, error: 'Already sending — a moment.' };
    syncing = true;
    try {
      if (window.booksUnreadable) { try { await window.storage.get(STORE_KEY); } catch (e) {} if (window.booksUnreadable) return { ok: false, error: 'The books did not come down from the server, so nothing can be sent yet.' }; }
      var had = unsynced || (typeof window.hasUnsaved === 'function' && window.hasUnsaved());
      if (had) {
        lastRetryAt = Date.now();
        if (typeof window.persist === 'function') window.persist(true);
        await new Promise(function (r) { setTimeout(r, 400); });
        for (var i = 0; i < 90 && (busy || pendingSet); i++) await new Promise(function (r) { setTimeout(r, 500); });
        if (unsynced || busy) return { ok: false, waiting: true, error: errWords(lastErr) };
      }
      var c = await checkNow();
      if (!c.ok) return { ok: false, error: c.saving ? errWords(lastErr) : 'The shop\'s server did not answer. Check the internet, then press Sync now again.' };
      return { ok: true, sent: had, got: !!c.got };
    } finally { syncing = false; }
  }
  function errWords(e) {
    if (!e) return 'Not sent yet — it keeps trying.';
    if (e.status === 0) return 'The shop\'s server could not be reached from this PC (no answer). The internet, or the hosting\'s firewall, is stopping it.';
    if (e.status === 409) return 'The other tills kept saving first — it tries again by itself.';
    if (e.status === 401) return 'This till was signed out of the server. Sign out and in again.';
    if (e.status === 413) return 'The server refused the save as too big.';
    if (e.status >= 500) return 'The shop\'s server had a problem (' + e.status + ')' + (e.msg ? ': ' + e.msg : '') + '. It tries again by itself.';
    return 'The server said ' + e.status + (e.msg ? ': ' + e.msg : '') + '.';
  }
  // the internet back: send what waits at once, not on the next tick
  window.addEventListener('online', function () {
    if (!token || isDemoSession()) return;
    if (unsynced && !window.booksUnreadable && typeof window.persist === 'function') { lastRetryAt = Date.now(); window.persist(true); }
    else { lastPollAt = 0; poll(); }
  });
  function startPolling() { stopPolling(); pollTimer = setInterval(poll, POLL_MS); }
  // a till that comes back to the front catches up at once, not on the next tick
  document.addEventListener('visibilitychange', function () { if (!document.hidden && pollTimer) { lastInputAt = Date.now(); if (!failStreak) lastPollAt = 0; poll(); } });
  function stopPolling() { if (pollTimer) clearInterval(pollTimer); pollTimer = null; }

  /* ---------------- SMS through the server ---------------- */
  async function sms(to, message) {
    var j = await call('POST', '/sms/send', { to: to, message: message });
    if (j.__status !== 200) return { ok: false, status: 'Failed — ' + (j.error || j.__status) };
    return j;
  }

  /* an admin's PIN or password checked for a yes at this till — no sign-in is made, this till stays whoever's it is */
  async function verify(user, secret) {
    var j = await call('POST', '/books/verify', { user: user, secret: secret });
    if (j.__status === 200 && j.ok) return { ok: true, name: j.name, role: j.role, perms: j.perms || [], admin: !!j.admin };
    return { ok: false, status: j.__status, error: j.error || 'Could not check it' };
  }

  window.regalBridge = {
    online: function () { return !!token; },
    verify: verify,
    localKeys: LOCAL_KEYS,
    token: function () { return token; },
    rev: function () { return rev; },
    // the Check for updates button: is the till page on the server newer than this one?
    newerPage: async function () { var j = await call("GET", "/books/" + KEY + "/rev"); if (j.__status !== 200) return null; if (!build) build = j.build || ""; return !!(j.build && j.build !== build); },
    unsynced: function () { return unsynced; },
    syncInfo: function () { return { unsynced: unsynced, since: unsentSince, lastErr: lastErr, lastSync: lastSyncAt, offline: !!window.workingOffline, signedIn: !!token, packed: !gzipOff && typeof CompressionStream === 'function', why: unsynced ? errWords(lastErr) : '', lastIn: lastIn, lastOut: lastOut }; },
    waiting: waitingList,
    syncNow: syncNow,
    lastSync: function () { return lastSyncAt; },
    offline: function () { return !!window.workingOffline; },
    checkNow: checkNow,
    login: login, pinWho: pinWho, pinLogin: pinLogin, otpSend: otpSend, otpLogin: otpLogin, logout: logout, pull: pull, sms: sms, serverUsers: serverUsers,
    setTerminal: function (t) { localStorage.setItem(TERMINAL_KEY, t); },
    terminal: function () { return localStorage.getItem(TERMINAL_KEY) || ''; }
  };
  idb.get('unsynced').then(function (v) { if (v === true) unsynced = true; });
  idb.get('since').then(function (v) { if (v && unsynced && !unsentSince) unsentSince = +v; });
  if (token) startPolling();
})();
