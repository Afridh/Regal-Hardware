// 7 Dec 2026, the owner: "the bought-in-all outstanding is the correct outstanding, but the side bar outstanding is
// not correct — Nippon and Universal". The side list reads the supplier's account in the books; the bills are the
// papers. When they differ, "why?" on the Outstanding tile shows what the account holds that no bill explains, and
// the owner can bring the account to the unpaid bills. It changes the test copy's books (one supplier's account).
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-supgap.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const shot = async n => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n) }) } };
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
await pg.waitForFunction(() => window.eval('S').purchases.length > 0, { timeout: 30000 }); await wait(1200);
const open = id => pg.evaluate(id => { document.querySelectorAll('.modal').forEach(m => m.remove()); window.eval('supSel=' + id + ';supTab="overview"'); window.eval('go')('suppliers') }, id);
const tile = () => pg.evaluate(() => { const t = [...document.querySelectorAll('main *')].find(e => /^OUTSTANDING$/i.test((e.childNodes[0] && e.childNodes[0].textContent || '').trim()) || (e.className && /pt-tile|tile/.test(e.className) && /^Outstanding/i.test(e.innerText)));
  return { why: !!document.querySelector('[data-act="supGap"]'), text: (document.querySelector('[data-act="supGap"]') || {}).parentElement ? document.querySelector('[data-act="supGap"]').parentElement.innerText.replace(/\s+/g, ' ') : '' } });

// a supplier whose account and bills agree
const su = await pg.evaluate(() => { const S = window.eval('S'), G = window.eval('supGapOf');
  const x = S.suppliers.map(s => ({ id: s.id, name: s.name, g: G(s.id) })).filter(y => y.g.nBills > 0 && Math.abs(y.g.gap) <= 0.005)[0]; return x });
ok(!!su, 'a supplier whose account is exactly their unpaid bills', su ? `${su.name}: ${su.g.led}` : '');
await open(su.id); await wait(500);
ok(!(await tile()).why, 'with the two the same, the Outstanding tile has nothing to ask');

// the account put off by Rs 6,824, as Nippon's is: something in the books that is on no bill
await pg.evaluate(id => { window.eval('post')(window.eval('D')(window.eval('today')), 'Purchase GRN-GONE (a bill that is no longer on the page)', 'GRN-GONE', [{ ac: '1200', dr: 6824 }, { ac: '2100', cr: 6824, party: { type: 'S', id } }]) }, su.id);
await open(su.id); await wait(500);
const side = await pg.evaluate(id => window.eval('partyBal')('S', id), su.id);
let t = await tile();
ok(Math.abs(side - su.g.led - 6824) < 0.01 && t.why && /not on a bill/.test(t.text), 'the side list now says Rs 6,824 more than the bills, and the tile offers "why?"', t.text.slice(0, 150));
await pg.click('[data-act="supGap"]'); await wait(500);
const w = await pg.evaluate(() => { const m = document.querySelector('.modal .sg-win'); return m ? { text: m.innerText.replace(/\s+/g, ' '), fix: (m.querySelector('#sgFix') || {}).innerText || '', page: window.eval('S').view } : null });
ok(w && /In the account, on no bill Rs 6,824\.00/.test(w.text) && /GRN-GONE/.test(w.text), 'the window says Rs 6,824.00 is in the account and on no bill, and shows the entry that put it there', w ? w.text.slice(0, 260) : 'no window');
ok(w && w.fix.includes(su.g.led.toLocaleString('en-LK', { minimumFractionDigits: 2 }).split('.')[0]), 'the owner is offered: make the account the unpaid bills', w && w.fix);
await shot('supgap-why.png');
const bills0 = await pg.evaluate(id => JSON.stringify(window.eval('S').purchases.filter(p => p.supplierId === id).map(p => [p.no, p.total, p.paid])), su.id);
await pg.click('#sgFix'); await wait(700);
const after = await pg.evaluate(id => { const S = window.eval('S'), j = S.journal[S.journal.length - 1]; return { bal: window.eval('partyBal')('S', id), gap: window.eval('supGapOf')(id).gap, desc: j.desc, lines: j.lines.map(l => l.ac + ':' + (l.dr || 0) + '/' + (l.cr || 0)).join(' '),
  bills: JSON.stringify(S.purchases.filter(p => p.supplierId === id).map(p => [p.no, p.total, p.paid])), tb: +S.journal.reduce((a, j) => a + j.lines.reduce((x, l) => x + (+l.dr || 0) - (+l.cr || 0), 0), 0).toFixed(2) } }, su.id);
ok(Math.abs(after.bal - su.g.led) < 0.01 && Math.abs(after.gap) < 0.01, 'after it, the side list says what the bills say', `${after.bal} · ${after.desc}`);
ok(after.bills === bills0 && Math.abs(after.tb) < 0.01 && /2100:6824\/0 3100:0\/6824/.test(after.lines), 'no bill was touched, and the books still balance (against Opening balances)', after.lines);
await open(su.id); await wait(500);
ok(!(await tile()).why, 'and the tile has nothing to ask again');

// a bill changed without the account being told is named
const ed = await pg.evaluate(id => { const S = window.eval('S'); const p = S.purchases.find(x => x.supplierId === id && !x.opening && x.total - x.paid > 500); p.total = +(p.total - 250).toFixed(2); const g = window.eval('supGapOf')(id); p.total = +(p.total + 250).toFixed(2);
  return { no: p.no, gap: g.gap, off: g.off.map(x => x.p.no + ':' + x.gap) } }, su.id);
ok(Math.abs(ed.gap - 250) < 0.01 && ed.off.length === 1 && ed.off[0] === ed.no + ':250', 'a bill whose total is Rs 250 less than the account was told is named, with the difference', JSON.stringify(ed));
// somebody who is not the owner can look, not correct
const cash = await pg.evaluate(id => { const S = window.eval('S'), me = S.user; window.eval('post')(window.eval('D')(window.eval('today')), 'stray', 'X-1', [{ ac: '1200', dr: 10 }, { ac: '2100', cr: 10, party: { type: 'S', id } }]);
  S.user = { ...me, role: 'Cashier' }; window.eval('supGapModal')(id); const m = document.querySelector('.modal .sg-win'); const r = { fix: !!m.querySelector('#sgFix'), msg: m.querySelector('#sgMsg').innerText }; document.querySelectorAll('.modal').forEach(x => x.remove()); S.user = me;
  window.eval('supGapFix')(id); return r }, su.id);
ok(!cash.fix && /Only the owner/.test(cash.msg), 'a cashier sees the window but cannot correct the account', cash.msg);
await pg.evaluate(() => window.eval('persist')(true)); await wait(1200);
ok(!errs.length, 'no script errors', errs.slice(0, 2).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`); await b.close(); process.exit(fail ? 1 : 0);
