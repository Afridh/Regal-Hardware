// Screenshots of the app's pages, one per view, light or dark.
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 768 });
const shot = async n => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n + '.png') }) } };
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
// node backend/tools/shot-views.mjs <out-dir> [view,view,...] [dark] [skin]
const views = (process.argv[3] && process.argv[3] !== '-' ? process.argv[3].split(',') : null), dark = process.argv[4] === 'dark', skin = process.argv[5] || '';
const all = await pg.evaluate(() => [...document.querySelectorAll('nav button[data-view]')].map(b => b.dataset.view));
console.log('views:', all.join(','));
for (const v of views || all) {
  await pg.evaluate((v, dark, skin) => { document.querySelectorAll('.modal').forEach(m => m.remove()); const S = window.eval('S'), CFG = window.eval('CFG'); localStorage.setItem('ezy_skin_next', skin === 'next' ? '1' : '0'); localStorage.setItem('ezy_skin', skin === 'classic' ? 'classic' : 'glass'); document.body.classList.toggle('glass', skin !== 'classic'); document.documentElement.classList.toggle('glass', skin !== 'classic'); if (v === 'pos' && !S.pos.lines.length) { const src = S.sales.filter(x => !x.cancelled && (x.lines || []).length).slice(-4); S.pos.lines = src.flatMap(x => x.lines.map(l => ({ ...l }))).slice(0, 5); S.pos.sel = 0 } S.view = v; document.documentElement.classList.toggle('dark', dark); window.eval('render')() }, v, dark, skin);
  await wait(700); await shot((dark ? 'dark-' : '') + v + (skin ? '-' + skin : ''));
}
await pg.evaluate(() => { localStorage.removeItem('ezy_skin_next'); localStorage.removeItem('ezy_skin') });
if (errs.length) console.log('ERRORS', errs.join(' | ').slice(0, 400));
await b.close();
