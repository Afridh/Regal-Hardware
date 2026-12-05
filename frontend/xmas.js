/* The Christmas look for regalhw.lk (5 Dec 2026, the owner asked): snow falling over the page, a string of
   lights under the header, and a small greeting. Shared by the shop's front page (store.html) and the classic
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
    '@media print{.xm-snow,.xm-lights,.xm-hi{display:none!important}}';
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

  function apply() {
    if (on) { if (!lights) addLights(); lights.style.display = ''; startSnow(); } else { if (lights) lights.style.display = 'none'; stopSnow(); }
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
