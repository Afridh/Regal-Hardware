// Ctrl+M, the customer payment windows: clicking a bill's amount shows the bill, over the window, which stays as it was
// (1 Dec 2026, the owner: "in Ctrl+M want to be able to view invoice by clicking invoice amount").
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-billpeek.mjs [shot-dir]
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
// a customer with an open bill
const who = await pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); const S = window.eval('S');
  const s = S.sales.find(x => x.customerId && x.customerId !== 1 && +x.balance > 0.005 && (x.lines || []).length); return s ? { cid: s.customerId, no: s.no, name: S.customers.find(c => c.id === s.customerId).name, n: S.payments.length } : null });
if (!who) { console.log('no customer owes anything in the test books'); await b.close(); process.exit(1) }
// the pick window (Ctrl+M with nobody on the bill)
await pg.evaluate(() => { const S = window.eval('S'); S.pos.customer = null; S.view = 'pos'; window.eval('render')(); window.eval('credPayPick')() }); await wait(300);
await pg.type('#cpQ', who.name.slice(0, 6)); await wait(300);
const p1 = await pg.evaluate(() => { const a = document.querySelector('.cpk-bl [data-peek]'); if (!a) return null; a.click(); return a.dataset.peek }); await wait(400);
const v1 = await pg.evaluate(() => ({ peek: !!document.querySelector('.modal.bpk .bpk-v .print'), under: !!document.querySelector('.cpk'), txt: (document.querySelector('.modal.bpk') || {}).innerText || '' }));
ok(p1 && v1.peek && v1.under && v1.txt.includes(p1), 'the pick window: clicking a bill\'s amount shows that bill, the window still under it', JSON.stringify({ p1, peek: v1.peek, under: v1.under }));
await shot('billpeek-pick');
await pg.keyboard.press('Escape'); await wait(300);
const c1 = await pg.evaluate(() => ({ peek: !!document.querySelector('.modal.bpk'), under: !!document.querySelector('.cpk') }));
ok(!c1.peek && c1.under, 'Esc closes the bill only', JSON.stringify(c1));
// the payment window itself
await pg.evaluate(id => { document.querySelectorAll('.modal').forEach(m => m.remove()); window.eval('custPayModal')(id) }, who.cid); await wait(400);
const n2 = await pg.evaluate(() => document.querySelectorAll('.pay-list [data-peek]').length);
await pg.evaluate(() => document.querySelector('.pay-list td.n [data-peek]').click()); await wait(400);
const v2 = await pg.evaluate(() => ({ peek: !!document.querySelector('.modal.bpk .bpk-v .print'), under: !!document.querySelector('.pay-win'), ticked: document.querySelectorAll('.pay-list [data-pick]:checked').length }));
ok(n2 >= 2 && v2.peek && v2.under && v2.ticked === 0, 'the payment window: the billed and the outstanding amounts show the bill, nothing ticked by the click', JSON.stringify({ n2, ...v2 }));
await shot('billpeek-pay');
await pg.keyboard.press('Enter'); await wait(400);          // Enter closes the bill; it must not take a payment
const c2 = await pg.evaluate(n => ({ peek: !!document.querySelector('.modal.bpk'), under: !!document.querySelector('.pay-win'), pays: window.eval('S').payments.length - n }), who.n);
ok(!c2.peek && c2.under && c2.pays === 0, 'Enter closes the bill and takes no payment', JSON.stringify(c2));
ok(!errs.length, 'no script errors', errs.slice(0, 2).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
