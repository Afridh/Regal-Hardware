// Users → Edit: the person's details (mobile, address, NIC, date of birth, emergency contact, bank account) are
// filled in there too, sign-in or not, and land on their staff card (3 Dec 2026).
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-userdetails.mjs [folder for pictures]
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

// someone with an attendance card only (no sign-in): the details are there without ticking "Can sign in"
const who = await pg.evaluate(() => { const S = window.eval('S');
  const u = S.users.find(x => x.active !== false && x.role !== 'Super Admin' && x.name !== S.user.name);
  u.canLogin = false; delete u.phone;
  const e = S.employees.find(x => x.name === u.name || x.userName === u.name);
  if (e) ['phone', 'address', 'nic', 'dob', 'emgName', 'emgPhone', 'bankAcc', 'detailsAt'].forEach(k => delete e[k]);
  S.view = 'users'; window.eval('render')(); window.eval('userModal')(u.name);
  const vis = el => !!el && el.offsetParent !== null;
  return { name: u.name, phone: vis(document.querySelector('.modal #uPhone')), addr: vis(document.querySelector('.modal #ud_address')), login: document.querySelector('.modal #uLoginBox').style.display,
    fields: document.querySelectorAll('.modal #uDetails input').length } });
ok(who.phone && who.addr && who.login === 'none' && who.fields === 7, 'Edit user: seven detail boxes, shown without a sign-in', JSON.stringify(who));
await pg.type('#uPhone', '0771234567'); await pg.type('#ud_address', '45 Main Street, Matale'); await pg.type('#ud_nic', '199012345678');
await pg.type('#ud_emgName', 'Rizwan — brother'); await pg.type('#ud_emgPhone', '123');
await pg.click('#uOk'); await wait(300);
ok(/emergency contact/.test(await pg.evaluate(() => (document.querySelector('.modal #uErr') || {}).textContent || '')), 'a wrong emergency mobile is said in the window');
await pg.evaluate(() => { document.getElementById('ud_emgPhone').value = '' }); await pg.type('#ud_emgPhone', '0719998888'); await pg.type('#ud_bankAcc', 'Sampath 1002003004');
await shot('user-details');
await pg.click('#uOk'); await wait(1200);
const got = await pg.evaluate((name) => { const S = window.eval('S'), u = S.users.find(x => x.name === name), e = S.employees.find(x => x.name === name || x.userName === name) || {};
  return { modal: !!document.querySelector('.modal #uOk'), uPhone: u.phone, canLogin: u.canLogin, phone: e.phone, addr: e.address, nic: e.nic, emg: e.emgName, emgPhone: e.emgPhone, bank: e.bankAcc, at: e.detailsAt || '' } }, who.name);
ok(!got.modal && got.addr === '45 Main Street, Matale' && got.nic === '199012345678' && got.emg === 'Rizwan — brother' && got.emgPhone === '0719998888' && got.bank === 'Sampath 1002003004', 'saved on their staff card', JSON.stringify(got));
ok(got.uPhone === '0771234567' && got.phone === '0771234567' && got.canLogin === false, 'the mobile is kept on the user and the staff card, and they still have no sign-in');
const again = await pg.evaluate((name) => { window.eval('userModal')(name); const v = id => document.querySelector('.modal #' + id).value;
  const r = { phone: v('uPhone'), addr: v('ud_address'), bank: v('ud_bankAcc') }; document.querySelectorAll('.modal').forEach(m => m.remove());
  const S = window.eval('S'), e = S.employees.find(x => x.name === name || x.userName === name); window.eval('employeeModal')(e.id);
  r.card = document.querySelector('.modal').innerText; document.querySelectorAll('.modal').forEach(m => m.remove()); return r }, who.name);
ok(again.phone === '0771234567' && again.addr === '45 Main Street, Matale' && again.bank === 'Sampath 1002003004', 'opening the user again shows them');
ok(/45 Main Street, Matale/.test(again.card), 'and the staff card under Attendance & pay shows them');
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
