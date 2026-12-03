// 3 Dec 2026: a damage return sent from a phone (regalhw.lk/stockup → Damaged) — the whole way round, against the
// test server: the phone sends it, the server keeps it, a till is given it once, books it, prints three labels,
// and the phone then shows it as done with its return number. This one WRITES to the test copy's books.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-dmgphone.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
if (!/localhost|127\.0\.0\.1/.test(BASE)) { console.log('This check writes to the books — it only runs against the test copy.'); process.exit(1) }
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const errs = [];
async function till() {
  const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 900 });
  pg.on('pageerror', e => { if (!/Failed to fetch/.test(e.message)) errs.push(e.message) }); pg.on('dialog', d => d.accept());
  await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url()) || /api\/(print|files\/mail)/.test(rq.url())) return rq.abort(); rq.continue() });
  await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
  await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
  if (await pg.$('#lockScreen')) {
    if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
    if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
    await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
    await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
  }
  await wait(1500);
  await pg.evaluate(() => { window._lab = []; window.eval('rollTagsSend=function(mk,n){ window._lab.push(n); return Promise.resolve(true) }'); window.eval('sms=function(){}') });
  return pg;
}
const KEY = 'dmgphonetestkey' + Date.now().toString(36);
let pg = await till();
const pre = await pg.evaluate((KEY) => { const S = window.eval('S'); S.stockers = (S.stockers || []).filter(x => !/^dmgphonetestkey/.test(x.key)).concat([{ id: 'stT', name: 'Nimal (test)', key: KEY, active: true }]);
  const pu = S.purchases.slice().reverse().find(x => x.lines.some(l => { const p = S.products.find(q => q.id === l.pid); return p && p.stock >= 2 }));
  const p = S.products.find(q => q.id === pu.lines.find(l => S.products.find(q => q.id === l.pid).stock >= 2).pid), s = S.suppliers.find(x => x.id === pu.supplierId);
  window.eval('persist')(true); return { pid: p.id, name: p.name, code: String(p.num || p.code), stock: p.stock, sid: s.id, sup: s.name, n: S.damages.length } }, KEY);
await wait(4000);

// ---- the phone
const ph = await b.newPage(); await ph.setViewport({ width: 390, height: 800, isMobile: true, hasTouch: true });
ph.on('pageerror', e => errs.push('phone: ' + e.message));
await ph.goto(BASE + '/stockup?k=' + KEY, { waitUntil: 'networkidle2' });
await ph.waitForSelector('#q', { timeout: 15000 }).catch(() => {});
ok(!!(await ph.$('#q')), 'the phone page opens with the person\'s own link', await ph.evaluate(() => document.querySelector('#hName').textContent));
await ph.type('#q', pre.code); await ph.keyboard.press('Enter'); await wait(300);
await ph.click('[data-mode="damage"]'); await wait(200);
const f0 = await ph.evaluate(() => ({ sup: +document.querySelector('#dsup').value, reasons: [...document.querySelectorAll('[data-r]')].map(x => x.textContent), dis: document.querySelector('#send').disabled }));
ok(f0.sup === pre.sid && f0.reasons.includes('Leaking') && f0.dis, '"Damaged — return": what is wrong, and the supplier it was last bought from already chosen', pre.sup);
await ph.type('#qn', '1'); await ph.evaluate(() => [...document.querySelectorAll('[data-r]')].find(x => x.textContent === 'Leaking').click()); await ph.type('#dnote', 'box wet'); await wait(150);
if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await ph.screenshot({ path: path.join(OUT, 'dmgphone-form.png') }) }
ok(!(await ph.evaluate(() => document.querySelector('#send').disabled)), 'with how many and what is wrong, Send is open', await ph.evaluate(() => document.querySelector('#diff').innerText));
await ph.click('#send'); await wait(2500);
const log1 = await ph.evaluate(() => document.querySelector('.log') ? document.querySelector('.log').innerText : '');
ok(/return/i.test(log1) && /waiting for the shop/.test(log1), 'it is sent, and shows on the phone as waiting for the shop', log1.replace(/\s+/g, ' ').slice(0, 110));

// ---- a till takes it
await pg.close(); pg = await till();
const t1 = await pg.evaluate(async () => { const S = window.eval('S'); const e0 = (S.phoneDamages || []).find(x => x.status === 'pending' && x.note === 'box wet'); if (!e0) return { none: true, n: (S.phoneDamages || []).length };
  await window.eval('dmgPhoneTake')(); const e = S.phoneDamages.find(x => x.id === e0.id), d = S.damages.find(x => x.phone === e0.id) || {};
  return { st: e.status, ref: e.ref, by: d.by, sid: d.sid, reason: d.reason, note: d.note, lab: window._lab.slice() } });
ok(!t1.none && t1.st === 'posted' && t1.sid === pre.sid && t1.reason === 'Leaking' && t1.note === 'box wet' && /Nimal/.test(t1.by || ''), 'the till is given it and books it as a damage return', JSON.stringify(t1).slice(0, 160));
ok(t1.lab && t1.lab.length === 1 && t1.lab[0] === 3, 'three labels go to the label printer');
// asked again, the server gives it to nobody
const again = await pg.evaluate(async (ref) => { const S = window.eval('S'), e = S.phoneDamages.find(x => x.ref === ref);
  const r = await fetch('/api/stockup/damage/claim', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + regalBridge.token() }, body: JSON.stringify({ id: e.id }) }); return r.json() }, t1.ref);
ok(again.ok && again.mine === false, 'a second till asking for the same one is not given it');
await wait(5000);
await ph.reload({ waitUntil: 'networkidle2' }); await wait(800);
const log2 = await ph.evaluate(() => document.querySelector('.log') ? document.querySelector('.log').innerText : '');
ok(log2.includes(t1.ref) && /done/.test(log2), 'the phone then shows it done, with the return number', log2.replace(/\s+/g, ' ').slice(0, 110));
if (OUT) await ph.screenshot({ path: path.join(OUT, 'dmgphone-done.png') });
const bad = await (await fetch(BASE + '/api/stockup/damage', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ k: 'not-a-real-key-123', pid: pre.pid, qty: 1, reason: 'Leaking' }) })).status;
ok(bad === 403, 'a link that is not the shop\'s is refused', String(bad));
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
