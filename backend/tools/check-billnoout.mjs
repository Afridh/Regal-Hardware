// 3 Dec 2026: a bill can print without the previous outstanding (government offices are given the invoice amount
// only) — for every bill of a customer marked so, or for one bill from the bill window.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-billnoout.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 900 });
const errs = []; pg.on('pageerror', e => { if (!/Failed to fetch/.test(e.message)) errs.push(e.message) }); pg.on('dialog', d => d.accept());
await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url()) || (rq.method() !== 'GET' && /books\/regal(\?|$|\/shift$)/.test(rq.url())) || /shop\/media/.test(rq.url()) || /api\/print/.test(rq.url())) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await wait(1500);
const RX = /previous\s+(outstanding|balance)|total\s+outstanding/i;
// a credit bill of a customer who owes
const pre = await pg.evaluate(() => { const S = window.eval('S'), CFG = window.eval('CFG'); CFG.bill.showOutstanding = true;
  const inv = S.sales.slice().reverse().find(s => s.customerId !== 1 && !s.cancelled && +s.balance > 0.005 && !s.docKind); window._no = inv.no; delete inv.noOut; delete window.eval('C')(inv.customerId).billNoOut;
  const h = f => window.eval('billHtml')(inv, f).replace(/<[^>]+>/g, ' '); return { no: inv.no, total: inv.total, r80: h('r80'), a5: h('a5') } });
ok(RX.test(pre.r80) && RX.test(pre.a5), 'as before: a credit bill prints the previous and the total outstanding (80mm and A5)', pre.no);
// one bill, from the bill window
await pg.evaluate(() => window.eval('showInvoice')(window.eval('S').sales.find(s => s.no === window._no), 'a5')); await wait(300);
ok(!!(await pg.$('#pvNoOut')), 'the bill window has "Without outstanding"');
await pg.click('#pvNoOut'); await wait(300);
const one = await pg.evaluate(() => { const S = window.eval('S'), inv = S.sales.find(s => s.no === window._no), body = document.querySelector('#pvBillBody').innerText, h = f => window.eval('billHtml')(inv, f).replace(/<[^>]+>/g, ' ');
  return { flag: inv.noOut, body, r80: h('r80'), a5: h('a5'), btn: document.querySelector('#pvNoOut').innerText, bal: inv.balance, owes: window.eval('partyBal')('C', inv.customerId) } });
ok(one.flag === true && !RX.test(one.body) && !RX.test(one.r80) && !RX.test(one.a5) && /✓/.test(one.btn), 'pressed: neither size prints any outstanding line', one.btn);
ok(/[\d,]+\.\d\d/.test(one.body) && one.body.replace(/,/g, '').includes(Number(pre.total).toFixed(2)), 'the invoice amount is still there', String(pre.total));
if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, 'billnoout.png') }) }
await pg.click('#pvNoOut'); await wait(200);
const back = await pg.evaluate(() => ({ flag: window.eval('S').sales.find(s => s.no === window._no).noOut, body: document.querySelector('#pvBillBody').innerText }));
ok(back.flag === false && RX.test(back.body), 'pressed again: the outstanding prints again');
await pg.evaluate(() => document.querySelectorAll('.modal').forEach(m => m.remove()));
// the customer marked so: every bill of theirs
const cu = await pg.evaluate(() => { const S = window.eval('S'), inv = S.sales.find(s => s.no === window._no); delete inv.noOut; window._cid = inv.customerId; window.eval('custModal')(inv.customerId);
  const box = document.querySelector('.modal #cmNoOut'); return { has: !!box, on: box && box.checked } });
ok(cu.has && !cu.on, 'the customer\'s card has "Bills print without the previous outstanding"');
await pg.click('.modal #cmNoOut'); await wait(100);
await pg.evaluate(() => { const m = document.querySelector('.modal'); const bt = [...m.querySelectorAll('button')].find(x => /^save/i.test(x.innerText.trim())) || m.querySelector('#cmSave,#cmOk'); bt.click() }); await wait(600);
const c2 = await pg.evaluate(() => { const S = window.eval('S'), c = window.eval('C')(window._cid), inv = S.sales.find(s => s.no === window._no), h = f => window.eval('billHtml')(inv, f).replace(/<[^>]+>/g, ' ');
  const res = { flag: c.billNoOut, r80: h('r80'), a5: h('a5'), bal: window.eval('partyBal')('C', c.id) }; inv.noOut = false; res.forced = h('a5'); delete inv.noOut; delete c.billNoOut; return res });
ok(c2.flag === true && !RX.test(c2.r80) && !RX.test(c2.a5), 'ticked and saved: that customer\'s bills print without it');
ok(RX.test(c2.forced), 'and one bill of theirs can still be switched back on its own');
ok(Math.abs(c2.bal - one.owes) < 0.005, 'what the customer owes in the books is untouched', String(c2.bal));
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
