// 3 Dec 2026: overtime is not paid (the hours are still counted) unless the Rules say so; some staff get a daily
// allowance, paid by the day and kept apart from the month's pay; and Employee summary is on the side menu.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-allowance.mjs [folder for pictures]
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

// the side menu
const nav = await pg.evaluate(() => { const bt = document.querySelector('nav [data-view="empsum"]'); if (bt) bt.click();
  return { there: !!bt, view: window.eval('S').view, tab: window.eval('payTab'), on: !!document.querySelector('nav [data-view="empsum"].on'), payOn: !!document.querySelector('nav [data-view="payroll"].on'), table: !!document.querySelector('.es-all') } });
ok(nav.there && nav.view === 'payroll' && nav.tab === 'sum' && nav.table, 'Employee summary is on the side menu and opens the Summary', JSON.stringify(nav));
ok(nav.on && !nav.payOn, 'its own row is the one lit');

// overtime: counted, not paid
const ot = await pg.evaluate(() => { const S = window.eval('S'), D = window.eval('D'), today = window.eval('today'), payFor = window.eval('payFor'), set = window.eval('shiftSet')();
  const e = S.employees.find(x => x.active !== false && !/demo/i.test(x.name) && x.name !== S.user.name), ds = D(today), ym = ds.slice(0, 7);
  Object.assign(set, { startTime: '08:00', closeTime: '19:30', graceMin: 0 }); delete set.payOt;
  for (const d of Object.keys(S.shift.days)) if (d.startsWith(ym)) delete S.shift.days[d][e.id];
  const y = new Date(today); y.setDate(y.getDate() - 1); const yd = D(y), sameMonth = yd.startsWith(ym);
  (S.shift.days[ds] = S.shift.days[ds] || {})[e.id] = { status: 'work', in: '08:00', out: '21:30', breaks: [], sessions: [{ in: '08:00', out: '21:30' }] };
  if (sameMonth) (S.shift.days[yd] = S.shift.days[yd] || {})[e.id] = { status: 'work', in: '08:00', out: '19:30', breaks: [], sessions: [{ in: '08:00', out: '19:30' }] };
  S.shift.openDays = [...new Set([...(S.shift.openDays || []), ds, yd])];
  e.basis = 'monthly'; e.rate = 52000; e.advance = 0; e.allowance = 0; S.allowPaid = []; S.advances = (S.advances || []).filter(a => a.empId !== e.id);
  const off = payFor(e, ym); set.payOt = true; const on = payFor(e, ym); delete set.payOt;
  return { id: e.id, name: e.name, days: sameMonth ? 2 : 1, otMin: off.t.ot, offPay: off.otPay, offNet: off.net, basic: off.basic, onPay: on.otPay } });
ok(ot.otMin === 120 && ot.offPay === 0 && ot.offNet === ot.basic, 'two hours of overtime are counted and nothing is paid for them', JSON.stringify(ot));
ok(ot.onPay > 0, 'with Rules → Overtime is paid set to Yes it is paid again', 'Rs ' + ot.onPay);
const rules = await pg.evaluate(() => { window.eval('payTab="rules"'); window.eval('render')(); const s = document.querySelector('[data-sh="payOt"]'); return s ? { v: s.value, mult: document.querySelector('[data-sh="otMultiplier"]').disabled } : null });
ok(rules && rules.v === 'no' && rules.mult, 'the Rules show overtime as not paid', JSON.stringify(rules));

// the allowance: set on the staff card, earned by the day, paid by the day
await pg.evaluate((id) => window.eval('employeeModal')(id), ot.id);
await pg.waitForSelector('.modal #emAllow'); await pg.type('#emAllow', '500'); await pg.click('#emOk'); await wait(500);
const from = await pg.evaluate((id) => { const e = window.eval('S').employees.find(x => x.id === id), t = window.eval('D')(window.eval('today')), f = e.allowFrom, due = window.eval('allowOwing')(e).length; e.allowFrom = t.slice(0, 7) + '-01'; return { f, t, due } }, ot.id);
ok(from.f === from.t && from.due === 1, 'set today, it counts from today: earlier days are not owed', JSON.stringify(from));
const al = await pg.evaluate((id) => { const S = window.eval('S'), e = S.employees.find(x => x.id === id), ym = window.eval('D')(window.eval('today')).slice(0, 7);
  window.eval('payTab="sum"; sumEmp=null'); window.eval('render')();
  const m = window.eval('allowMonth')(e, ym), p = window.eval('payFor')(e, ym);
  return { rate: e.allowance, earned: m.earned, days: m.days, due: m.dueAmt, net: p.net, basic: p.basic, btn: (document.querySelector('[data-act="allowPay"]') || {}).textContent || '', text: document.getElementById('attBoardWrap').innerText } }, ot.id);
ok(al.rate === 500 && al.days === ot.days && al.earned === 500 * ot.days && al.due === 500 * ot.days, 'Rs 500 a day set on the staff card: earned for each day they came in', JSON.stringify({ days: al.days, earned: al.earned }));
ok(al.net === al.basic, 'it is apart from the month\'s pay');
ok(/Pay the daily allowance/.test(al.btn) && /Daily allowances/i.test(al.text) && /not paid yet/.test(al.text), 'the Summary says what is owing, with the button to pay it', al.btn.trim());
await shot('allowance-summary');
await pg.click('[data-act="allowPay"]'); await pg.waitForSelector('.modal #alOk'); await shot('allowance-pay');
const before = await pg.evaluate(() => window.eval('S').journal.length);
await pg.click('#alOk'); await wait(500);
const paid = await pg.evaluate((id) => { const S = window.eval('S'), e = S.employees.find(x => x.id === id), ym = window.eval('D')(window.eval('today')).slice(0, 7), m = window.eval('allowMonth')(e, ym);
  const j = S.journal.find(x => /Daily allowance/.test(x.memo || x.text || x.desc || JSON.stringify(x)));
  return { paid: m.paid, due: m.dueAmt, recs: S.allowPaid.filter(a => a.empId === id).length, journal: S.journal.length, j: JSON.stringify(j || {}).slice(0, 260) } }, ot.id);
ok(paid.paid === 500 * ot.days && paid.due === 0 && paid.recs === ot.days, 'paid: one record a day, nothing owing', JSON.stringify({ paid: paid.paid, recs: paid.recs }));
ok(paid.journal > before && /6080/.test(paid.j) && /1010/.test(paid.j), 'the money is posted: salaries account, out of the cash drawer', paid.j.slice(0, 160));
const again = await pg.evaluate(() => { window.eval('allowPayModal')(); return { modal: !!document.querySelector('.modal #alOk') } });
ok(!again.modal, 'a day already paid is not offered again');
await pg.evaluate((id) => { window.eval('sumEmp=' + id); window.eval('render')() }, ot.id); await wait(200);
const one = await pg.evaluate(() => document.getElementById('attBoardWrap').innerText);
ok(/Daily allowance · Rs 500\.00 a day/.test(one) && /Still to pay/.test(one) && /not paid/.test(one), 'the person\'s page: the allowance earned and paid, and overtime marked not paid');
await shot('allowance-person');
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
