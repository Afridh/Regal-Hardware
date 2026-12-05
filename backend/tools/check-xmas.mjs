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
  await pg.goto(BASE + url, { waitUntil: 'networkidle2' }); await wait(1800);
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
await pg.click('.xm-tog'); await wait(300); s = await look(pg);
ok(!s.snow && !s.lightsShown && s.tog, 'the snowflake button turns it off');
await pg.reload({ waitUntil: 'networkidle2' }); await wait(1200); s = await look(pg);
ok(!s.snow && !s.lightsShown && !s.msg, 'and it stays off for that visitor when the page is opened again');
await pg.click('.xm-tog'); await wait(300); s = await look(pg);
ok(s.snow && s.lightsShown, 'the same button brings it back');
await pg.close();

pg = await open('2026-12-20', '/', { vp: { width: 390, height: 800, isMobile: true, hasTouch: true } }); s = await look(pg);
const over = await pg.evaluate(() => { const h = document.querySelector('.xm-hi').getBoundingClientRect(), t = document.querySelector('.tabs'); const r = t && getComputedStyle(t).position === 'fixed' ? t.getBoundingClientRect() : null; return { clear: !r || h.bottom <= r.top + 1, wide: document.documentElement.scrollWidth <= window.innerWidth + 1 } });
ok(s.lights >= 6 && s.snow && over.clear && over.wide, 'on a phone too, clear of the bottom bar and no wider than the screen', s.lights + ' bulbs');
await shot(pg, 'xmas-phone.png'); await pg.close();

pg = await open('2026-12-10', '/', { calm: true }); s = await look(pg);
ok(s.lights >= 6 && !s.snow, 'a device that asks for less motion gets the lights, and no falling snow'); await pg.close();
pg = await open('2027-01-01'); s = await look(pg); ok(s.snow && s.lightsShown, 'it is still on on 1 January'); await pg.close();
pg = await open('2027-01-02'); s = await look(pg); ok(!s.snow && !s.lights && !s.tog, 'and gone by itself on 2 January'); await pg.close();
pg = await open('2026-11-30'); s = await look(pg); ok(!s.snow && !s.lights && !s.tog, 'nothing on 30 November'); await pg.close();
pg = await open('2026-07-10', '/?xmas=1'); s = await look(pg); ok(s.snow && s.lightsShown, '?xmas=1 shows it out of season, to look at'); await pg.close();
pg = await open('2026-12-10', '/?xmas=0'); s = await look(pg); ok(!s.snow && !s.lights && !s.tog, '?xmas=0 hides it'); await pg.close();
pg = await open('2026-12-10', '/classic'); s = await look(pg); ok(s.lights >= 6 && s.snow, 'the classic page has it as well'); await shot(pg, 'xmas-classic.png'); await pg.close();
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
