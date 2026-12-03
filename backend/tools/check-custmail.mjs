// 3 Dec 2026: what the shop texts a customer also goes to the email on their account, and a customer with no
// mobile (abroad) gets it by email alone — the bill link, a payment, a reminder, a statement.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-custmail.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 900 });
const shot = async n => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n + '.png') }) } };
const errs = []; pg.on('pageerror', e => { if (!/Failed to fetch/.test(e.message)) errs.push(e.message) }); pg.on('dialog', d => d.accept());
const mails = [], texts = [];
await pg.setRequestInterception(true); pg.on('request', rq => { const u = rq.url();
  if (/mail\/send/.test(u)) { mails.push(JSON.parse(rq.postData() || '{}')); return rq.respond({ status: 200, contentType: 'application/json', body: '{"ok":true,"status":"Sent"}' }) }
  if (/\/sms\/send|\/api\/sms/.test(u) && rq.method() !== 'GET') { texts.push(JSON.parse(rq.postData() || '{}')); return rq.respond({ status: 200, contentType: 'application/json', body: '{"ok":true,"status":"Sent"}' }) }
  if (/:41\d\d/.test(u) || (rq.method() !== 'GET' && /books\/regal(\?|$|\/shift$)/.test(u))) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await wait(1500);
const reset = () => { mails.length = 0; texts.length = 0 };

// three customers who owe: mobile and email, email only (abroad), neither
const ids = await pg.evaluate(() => { const S = window.eval('S'), CFG = window.eval('CFG'), D = window.eval('D'), today = window.eval('today');
  CFG.mail = { ...(CFG.mail || {}), host: 'mail.example.test', user: 'shop@example.test', pass: 'x' }; delete CFG.mail.alsoTexts; CFG.msg.live = true;
  const mx = Math.max(...S.customers.map(c => c.id)), mk = (i, name, phone, email) => { const c = { id: mx + i, code: 'CT' + i, name, phone, email, address: '', level: 'retail', limit: 100000, active: true };
    S.customers.push(c); S.sales.push({ no: 'INVM-MAIL' + i, date: D(today), customerId: c.id, lines: [], total: 12500, paid: 0, balance: 12500, type: 'CREDIT', pays: [{ method: 'CREDIT', amount: 12500 }] });
    S.journal.push({ date: D(today), memo: 'check', ref: 'INVM-MAIL' + i, lines: [{ ac: '1100', dr: 12500, cr: 0, party: { type: 'C', id: c.id } }, { ac: '4000', dr: 0, cr: 12500 }] }); return c.id };
  return { both: mk(1, 'Both Ways Traders', '0770000011', 'both@example.test'), abroad: mk(2, 'Abroad Builders', '', 'abroad@example.test'), none: mk(3, 'Nothing On File', '', ''), set: (window.eval('settings') ? 1 : 0) } });

// a statement: mobile and email
reset(); await pg.evaluate((id) => window.eval('statement')(id, 'sms'), ids.both); await wait(500);
const m1 = mails[0] || {};
ok(mails.length === 1 && m1.to === 'both@example.test' && texts.length === 1, 'mobile and email on the account: the text goes, and the same words by email', `${texts.length} text, ${mails.length} email → ${m1.to}`);
ok(/^Regal Hardware: /i.test(m1.subject || '') && (m1.subject || '').length < 110, 'the email has a subject from the message', m1.subject);
ok(/https:\/\/\S+\/my\//.test(m1.text || '') && /<a href="https:\/\/[^"]+\/my\/[^"]+">/.test(m1.html || ''), 'the link in it can be pressed', ((m1.text || '').match(/https:\S+/) || [''])[0]);
ok(/Dear|Customer/i.test(m1.text || '') && /Regal/i.test(m1.text || ''), 'it carries the shop\'s greeting and sign-off, like the text');

// abroad: email alone
reset(); await pg.evaluate((id) => window.eval('statement')(id, 'sms'), ids.abroad); await wait(500);
ok(mails.length === 1 && mails[0].to === 'abroad@example.test' && texts.length === 0, 'no mobile, only an email (abroad): it goes by email alone', `${texts.length} text, ${mails.length} email`);
const log = await pg.evaluate(() => window.eval('S').messages.slice(0, 1).map(m => m.to + ' | ' + m.via + ' | ' + m.status)[0]);
ok(/abroad@example\.test \| mail \| Emailed/.test(log), 'Messages shows it as emailed', log);

// a payment received
reset(); await pg.evaluate((id) => { const S = window.eval('S'), c = S.customers.find(x => x.id === id); window.eval('CFG').msg.autoReceipt = true;
  window.eval('sms')(window.eval('reach')(c), window.eval('tpl')('paymentReceived', { amount: 'Rs 5,000.00', receipt: 'RCP-TEST', customer: c.name, outstanding: 'Rs 7,500.00' })) }, ids.abroad); await wait(400);
ok(mails.length === 1 && /RCP-TEST/.test(mails[0].text) && /5,000/.test(mails[0].text), 'a payment received is emailed with the receipt and the balance', (mails[0] || {}).subject);

// the reminder window
reset(); await pg.evaluate((id) => window.eval('remindModal')([id]), ids.abroad); await wait(300);
const rm = await pg.evaluate(() => ({ btn: (document.querySelector('.modal #rmGo') || {}).textContent || '', wa: !!document.querySelector('.modal #rmWa'), head: (document.querySelector('.modal .muted') || {}).textContent || '' }));
ok(/Send the email/.test(rm.btn) && !rm.wa && /abroad@example\.test/.test(rm.head), 'the reminder window offers the email for them, no WhatsApp', rm.btn.trim());
await shot('custmail-reminder');
await pg.click('.modal #rmGo'); await wait(500);
const rem = await pg.evaluate((id) => (window.eval('S').customers.find(c => c.id === id).reminded || [])[0], ids.abroad);
ok(mails.length === 1 && texts.length === 0 && rem && rem.how === 'email', 'the reminder goes by email and is marked as reminded by email', JSON.stringify(rem || {}).slice(0, 90));
reset(); await pg.evaluate((a) => window.eval('remindModal')(a), [ids.both, ids.abroad, ids.none]); await wait(300);
const many = await pg.evaluate(() => [...document.querySelectorAll('.modal [data-rm]')].map(x => x.disabled));
ok(many.length === 3 && many[0] === false && many[1] === false && many[2] === true, 'in the list: mobile or email can be ticked, neither cannot', JSON.stringify(many));
await pg.evaluate(() => document.querySelectorAll('.modal').forEach(m => m.remove()));

// neither on file
reset(); await pg.evaluate((id) => window.eval('statement')(id, 'sms'), ids.none); await wait(300);
ok(mails.length === 0 && texts.length === 0, 'neither on the account: nothing is sent');

// the sign-in code is never emailed; staff and the owner are not customers
reset(); await pg.evaluate((id) => { const c = window.eval('S').customers.find(x => x.id === id); window.eval('sms')(c.phone, window.eval('tpl')('otp', { code: '123456' })); window.eval('sms')(c.phone, 'A note for staff', 'staff') }, ids.both); await wait(400);
ok(mails.length === 0 && texts.length === 2, 'the sign-in code and a staff text are not emailed', `${mails.length} emails`);

// switched off in Settings
reset(); await pg.evaluate((ids) => { window.eval('CFG').mail.alsoTexts = false; window.eval('statement')(ids.both, 'sms'); window.eval('statement')(ids.abroad, 'sms') }, ids); await wait(500);
ok(mails.length === 1 && mails[0].to === 'abroad@example.test' && texts.length === 1, 'switched off: the mobile gets only the text; the customer abroad still gets the email', `${texts.length} text, ${mails.map(m => m.to).join(',')}`);
const set = await pg.evaluate(() => { const CFG = window.eval('CFG'); delete CFG.mail.alsoTexts; window.eval('setTab="msg"'); window.eval('go')('settings'); const t = document.body.innerText; return { there: /Email a customer everything the shop texts them/.test(t) } });
if (!set.there) { for (const tab of ['mail', 'email', 'messages']) { const got = await pg.evaluate((tab) => { window.eval('setTab="' + tab + '"'); window.eval('render')(); return /Email a customer everything the shop texts them/.test(document.body.innerText) }, tab); if (got) { set.there = true; break } } }
ok(set.there, 'Settings → Messages has the switch');
await shot('custmail-settings');
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
