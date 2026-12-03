/* regalhw.lk/demo — the real till, walled off (3 Dec 2026).
   The server sends index.html with this script first and without regal-bridge.js. Before any of the
   till's own code runs, this page is cut off from everything a real till uses:
     - its own storage: localStorage and sessionStorage are kept in memory, so the real till's books,
       sign-in and settings in this browser are never read or written, and nothing outlives the tab
     - the other tabs: no BroadcastChannel, no IndexedDB
     - the server and the print helper: fetch, XMLHttpRequest, beacons, event streams and sockets are
       refused, except plain GETs of the page's own files (pictures, scripts)
   The old built-in demo was taken out on 27 Oct 2026 because its sample shop saved itself over the
   real books. Here there is nothing it could save to. */
(function () {
  'use strict';
  window.isDemo = true;

  function MemStorage() { this._d = Object.create(null); }
  MemStorage.prototype = {
    get length() { return Object.keys(this._d).length; },
    key: function (i) { var k = Object.keys(this._d); return i < k.length ? k[i] : null; },
    getItem: function (k) { k = String(k); return k in this._d ? this._d[k] : null; },
    setItem: function (k, v) { this._d[String(k)] = String(v); },
    removeItem: function (k) { delete this._d[String(k)]; },
    clear: function () { this._d = Object.create(null); }
  };
  function wall(name, value) {
    try { Object.defineProperty(window, name, { value: value, configurable: true, writable: false }); } catch (e) {}
  }
  var local = new MemStorage(), session = new MemStorage();
  wall('localStorage', local);
  wall('sessionStorage', session);
  // if the browser would not let them be replaced, the page must not go on with the real ones
  if (window.localStorage !== local || window.sessionStorage !== session) {
    document.write('<p style="font:16px sans-serif;padding:40px">This browser cannot run the demo safely. Please try Chrome, Edge or Firefox.</p>');
    throw new Error('demo: storage could not be walled off');
  }

  // signed in as the owner from the start: no sign-in screen
  local.setItem('regal_user', 'Afridh');
  session.setItem('regal_is_demo', '1');

  wall('indexedDB', undefined);
  wall('BroadcastChannel', undefined);
  wall('EventSource', undefined);
  wall('WebSocket', undefined);
  try { navigator.sendBeacon = function () { return true; }; } catch (e) {}
  try { if (navigator.serviceWorker) Object.defineProperty(navigator, 'serviceWorker', { value: undefined, configurable: true }); } catch (e) {}

  // only the page's own files may be fetched: never /api, never another host (the print helper is localhost:4100)
  function ownFile(url, method) {
    try {
      var u = new URL(String(url), location.href);
      return u.origin === location.origin && !/^\/(api|reports)(\/|$)/.test(u.pathname) && String(method || 'GET').toUpperCase() === 'GET';
    } catch (e) { return false; }
  }
  var realFetch = window.fetch.bind(window);
  var said = false;
  function sayOnce() {
    if (said) return; said = true;
    setTimeout(function () { try { window.toast && window.toast('Demo: nothing is sent to the shop server', 'warn'); } catch (e) {} said = false; }, 0);
  }
  window.fetch = function (input, init) {
    var url = typeof input === 'string' ? input : (input && input.url) || String(input);
    var method = (init && init.method) || (input && input.method) || 'GET';
    if (ownFile(url, method)) return realFetch(input, init);
    sayOnce();
    var body = JSON.stringify({ ok: false, demo: true, error: 'This is the demo: nothing is sent to the server' });
    return Promise.resolve(new Response(body, { status: 503, headers: { 'Content-Type': 'application/json' } }));
  };
  var RealXHR = window.XMLHttpRequest;
  window.XMLHttpRequest = function () {
    var x = new RealXHR(), open = x.open, send = x.send, allowed = false;
    x.open = function (method, url) { allowed = ownFile(url, method); return open.apply(x, arguments); };
    x.send = function () {
      if (allowed) return send.apply(x, arguments);
      sayOnce();
      setTimeout(function () { try { x.dispatchEvent(new Event('error')); x.onerror && x.onerror(new Event('error')); } catch (e) {} }, 0);
    };
    return x;
  };

  // a form posted anywhere would leave the page
  document.addEventListener('submit', function (e) { e.preventDefault(); }, true);
  // and the page is never left for the real till by its own links
  window.addEventListener('click', function (e) {
    var a = e.target && e.target.closest && e.target.closest('a[href]');
    if (!a) return;
    var h = a.getAttribute('href') || '';
    if (/^\/?(pos|shelf)\b/.test(h.replace(location.origin, ''))) { e.preventDefault(); }
  }, true);
})();
