// 3 Dec 2026: the Accounts desk — the accountant's main page, one row on the menu. On it, each apart: credit bills
// (marked attached to the manual bill), supplier payment requests, our cheques to pass and customers' cheques to
// deposit (both picked by the date on the cheque), who owes, payments received. What needs doing shows as a number
// on the menu row, in the Action Centre and on the bell. The totals are the admins': anyone else asks each time.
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
const tab = async t => { await pg.click(`.ac-tile[data-t="${t}"]`); await wait(250); return main() };

// credit bills, a supplier's request, cheques of four dates each way
const set = await pg.evaluate(() => { const S = window.eval('S'), D = window.eval('D'), today = window.eval('today'), t = D(today);
  const day = n => { const d = new Date(today); d.setDate(d.getDate() + n); return D(d) }; const c = S.customers.find(x => x.id !== 1 && x.active !== false);
  S.acct = { from: day(-3) };
  const mk = (no, date, type, bal) => S.sales.push({ no, date, customerId: c.id, lines: [], total: 8000, paid: 8000 - bal, balance: bal, type, pays: [{ method: type === 'CREDIT' ? 'CREDIT' : 'CASH', amount: 8000 }], by: 'Asaath' });
  mk('60A-TEST1', day(-3), 'CREDIT', 8000); mk('60A-TEST2', t, 'CREDIT', 8000); mk('10A-TEST3', t, 'CASH', 0); mk('60A-OLD', '2026-01-05', 'CREDIT', 8000);
  S.journal.push({ date: t, memo: 'check', ref: '60A-TEST1', lines: [{ ac: '1100', dr: 16000, cr: 0, party: { type: 'C', id: c.id } }, { ac: '4000', dr: 0, cr: 16000 }] });
  S.payments.push({ no: 'RCT-TESTA', voucher: 'VCH-TESTA', date: t, customerId: c.id, amount: 2500, method: 'CASH', dir: 'IN', by: 'Saroos' });
  S.cheques = S.cheques.filter(x => !/^T(IN|OUT)-/.test(x.no)); const bk = S.banks[0];
  [[-1, 1000], [0, 2000], [1, 4000], [5, 8000]].forEach(([n, amt]) => {
    S.cheques.push({ dir: 'RECEIVED', no: 'TIN-' + (n + 1), bank: 'BOC Matale', date: day(n), recvDate: day(-2), payee: 'Regal Hardware', amount: amt, status: 'RECEIVED', party: c.name });
    S.cheques.push({ dir: 'ISSUED', no: 'TOUT-' + (n + 1), bankId: bk.id, bank: bk.name, date: day(n), payee: 'Test Supplier', amount: amt * 10, status: 'PRINTED', party: 'Test Supplier' }) });
  const sup = S.suppliers.find(x => x.active !== false); S.payReqs = (S.payReqs || []).filter(r => r.id !== 'prTEST');
  S.payReqs.push({ id: 'prTEST', sid: sup.id, date: day(-1), status: 'sent', lines: [{ no: 'GRN-X', claim: 45000, owing: 45000 }], events: [] });
  window.eval('acTab="bills"'); window.eval('go')('acctdesk');
  return { one: !!document.querySelector('nav [data-view="acctdesk"]') && !document.querySelector('nav [data-view="acbills"]') && !document.querySelector('nav [data-view="acchq"]'), name: c.name, sup: sup.name, view: S.view,
    tiles: [...document.querySelectorAll('.ac-tile span')].map(x => x.textContent), today: t, tom: day(1) } });
ok(set.one && set.view === 'acctdesk', 'one row on the side menu: Accounts desk');
ok(['Credit bills to attach', 'Supplier payment requests', 'Cheques to pass', 'Cheques to deposit', 'Customer outstanding', 'Payment receipts to attach'].every(x => set.tiles.includes(x)), 'on it, each apart: credit bills, supplier requests, cheques to pass, cheques to deposit, outstanding, payments', set.tiles.length + ' parts');

// credit bills
let t = await main();
ok(/60A-TEST1/.test(t) && /60A-TEST2/.test(t) && !/10A-TEST3/.test(t) && !/60A-OLD/.test(t), 'credit bills: listed — not a cash bill, not one from before the counting starts');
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
  const r = !!S.sales.find(x => x.no === '60A-TEST1').attached; S.user = boss; window.eval('acShow="wait"'); return r });
ok(keep, 'someone else\'s tick cannot be taken off by a person who is not an admin');

// supplier payment requests
t = await tab('req');
ok(t.includes(set.sup) && /new — check the bills/i.test(t) && /45,000\.00/.test(t), 'supplier payment requests: the new one, with the amount and where it is');
await shot('acctdesk-requests');
await pg.click('[data-act="acReq"][data-id="prTEST"]'); await wait(300);
const rq = await pg.evaluate(() => ({ view: window.eval('S').view, sel: window.eval('prSel') }));
ok(rq.view === 'payreqs' && rq.sel === 'prTEST', '"Open it" goes to that request on Supplier payments', JSON.stringify(rq));
await pg.evaluate(() => window.eval('go')('acctdesk')); await wait(250);

// cheques to pass, by the date on the cheque
const rows = () => pg.evaluate(() => [...document.querySelectorAll('.ac-tbl tr')].slice(1).map(r => r.innerText.replace(/\s+/g, ' ')).filter(x => /T(IN|OUT)-/.test(x)).map(x => (x.match(/T(?:IN|OUT)-\d/) || [''])[0]));
t = await tab('chqout'); let r = await rows();
ok(r.join() === 'TOUT-0,TOUT-1' && /2 cheques dated today or before · Rs 30,000\.00/.test(t.replace(/\s+/g, ' ')), 'cheques to pass opens on those dated today or before, with what they come to', r.join());
ok(/dated today — at the bank tomorrow/i.test(t), 'one dated today says it reaches the bank tomorrow');
await shot('acctdesk-chqout');
await pg.click('[data-act="acDay"][data-k="chqout"][data-v="tom"]'); await wait(200); r = await rows(); ok(r.join() === 'TOUT-2', 'Tomorrow: only the cheque dated tomorrow', r.join());
await pg.click('[data-act="acDay"][data-k="chqout"][data-v="week"]'); await wait(200); r = await rows(); ok(r.join() === 'TOUT-2,TOUT-6', 'Next 7 days: those dated after today', r.join());
await pg.click('[data-act="acDay"][data-k="chqout"][data-v="all"]'); await wait(200); r = await rows(); ok(r.length === 4, 'All: every cheque not passed', r.join());
await pg.evaluate((d) => { const i = document.querySelector('.ac-bar input[type=date]'); i.value = d; i.onchange() }, set.today); await wait(200); r = await rows(); t = await main();
ok(r.join() === 'TOUT-1' && /In the account/.test(t), 'one date picked: the cheques of that date, and what the account holds against them', r.join());

// cheques to deposit, the same way
t = await tab('chqin'); r = await rows();
ok(r.join() === 'TIN-0,TIN-1' && /Deposit it/.test(t) && /cheques dated today or before · Rs [\d,]+\.00/.test(t.replace(/\s+/g, ' ')), 'cheques to deposit: those dated today or before, apart from the others', r.join());
await pg.click('[data-act="acDay"][data-k="chqin"][data-v="tom"]'); await wait(200); r = await rows(); ok(r.join() === 'TIN-2', 'and by date too', r.join());
await shot('acctdesk-chqin');
t = await tab('owing'); ok(t.includes(set.name) && /Take payment/.test(t), 'outstanding: who owes, with Take payment and Remind');
t = await tab('paid'); ok(/RCT-TESTA[\s\S]*2,500\.00/.test(t) && /Mark attached/.test(t), 'customer payments: today\'s receipt waits to be attached to the manual receipt');
const r0 = await pg.evaluate(() => window.eval('acRcptWait')().length);
await pg.click('[data-act="acRcpt"][data-no="RCT-TESTA"]'); await wait(300);
const rc = await pg.evaluate(() => { const S = window.eval('S'), pv = S.payments.find(x => x.no === 'RCT-TESTA'); return { att: pv.attached, left: window.eval('acRcptWait')().length, shown: /RCT-TESTA/.test(document.querySelector('main').innerText), trail: JSON.stringify((S.trail || []).slice(0, 2)) } });
ok(rc.att && rc.att.by === 'Afridh' && rc.left === r0 - 1 && !rc.shown && /RCT-TESTA attached to the manual receipt/.test(rc.trail), '"Mark attached" ticks the receipt off, with who and when, and on the trail', JSON.stringify(rc.att));
await pg.click('[data-act="acPaidShow"][data-t="done"]'); await wait(200); t = await main();
ok(/RCT-TESTA/.test(t) && /undo/.test(t), 'it is under Attached, and the tick can be taken off');
await pg.click('[data-act="acRcptUndo"][data-no="RCT-TESTA"]'); await wait(200);
ok(await pg.evaluate(() => !window.eval('S').payments.find(x => x.no === 'RCT-TESTA').attached), 'undo puts it back on the list');
await shot('acctdesk-receipts');

// the figures are the admins'; the accounts desk asks each time
const lock = await pg.evaluate(() => { const S = window.eval('S'); window._boss = S.user;
  S.user = { name: 'Saroos', role: 'Admin' }; const adminSees = window.eval('figOk')();
  S.user = { name: 'Saroos', role: 'Accounts', prefs: { start: 'home', homeV1: true } }; S.approvals = (S.approvals || []).filter(a => a.kind !== 'seeFigures');
  const see = (v, tb) => { S.view = v; if (tb) window.eval('acTab="' + tb + '"'); window.eval('render')(); return document.querySelector('main').innerText };
  return { adminSees, ok: window.eval('figOk')(), may: window.eval('allowed')('acctdesk'), land: window.eval('landingView')(), desk: see('acctdesk', 'owing'), chq: see('acctdesk', 'chqout'), dash: see('dashboard'), rep: see('reports'), acc: see('accounting') } });
ok(lock.may && lock.land === 'acctdesk', 'the Accounts role has the desk, and opens on it', lock.land);
ok(lock.adminSees && !lock.ok, 'an admin sees the figures; the accounts desk does not');
ok(/hidden/.test(lock.desk) && /Ask an admin to see them/.test(lock.desk), 'on the desk the totals are hidden, with a button to ask');
ok(/In the account\s*🔒/.test(lock.chq) && /TOUT-1/.test(lock.chq) && !/Short by/.test(lock.chq), 'what the banks hold is hidden; the cheques and what they come to are still there');
ok(/For the admins/.test(lock.dash) && /For the admins/.test(lock.rep) && /For the admins/.test(lock.acc), 'the Dashboard, Reports and Accounting are locked for them');

// what needs doing reaches them
const need = await pg.evaluate(() => { const S = window.eval('S'); S.view = 'acctdesk'; window.eval('render')(); try { localStorage.removeItem('acNudge:Saroos') } catch (e) {}
  const n = window.eval('acNeeds')(), badge = (document.querySelector('nav [data-view="acctdesk"] .nbadge') || {}).textContent || '';
  const before = S.notif.length; window.eval('acNudge')(); const first = S.notif[0]; window.eval('acNudge')(); const added = S.notif.length - before;
  S.notif.unshift({ id: 'ntest', kind: 'money', text: 'Credit bill X', view: 'acctdesk', forDesk: true }); const mine = window.eval('notifMine')(S.notif[0]);
  S.view = 'actions'; window.eval('render')(); const inbox = document.querySelector('main').innerText;
  S.user = window._boss; const boss = window.eval('notifMine')(S.notif[0]), bossBadge = (() => { window.eval('render')(); return !!document.querySelector('nav [data-view="acctdesk"] .nbadge') })();
  return { n: n.n, parts: [n.bills.length, n.rcp.length, n.req.length, n.dep.length, n.pass.length], badge, first: first && first.text, forUser: first && first.forUser, added, mine, boss, bossBadge, inbox } });
ok(need.n > 0 && String(need.n) === need.badge.trim(), 'the menu row carries the number of things waiting', need.badge + ' = ' + need.parts.join('+'));
ok(/Accounts desk: .*credit bill.*payment receipt.*supplier payment request.*to deposit.*to pass/.test(need.first || '') && need.forUser === 'Saroos' && need.added === 1, 'the bell tells them once, not again until something more comes', need.first);
ok(/credit bill.*to attach/i.test(need.inbox) && /payment receipts? to attach/i.test(need.inbox) && /cheques? to deposit/i.test(need.inbox) && /to pass/i.test(need.inbox) && /supplier payment request/i.test(need.inbox), 'the Action Centre lists each kind, with a button to it');
ok(need.mine === true && need.boss === false && !need.bossBadge, 'a new credit bill rings for the accounts desk, not for everyone');
await pg.evaluate(() => { const S = window.eval('S'); S.user = { name: 'Saroos', role: 'Accounts' }; S.view = 'acctdesk'; window.eval('acTab="owing"'); window.eval('render')() }); await shot('acctdesk-locked');
await pg.click('[data-act="figAsk"]'); await wait(300);
const asked = await pg.evaluate(() => { const S = window.eval('S'), a = S.approvals.find(x => x.kind === 'seeFigures'); const txt = document.querySelector('main').innerText;
  window.eval('decideApproval')(a.id, true, ''); const self = a.status; S.user = window._boss; window.eval('decideApproval')(a.id, true, ''); const after = a.status;
  S.user = { name: 'Saroos', role: 'Accounts' }; S.view = 'acctdesk'; window.eval('render')(); const open = window.eval('figOk')(), desk = document.querySelector('main').innerText;
  a.decidedTs = Date.now() - 31 * 60000; const late = window.eval('figOk')(); S.user = window._boss; return { title: a.title, txt, self, after, open, desk, late } });
ok(/Saroos asks to see/.test(asked.title) && /waiting for an admin/.test(asked.txt), 'asking sends a request to the admins', asked.title);
ok(asked.self === 'pending' && asked.after === 'approved', 'they cannot say yes to themselves; an admin can', asked.self + ' → ' + asked.after);
ok(asked.open && /open to you until/.test(asked.desk) && !/hidden/.test(asked.desk), 'after the yes the totals are open to them');
ok(asked.late === false, 'half an hour later it is closed again, and must be asked again');
const role = await pg.evaluate(() => { const S = window.eval('S'), was = S.user; S.user = { name: 'Nobody', role: 'Salesman' }; const no = window.eval('allowed')('acctdesk'); S.user = was; return { no, yes: window.eval('allowed')('acctdesk') } });
ok(role.no === false && role.yes === true, 'sales staff do not see the desk', JSON.stringify(role));
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
