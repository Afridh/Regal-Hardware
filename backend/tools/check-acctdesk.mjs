// 3 Dec 2026: the Accounts desk — the accountant's own pages. Credit bills wait on "Credit bills to attach" until he
// marks each one attached (pinned to the manual bill); "Cheques to pass" is a page of its own too; the desk has who
// owes, payments received and cheques to bank. The totals (and the Dashboard and Reports) are the admins': anyone
// else asks, and an admin's yes opens them for half an hour.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-acctdesk.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 900 });
const shot = async n => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n + '.png'), fullPage: true }) } };
const errs = []; pg.on('pageerror', e => { if (!/Failed to fetch/.test(e.message)) errs.push(e.message) }); pg.on('dialog', d => d.accept());
await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url()) || (rq.method() !== 'GET' && /books\/regal(\?|$|\/shift$)/.test(rq.url()))) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await wait(1500);
const main = () => pg.evaluate(() => document.querySelector('main').innerText);
const goTo = async v => { await pg.evaluate((v) => window.eval('go')(v), v); await wait(250) };

// two credit bills and a cash bill today, one credit bill from before the counting starts, a cheque each way
const set = await pg.evaluate(() => { const S = window.eval('S'), D = window.eval('D'), today = window.eval('today'), t = D(today);
  const y = new Date(today); y.setDate(y.getDate() - 3); const c = S.customers.find(x => x.id !== 1 && x.active !== false);
  S.acct = { from: D(y) };
  const mk = (no, date, type, bal) => S.sales.push({ no, date, customerId: c.id, lines: [], total: 8000, paid: 8000 - bal, balance: bal, type, pays: [{ method: type === 'CREDIT' ? 'CREDIT' : 'CASH', amount: 8000 }], by: 'Asaath' });
  mk('60A-TEST1', D(y), 'CREDIT', 8000); mk('60A-TEST2', t, 'CREDIT', 8000); mk('10A-TEST3', t, 'CASH', 0); mk('60A-OLD', '2026-01-05', 'CREDIT', 8000);
  S.journal.push({ date: t, memo: 'check', ref: '60A-TEST1', lines: [{ ac: '1100', dr: 16000, cr: 0, party: { type: 'C', id: c.id } }, { ac: '4000', dr: 0, cr: 16000 }] });
  S.payments.push({ no: 'RCT-TESTA', voucher: 'VCH-TESTA', date: t, customerId: c.id, amount: 2500, method: 'CASH', dir: 'IN', by: 'Saroos' });
  S.cheques.push({ dir: 'RECEIVED', no: 'CHQIN-T1', bank: 'BOC Matale', date: t, recvDate: t, payee: 'Regal Hardware', amount: 15000, status: 'RECEIVED', party: c.name });
  const bk = S.banks[0]; S.cheques.push({ dir: 'ISSUED', no: 'CHQOUT-T1', bankId: bk.id, bank: bk.name, date: t, payee: 'Test Supplier', amount: 22000, status: 'PRINTED', party: 'Test Supplier' });
  window.eval('go')('acctdesk');
  return { nav: ['acctdesk', 'acbills', 'acchq'].every(v => !!document.querySelector('nav [data-view="' + v + '"]')), name: c.name, view: S.view, h1: (document.querySelector('main h1') || {}).textContent, tiles: document.querySelectorAll('.ac-tile').length } });
ok(set.nav && set.view === 'acctdesk' && /Accounts desk/.test(set.h1) && set.tiles === 5, 'the side menu has Accounts desk, Credit bills to attach and Cheques to pass', JSON.stringify(set));

// credit bills to attach — a page of its own
await pg.click('.ac-tile[data-view="acbills"]'); await wait(250);
let t = await main();
const own = await pg.evaluate(() => ({ view: window.eval('S').view, h1: document.querySelector('main h1').textContent, tiles: document.querySelectorAll('.ac-tile').length }));
ok(own.view === 'acbills' && /Credit bills to attach/.test(own.h1) && own.tiles === 0, 'Credit bills to attach opens as a page of its own', JSON.stringify(own));
ok(/60A-TEST1/.test(t) && /60A-TEST2/.test(t) && !/10A-TEST3/.test(t) && !/60A-OLD/.test(t), 'the credit bills are listed — not a cash bill, not one from before the counting starts');
ok(/3 days waiting/.test(t) && t.indexOf('60A-TEST1') < t.indexOf('60A-TEST2'), 'the oldest first, with how long it has waited');
await shot('acctdesk-bills');
const n0 = await pg.evaluate(() => window.eval('acWaiting')().length);
await pg.click('[data-act="acAttach"][data-no="60A-TEST1"]'); await wait(300);
const a1 = await pg.evaluate(() => { const S = window.eval('S'), s = S.sales.find(x => x.no === '60A-TEST1'); return { att: s.attached, left: window.eval('acWaiting')().length, shown: /60A-TEST1/.test(document.querySelector('main').innerText), trail: JSON.stringify((S.trail || []).slice(0, 2)) } });
ok(a1.att && a1.att.by === 'Afridh' && a1.left === n0 - 1 && !a1.shown, '"Mark attached" ticks the bill off the list, with who and when', JSON.stringify(a1.att));
ok(/60A-TEST1 attached to the manual bill/.test(a1.trail), 'it is written on the trail');
await pg.click('[data-act="acShow"][data-t="done"]'); await wait(200); t = await main();
ok(/60A-TEST1/.test(t) && /Attached/.test(t) && /undo/.test(t), 'it is under Attached, and the tick can be taken off');
const keep = await pg.evaluate(() => { const S = window.eval('S'), boss = S.user; S.sales.find(x => x.no === '60A-TEST1').attached.by = 'Someone'; S.user = { name: 'Saroos', role: 'Accounts' }; window.eval('acAttach')('60A-TEST1', false);
  const r = !!S.sales.find(x => x.no === '60A-TEST1').attached; S.user = boss; return r });
ok(keep, 'someone else\'s tick cannot be taken off by a person who is not an admin');

// the desk: who owes, payments, cheques to bank
await goTo('acctdesk');
for (const [tab, re, what] of [['owing', /Take payment/, 'Outstanding: who owes, with Take payment and Remind'],
  ['paid', /RCT-TESTA[\s\S]*2,500\.00/, 'Payments received: today\'s receipt'], ['chqin', /CHQIN-T1[\s\S]*Bank it/, 'Cheques to bank: the cheque in hand, with Bank it']]) {
  await pg.click(`.ac-tile[data-t="${tab}"]`); await wait(250); t = await main(); ok(re.test(t) && (tab !== 'owing' || t.includes(set.name)), what); await shot('acctdesk-' + tab) }

// cheques to pass — a page of its own
await goTo('acchq'); t = await main(); await shot('acctdesk-chqout');
ok(/Cheques to pass/.test(t) && /CHQOUT-T1[\s\S]*Passed/.test(t), 'Cheques to pass: a page of its own, our cheque with Passed');
ok(/In the account/.test(t) && /To pass in 7 days/.test(t), 'an admin sees what each account holds against what must pass this week');

// the figures are the admins'; the accounts desk asks each time
const lock = await pg.evaluate(() => { const S = window.eval('S'); window._boss = S.user;
  S.user = { name: 'Saroos', role: 'Admin' }; const adminSees = window.eval('figOk')();
  S.user = { name: 'Saroos', role: 'Accounts' }; S.approvals = (S.approvals || []).filter(a => a.kind !== 'seeFigures');
  const see = v => { S.view = v; window.eval('render')(); return document.querySelector('main').innerText };
  return { adminSees, ok: window.eval('figOk')(), desk: see('acctdesk'), chq: see('acchq'), dash: see('dashboard'), rep: see('reports'), acc: see('accounting') } });
ok(lock.adminSees && !lock.ok, 'an admin sees the figures; the accounts desk does not');
ok(/hidden/.test(lock.desk) && /Ask an admin to see them/.test(lock.desk), 'on the desk the totals are hidden, with a button to ask', (lock.desk.match(/Customer outstanding[\s\S]{0,40}/i) || [''])[0].replace(/\s+/g, ' '));
ok(!/In the account/.test(lock.chq) && /CHQOUT-T1/.test(lock.chq), 'what the banks hold is hidden; the cheques themselves are still there');
ok(/For the admins/.test(lock.dash) && /For the admins/.test(lock.rep) && /For the admins/.test(lock.acc), 'the Dashboard, Reports and Accounting are locked for them');
await pg.evaluate(() => { window.eval('S').view = 'acctdesk'; window.eval('render')() }); await shot('acctdesk-locked');
await pg.click('[data-act="figAsk"]'); await wait(300);
const asked = await pg.evaluate(() => { const S = window.eval('S'), a = S.approvals.find(x => x.kind === 'seeFigures'); const txt = document.querySelector('main').innerText;
  window.eval('decideApproval')(a.id, true, ''); const self = a.status; S.user = window._boss; window.eval('decideApproval')(a.id, true, ''); const after = a.status;
  S.user = { name: 'Saroos', role: 'Accounts' }; S.view = 'acctdesk'; window.eval('render')(); const open = window.eval('figOk')(), desk = document.querySelector('main').innerText;
  a.decidedTs = Date.now() - 31 * 60000; const late = window.eval('figOk')(); S.user = window._boss; return { title: a.title, txt, self, after, open, desk, late } });
ok(/Saroos asks to see/.test(asked.title) && /waiting for an admin/.test(asked.txt), 'asking sends a request to the admins', asked.title);
ok(asked.self === 'pending' && asked.after === 'approved', 'they cannot say yes to themselves; an admin can', asked.self + ' → ' + asked.after);
ok(asked.open && /open to you until/.test(asked.desk) && !/hidden/.test(asked.desk), 'after the yes the totals are open to them');
ok(asked.late === false, 'half an hour later it is closed again, and must be asked again');

const role = await pg.evaluate(() => { const S = window.eval('S'), was = S.user; S.user = { name: 'Nobody', role: 'Salesman' }; const no = window.eval('allowed')('acctdesk') || window.eval('allowed')('acbills'); S.user = was; return { no, yes: window.eval('allowed')('acbills') } });
ok(role.no === false && role.yes === true, 'sales staff do not see these pages', JSON.stringify(role));
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
