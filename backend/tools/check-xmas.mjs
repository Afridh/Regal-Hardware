// 5 Dec 2026: the Christmas look on the shop's front page (frontend/xmas.js) — snow, a string of lights under the
// header, a greeting; on by itself from 1 December to 1 January, and a visitor can turn it off. Read-only.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-xmas.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const errs = [];
// a page whose clock says the given day (noon in Colombo)
async function open(day, url = '/', opt = {}) {
  const ctx = await b.createBrowserContext(); const pg = await ctx.newPage(); await pg.setViewport(opt.vp || { width: 1366, height: 800 });
  pg.on('pageerror', e => errs.push(e.message));
  if (opt.calm) await pg.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
  await pg.evaluateOnNewDocument((iso) => { const T = new Date(iso).getTime(), R = Date; const off = T - R.now();
    window.Date = class extends R { constructor(...a) { if (a.length) super(...a); else super(R.now() + off) } static now() { return R.now() + off } } }, day + 'T06:30:00Z');
  await pg.goto(BASE + url, { waitUntil: 'domcontentloaded' }); await wait(1900);
  return pg;
}
const look = (pg) => pg.evaluate(() => ({ lights: document.querySelectorAll('.xm-lights i').length, lightsShown: !!document.querySelector('.xm-lights') && getComputedStyle(document.querySelector('.xm-lights')).display !== 'none',
  snow: !!document.querySelector('canvas.xm-snow'), msg: (document.querySelector('.xm-msg') || {}).innerText || '', tog: !!document.querySelector('.xm-tog'),
  through: ['.xm-snow', '.xm-lights'].every(s => !document.querySelector(s) || getComputedStyle(document.querySelector(s)).pointerEvents === 'none') }));
const shot = async (pg, n) => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n) }) } };

let pg = await open('2026-12-05');
let s = await look(pg);
ok(s.lights >= 6 && s.lightsShown && s.snow && s.tog, 'in December the front page has the lights and the snow', s.lights + ' bulbs');
ok(/Merry Christmas/.test(s.msg) && /Regal Hardware/.test(s.msg), 'and a greeting', s.msg.replace(/\s+/g, ' '));
ok(s.through, 'clicks go through the snow and the lights to the page');
const drawn = await pg.evaluate(() => { const c = document.querySelector('canvas.xm-snow'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 40) n++; return n });
ok(drawn > 50, 'the snow is really drawn', drawn + ' lit points');
await shot(pg, 'xmas-desktop.png');
// Santa: the flight with presents and stars, the walk with a present set down, and the peek
const clear = () => pg.evaluate(() => { document.querySelectorAll('.xm-fly,.xm-walker').forEach(e => e.getAnimations().filter(a => !a.animationName).forEach(a => a.cancel())); document.querySelectorAll('.xm-fly,.xm-walker,.xm-peek').forEach(e => e.remove()) });
await clear();
const f1 = await pg.evaluate(() => { const el = window.rhXmas.fly(); el.getAnimations().filter(a => !a.animationName).forEach(a => a.currentTime = a.effect.getTiming().duration * .4);
  const r = el.getBoundingClientRect(), moving = (sel) => [...el.querySelectorAll(sel)].filter(x => getComputedStyle(x).animationName !== 'none').length;
  return { on: r.right > 0 && r.left < innerWidth && r.top > -40 && r.bottom < innerHeight * .8, deer: el.querySelectorAll('.xm-deer').length, legs: moving('.xm-dleg'), shins: moving('.xm-dshin'), arm: moving('.xm-armR'), blink: moving('.xm-eye'), hat: moving('.xm-tip'), pe: getComputedStyle(el).pointerEvents } });
ok(f1.on && f1.deer === 4 && f1.legs === 16 && f1.shins === 16 && f1.pe === 'none', 'Santa crosses the sky in a sleigh drawn by four galloping reindeer', JSON.stringify(f1));
ok(f1.arm === 1 && f1.blink === 2 && f1.hat === 1, 'he waves, blinks, and his hat swings');
await wait(900); const st = await pg.evaluate(() => document.querySelectorAll('.xm-star').length);
ok(st >= 3, 'the sleigh leaves a trail of stars', st + ' in the air');
await wait(4800); const g0 = await pg.evaluate(() => ({ gifts: document.querySelectorAll('.xm-gift').length, say: (document.querySelector('.xm-fly .xm-say.on') || {}).innerText || '', ho: !!document.querySelector('.xm-fly.xm-ho') }));
ok(g0.gifts >= 1, 'he drops presents that tumble down the page', g0.gifts + ' falling');
ok(/Ho ho ho/.test(g0.say) && g0.ho, 'and laughs "Ho ho ho!" — belly and all'); await shot(pg, 'xmas-santa-fly.png');
await clear();
const w1 = await pg.evaluate(() => { const el = window.rhXmas.walk(); const r0 = el.getBoundingClientRect().left; return new Promise(res => setTimeout(() => { const r = el.getBoundingClientRect();
  res({ moved: r.left - r0, legs: [...el.querySelectorAll('.xm-legL,.xm-legR')].filter(x => getComputedStyle(x).animationName === 'xmStep').length, sack: getComputedStyle(el.querySelector('.xm-s-sack')).display !== 'none', onFloor: Math.abs(r.bottom - innerHeight) < 3 }) }, 700)) });
ok(w1.moved > 40 && w1.legs === 2 && w1.sack && w1.onFloor, 'Santa walks in along the bottom with his sack, legs stepping', JSON.stringify(w1));
await pg.evaluate(() => document.querySelector('.xm-walker').getAnimations().filter(a => !a.animationName).forEach(a => a.finish())); await wait(1500);
const w2 = await pg.evaluate(() => { const el = document.querySelector('.xm-walker'); return { stopped: !el.classList.contains('go'), wave: el.classList.contains('hi'), say: (el.querySelector('.xm-say.on') || {}).innerText || '', gift: document.querySelectorAll('.xm-gift.set').length } });
ok(w2.stopped && w2.wave && /Merry Christmas/.test(w2.say) && w2.gift === 1, 'he stops, sets a present down, waves and says "Merry Christmas!"', JSON.stringify(w2)); await shot(pg, 'xmas-santa-walk.png');
await wait(3200); ok(await pg.evaluate(() => { const el = document.querySelector('.xm-walker'); return !!el && el.classList.contains('go') && !el.classList.contains('hi') }), 'then walks on');
await clear();
const k1 = await pg.evaluate(async () => { const el = window.rhXmas.peek(); await new Promise(r => setTimeout(r, 2300));
  const r = el.getBoundingClientRect(); return { up: r.top < innerHeight - 60 && r.top > innerHeight - 170, say: el.querySelector('.xm-say.on') ? el.querySelector('.xm-say').innerText : '' } });
ok(k1.up && /Ho ho ho/.test(k1.say), 'and he looks up from the bottom corner', JSON.stringify(k1)); await shot(pg, 'xmas-santa-peek.png');
await wait(4300); ok(await pg.evaluate(() => !document.querySelector('.xm-peek')), 'then ducks down and is gone');
await pg.click('.xm-tog'); await wait(300); s = await look(pg);
ok(!s.snow && !s.lightsShown && s.tog && await pg.evaluate(() => !document.querySelector('.xm-fly,.xm-walker,.xm-peek,.xm-gift,.xm-star') && window.rhXmas.fly() === false && window.rhXmas.walk() === false), 'the snowflake button turns it off — Santa too');
await pg.reload({ waitUntil: 'domcontentloaded' }); await wait(1900); s = await look(pg);
ok(!s.snow && !s.lightsShown && !s.msg, 'and it stays off for that visitor when the page is opened again');
await pg.click('.xm-tog'); await wait(300); s = await look(pg);
ok(s.snow && s.lightsShown, 'the same button brings it back');
await pg.close();

pg = await open('2026-12-20', '/', { vp: { width: 390, height: 800, isMobile: true, hasTouch: true } }); s = await look(pg);
const over = await pg.evaluate(() => { const h = document.querySelector('.xm-hi').getBoundingClientRect(), t = document.querySelector('.tabs'); const r = t && getComputedStyle(t).position === 'fixed' ? t.getBoundingClientRect() : null; return { clear: !r || h.bottom <= r.top + 1, wide: document.documentElement.scrollWidth <= window.innerWidth + 1 } });
ok(s.lights >= 6 && s.snow && over.clear && over.wide, 'on a phone too, clear of the bottom bar and no wider than the screen', s.lights + ' bulbs');
await pg.evaluate(() => { document.querySelectorAll('.xm-fly').forEach(e => e.remove()); const el = window.rhXmas.fly(); el.getAnimations().filter(a => !a.animationName).forEach(a => a.currentTime = a.effect.getTiming().duration * .5); window.rhXmas.peek(); window.rhXmas.walk() }); await wait(1800);
ok(await pg.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), 'Santa does not make the phone page wider');
await shot(pg, 'xmas-phone.png'); await pg.close();

pg = await open('2026-12-10', '/', { calm: true }); s = await look(pg);
await wait(2500); ok(s.lights >= 6 && !s.snow && await pg.evaluate(() => !document.querySelector('.xm-fly,.xm-walker,.xm-peek')), 'a device that asks for less motion gets the lights, and no falling snow or Santa'); await pg.close();
pg = await open('2027-01-01'); s = await look(pg); ok(s.snow && s.lightsShown, 'it is still on on 1 January'); await pg.close();
pg = await open('2027-01-02'); s = await look(pg); ok(!s.snow && !s.lights && !s.tog, 'and gone by itself on 2 January'); await pg.close();
pg = await open('2026-11-30'); s = await look(pg); ok(!s.snow && !s.lights && !s.tog, 'nothing on 30 November'); await pg.close();
pg = await open('2026-07-10', '/?xmas=1'); s = await look(pg); ok(s.snow && s.lightsShown, '?xmas=1 shows it out of season, to look at'); await pg.close();
pg = await open('2026-12-10', '/?xmas=0'); s = await look(pg); ok(!s.snow && !s.lights && !s.tog, '?xmas=0 hides it'); await pg.close();
pg = await open('2026-12-10', '/classic'); s = await look(pg); ok(s.lights >= 6 && s.snow, 'the classic page has it as well'); await shot(pg, 'xmas-classic.png'); await pg.close();
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
