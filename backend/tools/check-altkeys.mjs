// Alt + a letter opens the main pages from anywhere, Billing and the Dashboard among them (2 Dec 2026).
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-altkeys.mjs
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
const view = () => pg.evaluate(() => window.eval('S').view);
const press = async (k, shift) => { await pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); if (document.activeElement) document.activeElement.blur() }); await pg.keyboard.down('Alt'); if (shift) await pg.keyboard.down('Shift'); await pg.keyboard.press('Key' + k); if (shift) await pg.keyboard.up('Shift'); await pg.keyboard.up('Alt'); await wait(500) };
await pg.evaluate(() => { window.eval('S').view = 'home'; window.eval('render')() });
for (const [k, v, what] of [['I', 'pos', 'Billing'], ['U', 'dashboard', 'Dashboard'], ['S', 'suppliers', 'Suppliers'], ['C', 'customers', 'Customers'], ['L', 'labels', 'Barcode labels'], ['P', 'products', 'Products'], ['B', 'bills', 'Bills']]) { await press(k); const at = await view(); ok(at === v, 'Alt+' + k + ' opens ' + what, at) }
await press('U'); await press('P', true);
const add = await pg.evaluate(() => ({ view: window.eval('S').view, form: !!document.querySelector('.modal #pretail, .modal #pname, .modal .pm-box') }));
ok(add.view === 'products' && add.form, 'Alt+Shift+P opens the Add a product window', JSON.stringify(add));
await pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); window.eval('shortcutsModal')() }); await wait(300);
const list = await pg.evaluate(() => document.querySelector('.modal').innerText);
ok(/Billing \(the till\)/.test(list) && /Dashboard/.test(list), 'the shortcuts list (Ctrl+/) shows the new ones');
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 200));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
