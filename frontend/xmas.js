/* The Christmas look for regalhw.lk (5 Dec 2026, the owner asked): snow falling over the page, a string of
   lights under the header, a small greeting, and Santa — crossing in his sleigh and looking up from the corner. Shared by the shop's front page (store.html) and the classic
   page (shop.html):   <script src="/xmas.js" defer></script>

   It switches itself on from 1 December to 1 January (the shop's own date, Asia/Colombo) and off again after.
   A visitor can turn it off with the small snowflake button; that choice is kept in their browser (rh_xmas).
   A device that has asked for less motion gets the lights and the greeting, still, and no falling snow.
   To see it outside the season add ?xmas=1 to the address; ?xmas=0 hides it. Nothing here touches the shop's
   data, and everything it draws lets clicks through to the page underneath. */
(function () {
  'use strict';
  var qs = ''; try { qs = location.search || ''; } catch (e) {}
  var force = /[?&]xmas=1\b/.test(qs), never = /[?&]xmas=0\b/.test(qs);
  function inSeason() {
    var d; try { d = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' }); } catch (e) { d = new Date().toISOString().slice(0, 10); }
    var md = d.slice(5);
    return md >= '12-01' || md === '01-01';
  }
  if (never || !(force || inSeason())) return;
  var store = { get: function () { try { return localStorage.getItem('rh_xmas'); } catch (e) { return null; } }, set: function (v) { try { localStorage.setItem('rh_xmas', v); } catch (e) {} } };
  var calm = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
  var on = store.get() !== 'off';

  var css = document.createElement('style');
  css.textContent =
    '.xm-snow{position:fixed;inset:0;width:100%;height:100%;z-index:45;pointer-events:none}' +
    '.xm-lights{position:absolute;left:0;right:0;top:100%;height:26px;pointer-events:none;overflow:hidden;z-index:1}' +
    '.xm-lights.fix{position:fixed;top:0;z-index:49}' +
    '.xm-lights:before{content:"";position:absolute;left:-2%;right:-2%;top:-9px;height:14px;border-bottom:1.5px solid rgba(40,60,40,.75);border-radius:0 0 50% 50%/0 0 100% 100%}' +
    '.xm-lights i{position:absolute;top:5px;width:9px;height:13px;margin-left:-4.5px;border-radius:50% 50% 50% 50%/40% 40% 60% 60%;background:var(--c);box-shadow:0 0 9px 2px var(--c);animation:xmTw 2.4s ease-in-out infinite}' +
    '.xm-lights i:before{content:"";position:absolute;left:2.5px;top:-3px;width:4px;height:4px;border-radius:1px;background:#2c3a2c}' +
    '@keyframes xmTw{0%,100%{opacity:1}50%{opacity:.35;box-shadow:0 0 3px 0 var(--c)}}' +
    '.xm-calm .xm-lights i{animation:none}' +
    '.xm-hi{position:fixed;z-index:70;left:16px;bottom:18px;display:flex;align-items:center;gap:8px;font:600 13.5px/1.25 system-ui,-apple-system,"Segoe UI",sans-serif;pointer-events:none}' +
    '.xm-hi>*{pointer-events:auto}' +
    '.xm-msg{display:flex;align-items:center;gap:9px;padding:10px 12px 10px 14px;border-radius:999px;color:#fff;background:linear-gradient(135deg,#a4161f,#7c0f17);box-shadow:0 10px 28px rgba(0,0,0,.3),inset 0 0 0 1px rgba(255,255,255,.16);transition:opacity .5s,transform .5s;max-width:calc(100vw - 90px)}' +
    '.xm-msg.gone{opacity:0;transform:translateY(8px);pointer-events:none}' +
    '.xm-msg b{font-weight:700}.xm-msg span{opacity:.86;font-weight:500}' +
    '.xm-x{border:0;background:rgba(255,255,255,.18);color:#fff;width:22px;height:22px;border-radius:50%;cursor:pointer;font:700 13px/1 system-ui;padding:0;flex:none}' +
    '.xm-tog{order:-1;border:0;width:40px;height:40px;border-radius:50%;cursor:pointer;font-size:19px;line-height:1;padding:0;color:#fff;background:#14532d;box-shadow:0 8px 20px rgba(0,0,0,.3),inset 0 0 0 1px rgba(255,255,255,.18);flex:none}' +
    '.xm-tog.off{background:#57534e;opacity:.8}' +
    '@media (max-width:760px){.xm-hi{left:10px;bottom:84px;font-size:12.5px}.xm-tog{width:36px;height:36px;font-size:17px}}' +
    '.xm-fly{position:fixed;left:0;top:0;z-index:46;pointer-events:none;will-change:transform;filter:drop-shadow(0 8px 10px rgba(0,0,0,.28))}' +
    '.xm-fly svg,.xm-peek svg{display:block;width:100%;height:auto;overflow:visible}' +
    '.xm-fly.rev svg{transform:scaleX(-1)}' +
    '.xm-bob{animation:xmBob 1.5s ease-in-out infinite}@keyframes xmBob{0%,100%{transform:translateY(0) rotate(-1.5deg)}50%{transform:translateY(-7px) rotate(1.5deg)}}' +
    '.xm-arm{transform-box:fill-box;transform-origin:0% 100%;animation:xmWave .55s ease-in-out infinite alternate}@keyframes xmWave{from{transform:rotate(-16deg)}to{transform:rotate(20deg)}}' +
    '.xm-leg{transform-box:fill-box;transform-origin:50% 0%;animation:xmLeg .44s ease-in-out infinite alternate}@keyframes xmLeg{from{transform:rotate(-32deg)}to{transform:rotate(32deg)}}' +
    '.xm-nose{animation:xmNose 1s ease-in-out infinite alternate}@keyframes xmNose{from{filter:drop-shadow(0 0 1px #ff2d2d)}to{filter:drop-shadow(0 0 6px #ff5a5a)}}' +
    '.xm-say{position:absolute;white-space:nowrap;font:800 14px/1 system-ui,-apple-system,"Segoe UI",sans-serif;color:#8f1019;background:#fff;padding:7px 11px;border-radius:14px;box-shadow:0 6px 16px rgba(0,0,0,.25);opacity:0;transform:scale(.7);transition:opacity .25s,transform .25s cubic-bezier(.3,1.6,.5,1)}' +
    '.xm-say.on{opacity:1;transform:none}' +
    '.xm-fly .xm-say{top:-22px;left:24%}.xm-fly.rev .xm-say{left:auto;right:24%}' +
    '.xm-peek{position:fixed;right:42px;bottom:0;width:96px;z-index:55;pointer-events:none;transform:translateY(108%);transition:transform .75s cubic-bezier(.3,1.35,.5,1);filter:drop-shadow(0 6px 10px rgba(0,0,0,.3))}' +
    '.xm-peek.up{transform:translateY(24%)}.xm-peek .xm-say{top:-8px;right:82%}' +
    '.xm-gift{position:fixed;left:0;top:0;width:18px;height:16px;margin:-8px 0 0 -9px;border-radius:3px;background:var(--g);z-index:46;pointer-events:none;box-shadow:0 3px 6px rgba(0,0,0,.3),inset 0 -5px 0 rgba(0,0,0,.14)}' +
    '.xm-gift:before{content:"";position:absolute;left:7px;top:0;bottom:0;width:4px;background:#ffe27a}' +
    '.xm-gift:after{content:"";position:absolute;left:3px;top:-5px;width:12px;height:6px;border:2px solid #ffe27a;border-bottom:0;border-radius:8px 8px 0 0;box-sizing:border-box}' +
    '@media (max-width:760px){.xm-peek{right:10px;bottom:58px;width:74px}.xm-say{font-size:12.5px;padding:6px 9px}}' +
    '@media print{.xm-snow,.xm-lights,.xm-hi,.xm-fly,.xm-peek,.xm-gift{display:none!important}}';
  document.head.appendChild(css);

  var COLOURS = ['#ff3b3b', '#ffc531', '#33d17a', '#4cc3ff', '#ff7ad9'];
  var lights = null, canvas = null, raf = 0, flakes = [], hi = null, msg = null, tog = null;

  function drawLights() {
    if (!lights) return;
    var w = lights.clientWidth || window.innerWidth, n = Math.max(6, Math.round(w / 46)), h = '';
    for (var i = 0; i < n; i++) {
      var x = (i + .5) / n, sag = Math.sin(Math.PI * x) * 6;            // the wire hangs a little in the middle
      h += '<i style="left:' + (x * 100).toFixed(2) + '%;top:' + (sag - 1).toFixed(1) + 'px;--c:' + COLOURS[i % COLOURS.length] + ';animation-delay:' + (-(i % 5) * .48).toFixed(2) + 's"></i>';
    }
    lights.innerHTML = h;
  }
  function addLights() {
    var hdr = document.getElementById('hdr') || document.querySelector('header');
    lights = document.createElement('div'); lights.className = 'xm-lights'; lights.setAttribute('aria-hidden', 'true');
    if (hdr && /sticky|fixed|relative|absolute/.test(getComputedStyle(hdr).position)) hdr.appendChild(lights);
    else { lights.className += ' fix'; document.body.appendChild(lights); }
    drawLights();
  }

  function startSnow() {
    if (calm || canvas) return;
    canvas = document.createElement('canvas'); canvas.className = 'xm-snow'; canvas.setAttribute('aria-hidden', 'true');
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d'), W = 0, H = 0, dpr = 1, last = 0;
    function size() {
      dpr = Math.min(2, window.devicePixelRatio || 1); W = window.innerWidth; H = window.innerHeight;
      canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      var want = Math.round(Math.min(90, Math.max(28, W * H / 16000)));
      while (flakes.length < want) flakes.push(flake(true));
      flakes.length = want;
    }
    function flake(anywhere) {
      var r = 1.2 + Math.random() * 2.8;
      return { x: Math.random() * (W || 1200), y: anywhere ? Math.random() * (H || 800) : -8, r: r, v: 22 + r * 14 + Math.random() * 16, sw: Math.random() * 6.28, sp: .6 + Math.random() * .9, a: .55 + Math.random() * .4 };
    }
    function step(t) {
      raf = requestAnimationFrame(step);
      var dt = Math.min(.05, (t - last) / 1000 || 0); last = t;
      ctx.clearRect(0, 0, W, H);
      ctx.shadowColor = 'rgba(70,95,130,.45)'; ctx.shadowBlur = 4;       // a cool edge, so a flake shows on the light parts of the page too
      for (var i = 0; i < flakes.length; i++) {
        var f = flakes[i]; f.sw += f.sp * dt; f.y += f.v * dt; f.x += Math.sin(f.sw) * 14 * dt + 6 * dt;
        if (f.y > H + 8 || f.x > W + 8) { flakes[i] = f = flake(false); if (Math.random() < .25) { f.x = -6; f.y = Math.random() * H * .6; } }
        ctx.globalAlpha = f.a; ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, 6.2832); ctx.fill();
      }
      ctx.globalAlpha = 1;
    }
    canvas._size = size; size(); window.addEventListener('resize', size);
    raf = requestAnimationFrame(step);
  }
  function stopSnow() {
    if (!canvas) return;
    cancelAnimationFrame(raf); raf = 0; window.removeEventListener('resize', canvas._size); canvas.remove(); canvas = null; flakes = [];
  }
  document.addEventListener('visibilitychange', function () {      // nothing is drawn while the page is not being looked at
    if (!canvas) return;
    if (document.hidden) { cancelAnimationFrame(raf); raf = 0; } else if (!raf) { stopSnow(); if (on) startSnow(); }
  });

  /* ---- Santa (5 Dec 2026, the owner: "can't we add a santa, crossing the page and doing actions") ----
     Two acts, turn about, about every twenty seconds while the page is being looked at:
       the flight — the sleigh and two reindeer cross the sky, one way then the other; Santa waves, says
                    "Ho ho ho!" and drops a few presents that fall down the page;
       the peek   — Santa comes up at the bottom corner, waves, wishes a merry Christmas and ducks down again.
     Drawn here as SVG, nothing downloaded. Not shown to a device that asks for less motion. */
  var SANTA = '<g>' +
    '<path d="M6 104 Q6 62 30 62 Q54 62 54 104Z" fill="#c8102e"/><path d="M27 62h6v42h-6z" fill="#fff"/>' +
    '<path d="M6 86h48v8H6z" fill="#1f1a17"/><rect x="24" y="84" width="12" height="12" rx="2" fill="none" stroke="#f4c430" stroke-width="2.5"/>' +
    '<g class="xm-arm"><path d="M46 70 L62 50" stroke="#c8102e" stroke-width="10" stroke-linecap="round" fill="none"/><path d="M57 58 L61 52" stroke="#fff" stroke-width="11" stroke-linecap="round"/><circle cx="64" cy="46" r="5.5" fill="#14532d"/></g>' +
    '<circle cx="30" cy="37" r="13.5" fill="#f6c9a8"/>' +
    '<path d="M16 38 Q14 64 30 69 Q46 64 44 38 Q37 47 30 44.5 Q23 47 16 38Z" fill="#fff"/>' +
    '<ellipse cx="25" cy="43.5" rx="6" ry="3" fill="#fff"/><ellipse cx="35" cy="43.5" rx="6" ry="3" fill="#fff"/>' +
    '<circle cx="30" cy="40" r="2.6" fill="#e2877a"/><circle cx="24.5" cy="35" r="1.7" fill="#2a1d18"/><circle cx="35.5" cy="35" r="1.7" fill="#2a1d18"/>' +
    '<circle cx="20.5" cy="40" r="2.4" fill="#f3a99b" opacity=".7"/><circle cx="39.5" cy="40" r="2.4" fill="#f3a99b" opacity=".7"/>' +
    '<path d="M13 28 Q27 -6 47 26Z" fill="#c8102e"/><path d="M38 9 Q55 6 55 23" stroke="#c8102e" stroke-width="7.5" fill="none" stroke-linecap="round"/>' +
    '<circle cx="55" cy="26" r="5" fill="#fff"/><rect x="9" y="23" width="42" height="9" rx="4.5" fill="#fff"/></g>';
  function deer(lead) {
    var leg = function (x, d) { return '<path class="xm-leg" style="animation-delay:' + d + 's" d="M' + x + ' 46 v19" stroke="#6f4520" stroke-width="3.6" stroke-linecap="round"/>'; };
    return leg(17, 0) + leg(25, -.22) + leg(37, -.22) + leg(45, 0) +
      '<ellipse cx="31" cy="40" rx="21" ry="10" fill="#8b5a2b"/><path d="M11 36 q-6 -3 -5 -8" stroke="#8b5a2b" stroke-width="4" fill="none" stroke-linecap="round"/>' +
      '<path d="M46 37 L56 22" stroke="#8b5a2b" stroke-width="10" stroke-linecap="round"/><ellipse cx="59" cy="19" rx="9.5" ry="7" fill="#9a6632"/>' +
      '<path d="M53 13 L49 2 M51.5 8 L45 6 M57 12.500 L61 1 M59 7 L65 5" stroke="#5b3a1a" stroke-width="2.2" fill="none" stroke-linecap="round"/>' +
      '<circle cx="60" cy="17" r="1.4" fill="#1f1a17"/><circle cx="67.500" cy="20" r="' + (lead ? 3.4 : 2.4) + '" fill="' + (lead ? '#ff2d2d' : '#3a2413') + '"' + (lead ? ' class="xm-nose"' : '') + '/>' +
      '<path d="M40 31 q6 5 12 -1" stroke="#c8102e" stroke-width="3" fill="none"/><circle cx="46" cy="35" r="2" fill="#f4c430"/>';
  }
  var SLEIGH = '<svg viewBox="0 0 330 124" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<path d="M130 76 L196 58 L278 50" stroke="#5b3a1a" stroke-width="1.6" fill="none"/>' +
    '<ellipse cx="42" cy="52" rx="19" ry="21" fill="#7a4a21"/><path d="M34 33 q8 -8 16 0" stroke="#f4c430" stroke-width="3" fill="none"/>' +
    '<g transform="translate(60 4) scale(.64)">' + SANTA + '</g>' +
    '<path d="M20 64 Q16 100 50 102 L112 102 Q132 102 132 82 L132 70 Q112 76 98 64 L60 64 Q50 64 46 54 L40 42 Q28 46 20 64Z" fill="#b00d24" stroke="#f4c430" stroke-width="2.4" stroke-linejoin="round"/>' +
    '<path d="M36 84 q30 10 70 0" stroke="#f4c430" stroke-width="2" fill="none" opacity=".8"/>' +
    '<path d="M22 114 L122 114 Q140 114 142 96" stroke="#f4c430" stroke-width="4" fill="none" stroke-linecap="round"/><path d="M44 102 v12 M100 102 v12" stroke="#f4c430" stroke-width="3"/>' +
    '<g transform="translate(152 24)">' + deer(false) + '</g><g transform="translate(236 16)">' + deer(true) + '</g></svg>';
  var PEEK = '<svg viewBox="0 0 76 108" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g transform="translate(4 2)">' + SANTA + '</g></svg>';
  var GIFTS = ['#e11d48', '#16a34a', '#2563eb', '#f59e0b', '#9333ea'];
  var santaOn = false, santaT = [], santaEls = [], flights = 0, acts = 0;
  function later(fn, ms) { var t = setTimeout(function () { santaT.splice(santaT.indexOf(t), 1); if (santaOn) fn(); }, ms); santaT.push(t); return t; }
  function keep(el) { santaEls.push(el); document.body.appendChild(el); return el; }
  function drop(el) { var i = santaEls.indexOf(el); if (i >= 0) santaEls.splice(i, 1); el.remove(); }
  function gift(x, y) {
    var g = keep(document.createElement('div')); g.className = 'xm-gift'; g.style.setProperty('--g', GIFTS[Math.floor(Math.random() * GIFTS.length)]);
    var H = window.innerHeight, land = H - (window.innerWidth <= 760 ? 96 : 34), dx = (Math.random() - .5) * 90, spin = (Math.random() < .5 ? -1 : 1) * (200 + Math.random() * 260);
    var a = g.animate([{ transform: 'translate(' + x + 'px,' + y + 'px) rotate(0deg)', opacity: 1 }, { transform: 'translate(' + (x + dx) + 'px,' + land + 'px) rotate(' + spin + 'deg)', opacity: 1, offset: .86 },
      { transform: 'translate(' + (x + dx) + 'px,' + land + 'px) rotate(' + spin + 'deg)', opacity: 0 }], { duration: 2600 + Math.random() * 700, easing: 'cubic-bezier(.45,0,.9,.6)' });
    a.onfinish = a.oncancel = function () { drop(g); };
  }
  function fly() {
    var W = window.innerWidth, H = window.innerHeight, small = W <= 760, w = small ? 210 : 320, rev = flights++ % 2 === 1;
    var el = keep(document.createElement('div')); el.className = 'xm-fly' + (rev ? ' rev' : ''); el.style.width = w + 'px';
    el.innerHTML = '<div class="xm-bob">' + SLEIGH + '</div><div class="xm-say">Ho ho ho!</div>';
    var top = (small ? .24 : .24) * H + Math.random() * H * .1, from = rev ? W + 20 : -w - 20, to = rev ? -w - 20 : W + 20, dur = Math.max(7500, Math.min(15000, (W + w) * 8.5));
    var pts = [0, -26, 12, -20, 8, -30], kf = pts.map(function (dy, i) { return { transform: 'translate(' + (from + (to - from) * i / (pts.length - 1)) + 'px,' + (top + dy) + 'px)' }; });
    var a = el.animate(kf, { duration: dur, easing: 'linear' });
    a.onfinish = a.oncancel = function () { drop(el); };
    var say = el.querySelector('.xm-say');
    later(function () { say.classList.add('on'); }, dur * .22); later(function () { say.classList.remove('on'); }, dur * .5);
    [.34, .5, .66].forEach(function (p) { later(function () { var r = el.getBoundingClientRect(); gift(r.left + r.width * (rev ? .86 : .14), r.top + r.height * .55); }, dur * p); });
    return el;
  }
  function peek() {
    var el = keep(document.createElement('div')); el.className = 'xm-peek';
    el.innerHTML = PEEK + '<div class="xm-say">Merry Christmas!</div>';
    var say = el.querySelector('.xm-say');
    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('up'); }); });
    later(function () { say.classList.add('on'); }, 800); later(function () { say.classList.remove('on'); }, 4200);
    later(function () { el.classList.remove('up'); }, 4700); later(function () { drop(el); }, 5600);
    return el;
  }
  function nextAct() { if (document.hidden) return later(nextAct, 4000); (acts++ % 2 === 0 ? fly : peek)(); later(nextAct, 19000 + Math.random() * 6000); }
  function startSanta() { if (calm || santaOn) return; santaOn = true; later(nextAct, 2200); }
  function stopSanta() { santaOn = false; santaT.forEach(clearTimeout); santaT = []; santaEls.slice().forEach(function (e) { e.remove(); }); santaEls = []; }
  window.rhXmas = { fly: function () { return santaOn && fly(); }, peek: function () { return santaOn && peek(); } };   // for the shop's own checks

  function apply() {
    if (on) { if (!lights) addLights(); lights.style.display = ''; startSnow(); startSanta(); } else { if (lights) lights.style.display = 'none'; stopSnow(); stopSanta(); }
    if (tog) { tog.className = 'xm-tog' + (on ? '' : ' off'); tog.title = on ? 'Turn the Christmas effect off' : 'Turn the Christmas effect on'; tog.setAttribute('aria-pressed', on ? 'true' : 'false'); }
  }
  function start() {
    if (calm) document.documentElement.classList.add('xm-calm');
    hi = document.createElement('div'); hi.className = 'xm-hi';
    tog = document.createElement('button'); tog.type = 'button'; tog.textContent = '❄'; tog.setAttribute('aria-label', 'Christmas effect');
    tog.onclick = function () { on = !on; store.set(on ? 'on' : 'off'); apply(); };
    hi.appendChild(tog);
    var seen = false; try { seen = sessionStorage.getItem('rh_xmas_hi') === '1'; } catch (e) {}
    if (on && !seen) {
      msg = document.createElement('div'); msg.className = 'xm-msg'; msg.setAttribute('role', 'status');
      msg.innerHTML = '<span aria-hidden="true">🎄</span><div><b>Merry Christmas</b> <span>and a happy New Year from Regal Hardware</span></div>';
      var x = document.createElement('button'); x.type = 'button'; x.className = 'xm-x'; x.textContent = '×'; x.setAttribute('aria-label', 'Close the greeting');
      var bye = function () { if (!msg) return; msg.classList.add('gone'); var m = msg; msg = null; setTimeout(function () { m.remove(); }, 600); try { sessionStorage.setItem('rh_xmas_hi', '1'); } catch (e) {} };
      x.onclick = bye; msg.appendChild(x); hi.appendChild(msg); setTimeout(bye, 9000);
    }
    document.body.appendChild(hi);
    window.addEventListener('resize', drawLights);
    apply();
  }
  if (document.body) start(); else document.addEventListener('DOMContentLoaded', start);
})();
