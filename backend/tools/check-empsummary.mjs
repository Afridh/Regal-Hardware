// Attendance & pay → Summary (3 Dec 2026): everyone's month in one table, and one page for one person —
// attendance, working hours, payments, leave, details, the last six months. A member of staff sees their own
// page with what was paid to them, not the pay worked out from their rate.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-empsummary.mjs [folder for pictures]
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

// one person with a known month: 3 days worked (one late, one with overtime), 1 absent, 1 leave, an advance
const set = await pg.evaluate(() => { const S = window.eval('S'), D = window.eval('D'), today = window.eval('today');
  const e = S.employees.find(x => x.active !== false && !/demo/i.test(x.name) && x.name !== S.user.name); const ym = D(today).slice(0, 7);
  S.shift.settings = { ...(S.shift.settings || {}), startTime: '08:00', closeTime: '19:30', graceMin: 0 };
  for (const d of Object.keys(S.shift.days)) if (d.startsWith(ym)) delete S.shift.days[d][e.id];
  const put = (d, r) => { (S.shift.days[ym + '-' + d] = S.shift.days[ym + '-' + d] || {})[e.id] = r };
  put('01', { status: 'work', in: '08:00', out: '18:00', breaks: [{ id: 'b2', name: 'Lunch', start: '12:30', end: '13:00' }], sessions: [{ in: '08:00', out: '18:00' }] });
  put('02', { status: 'work', in: '08:40', out: '18:00', breaks: [], sessions: [{ in: '08:40', out: '18:00' }] });
  put('03', { status: 'work', in: '08:00', out: '20:30', breaks: [], sessions: [{ in: '08:00', out: '20:30' }] });
  S.shift.openDays = [...new Set([...(S.shift.openDays || []), ym + '-01', ym + '-02', ym + '-03'])];
  window.eval('today').setDate ? 0 : 0;
  S.advances = (S.advances || []).filter(a => a.empId !== e.id).concat([{ id: 'Atest', empId: e.id, date: ym + '-02', amount: 5000, note: 'school fees', by: 'Afridh', recovered: false }]);
  e.advance = 5000; e.rate = e.rate || 52000; e.basis = 'monthly'; e.address = '45 Main Street, Matale';
  S.leaves = (S.leaves || []).filter(l => l.who !== e.name).concat([{ id: 'lvS', who: e.userName || e.name, from: ym + '-20', to: ym + '-20', type: 'casual', status: 'approved', reason: 'a wedding' }]);
  S.view = 'payroll'; window.eval('payTab="sum"; sumEmp=null; payMonth=null'); window.eval('render')();
  return { id: e.id, name: e.name, tab: [...document.querySelectorAll('.tabs button')].map(x => x.textContent).join('|'), text: document.getElementById('attBoardWrap').innerText,
    rows: document.querySelectorAll('.es-all tr.rowlink').length, staff: S.employees.filter(x => x.active !== false && !/^demo/i.test(x.name)).length, month: !!document.getElementById('payMonth') } });
ok(/Summary/.test(set.tab) && set.month, 'Attendance & pay has a Summary tab, with the month to pick');
ok(set.rows === set.staff && set.rows > 1, 'everyone is on it, one row each', set.rows + ' rows');
ok(/Net pay/i.test(set.text) && /Attendance/i.test(set.text) && /Overtime/i.test(set.text), 'the table has attendance, hours, overtime and pay');
await shot('summary-everyone');
await pg.click(`.es-all tr[data-id="${set.id}"]`); await wait(300);
const one = await pg.evaluate(() => ({ text: document.getElementById('attBoardWrap').innerText, secs: [...document.querySelectorAll('.es-sec h2')].map(x => x.textContent),
  cal: { ok: document.querySelectorAll('.es-cal i.ok').length, late: document.querySelectorAll('.es-cal i.late').length, days: document.querySelectorAll('.es-cal i:not(.dow):not(.blank)').length } }));
ok(['Attendance', 'Working hours', 'Payments', 'Leave', 'Their details', 'The last six months'].every(s => one.secs.includes(s)), 'one page: attendance, hours, payments, leave, details, six months', one.secs.join(', '));
ok(/DAYS WORKED\s*3/i.test(one.text) && /LATE\s*1 day\s*40m in all/i.test(one.text), 'attendance: 3 days worked, late once by 40 minutes', (one.text.match(/DAYS WORKED[\s\S]{0,12}/i) || [''])[0].replace(/\s+/g, ' '));
ok(one.cal.ok === 2 && one.cal.late === 1 && one.cal.days >= 28, 'the month\'s calendar marks the days', JSON.stringify(one.cal));
ok(/HOURS WORKED\s*31\.3/i.test(one.text) && /OVERTIME\s*1\.0/i.test(one.text) && /BREAKS\s*30m/i.test(one.text), 'hours: 31.3 worked, 1.0 overtime, 30m of breaks', (one.text.match(/HOURS WORKED[\s\S]{0,10}/i) || [''])[0].replace(/\s+/g, ' '));
ok(/Net pay for/.test(one.text) && /Advance to recover/.test(one.text) && /school fees/.test(one.text) && /to recover/.test(one.text), 'payments: basic, overtime, the advance, net — and the advance listed');
ok(/a wedding/.test(one.text) && /45 Main Street, Matale/.test(one.text), 'their leave and their details are on the page');
await shot('summary-person');

// printing builds the page for paper
const pr = await pg.evaluate((id) => { window.eval('sumPrint')(id); const fr = [...document.querySelectorAll('iframe')].pop(); return fr ? fr.contentDocument.body.innerText.slice(0, 400) : '' }, set.id);
ok(/employee summary/.test(pr) && pr.includes(set.name), 'Print makes the same page for paper');
await pg.evaluate(() => { document.querySelectorAll('[data-act="sumSel"]').forEach((x, i) => { if (!i) x.click() }) }); await wait(200);
ok(await pg.evaluate(() => !!document.querySelector('.es-all')), '← Everyone goes back to the table');

// a member of staff: their own page only, with what was paid, not the sums from their rate
const me = await pg.evaluate((id) => { const S = window.eval('S'), e = S.employees.find(x => x.id === id);
  S.user = { name: e.userName || e.name, role: 'Salesman', perms: ['attendance_view'] };
  S.view = 'payroll'; window.eval('payTab="sum"'); window.eval('render')();
  return { tabs: [...document.querySelectorAll('.tabs button')].map(x => x.textContent).join('|'), text: document.getElementById('attBoardWrap').innerText, all: !!document.querySelector('.es-all'), back: /Everyone/.test(document.getElementById('attBoardWrap').innerText) } }, set.id);
ok(/My Summary/.test(me.tabs) && !me.all && !me.back, 'a member of staff has My Summary — their own page, nobody else', me.tabs);
ok(/what has been paid to you/i.test(me.text) && /Advance still to come off your pay/.test(me.text) && !/Basic/.test(me.text) && !/paid monthly at/.test(me.text), 'they see what was paid to them, not their rate or the sums');
await shot('summary-mine');
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
