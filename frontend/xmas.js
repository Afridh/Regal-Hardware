/* The Christmas look for regalhw.lk (5 Dec 2026, the owner asked): snow falling over the page, a string of
   lights under the header, a small greeting, and Santa — flying over in his sleigh, walking by with his sack, looking up from the corner. Shared by the shop's front page (store.html) and the classic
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

  /* ---- Santa (5 Dec 2026, the owner: "can't we add a santa, crossing the page and doing actions"; then, the same
     day, "more realistic, and more animated") ----
     Three acts, turn about, about every sixteen seconds while the page is being looked at:
       the flight — the sleigh and four reindeer cross the sky, one way then the other, rising and swooping and
                    leaving a trail of stars; the reindeer gallop, Santa waves, laughs "Ho ho ho!" and drops
                    presents that tumble down the page;
       the walk   — Santa walks in along the bottom with his sack, stops, sets a present down, waves and wishes a
                    merry Christmas, and walks on;
       the peek   — Santa comes up at the bottom corner, looks about, waves and ducks down again.
     Drawn here as shaded SVG, nothing downloaded. Not shown to a device that asks for less motion. */
  var DEFS = '<defs>' +
    '<linearGradient id="xmRed" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ef3340"/><stop offset=".5" stop-color="#c1121f"/><stop offset="1" stop-color="#7d0913"/></linearGradient>' +
    '<linearGradient id="xmRedD" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#b3111d"/><stop offset="1" stop-color="#5f060e"/></linearGradient>' +
    '<radialGradient id="xmSkin" cx=".45" cy=".4" r=".7"><stop offset="0" stop-color="#ffe0c8"/><stop offset="1" stop-color="#eaa987"/></radialGradient>' +
    '<linearGradient id="xmFur" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#d9dfe7"/></linearGradient>' +
    '<linearGradient id="xmBoot" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a4340"/><stop offset="1" stop-color="#0e0c0b"/></linearGradient>' +
    '<linearGradient id="xmGold" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff0a8"/><stop offset=".5" stop-color="#f4c430"/><stop offset="1" stop-color="#b97d10"/></linearGradient>' +
    '<linearGradient id="xmSack" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#a97945"/><stop offset="1" stop-color="#553315"/></linearGradient>' +
    '<linearGradient id="xmDeer" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b07a42"/><stop offset=".6" stop-color="#8a5a2b"/><stop offset="1" stop-color="#6a4320"/></linearGradient>' +
    '<linearGradient id="xmSled" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#d81e2c"/><stop offset="1" stop-color="#7a0812"/></linearGradient>' +
    '</defs>';
  /* Santa, whole: 140 × 200. Each moving part is its own group. */
  var SANTA =
    '<g class="xm-s-sack"><path d="M50 74 Q20 40 6 66 Q-8 96 10 122 Q34 136 52 112Z" fill="url(#xmSack)"/><path d="M12 84 q10 10 4 26 M30 66 q8 16 2 40" stroke="#3f260f" stroke-width="1.6" fill="none" opacity=".45"/>' +
      '<path d="M22 100 l10 -3 l2 10 l-10 3Z" fill="#c9a56f" opacity=".7"/><path d="M48 70 Q56 66 60 74" stroke="#e7d3a7" stroke-width="3" fill="none" stroke-linecap="round"/></g>' +
    '<g class="xm-armL"><path d="M50 78 Q28 88 27 112 L43 117 Q45 100 60 92Z" fill="url(#xmRedD)"/><ellipse cx="35" cy="116" rx="11" ry="6.5" fill="url(#xmFur)" transform="rotate(14 35 116)"/><ellipse cx="34" cy="126" rx="8.500" ry="9" fill="#1f5a32"/><ellipse cx="41" cy="122" rx="3.6" ry="5" fill="#1f5a32"/></g>' +
    '<g class="xm-legL"><path d="M49 134 h22 l-2 34 h-19Z" fill="url(#xmRedD)"/><rect x="46" y="163" width="26" height="9" rx="4.500" fill="url(#xmFur)"/><path d="M48 172 h22 v13 q0 5 -5 5 h-24 q-5 0 -3 -6 q3 -6 10 -6Z" fill="url(#xmBoot)"/><path d="M43 186 h24" stroke="#fff" stroke-width="1.2" opacity=".25"/></g>' +
    '<g class="xm-legR"><path d="M70 134 h22 l-1 34 h-19Z" fill="url(#xmRed)"/><rect x="68" y="163" width="26" height="9" rx="4.500" fill="url(#xmFur)"/><path d="M70 172 h22 v13 q0 5 -5 5 h-24 q-5 0 -3 -6 q3 -6 10 -6Z" fill="url(#xmBoot)"/><path d="M65 186 h24" stroke="#fff" stroke-width="1.2" opacity=".25"/></g>' +
    '<g class="xm-coat"><path d="M38 86 Q36 60 70 60 Q104 60 102 86 Q113 120 105 147 Q70 157 35 147 Q27 120 38 86Z" fill="url(#xmRed)"/>' +
      '<ellipse cx="58" cy="100" rx="16" ry="24" fill="#fff" opacity=".09"/><path d="M96 84 Q108 118 101 146 Q94 150 88 151 Q98 120 90 86Z" fill="#000" opacity=".16"/>' +
      '<path d="M64 62 h12 l1.500 90 h-15Z" fill="url(#xmFur)"/><path d="M33 139 Q70 151 107 139 L108 152 Q70 165 32 152Z" fill="url(#xmFur)"/><path d="M36 153 q6 4 12 1 q6 5 12 2 q6 4 12 1 q7 3 12 -1 q6 2 11 -3" stroke="#c3cad3" stroke-width="1.3" fill="none"/>' +
      '<path d="M32 115 Q70 126 108 115 L108 128 Q70 139 32 128Z" fill="#1b1716"/><path d="M33 117 Q70 128 107 117" stroke="#fff" stroke-width="1" opacity=".18" fill="none"/>' +
      '<rect x="59" y="115" width="22" height="21" rx="3.500" fill="none" stroke="url(#xmGold)" stroke-width="4.500"/><path d="M70 119 v13" stroke="url(#xmGold)" stroke-width="2.500"/></g>' +
    '<g class="xm-head">' +
      '<path d="M40 42 Q32 78 50 98 Q70 116 90 98 Q108 78 100 42 Q88 60 70 58 Q52 60 40 42Z" fill="url(#xmFur)"/>' +
      '<path d="M48 72 q8 8 4 20 M60 80 q6 10 2 22 M74 84 q2 10 -3 20 M86 76 q0 12 -8 20 M94 62 q2 12 -4 22 M44 58 q0 10 6 16" stroke="#b9c2cd" stroke-width="1.500" fill="none" stroke-linecap="round"/>' +
      '<ellipse cx="70" cy="42" rx="22.500" ry="19" fill="url(#xmSkin)"/>' +
      '<circle cx="54.500" cy="48" r="6.500" fill="#f2907e" opacity=".55"/><circle cx="85.500" cy="48" r="6.500" fill="#f2907e" opacity=".55"/>' +
      '<g class="xm-eye"><ellipse cx="61" cy="39" rx="2.700" ry="3.300" fill="#2b1d16"/><circle cx="62" cy="37.800" r=".95" fill="#fff"/></g><g class="xm-eye"><ellipse cx="79" cy="39" rx="2.700" ry="3.300" fill="#2b1d16"/><circle cx="80" cy="37.800" r=".95" fill="#fff"/></g>' +
      '<path d="M54 33.500 q6 -5.500 12 -1.500" stroke="#f7f9fb" stroke-width="3.400" fill="none" stroke-linecap="round"/><path d="M74 32 q6 -4 12 1.500" stroke="#f7f9fb" stroke-width="3.400" fill="none" stroke-linecap="round"/>' +
      '<ellipse class="xm-mouth" cx="70" cy="58.500" rx="4.500" ry="2.600" fill="#742424"/>' +
      '<path d="M70 51.500 Q60 44.500 46 54 Q56 63.500 70 56.500Z" fill="#fff" stroke="#c9d1da" stroke-width=".8"/><path d="M70 51.500 Q80 44.500 94 54 Q84 63.500 70 56.500Z" fill="#fff" stroke="#c9d1da" stroke-width=".8"/>' +
      '<ellipse cx="70" cy="47" rx="5.200" ry="4.500" fill="#e58572"/><circle cx="68.300" cy="45.300" r="1.400" fill="#fff" opacity=".55"/>' +
      '<path d="M45 31 Q49 -1 80 3 Q97 7 100 31Z" fill="url(#xmRed)"/><path d="M84 6 Q98 10 100 31 L92 31 Q92 16 84 6Z" fill="#000" opacity=".15"/>' +
      '<g class="xm-tip"><path d="M84 5 Q110 6 113 34 L102 37 Q100 22 84 21Z" fill="url(#xmRedD)"/><circle cx="108" cy="41" r="8.500" fill="url(#xmFur)"/><path d="M103 43 q3 4 8 2" stroke="#c3cad3" stroke-width="1.200" fill="none"/></g>' +
      '<path d="M42 25 Q70 15 100 25 Q105 31 100 38 Q70 27 42 38 Q37 31 42 25Z" fill="url(#xmFur)"/><path d="M46 35 q6 -4 12 -3 q7 -3 13 -2 q7 -1 13 1 q6 0 11 3" stroke="#c3cad3" stroke-width="1.200" fill="none"/></g>' +
    '<g class="xm-armR"><path d="M93 84 L119 55" stroke="#c1121f" stroke-width="17" stroke-linecap="round" fill="none"/><path d="M96 80 L117 57" stroke="#ef3340" stroke-width="6" stroke-linecap="round" fill="none" opacity=".5"/>' +
      '<path d="M114 62 L121 54" stroke="#f1f4f7" stroke-width="19" stroke-linecap="round"/><ellipse cx="126" cy="45" rx="9" ry="9.500" fill="#1f5a32"/><ellipse cx="118" cy="43" rx="3.800" ry="5.200" fill="#1f5a32" transform="rotate(-30 118 43)"/></g>';
  var santaSvg = function (cls) { return '<svg class="' + (cls || '') + '" viewBox="0 0 140 200" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' + DEFS + SANTA + '</svg>'; };
  /* a reindeer from the side, 110 × 96; far = the one on the far side of the pair, a little darker */
  function deer(lead, far, ph) {
    var leg = function (x, front, d, dark) {
      var c = dark ? '#5e3a1b' : '#7d5026';
      return '<g class="xm-dleg ' + (front ? 'f' : 'h') + '" style="transform-origin:' + x + 'px 52px;animation-delay:' + (d + ph).toFixed(2) + 's"><path d="M' + x + ' 52 v15" stroke="' + c + '" stroke-width="5.400" stroke-linecap="round"/>' +
        '<g class="xm-dshin ' + (front ? 'f' : 'h') + '" style="transform-origin:' + x + 'px 67px;animation-delay:' + (d + ph).toFixed(2) + 's"><path d="M' + x + ' 67 v15" stroke="' + c + '" stroke-width="3.600" stroke-linecap="round"/><rect x="' + (x - 2.6) + '" y="80" width="5.200" height="4.600" rx="1.200" fill="#22160d"/></g></g>';
    };
    return '<g class="xm-deer" style="animation-delay:' + ph.toFixed(2) + 's' + (far ? ';filter:brightness(.72)' : '') + '">' +
      leg(70, true, -.1, true) + leg(30, false, -.3, true) +
      '<path d="M21 44 Q19 33 34 31 L64 31 Q80 29 84 40 Q86 52 75 56 Q55 62 34 58 Q21 56 21 44Z" fill="url(#xmDeer)"/><path d="M30 55 Q54 63 77 54 Q56 58.500 30 55Z" fill="#e2c79c" opacity=".8"/>' +
      '<ellipse cx="23" cy="44" rx="4" ry="7.500" fill="#ead9bc"/><path d="M21 37 q-8 -3 -7 6 q4 1 7 -2Z" fill="#ead9bc"/>' +
      '<path d="M68 35 Q77 20 86 13 L97 22 Q89 30 85 46Z" fill="url(#xmDeer)"/><path d="M79 36 Q86 44 82 53 Q75 47 75 39Z" fill="#d2ad76"/>' +
      '<path d="M71 33 Q80 41 86 45" stroke="#c1121f" stroke-width="4" fill="none" stroke-linecap="round"/><circle cx="76" cy="38.500" r="2.100" fill="url(#xmGold)"/><circle cx="82" cy="43" r="2.100" fill="url(#xmGold)"/>' +
      '<g class="xm-dhead"><path d="M87 9 Q83 -7 92 -15 M86 -2 Q79 -6 77 -13 M88 -9 Q95 -11 98 -18" stroke="#b79f7a" stroke-width="2.300" fill="none" stroke-linecap="round"/>' +
        '<path d="M91 8 Q95 -3 104 -9 M96 -2 Q103 -2 106 -8 M93 3 Q99 4 102 0" stroke="#e3d0ae" stroke-width="2.400" fill="none" stroke-linecap="round"/>' +
        '<path d="M86 10 Q79 2 84 13Z" fill="#6a4320"/><ellipse cx="92" cy="15" rx="9.500" ry="7.400" fill="#93612f" transform="rotate(14 92 15)"/><path d="M96 11 Q109 13 109 20 Q107 25.500 97 23.500Z" fill="#a06d38"/>' +
        '<path d="M99 21 q4 2 8 0" stroke="#5e3a1b" stroke-width=".9" fill="none"/><circle cx="94" cy="13" r="1.600" fill="#17100b"/><circle cx="94.600" cy="12.400" r=".5" fill="#fff"/>' +
        '<ellipse cx="108" cy="18.300" rx="' + (lead ? 3.4 : 2.5) + '" ry="' + (lead ? 3.1 : 2.2) + '" fill="' + (lead ? '#ff2a2a' : '#2a1a10') + '"' + (lead ? ' class="xm-nose"' : '') + '/>' + (lead ? '<circle cx="107" cy="17.300" r=".9" fill="#fff" opacity=".8"/>' : '') + '</g>' +
      leg(74, true, 0, false) + leg(34, false, -.2, false) + '</g>';
  }
  var SLEIGH = '<svg viewBox="0 -24 380 176" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' + DEFS +
    '<g transform="translate(248 22)">' + deer(false, true, -.12) + '</g><g transform="translate(166 30)">' + deer(false, true, -.3) + '</g>' +
    '<path d="M142 92 Q190 84 242 70 Q290 62 328 60" stroke="#4a2f16" stroke-width="1.500" fill="none"/><path d="M142 96 Q196 92 248 80" stroke="#4a2f16" stroke-width="1.300" fill="none" opacity=".8"/>' +
    '<g transform="translate(238 30)">' + deer(true, false, 0) + '</g><g transform="translate(156 38)">' + deer(false, false, -.18) + '</g>' +
    '<g class="xm-load"><path d="M48 66 Q20 30 8 58 Q-2 84 14 100 L52 100Z" fill="url(#xmSack)"/><rect x="20" y="36" width="15" height="14" rx="2" fill="#16a34a" transform="rotate(-14 27 43)"/><path d="M27 36 v14" stroke="#ffe27a" stroke-width="3" transform="rotate(-14 27 43)"/>' +
      '<rect x="34" y="30" width="13" height="13" rx="2" fill="#2563eb" transform="rotate(10 40 36)"/><path d="M40.500 30 v13" stroke="#fff" stroke-width="2.600" transform="rotate(10 40 36)"/></g>' +
    '<g class="xm-rider" transform="translate(50 -8) scale(.56)">' + SANTA + '</g>' +
    '<path d="M16 80 Q8 122 46 124 L118 124 Q142 124 142 100 L142 86 Q120 94 104 80 L62 80 Q52 80 48 68 L42 52 Q24 58 16 80Z" fill="url(#xmSled)" stroke="url(#xmGold)" stroke-width="2.600" stroke-linejoin="round"/>' +
    '<path d="M22 84 Q18 112 44 117" stroke="#fff" stroke-width="2" fill="none" opacity=".2"/><path d="M36 106 q13 -17 27 -1 q13 15 27 -1 q8 -9 18 -6" stroke="url(#xmGold)" stroke-width="2.200" fill="none" stroke-linecap="round"/>' +
    '<circle cx="36" cy="106" r="2.400" fill="url(#xmGold)"/><circle cx="108" cy="98" r="2.400" fill="url(#xmGold)"/>' +
    '<path d="M12 138 L124 138 Q150 138 153 112 Q153 103 146 104 Q141 105 143 111" stroke="url(#xmGold)" stroke-width="4.600" fill="none" stroke-linecap="round"/><path d="M42 124 v14 M104 124 v14" stroke="url(#xmGold)" stroke-width="3.400"/>' +
    '</svg>';
  var GIFTS = ['#e11d48', '#16a34a', '#2563eb', '#f59e0b', '#9333ea'];
  var st = document.createElement('style');
  st.textContent =
    '.xm-fly,.xm-walker,.xm-peek,.xm-gift,.xm-star{position:fixed;left:0;top:0;pointer-events:none}' +
    '.xm-fly svg,.xm-walker svg,.xm-peek svg{display:block;width:100%;height:auto;overflow:visible}' +
    '.xm-fly{z-index:46;will-change:transform;filter:drop-shadow(0 10px 10px rgba(0,0,0,.3))}.xm-fly.rev svg{transform:scaleX(-1)}' +
    '.xm-bob{animation:xmBob 1.3s ease-in-out infinite}@keyframes xmBob{0%,100%{transform:translateY(0)}50%{transform:translateY(-6px)}}' +
    '.xm-eye,.xm-mouth{transform-box:fill-box}' +
    '.xm-armR{transform-origin:93px 84px;animation:xmWave .5s ease-in-out infinite alternate}@keyframes xmWave{from{transform:rotate(-14deg)}to{transform:rotate(22deg)}}' +
    '.xm-armL{transform-origin:50px 78px}' +
    '.xm-head{transform-origin:70px 62px;animation:xmNod 2.6s ease-in-out infinite}@keyframes xmNod{0%,100%{transform:rotate(-3deg)}50%{transform:rotate(4deg)}}' +
    '.xm-tip{transform-origin:86px 12px;animation:xmTip 1.1s ease-in-out infinite alternate}@keyframes xmTip{from{transform:rotate(-9deg)}to{transform:rotate(12deg)}}' +
    '.xm-eye{transform-origin:50% 50%;animation:xmBlink 3.8s infinite}@keyframes xmBlink{0%,93%,100%{transform:scaleY(1)}96%{transform:scaleY(.1)}}' +
    '.xm-mouth{transform-origin:50% 0%;transform:scaleY(.5)}' +
    '.xm-ho .xm-mouth{animation:xmMouth .26s ease-in-out infinite alternate}@keyframes xmMouth{from{transform:scaleY(.6)}to{transform:scaleY(2.3)}}' +
    '.xm-coat{transform-origin:70px 152px}.xm-ho .xm-coat{animation:xmBelly .26s ease-in-out infinite alternate}@keyframes xmBelly{from{transform:scale(1,1)}to{transform:scale(1.035,.965)}}' +
    '.xm-ho .xm-head{animation:xmHo .26s ease-in-out infinite alternate}@keyframes xmHo{from{transform:translateY(0) rotate(-2deg)}to{transform:translateY(-3px) rotate(3deg)}}' +
    '.xm-fly .xm-s-sack,.xm-peek .xm-s-sack{display:none}' +
    '.xm-load{transform-origin:30px 100px;animation:xmLoad .65s ease-in-out infinite alternate}@keyframes xmLoad{from{transform:rotate(-2deg)}to{transform:rotate(3deg)}}' +
    '.xm-deer{transform-origin:52px 46px;animation:xmRock .5s ease-in-out infinite alternate}@keyframes xmRock{from{transform:rotate(-5deg) translateY(1.5px)}to{transform:rotate(4deg) translateY(-2.5px)}}' +
    '.xm-dhead{transform-origin:86px 20px;animation:xmDh .5s ease-in-out infinite alternate}@keyframes xmDh{from{transform:rotate(5deg)}to{transform:rotate(-6deg)}}' +
    '.xm-dleg{animation:.5s ease-in-out infinite alternate}.xm-dleg.f{animation-name:xmLf}.xm-dleg.h{animation-name:xmLh}' +
    '@keyframes xmLf{from{transform:rotate(-62deg)}to{transform:rotate(38deg)}}@keyframes xmLh{from{transform:rotate(-34deg)}to{transform:rotate(56deg)}}' +
    '.xm-dshin{animation:.5s ease-in-out infinite alternate}.xm-dshin.f{animation-name:xmSf}.xm-dshin.h{animation-name:xmSh}' +
    '@keyframes xmSf{from{transform:rotate(8deg)}to{transform:rotate(74deg)}}@keyframes xmSh{from{transform:rotate(-58deg)}to{transform:rotate(-6deg)}}' +
    '.xm-nose{animation:xmNose .9s ease-in-out infinite alternate}@keyframes xmNose{from{filter:drop-shadow(0 0 1px #ff2d2d)}to{filter:drop-shadow(0 0 7px #ff6a6a)}}' +
    '.xm-say{position:absolute;white-space:nowrap;font:800 14px/1 system-ui,-apple-system,"Segoe UI",sans-serif;color:#8f1019;background:#fff;padding:7px 11px;border-radius:14px;box-shadow:0 6px 16px rgba(0,0,0,.25);opacity:0;transform:scale(.6);transition:opacity .25s,transform .3s cubic-bezier(.3,1.7,.5,1)}' +
    '.xm-say.on{opacity:1;transform:none}.xm-fly .xm-say{top:-4%;left:24%}.xm-fly.rev .xm-say{left:auto;right:24%}' +
    '.xm-walker{z-index:55;top:auto;bottom:0;width:112px;will-change:transform;filter:drop-shadow(0 6px 8px rgba(0,0,0,.32))}.xm-walker.rev svg{transform:scaleX(-1)}' +
    '.xm-walker .xm-say{top:-36px;left:50%;margin-left:-62px}' +
    '.xm-walker .xm-armR{animation:none;transform:rotate(128deg)}.xm-walker.hi .xm-armR{animation:xmWave .42s ease-in-out infinite alternate}' +
    '.xm-walker.go .xm-wk{animation:xmWaddle .46s ease-in-out infinite alternate}@keyframes xmWaddle{from{transform:translateY(0) rotate(-3deg)}to{transform:translateY(-4px) rotate(3deg)}}' +
    '.xm-walker .xm-wk{transform-origin:50% 100%}' +
    '.xm-legL{transform-origin:60px 136px}.xm-legR{transform-origin:81px 136px}.xm-walker.go .xm-legL{animation:xmStep .46s ease-in-out infinite alternate}.xm-walker.go .xm-legR{animation:xmStep .46s ease-in-out infinite alternate-reverse}' +
    '@keyframes xmStep{from{transform:rotate(-24deg)}to{transform:rotate(24deg)}}' +
    '.xm-walker.go .xm-armR{animation:xmSwing .46s ease-in-out infinite alternate}@keyframes xmSwing{from{transform:rotate(104deg)}to{transform:rotate(150deg)}}' +
    '.xm-walker.go .xm-s-sack{animation:xmLoad .46s ease-in-out infinite alternate;transform-origin:50px 74px}' +
    '.xm-peek{z-index:55;top:auto;left:auto;right:44px;bottom:0;width:128px;transform:translateY(104%);transition:transform .8s cubic-bezier(.3,1.35,.5,1);filter:drop-shadow(0 6px 10px rgba(0,0,0,.3))}' +
    '.xm-peek.up{transform:translateY(50%)}.xm-peek .xm-say{top:-14px;right:78%}.xm-peek .xm-head{animation:xmLook 2.4s ease-in-out infinite}@keyframes xmLook{0%,100%{transform:rotate(-9deg) translateX(-3px)}50%{transform:rotate(9deg) translateX(3px)}}' +
    '.xm-gift{width:18px;height:16px;margin:-8px 0 0 -9px;border-radius:3px;background:var(--g);z-index:46;box-shadow:0 3px 6px rgba(0,0,0,.3),inset 0 -5px 0 rgba(0,0,0,.16),inset 3px 0 0 rgba(255,255,255,.14)}' +
    '.xm-gift:before{content:"";position:absolute;left:7px;top:0;bottom:0;width:4px;background:#ffe27a}' +
    '.xm-gift:after{content:"";position:absolute;left:3px;top:-5px;width:12px;height:6px;border:2px solid #ffe27a;border-bottom:0;border-radius:8px 8px 0 0;box-sizing:border-box}' +
    '.xm-gift.set{width:26px;height:22px;z-index:54}.xm-gift.set:before{left:11px}.xm-gift.set:after{left:6px;width:14px}' +
    '.xm-star{z-index:45;width:10px;height:10px;margin:-5px 0 0 -5px;background:radial-gradient(circle,#fff 0,#ffe9a3 35%,rgba(255,220,120,0) 70%);border-radius:50%}' +
    '.xm-star.x{width:14px;height:14px;background:none}.xm-star.x:before,.xm-star.x:after{content:"";position:absolute;left:6px;top:0;width:2px;height:14px;background:#fff3c4;border-radius:2px;box-shadow:0 0 6px #ffd76a}.xm-star.x:after{transform:rotate(90deg)}' +
    '@media (max-width:760px){.xm-walker{bottom:56px;width:84px}.xm-peek{right:8px;bottom:56px;width:96px}.xm-say{font-size:12.5px;padding:6px 9px}}' +
    '@media print{.xm-fly,.xm-walker,.xm-peek,.xm-gift,.xm-star{display:none!important}}';
  document.head.appendChild(st);

  var santaOn = false, santaT = [], santaI = [], santaEls = [], flights = 0, walks = 0, acts = 0;
  function later(fn, ms) { var t = setTimeout(function () { santaT.splice(santaT.indexOf(t), 1); if (santaOn) fn(); }, ms); santaT.push(t); return t; }
  function every(fn, ms) { var t = setInterval(function () { if (santaOn) fn(); }, ms); santaI.push(t); return t; }
  function endEvery(t) { clearInterval(t); var i = santaI.indexOf(t); if (i >= 0) santaI.splice(i, 1); }
  function keep(el) { santaEls.push(el); document.body.appendChild(el); return el; }
  function drop(el) { var i = santaEls.indexOf(el); if (i >= 0) santaEls.splice(i, 1); el.remove(); }
  function gift(x, y) {
    var g = keep(document.createElement('div')); g.className = 'xm-gift'; g.style.setProperty('--g', GIFTS[Math.floor(Math.random() * GIFTS.length)]);
    var H = window.innerHeight, land = H - (window.innerWidth <= 760 ? 96 : 34), dx = (Math.random() - .5) * 90, spin = (Math.random() < .5 ? -1 : 1) * (200 + Math.random() * 260);
    var at = 'translate(' + (x + dx) + 'px,' + land + 'px) rotate(' + spin + 'deg)';
    var a = g.animate([{ transform: 'translate(' + x + 'px,' + y + 'px) rotate(0deg)', opacity: 1, easing: 'cubic-bezier(.45,0,.9,.6)' }, { transform: at, opacity: 1, offset: .7, easing: 'ease-out' },
      { transform: 'translate(' + (x + dx) + 'px,' + (land - 12) + 'px) rotate(' + (spin + 14) + 'deg)', opacity: 1, offset: .79, easing: 'ease-in' }, { transform: at, opacity: 1, offset: .88 }, { transform: at, opacity: 0 }], { duration: 3000 + Math.random() * 700 });
    a.onfinish = a.oncancel = function () { drop(g); };
  }
  function star(x, y, dir) {
    var s = keep(document.createElement('div')); s.className = 'xm-star' + (Math.random() < .35 ? ' x' : '');
    var dx = -dir * (20 + Math.random() * 50), dy = 10 + Math.random() * 46, k = .5 + Math.random() * .9;
    var a = s.animate([{ transform: 'translate(' + x + 'px,' + y + 'px) scale(' + k + ') rotate(0deg)', opacity: 1 }, { transform: 'translate(' + (x + dx) + 'px,' + (y + dy) + 'px) scale(0) rotate(160deg)', opacity: 0 }], { duration: 700 + Math.random() * 700, easing: 'ease-out' });
    a.onfinish = a.oncancel = function () { drop(s); };
  }
  function fly() {
    var W = window.innerWidth, H = window.innerHeight, small = W <= 760, w = small ? 250 : 400, rev = flights++ % 2 === 1, dir = rev ? -1 : 1;
    var el = keep(document.createElement('div')); el.className = 'xm-fly' + (rev ? ' rev' : ''); el.style.width = w + 'px';
    el.innerHTML = '<div class="xm-bob">' + SLEIGH + '</div><div class="xm-say">Ho ho ho!</div>';
    var top = (small ? .2 : .16) * H + Math.random() * H * .08, from = rev ? W + 30 : -w - 30, to = rev ? -w - 30 : W + 30, dur = Math.max(8500, Math.min(16000, (W + w) * 8.5));
    var ys = [10, -34, 6, 58, 14, -40, -8], n = ys.length - 1, step = Math.abs(to - from) / n;
    var kf = ys.map(function (dy, i) {
      var slope = (ys[Math.min(n, i + 1)] - ys[Math.max(0, i - 1)]) / (step * (i === 0 || i === n ? 1 : 2));
      var deg = Math.max(-14, Math.min(14, Math.atan(slope) * 57.3 * 1.6)) * dir;      // the sleigh leans the way it is going
      return { transform: 'translate(' + (from + (to - from) * i / n) + 'px,' + (top + dy) + 'px) rotate(' + deg.toFixed(1) + 'deg)', easing: 'ease-in-out' };
    });
    var a = el.animate(kf, { duration: dur });
    var trail = every(function () { var r = el.getBoundingClientRect(); if (r.right < -40 || r.left > W + 40) return; star(r.left + r.width * (rev ? .96 : .04) + (Math.random() - .5) * 14, r.top + r.height * (.62 + Math.random() * .2), dir); }, small ? 150 : 95);
    a.onfinish = a.oncancel = function () { endEvery(trail); drop(el); };
    var say = el.querySelector('.xm-say');
    later(function () { say.classList.add('on'); el.classList.add('xm-ho'); }, dur * .2); later(function () { say.classList.remove('on'); el.classList.remove('xm-ho'); }, dur * .46);
    [.3, .42, .54, .66].forEach(function (p) { later(function () { var r = el.getBoundingClientRect(); gift(r.left + r.width * (rev ? .88 : .12), r.top + r.height * .55); }, dur * p); });
    return el;
  }
  function walk() {
    var W = window.innerWidth, small = W <= 760, w = small ? 84 : 112, rev = walks++ % 2 === 1;
    var el = keep(document.createElement('div')); el.className = 'xm-walker go' + (rev ? ' rev' : '');
    el.innerHTML = '<div class="xm-wk">' + santaSvg() + '</div><div class="xm-say">Merry Christmas!</div>';
    var from = rev ? W + 10 : -w - 10, to = rev ? -w - 10 : W + 10, stop = W * (rev ? .42 : .58) - w / 2, speed = small ? 80 : 115;
    var d1 = Math.abs(stop - from) / speed * 1000, d2 = Math.abs(to - stop) / speed * 1000, say = el.querySelector('.xm-say');
    var a1 = el.animate([{ transform: 'translateX(' + from + 'px)' }, { transform: 'translateX(' + stop + 'px)' }], { duration: d1, easing: 'linear', fill: 'forwards' });
    a1.oncancel = function () { drop(el); };
    a1.onfinish = function () {
      if (!santaOn) return drop(el);
      el.classList.remove('go');
      later(function () {                                             // he sets a present down beside him
        var r = el.getBoundingClientRect(), g = keep(document.createElement('div')); g.className = 'xm-gift set'; g.style.setProperty('--g', GIFTS[walks % GIFTS.length]);
        var gx = r.left + (rev ? r.width + 12 : -12), gy = r.bottom - 22, at = 'translate(' + gx + 'px,' + gy + 'px) ';
        var ga = g.animate([{ transform: at + 'scale(0)', opacity: 1 }, { transform: at + 'scale(1.25)', opacity: 1, offset: .06 }, { transform: at + 'scale(1)', opacity: 1, offset: .1 }, { transform: at + 'scale(1)', opacity: 1, offset: .88 }, { transform: at + 'scale(.8)', opacity: 0 }], { duration: 7000 });
        ga.onfinish = ga.oncancel = function () { drop(g); };
        for (var i = 0; i < 7; i++) later(function () { star(gx + (Math.random() - .5) * 30, gy - 8 - Math.random() * 20, Math.random() < .5 ? -1 : 1); }, 120 + i * 130);
      }, 350);
      later(function () { el.classList.add('hi', 'xm-ho'); say.classList.add('on'); }, 800);
      later(function () { say.classList.remove('on'); el.classList.remove('xm-ho'); }, 3300);
      later(function () {
        el.classList.remove('hi'); el.classList.add('go');
        var a2 = el.animate([{ transform: 'translateX(' + stop + 'px)' }, { transform: 'translateX(' + to + 'px)' }], { duration: d2, easing: 'linear', fill: 'forwards' });
        a2.onfinish = a2.oncancel = function () { drop(el); };
      }, 3700);
    };
    return el;
  }
  function peek() {
    var el = keep(document.createElement('div')); el.className = 'xm-peek';
    el.innerHTML = santaSvg() + '<div class="xm-say">Ho ho ho!</div>';
    var say = el.querySelector('.xm-say');
    requestAnimationFrame(function () { requestAnimationFrame(function () { el.classList.add('up'); }); });
    later(function () { say.classList.add('on'); el.classList.add('xm-ho'); }, 1500); later(function () { say.classList.remove('on'); el.classList.remove('xm-ho'); }, 4300);
    later(function () { el.classList.remove('up'); }, 5000); later(function () { drop(el); }, 6000);
    return el;
  }
  var ORDER = [fly, walk, fly, peek];
  function nextAct() { if (document.hidden) return later(nextAct, 4000); ORDER[acts++ % ORDER.length](); later(nextAct, 15000 + Math.random() * 5000); }
  function startSanta() { if (calm || santaOn) return; santaOn = true; later(nextAct, 2200); }
  function stopSanta() { santaOn = false; santaT.forEach(clearTimeout); santaT = []; santaI.forEach(clearInterval); santaI = []; santaEls.slice().forEach(function (e) { e.remove(); }); santaEls = []; }
  function quiet() { var was = santaOn; stopSanta(); santaOn = was; flights = walks = acts = 0; }      // Santa waits to be asked: the checks call each act themselves
  window.rhXmas = { quiet: quiet, fly: function () { return santaOn && fly(); }, walk: function () { return santaOn && walk(); }, peek: function () { return santaOn && peek(); } };   // for the shop's own checks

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
