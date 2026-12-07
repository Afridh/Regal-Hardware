// 7 Dec 2026, the owner: "I can't pass the cheque" — NIPOLAC cheque 274821 on Cheques to pass, and Passed said
// "A cancelled cheque cannot be marked cleared". The same number was in the books twice: one cancelled and written
// again. The buttons took the first of that number. Now they take the one still waiting. Changes the test copy only.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-chqtwice.mjs
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:4010';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 900 });
const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.accept());
await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url())) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await pg.waitForFunction(() => window.eval('S').cheques.length > 0, { timeout: 30000 }); await wait(1200);
// a cheque given, then the same number again: the first cancelled, the second still to pass
const no = await pg.evaluate(() => { const S = window.eval('S'), D = window.eval('D'), today = window.eval('today');
  const live = S.cheques.find(c => c.dir === 'ISSUED' && ['ISSUED', 'PRINTED'].includes(c.status) && c.supplierId);
  const no = 'TW' + String(Date.now()).slice(-6);
  S.cheques.unshift({ ...live, no, status: 'CANCELLED', history: [] });
  S.cheques.push({ ...live, no, date: D(today), status: 'ISSUED', history: [] }); return no });
await pg.evaluate(() => { window.eval('acTab="chqout"'); window.eval('go')('acctdesk') }); await wait(800);
const btn = await pg.evaluate(no => !!document.querySelector(`[data-act="chqSet"][data-no="${no}"][data-st="CLEARED"]`), no);
ok(btn, 'the cheque written again is on Cheques to pass with a Passed button', no);
const bal0 = await pg.evaluate(() => window.eval('S').journal.length);
await pg.evaluate(no => document.querySelector(`[data-act="chqSet"][data-no="${no}"][data-st="CLEARED"]`).click(), no); await wait(600);
const r = await pg.evaluate((no, j0) => { const S = window.eval('S'), two = S.cheques.filter(c => c.no === no);
  return { st: two.map(c => c.status).join(','), toast: [...document.querySelectorAll('.toast')].map(t => t.innerText).join(' | '), posted: S.journal.slice(j0).map(j => j.desc).join(' | ') } }, no, bal0);
ok(r.st === 'CANCELLED,CLEARED', 'Passed marks the waiting one cleared; the cancelled one stays cancelled', r.st);
ok(!/cannot be marked/.test(r.toast) && /cleared/.test(r.posted), 'no "cancelled cheque" refusal, and the bank entry is made', r.toast + ' · ' + r.posted);
const gone = await pg.evaluate(no => !document.querySelector(`[data-act="chqSet"][data-no="${no}"]`), no);
ok(gone, 'it comes off Cheques to pass');
// Bounced on a number written twice opens the waiting one too
const pick = await pg.evaluate(no => { const S = window.eval('S'), c = S.cheques.filter(x => x.no === no); c[1].status = 'ISSUED';
  const p = window.eval('chqPick')(no, 'ISSUED', 'BOUNCED'); const r = p === c[1]; c[1].status = 'CLEARED'; return r }, no);
ok(pick, 'Bounced picks the waiting cheque of that number, not the cancelled one');
await pg.evaluate(no => { const S = window.eval('S'); S.cheques = S.cheques.filter(c => c.no !== no) }, no);
ok(!errs.length, 'no script errors', errs.slice(0, 2).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`); await b.close(); process.exit(fail ? 1 : 0);
