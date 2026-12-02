// A bill that is edited (re-made or corrected) comes to the top of the Bills page, like the bill just made
// (2 Dec 2026, the owner: "if a invoice edited it should be shown in the top like the lastly billed").
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-editedtop.mjs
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
const rows = async () => pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); const S = window.eval('S'); for (const v of ['bills', 'sales', 'invoices']) { S.view = v; window.eval('render')(); if (document.getElementById('billRows')) break } return [...document.querySelectorAll('#billRows .bl-row')].map(r => r.dataset.no) });
const before = await rows();
ok(before.length > 3, 'the Bills page lists bills', before.length);
// an older bill, well down the list, is re-made the way the till does it
const r = await pg.evaluate((skip) => { const S = window.eval('S'), today = window.eval('D(today)');
  const old = S.sales.find(s => !s.cancelled && s.date < today && s.no !== skip && (s.lines || []).length && s.customerId === 1 && !(s.returns || []).length) || S.sales.find(s => !s.cancelled && s.date < today && s.no !== skip && (s.lines || []).length);
  if (!old) return { err: 'no older bill' };
  try { const no = old.no, date = old.date; S.pos.editing = no; const ret = window.eval('retireBill')(no);
    let inv = window.eval('completeSale')({ lines: old.lines.map(l => ({ ...l })), customerId: old.customerId, billDisc: old.billDisc || 0, pays: old.pays.map(p => ({ ...p })), no });
    inv = window.eval('finishRemake')(ret, inv); S.pos.editing = null;
    return { no, date, today, touched: inv.touched, keptDate: inv.date === date } } catch (e) { return { err: e.message } } }, before[0]);
ok(!r.err && r.touched && r.touched.date === r.today && r.keptDate, 'a re-made bill keeps its own date and remembers when it was edited', JSON.stringify(r));
const after = await rows();
ok(after[0] === r.no, 'the edited bill is now at the top of the Bills page', 'was at ' + before.indexOf(r.no) + ', now at ' + after.indexOf(r.no));
ok(after[1] === before[0], 'the last bill made sits right under it', after[1] + ' / ' + before[0]);
ok(after.length === before.length, 'no bill is added or lost', after.length + ' / ' + before.length);
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 200));
await b.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
