// The glass look over the whole system, and its switch (2 Dec 2026, the owner: "redesign all my UI like the dashboard,
// a glassy look and the side menu in a different look"). On by default, per PC; Settings > My screen puts the old look back.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-glass.mjs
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
const st = () => pg.evaluate(() => ({ glass: document.body.classList.contains('glass'), nav: getComputedStyle(document.querySelector('#app>nav')).backgroundImage.slice(0, 60), blur: getComputedStyle(document.querySelector('#app>nav')).backdropFilter, radius: getComputedStyle(document.querySelector('#app>nav')).borderTopLeftRadius, kept: localStorage.getItem('ezy_skin') }));
const s0 = await st();
ok(s0.glass && s0.radius === '26px' && /rgba\(255, 255, 255/.test(s0.nav) && s0.blur === 'none', 'the glass look is on by default: the menu is a light floating rail, with no blur to slow the till', JSON.stringify(s0));
await pg.evaluate(() => { const S = window.eval('S'); S.view = 'settings'; window.eval('render')() }); await wait(500);
const has = await pg.evaluate(() => { const b = [...document.querySelectorAll('[data-act="skinSet"]')]; if (b.length !== 2) { const m = [...document.querySelectorAll('.subnav button')].find(x => /My screen/.test(x.textContent)); if (m) m.click() } return b.length });
await wait(500);
const btns = await pg.evaluate(() => [...document.querySelectorAll('[data-act="skinSet"]')].map(b => b.dataset.v + (b.classList.contains('on') ? '*' : '')));
ok(btns.join(',') === 'glass*,classic', 'Settings, My screen: the look can be chosen, Glass is the one ticked', btns.join(',') + ' (first ' + has + ')');
await pg.evaluate(() => document.querySelector('[data-act="skinSet"][data-v="classic"]').click()); await wait(500);
const s1 = await st();
ok(!s1.glass && s1.kept === 'classic' && s1.radius === '0px', 'Classic: the old look comes straight back, and this PC remembers it', JSON.stringify(s1));
await pg.reload({ waitUntil: 'networkidle2' }); await wait(2500);
const s2 = await pg.evaluate(() => document.body.classList.contains('glass'));
ok(s2 === false, 'still Classic after the page is opened again', s2);
await pg.evaluate(() => { localStorage.setItem('ezy_skin', 'glass') });
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 200));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
