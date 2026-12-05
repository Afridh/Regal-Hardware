// 5 Dec 2026, the owner: "in the payment I want an option like the end of the billing — large or small or no print
// or online slip; if a customer made a payment send them a slip with a link".
//  · after a customer payment the till asks which slip: 1 large (A5), 2 small (80mm), 3 online slip, 4 no print
//  · every payment gets a slip link (…/r/…), and the "payment received" text carries it
//  · the link opens a thank-you page with the amount, the receipt and the balance left
//  · Settings → Finishing a bill can fix one instead of asking; "No print" on the window still asks nothing
// It takes a few small payments in the test copy's books.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-payslip.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const shot = async (p, n) => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await p.screenshot({ path: path.join(OUT, n) }) } };
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 900 });
const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.dismiss());
await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url())) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await wait(1500);
const setup = await pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove());
  const S = window.eval('S'), CFG = window.eval('CFG'); CFG.msg.autoReceipt = true; CFG.msg.ownerPays = false; delete CFG.done.paySlip; delete CFG.done.payDefault;
  try { localStorage.removeItem('regal.noPrint') } catch (e) {}
  window.__printed = []; window.printPaper = (h, f, no) => window.__printed.push({ f, no, slip: /PAYMENT RECEIPT/.test(h), link: (/regalhw\.lk\/r\/[a-z0-9]+|\/r\/[a-z0-9]{6,}/.exec(h) || [''])[0] }); window.payGate = () => false;
  const c = S.customers.find(x => x.id !== 1 && x.active !== false && window.eval('partyBal')('C', x.id) > 5000); c.phone = '0771230000';
  return { cid: c.id, name: c.name, owes: window.eval('partyBal')('C', c.id) } });
// take Rs `amt` in cash: the window, the amount, Enter
const pay = async (amt) => {
  await pg.evaluate(c => { document.querySelectorAll('.modal').forEach(m => m.remove()); window.__printed = []; window.__msgs0 = window.eval('S').messages.length; window.__pays0 = window.eval('S').payments.length; window.eval('custPayModal')(c) }, setup.cid); await wait(300);
  await pg.$eval('#ra', (el, v) => { el.value = v; el.dispatchEvent(new Event('input')) }, String(amt)); await pg.focus('#ra'); await pg.keyboard.press('Enter'); await wait(500);
};
const state = () => pg.evaluate(() => { const S = window.eval('S'), q = document.querySelector('.payslipq');
  const p = S.payments.slice(window.__pays0);
  return { asked: !!q, picks: q ? [...q.querySelectorAll('[data-slip]')].map(x => x.dataset.slip + (x.disabled ? '!' : '') + (x.classList.contains('def') ? '*' : '')) : [],
    title: q ? q.querySelector('h2').innerText : '', saved: p.length, link: (p[0] || {}).link || '', acc: (p[0] || {}).acc || null, no: (p[0] || {}).no || '',
    printed: window.__printed.slice(), voucher: !!document.querySelector('.modal .rvx'),
    msgs: S.messages.slice(0, S.messages.length - window.__msgs0).map(m => ({ to: m.to, body: m.body })) } });

// 1. the question
await pay(300); let s = await state();
ok(s.asked && s.saved === 1 && !s.printed.length && !s.voucher, 'after the payment the till asks which slip — the payment already saved, nothing printed yet', s.title.replace(/\s+/g, ' '));
ok(s.picks.join(' ') === 'a5* r80 sms none', 'large, small, online slip, no print — large marked', s.picks.join(' '));
ok(/\/r\/[a-z0-9]{8,}$/.test(s.link) && s.acc && Math.abs(s.acc.paid - 300) < 0.01 && Math.abs(s.acc.prev - setup.owes) < 0.01, 'the payment has its slip link and the account as it stood', s.link + ' ' + JSON.stringify(s.acc));
ok(!s.msgs.length, 'no text has gone before the choice');
await shot(pg, 'payslip-ask.png');
const link1 = s.link, no1 = s.no;
await pg.keyboard.press('Enter'); await wait(600); s = await state();
ok(!s.asked && s.printed.length === 1 && s.printed[0].f === 'a5' && s.voucher, 'Enter: the large A5 voucher prints, once', JSON.stringify(s.printed));
ok(s.msgs.length === 1 && s.msgs[0].to === '0771230000' && s.msgs[0].body.includes(link1) && /300/.test(s.msgs[0].body), 'the customer is texted "payment received" with the link to the slip', JSON.stringify(s.msgs.map(m => m.body)));

// 2. small
await pay(200); await pg.keyboard.press('2'); await wait(600); s = await state();
ok(!s.asked && s.printed.length === 1 && s.printed[0].f === 'r80' && s.printed[0].slip && !s.voucher, '2: the small slip goes to the 80mm printer', JSON.stringify(s.printed));
ok(s.printed[0].link && s.link.endsWith(s.printed[0].link.split('/').pop()), 'the small slip carries its link');
ok(s.msgs.length === 1, 'and one text');
if (OUT) { const h = await pg.evaluate(no => { const S = window.eval('S'); const rv = S.payments.find(p => p.no === no); return window.eval('printDocument')(window.eval('receiptSlip80')([rv]), 'r80') }, s.no);
  const p2 = await b.newPage(); await p2.setViewport({ width: 380, height: 700 }); await p2.emulateMediaType('print'); await p2.setContent(h, { waitUntil: 'domcontentloaded' }); await wait(500); await p2.screenshot({ path: path.join(OUT, 'payslip-small.png'), fullPage: true }); await p2.close() }

// 3. online slip, with "text the receipt" unticked: it is still sent — that is the slip
await pg.evaluate(c => { document.querySelectorAll('.modal').forEach(m => m.remove()); window.__printed = []; window.__msgs0 = window.eval('S').messages.length; window.__pays0 = window.eval('S').payments.length; window.eval('custPayModal')(c) }, setup.cid); await wait(300);
await pg.$eval('#rsms', el => { if (el.checked) el.click() });
await pg.$eval('#ra', el => { el.value = '150'; el.dispatchEvent(new Event('input')) }); await pg.focus('#ra'); await pg.keyboard.press('Enter'); await wait(500);
await pg.keyboard.press('3'); await wait(500); s = await state();
ok(!s.asked && !s.printed.length && !s.voucher && s.msgs.length === 1 && s.msgs[0].body.includes(s.link), '3: online slip — nothing printed, the link texted', JSON.stringify(s.msgs.map(m => m.body)));
const link3 = s.link;

// 4. no print by Esc; the text still goes
await pay(100); await pg.keyboard.press('Escape'); await wait(500); s = await state();
ok(!s.asked && !s.printed.length && !s.voucher && s.saved === 1 && s.msgs.length === 1, 'Esc (or 4): no print — the payment stays saved and the text still goes', JSON.stringify({ printed: s.printed, msgs: s.msgs.length }));

// 5. a payment in two parts: one link for both, one text
await pg.evaluate(c => { document.querySelectorAll('.modal').forEach(m => m.remove()); window.__printed = []; window.__msgs0 = window.eval('S').messages.length; window.__pays0 = window.eval('S').payments.length; window.eval('custPayModal')(c) }, setup.cid); await wait(300);
await pg.keyboard.press('F9'); await wait(200); await pg.$eval('#sfAmt', el => { el.value = '120' }); await pg.click('#sfOk'); await wait(200);
await pg.$eval('#ra', el => { el.value = '80'; el.dispatchEvent(new Event('input')) }); await pg.focus('#ra'); await pg.keyboard.press('Enter'); await wait(500);
const two = await pg.evaluate(() => window.eval('S').payments.slice(window.__pays0).map(p => p.link));
await pg.keyboard.press('4'); await wait(400); s = await state();
ok(two.length === 2 && two[0] && two[0] === two[1] && s.msgs.length === 1 && /200/.test(s.msgs[0].body), 'cash + card: one slip link for the whole payment, one text', JSON.stringify(two));
const link5 = two[0];

// 6. a customer with no mobile or email: the online slip cannot be picked
const none = await pg.evaluate(() => { const S = window.eval('S'); const c = S.customers.find(x => x.id !== 1 && x.active !== false && !x.phone && !x.email) || (() => { const y = S.customers.filter(x => x.id !== 1 && x.active !== false).pop(); y.phone = ''; y.email = ''; return y })();
  document.querySelectorAll('.modal').forEach(m => m.remove()); window.__printed = []; window.__msgs0 = S.messages.length; window.__pays0 = S.payments.length; window.eval('custPayModal')(c.id); return c.id });
await wait(300); await pg.$eval('#ra', el => { el.value = '50'; el.dispatchEvent(new Event('input')) }); await pg.focus('#ra'); await pg.keyboard.press('Enter'); await wait(500);
s = await state(); await pg.keyboard.press('3'); await wait(300); const still = await pg.evaluate(() => !!document.querySelector('.payslipq'));
ok(s.picks.includes('sms!') && still, 'no mobile or email on the account: the online slip is greyed out, and 3 does nothing', s.picks.join(' '));
await pg.keyboard.press('4'); await wait(300);

// 7. Settings: always one, no question
const set = await pg.evaluate(() => { window.eval("setTab='done'"); window.eval('go')('settings'); const el = document.querySelector('[data-set="done.paySlip"]'); if (!el) return null;
  el.value = 'r80'; el.dispatchEvent(new Event('change', { bubbles: true })); return window.eval('CFG').done.paySlip });
ok(set === 'r80', 'Settings → Finishing a bill → "After a customer payment": Small slip, always', String(set));
await shot(pg, 'payslip-settings.png');
await pay(60); s = await state();
ok(!s.asked && s.printed.length === 1 && s.printed[0].f === 'r80', 'then a payment prints the small slip without asking', JSON.stringify(s.printed));
await pg.evaluate(() => { delete window.eval('CFG').done.paySlip });

// 8. "No print" ticked on the window: no question, nothing printed
await pg.evaluate(c => { document.querySelectorAll('.modal').forEach(m => m.remove()); window.__printed = []; window.__msgs0 = window.eval('S').messages.length; window.__pays0 = window.eval('S').payments.length; window.eval('custPayModal')(c) }, setup.cid); await wait(300);
await pg.$eval('.np-chk', el => { if (!el.checked) el.click() });
await pg.$eval('#ra', el => { el.value = '40'; el.dispatchEvent(new Event('input')) }); await pg.focus('#ra'); await pg.keyboard.press('Enter'); await wait(500); s = await state();
ok(!s.asked && !s.printed.length && s.saved === 1 && s.msgs.length === 1 && s.msgs[0].body.includes(s.link), '"No print" ticked on the payment window: saved, nothing asked or printed, the text with its link still goes');
await pg.evaluate(() => { try { localStorage.setItem('regal.noPrint', '0') } catch (e) {} document.querySelectorAll('.modal').forEach(m => m.remove()) });

// 8b. paying more than is owed (6 Dec 2026, the owner: "nothing showing as over pay, the outstanding gets zero")
const ov = await pg.evaluate(() => { const S = window.eval('S'), pb = window.eval('partyBal');
  const x = S.customers.filter(y => y.id !== 1 && y.active !== false && pb('C', y.id) > 100 && !(+y.advance > 0)).sort((a, b) => pb('C', a.id) - pb('C', b.id))[0]; x.phone = '0775550000';
  document.querySelectorAll('.modal').forEach(m => m.remove()); window.__printed = []; window.__msgs0 = S.messages.length; window.__pays0 = S.payments.length; window.eval('custPayModal')(x.id); return { id: x.id, owes: pb('C', x.id) } });
await wait(300); await pg.$eval('#ra', (el, v) => { el.value = v; el.dispatchEvent(new Event('input')) }, String(ov.owes + 500)); await pg.focus('#ra'); await pg.keyboard.press('Enter'); await wait(500);
s = await state();
ok(/Overpaid/.test(s.title) && /500/.test(s.title), 'paying Rs 500 more than is owed: the question says "Overpaid Rs 500.00 — kept as credit"', s.title.replace(/\s+/g, ' ').slice(-70));
await pg.keyboard.press('Enter'); await wait(600);
let ovv = await pg.evaluate(() => (document.querySelector('.modal .rvx') || {}).innerText || ''); s = await state();
ok(/OVERPAID/.test(ovv) && /500\.00/.test(ovv) && /Nothing is outstanding/.test(ovv), 'the voucher shows OVERPAID 500.00, not a bare zero', ovv.replace(/\s+/g, ' ').slice(180, 420));
ok(s.msgs.some(m => m.to === '0775550000' && /overpaid/.test(m.body) && /500\.00 in credit/.test(m.body)), 'the text says the balance is nil and Rs 500 is in credit', JSON.stringify(s.msgs.map(m => m.body.split('\n')[4])));
await shot(pg, 'payslip-overpaid.png');
const linkOv = s.link;
// and again with nothing owing at all: every rupee of it is over
await pg.evaluate(c => { document.querySelectorAll('.modal').forEach(m => m.remove()); window.__printed = []; window.__msgs0 = window.eval('S').messages.length; window.__pays0 = window.eval('S').payments.length; window.eval('custPayModal')(c) }, ov.id); await wait(300);
await pg.$eval('#ra', el => { el.value = '300'; el.dispatchEvent(new Event('input')) }); await pg.focus('#ra'); await pg.keyboard.press('Enter'); await wait(500); await pg.keyboard.press('Enter'); await wait(600);
ovv = await pg.evaluate(() => (document.querySelector('.modal .rvx') || {}).innerText || ''); s = await state();
ok(/PREVIOUS BALANCE\s*0\.00/.test(ovv) && /OVERPAID[^\d]*300\.00/.test(ovv) && /800\.00 held in all/.test(ovv), 'with nothing owing, Rs 300 paid shows as previous 0.00, overpaid 300.00, 800.00 held in all', ovv.replace(/\s+/g, ' ').slice(180, 470));
const small = await pg.evaluate(no => { const S = window.eval('S'); return window.eval('receiptSlip80')([S.payments.find(p => p.no === no)]) }, s.no);
ok(/OVERPAID/.test(small) && /300\.00/.test(small), 'the small slip says OVERPAID too');
const lst = await pg.evaluate(id => { document.querySelectorAll('.modal').forEach(m => m.remove()); window.eval('custSel=' + id); window.eval('go')('customers'); return document.querySelector('main').innerText }, ov.id);
ok(/800\.00 in credit/.test(lst) && /overpaid — Rs 800\.00 in credit/i.test(lst), 'the customers page shows the credit, in the list and under Outstanding');

// 9. the page the link opens
await pg.evaluate(() => window.eval('persist')(true)); await wait(2500);
const idOf = l => l.split('/').pop();
const api = await pg.evaluate(async id => { const r = await fetch('/api/my/r/' + id); return { st: r.status, j: await r.json().catch(() => ({})) } }, idOf(link1));
ok(api.st === 200 && api.j.slip && Math.abs(api.j.slip.amount - 300) < 0.01 && api.j.slip.receipts[0].no === no1 && api.j.slip.customer.name === setup.name && api.j.slip.account && Math.abs(api.j.slip.account.paid - 300) < 0.01,
  'the link answers with the payment: amount, receipt, customer, the account before and after', api.st + ' ' + JSON.stringify(api.j.slip || api.j).slice(0, 260));
const bad = await pg.evaluate(async () => { const r = await fetch('/api/my/r/zzzzzzzzzzzz'); return r.status });
ok(bad === 404, 'a made-up link finds nothing', String(bad));
const ph = await b.newPage(); await ph.setViewport({ width: 390, height: 800, isMobile: true, hasTouch: true }); ph.on('pageerror', e => errs.push('slip: ' + e.message));
await ph.goto(BASE + '/r/' + idOf(link1), { waitUntil: 'domcontentloaded' }); await wait(1800);
const page = await ph.evaluate(() => ({ t: document.body.innerText, wide: document.documentElement.scrollWidth <= innerWidth + 1, pr: !!document.getElementById('pr') }));
ok(/THANK YOU/i.test(page.t) && /300\.00/.test(page.t) && page.t.includes(no1) && /Balance left|Settled/i.test(page.t) && page.pr && page.wide, 'on a phone the link opens a thank-you slip: amount, receipt number, balance, and a print button', page.t.replace(/\s+/g, ' ').slice(0, 200));
await shot(ph, 'payslip-online.png');
await ph.goto(BASE + '/r/' + idOf(link5), { waitUntil: 'domcontentloaded' }); await wait(1500);
const p5 = await ph.evaluate(() => document.body.innerText);
ok(/200\.00/.test(p5) && /Cash/.test(p5) && /Card/.test(p5), 'a payment in two parts shows as one slip with both parts');
await ph.goto(BASE + '/r/' + idOf(link3), { waitUntil: 'domcontentloaded' }); await wait(1200);
ok(/150\.00/.test(await ph.evaluate(() => document.body.innerText)), 'the online-only slip opens too');
await ph.goto(BASE + '/r/' + idOf(linkOv), { waitUntil: 'domcontentloaded' }); await wait(1200);
const pov = await ph.evaluate(() => document.body.innerText);
ok(/OVERPAID/i.test(pov) && /500\.00/.test(pov) && /Nothing is outstanding/.test(pov), 'the online slip of an overpayment says Overpaid 500.00 and that it is kept as credit'); await shot(ph, 'payslip-online-over.png');
await ph.goto(BASE + '/r/zzzzzzzzzzzz', { waitUntil: 'domcontentloaded' }); await wait(1200);
ok(/not here|not found/i.test(await ph.evaluate(() => document.body.innerText)), 'a wrong link says so plainly');
ok(!errs.length, 'no script errors', errs.slice(0, 3).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close(); process.exit(fail ? 1 : 0);
