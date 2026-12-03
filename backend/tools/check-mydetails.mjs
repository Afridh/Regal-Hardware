// A member of staff's own Attendance screen (2 Dec 2026): their leave and how often they were late, their own
// details which they fill in themselves, and "Other" among the breaks on the admin's board too.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-mydetails.mjs [folder for pictures]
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

// the admin's board: Other is among the breaks of someone who is working
const board = await pg.evaluate(() => { const S = window.eval('S'), D = window.eval('D'), today = window.eval('today');
  const e = S.employees.find(x => x.active !== false && !/demo/i.test(x.name)); const ds = D(today);
  S.shift.days = S.shift.days || {}; S.shift.days[ds] = S.shift.days[ds] || {};
  S.shift.days[ds][e.id] = { status: 'work', in: '08:25', out: null, breaks: [], sessions: [{ in: '08:25', out: null }] };
  S.view = 'payroll'; window.eval('payTab="today"'); window.eval('render')();
  const btn = document.querySelector(`.sc-bk[data-act="otherBreak"][data-id="${e.id}"]`);
  if (btn) btn.click();
  return { id: e.id, name: e.name, btn: !!btn, modal: (document.querySelector('.modal') || {}).innerText || '' } });
ok(board.btn, 'the board: "Other" is among the breaks');
ok(/Another break/.test(board.modal) && /Washroom/.test(board.modal) && /Prayer/.test(board.modal), 'it asks what the break is for');
await pg.evaluate(() => document.querySelectorAll('.modal').forEach(m => m.remove()));

// the same person, signed in as a Salesman: their own screen
const mine = await pg.evaluate((id) => { const S = window.eval('S'), D = window.eval('D'), today = window.eval('today');
  const e = S.employees.find(x => x.id === id); const ds = D(today), ym = ds.slice(0, 7);
  S.user = { name: e.userName || e.name, role: 'Salesman', perms: ['attendance_view'] };
  ['phone', 'address', 'nic', 'dob', 'emgName', 'emgPhone', 'bankAcc', 'detailsAt'].forEach(k => delete e[k]);
  const u = S.users.find(x => x.name === S.user.name); if (u) delete u.phone;
  for (const d of Object.keys(S.shift.days)) if (d.startsWith(ym) && d !== ds && S.shift.days[d]) delete S.shift.days[d][id];   // only today's late arrival counts in this check
  S.leaves = (S.leaves || []).filter(l => l.who !== S.user.name);
  S.leaves.push({ id: 'lvT1', who: S.user.name, from: ym + '-28', to: ym + '-28', type: 'casual', half: false, reason: 'a wedding', status: 'approved', decidedBy: 'Afridh' },
    { id: 'lvT2', who: S.user.name, from: ym + '-27', to: ym + '-27', type: 'sick', half: true, status: 'pending' });
  S.view = 'payroll'; window.eval('payTab="today"'); window.eval('render')();
  return { text: document.getElementById('attBoardWrap').innerText, cards: document.querySelectorAll('.my-card').length, askBtn: !!document.querySelector('.my-card [data-act="scLeave"]') } }, board.id);
ok(mine.cards === 2, 'their own screen has My leave and My details', mine.cards + ' cards');
ok(/Left this month/i.test(mine.text) && /approved/.test(mine.text) && /waiting for a yes/.test(mine.text) && /a wedding/.test(mine.text), 'My leave: what is left, and each request with its answer');
ok(/Late this month\s*\n?\s*1 day · 25m/i.test(mine.text), 'how often they were late this month', (mine.text.match(/Late this month[\s\S]{0,30}/i) || [''])[0].replace(/\s+/g, ' '));
ok(/7 of 7 not filled in yet/.test(mine.text) && mine.askBtn, 'My details says nothing is filled in; Ask for leave is there');
await shot('my-screen-empty');

await pg.click('.my-card [data-act="myDetails"]'); await pg.waitForSelector('.modal #my_phone');
await pg.type('#my_phone', '077 123 4567'); await pg.type('#my_emgPhone', '12345');
await pg.click('#myOk'); await wait(200);
ok(!!(await pg.$('.modal #my_phone')), 'a wrong emergency mobile is not taken');
await pg.evaluate(() => { document.getElementById('my_emgPhone').value = '' });
await pg.type('#my_emgPhone', '+94 71 222 3333'); await pg.type('#my_address', '12 Kandy Road, Matale'); await pg.type('#my_nic', '901234567V');
await pg.type('#my_emgName', 'Fathima — wife'); await pg.type('#my_bankAcc', 'BOC Matale 1234567');
await shot('my-details-form');
await pg.click('#myOk'); await wait(400);
const saved = await pg.evaluate((id) => { const S = window.eval('S'), e = S.employees.find(x => x.id === id), u = S.users.find(x => x.name === S.user.name);
  return { phone: e.phone, emg: e.emgPhone, addr: e.address, nic: e.nic, userPhone: u ? u.phone : 'no user', at: e.detailsAt, modal: !!document.querySelector('.modal #my_phone'),
    text: document.getElementById('attBoardWrap').innerText, trail: JSON.stringify((S.trail || S.audit || []).slice(0, 3)), notif: (S.notif[0] || {}).text || '' } }, board.id);
ok(!saved.modal && saved.phone === '0771234567' && saved.emg === '0712223333' && saved.addr === '12 Kandy Road, Matale' && saved.nic === '901234567V', 'the details are saved on their staff card, the mobiles made tidy', saved.phone + ' / ' + saved.emg);
ok(saved.userPhone === '0771234567' || saved.userPhone === 'no user', 'the mobile on their sign-in follows', String(saved.userPhone));
ok(/12 Kandy Road, Matale/.test(saved.text) && /Fathima/.test(saved.text) && /1 of 7 not filled in yet/.test(saved.text), 'the screen shows them, and what is still missing');
ok(/changed their details: Mobile/.test(saved.notif), 'the owner and admins are told what changed', saved.notif);
await shot('my-screen-filled');

// Ask for leave goes to the calendar, as themselves
await pg.click('.my-card [data-act="scLeave"]'); await wait(400);
const lv = await pg.evaluate(() => ({ view: window.eval('S').view, who: window.eval('LV').who, me: window.eval('S').user.name }));
ok(lv.view === 'leave' && lv.who === lv.me, 'Ask for leave opens the leave calendar in their own name', lv.view + ' / ' + lv.who);

// the admin sees what they filled in on the staff card
const adm = await pg.evaluate((id) => { const S = window.eval('S'); S.user = S.users.find(u => u.name === 'Afridh') || { name: 'Afridh', role: 'Owner' };
  window.eval('employeeModal')(id); return (document.querySelector('.modal') || {}).innerText || '' }, board.id);
ok(/Their own details/.test(adm) && /12 Kandy Road, Matale/.test(adm) && /901234567V/.test(adm), 'the staff card at the till shows what they filled in');
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
