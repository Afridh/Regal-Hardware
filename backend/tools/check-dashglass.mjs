// The glass board on top of the dashboard (1 Dec 2026, the owner picked both demos: daylight for light mode, smoked glass
// for dark). It is drawn with the day's real figures, each tile opens its page, and it keeps its own colours in dark mode.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-dashglass.mjs [shot-dir]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1440, height: 900 });
const shot = async n => { if (OUT) { await wait(1400); fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n + '.png') }) } };
const errs = []; pg.on('pageerror', e => { if (!/Failed to fetch/.test(e.message)) errs.push(e.message) }); pg.on('dialog', d => d.accept());
await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url()) || (rq.method() === 'PUT' && /books/.test(rq.url()))) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await wait(1500);
const num = t => +String(t || '').replace(/[^\d.-]/g, '');
const draw = dark => pg.evaluate(dark => { document.querySelectorAll('.modal').forEach(m => m.remove()); document.documentElement.classList.toggle('dark', dark);
  const S = window.eval('S'); S.view = 'dashboard'; window.eval('render')();
  const g = document.getElementById('gdBoard'); if (!g) return null;
  const t = window.eval('D')(window.eval('today')), today = S.sales.filter(s => !s.opening && s.date === t).reduce((a, s) => a + s.total, 0);
  const cs = getComputedStyle(g), card = getComputedStyle(g.querySelector('.gd-hours'));
  return { fig: g.querySelector('.gd-fig b').textContent, today, tiles: ['.gd-sales', '.gd-hours', '.gd-web', '.gd-chq', '.gd-low', '.gd-bills', '.gd-cash', '.gd-owe'].filter(s => g.querySelector(s)).length,
    bars: g.querySelectorAll('.gd-bars > div').length, ink: cs.color, card: card.backgroundColor, keep: g.classList.contains('no-invert'), wide: g.scrollWidth <= g.clientWidth + 1, old: !!document.querySelector('.dash-h') } }, dark);
const L = await draw(false);
ok(L && L.tiles === 8 && L.bars === 10 && L.old, 'the dashboard opens with the board on top: its eight tiles, the hours as ten bars, the old panels still under it', JSON.stringify(L));
ok(L && Math.round(num(L.fig)) === Math.round(L.today), 'the big figure is today\'s real sales', L ? `${L.fig} / ${L.today}` : '');
await shot('dash-light');
const Dk = await draw(true);
ok(Dk && Dk.keep && Dk.ink !== L.ink && Dk.card !== L.card, 'dark mode: the board wears its own dark look (not the turned-over one)', JSON.stringify([L.ink, Dk && Dk.ink, L.card, Dk && Dk.card]));
await shot('dash-dark');
// a tile opens its page
await pg.evaluate(() => document.querySelector('#gdBoard .gd-web').click()); await wait(500);
const v = await pg.evaluate(() => window.eval('S').view);
ok(/weborders|site|shopmanage/.test(v), 'the Online orders tile opens the orders', v);
await pg.evaluate(() => document.documentElement.classList.remove('dark'));
// phone width: one column, nothing off the side
await pg.setViewport({ width: 390, height: 844, isMobile: true }); const Ph = await draw(false);
ok(Ph && Ph.wide, 'at phone width it is one column with nothing off the side', JSON.stringify(Ph && { wide: Ph.wide }));
await shot('dash-phone');
ok(!errs.length, 'no script errors', errs.slice(0, 2).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
