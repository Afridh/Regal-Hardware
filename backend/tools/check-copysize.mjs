// BILL COPY on the till prints the copy the size the bill itself was printed (1 Dec 2026, the owner: "if large printed
// last bill then copy in large, if printed in small print in small").
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-copysize.mjs
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:4010';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 768 });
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
// the bill itself goes out on a paper: that paper is kept on the bill
const run = async (first, tillSwitch) => pg.evaluate(async (first, tillSwitch) => {
  document.querySelectorAll('.modal').forEach(m => m.remove());
  const S = window.eval('S'), last = window.eval('lastBillHere')(); delete last.paper;
  window.eval('billSentLately').clear();
  window.eval('printBill')({ ...last, asked: true }, first);                      // the bill, printed
  const kept = last.paper;
  const real = window.eval('printBill'); let got = null;
  window.eval('printBill = function(inv, f){ window.__copy = { f: f, re: !!inv.reprint } }');
  window._billCopyAt = 0; window.eval('CS').paper = tillSwitch; S.pos.lastBill = tillSwitch;   // the switch on the till says the other size
  window.eval('spBillCopy')(); got = window.__copy; window.__copy = null;
  window.__real = real; window.eval('printBill = window.__real'); window.eval('CS').paper = null;
  return { kept, got } }, first, tillSwitch);
const big = await run('a5', 'r80'); await wait(300);
ok(big.kept === 'a5' && big.got && big.got.f === 'a5' && big.got.re, 'the last bill printed large: BILL COPY prints large, whatever the till is switched to now', JSON.stringify(big));
const small = await run('r80', 'a5'); await wait(300);
ok(small.kept === 'r80' && small.got && small.got.f === 'r80', 'the last bill printed small: BILL COPY prints small', JSON.stringify(small));
// a copy in another size from the Bills page does not change what the bill was printed on
const re = await pg.evaluate(() => { const last = window.eval('lastBillHere')(); window.eval('billSentLately').clear(); window.eval('printBill')({ ...last, reprint: true, asked: true }, 'a5'); return last.paper });
ok(re === 'r80', 'a copy printed in another size does not change it', re);
ok(!errs.length, 'no script errors', errs.slice(0, 2).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
