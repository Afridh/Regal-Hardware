// 3 Dec 2026: a damage return is easy to add; three labels print for each one; the supplier, the owner and the
// accounts desk are told; the accountant settles it (replaced by the company, or reduced in a bill); a supplier's
// returns show on the supplier's page; and a return sent from a phone is taken in by a till, labels and all.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-dmgreturn.mjs [folder for pictures]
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
await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url()) || (rq.method() !== 'GET' && /books\/regal(\?|$|\/shift$)/.test(rq.url())) || /shop\/media/.test(rq.url()) || /api\/(print|files\/mail)/.test(rq.url())) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await wait(1500);
const closeAll = () => pg.evaluate(() => document.querySelectorAll('.modal').forEach(m => m.remove()));
// the labels: note what is sent to the label printer instead of printing; and no real texts
await pg.evaluate(() => { window._lab = []; window.eval('rollTagsSend=function(mk,n){ window._lab.push({n:n,tags:[1,2,3].map(function(i){return mk(i,n)})}); return Promise.resolve(true) }');
  window._sms = []; window.eval('var _sms0=sms; sms=function(to,body,kind){ window._sms.push({to:to,body:String(body),kind:kind}); }') });

// ---- adding one on a till: from the supplier's page, scan and Enter
const pre = await pg.evaluate(() => { const S = window.eval('S'); const pu = S.purchases.slice().reverse().find(x => x.lines.some(l => { const p = S.products.find(q => q.id === l.pid); return p && p.stock >= 3 }));
  const l = pu.lines.find(l => S.products.find(q => q.id === l.pid).stock >= 3), p = S.products.find(q => q.id === l.pid), s = S.suppliers.find(x => x.id === pu.supplierId);
  if (!s.phone) s.phone = '0771234567'; window._pid = p.id; window._sid = s.id;
  window.eval('go')('suppliers'); const card = window.eval('supDmgCard')(s);
  return { pid: p.id, code: String(p.num || p.code), name: p.name, stock: p.stock, sid: s.id, sup: s.name, n: S.damages.length, card: /\+ Damage return/.test(card) } });
ok(pre.card, 'the supplier\'s page has a Damage returns part with "+ Damage return"', pre.sup);
await pg.evaluate(() => window.eval('damageModal')({ sid: window._sid })); await wait(200);
const m0 = await pg.evaluate(() => ({ sup: +document.querySelector('#dmSup').value, btn: document.querySelector('#dmOk').innerText, focus: document.activeElement.id }));
ok(m0.sup === pre.sid && /3 labels/i.test(m0.btn) && m0.focus === 'dmItem', 'the form opens on the item box, the supplier already chosen, and says 3 labels will print', m0.btn);
await pg.type('#dmItem', pre.code); await wait(150); await pg.keyboard.press('Enter'); await wait(150);
const m1 = await pg.evaluate(() => ({ item: document.querySelector('#dmItem').value, focus: document.activeElement.id }));
ok(m1.item === pre.name && m1.focus === 'dmQty', 'type or scan the code, Enter: the item is picked and the cursor is on how many', m1.item);
await shot('dmgreturn-form');
await pg.keyboard.type('2'); await pg.keyboard.press('Enter'); await wait(700);
const a1 = await pg.evaluate(() => { const S = window.eval('S'), d = S.damages[S.damages.length - 1], p = S.products.find(x => x.id === window._pid); window._no = d.no;
  return { n: S.damages.length, no: d.no, qty: d.qty, sid: d.sid, stock: p.stock, lab: window._lab.slice(), sms: window._sms.slice(), told: (d.told || []).length,
    note: S.notif.find(n => n.forDeskOrBoss && n.text.includes(d.no)), open: !!document.querySelector('.modal #dmItem') } });
ok(a1.n === pre.n + 1 && a1.qty === 2 && a1.sid === pre.sid && Math.abs(a1.stock - (pre.stock - 2)) < 1e-6 && !a1.open, 'Enter adds it: on the books, off the shelf', a1.no);
ok(a1.lab.length === 1 && a1.lab[0].n === 3 && /1 of 3/.test(a1.lab[0].tags[0].l3) && /^D\d+-1$/.test(a1.lab[0].tags[0].code), 'three labels go to the label printer, each with the return\'s barcode', JSON.stringify(a1.lab[0] && a1.lab[0].tags[0]));
ok(a1.sms.some(x => x.body.includes(a1.no)) && a1.told >= 1, 'the supplier is told by text', (a1.sms[0] || {}).to);
ok(a1.note && a1.note.view === 'damages', 'the owner and the accounts desk get a notice', a1.note && a1.note.text);
const seen = await pg.evaluate(() => { const S = window.eval('S'), was = S.user, n = S.notif.find(x => x.forDeskOrBoss), mine = window.eval('notifMine');
  const boss = mine(n); S.user = { name: 'Kasun', role: 'Salesman', perms: [] }; const staff = mine(n); S.user = was; return { boss, staff } });
ok(seen.boss && !seen.staff, 'that notice is for the owner and accounts, not for everyone');

// ---- the supplier's page and the Damage returns page for one supplier
const sp = await pg.evaluate(() => { const S = window.eval('S'), s = S.suppliers.find(x => x.id === window._sid); const card = window.eval('supDmgCard')(s);
  document.body.insertAdjacentHTML('beforeend', '<a id="_t" data-act="supDamage" data-id="' + s.id + '"></a>'); document.getElementById('_t').click();
  const main = document.querySelector('main').innerText, other = S.damages.find(d => d.sid && d.sid !== s.id);
  const r = { card: card.includes(window._no) && /Settle/.test(card), page: main.includes(window._no) && /Only the returns of/i.test(main), hidOther: !other || !main.includes(other.no) }; document.getElementById('_t').remove(); return r });
ok(sp.card, 'the supplier\'s page lists the return, with Settle');
ok(sp.page && sp.hidOther, '"See them all" opens Damage returns for that supplier only');
await shot('dmgreturn-supplier');
await pg.evaluate(() => { const x = document.querySelector('[data-act="dmgSidClear"]'); if (x) x.click() });

// ---- the Accounts desk
const dk = await pg.evaluate(() => { window.eval("acTab='dmg'"); window.eval('go')('acctdesk'); const main = document.querySelector('main').innerText, n = window.eval('acNeeds')();
  return { tile: /Damage returns/i.test(main), row: main.includes(window._no), settle: !!document.querySelector('main [data-act="dmgMove"][data-no="' + window._no + '"]'), add: !!document.querySelector('main [data-act="dmgNew"]'), needs: n.dmg.some(d => d.no === window._no) } });
ok(dk.tile && dk.row && dk.settle && dk.add && dk.needs, 'the Accounts desk has a Damage returns part: the return, Settle, and a way to add one', JSON.stringify(dk));
await shot('dmgreturn-desk');

// ---- settling: reduced in a bill, for less than it was worth
await pg.click(`main [data-act="dmgMove"][data-no="${a1.no}"]`); await wait(200);
await pg.select('#dvTo', 'credited'); await wait(100);
const s0 = await pg.evaluate(() => { const S = window.eval('S'), d = S.damages.find(x => x.no === window._no); const bill = document.querySelector('#dvBill').options[1];
  if (bill) document.querySelector('#dvBill').value = bill.value; document.querySelector('#dvRef').value = 'CN-77'; const a = document.querySelector('#dvAmt'); a.value = String(+(d.value - 100).toFixed(2)); a.dispatchEvent(new Event('input', { bubbles: true }));
  return { shown: document.querySelector('#dvCr').style.display !== 'none', bill: bill ? bill.value : '', value: d.value, gap: document.querySelector('#dvGap').innerText, bal: window.eval('partyBal')('S', d.sid) } });
ok(s0.shown && /less than it was worth/.test(s0.gap), '"reduced in a bill" asks which bill, the credit note and how much — and says when it is less than the worth', s0.gap);
await shot('dmgreturn-settle');
await pg.click('#dvOk'); await wait(500);
const s1 = await pg.evaluate(() => { const S = window.eval('S'), d = S.damages.find(x => x.no === window._no); return { st: d.status, credit: d.credit, gap: d.creditGap, bal: window.eval('partyBal')('S', d.sid), main: document.querySelector('main').innerText } });
ok(s1.st === 'credited' && s1.credit && s1.credit.ref === 'CN-77' && s1.credit.bill === s0.bill && Math.abs(s1.credit.amount - (s0.value - 100)) < 0.01, 'it is kept on the return: the bill, the credit note, the amount', JSON.stringify(s1.credit));
ok(Math.abs(s1.gap - 100) < 0.01 && Math.abs(Math.abs(s1.bal - s0.bal) - 100) < 0.01, 'the 100 they did not give goes back on what we owe them, as our loss', `${s0.bal} → ${s1.bal}`);
// and the company replaces it instead
const s2 = await pg.evaluate(() => { const S = window.eval('S'), d = S.damages.find(x => x.no === window._no), p = S.products.find(x => x.id === d.pid), st = p.stock; window.eval('damageSet')(d.no, 'held', ''); const b0 = window.eval('partyBal')('S', d.sid);
  window.eval('damageSet')(d.no, 'replaced', 'they brought new ones'); return { gap: d.creditGap, credit: !!d.credit, back: p.stock - st, st: d.status, b0 } });
ok(!s2.gap && !s2.credit && Math.abs(s0.bal - s2.b0) < 0.01, 'changing it back undoes the credit exactly', `${s2.b0}`);
ok(s2.st === 'replaced' && Math.abs(s2.back - 2) < 1e-6, '"the company replaced it" puts the pieces back on the shelf');

// ---- from a phone: a till takes it in, prints the labels, tells the supplier
const ph = await pg.evaluate(async () => { const S = window.eval('S'); window._lab = []; window._sms = []; const n0 = S.damages.length, p = S.products.find(x => x.id === window._pid);
  S.phoneDamages = (S.phoneDamages || []).concat([{ id: 'pdtest1', who: 1, by: 'Nimal', pid: p.id, name: p.name, unit: p.unit, qty: 1, reason: 'Leaking', note: 'box wet', sid: window._sid, at: '2026-12-03 10:00', status: 'pending' }]);
  const f0 = window.fetch; let asked = 0; window.fetch = (u, o) => /stockup\/damage\/claim/.test(String(u)) ? (asked++, Promise.resolve(new Response(JSON.stringify({ ok: true, mine: true }), { status: 200, headers: { 'Content-Type': 'application/json' } }))) : f0(u, o);
  await window.eval('dmgPhoneTake')(); window.fetch = f0;
  const e = S.phoneDamages.find(x => x.id === 'pdtest1'), d = S.damages[S.damages.length - 1];
  return { asked, st: e.status, ref: e.ref, n: S.damages.length - n0, by: d.by, phone: d.phone, reason: d.reason, lab: window._lab.slice(), sms: window._sms.length } });
ok(ph.asked === 1 && ph.st === 'posted' && ph.n === 1 && ph.phone === 'pdtest1' && ph.by === 'Nimal' && ph.reason === 'Leaking', 'a return sent from a phone is taken in by the till, under the sender\'s name', ph.ref);
ok(ph.lab.length === 1 && ph.lab[0].n === 3 && ph.sms >= 1, 'its three labels print through the helpers, and the supplier is told');
// another till that was not given it leaves it alone; one that cannot be booked waits to be put right
const ph2 = await pg.evaluate(async () => { const S = window.eval('S'), p = S.products.find(x => x.id === window._pid), n0 = S.damages.length;
  S.phoneDamages.push({ id: 'pdtest2', who: 1, by: 'Nimal', pid: p.id, name: p.name, unit: p.unit, qty: 1, reason: 'Leaking', sid: window._sid, at: '2026-12-03 10:05', status: 'pending' });
  const f0 = window.fetch; window.fetch = (u, o) => /stockup\/damage\/claim/.test(String(u)) ? Promise.resolve(new Response(JSON.stringify({ ok: true, mine: false }), { status: 200, headers: { 'Content-Type': 'application/json' } })) : f0(u, o);
  await window.eval('dmgPhoneTake')(); window.fetch = f0; const left = S.damages.length === n0 && S.phoneDamages.find(x => x.id === 'pdtest2').status === 'pending';
  S.phoneDamages = S.phoneDamages.filter(x => x.id !== 'pdtest2');
  const e = { id: 'pdtest3', who: 1, by: 'Nimal', pid: 99999901, name: p.name, unit: p.unit, qty: 1, reason: 'Broken in the box', sid: 0, at: '2026-12-03 10:06', status: 'pending' }; S.phoneDamages.push(e);
  const out = window.eval('dmgPhoneBook')(e); window.eval('dmgTab="open"'); window.eval('go')('damages'); const main = document.querySelector('main').innerText;
  return { left, bad: !out && e.status === 'problem', why: e.why, card: /From phones/i.test(main) && /Take it in/i.test(main), needs: window.eval('acNeeds')().dmg.some(x => x.id === 'pdtest3') } });
ok(ph2.left, 'a till that was not given it leaves it alone (so it is booked once)');
ok(ph2.bad && ph2.card && ph2.needs, 'one that cannot be booked waits under "From phones", and the accounts desk is told', ph2.why);
await shot('dmgreturn-phones');
const ph3 = await pg.evaluate(() => { const S = window.eval('S'), e = S.phoneDamages.find(x => x.id === 'pdtest3'); e.pid = window._pid; window.eval('render')();
  document.querySelector('[data-act="dmgPhoneIn"][data-id="pdtest3"]').click(); return { st: e.status, ref: e.ref } });
ok(ph3.st === 'posted' && /^DMG/.test(ph3.ref || ''), 'put right, "Take it in" books it', ph3.ref);
// nothing on the books: the return is still taken (the owner, 3 Dec 2026)
const z = await pg.evaluate(() => { const S = window.eval('S'), p = S.products.find(x => x.id === window._pid), was = p.stock; p.stock = 0; window.eval('damageModal')({ sid: window._sid });
  const it = document.querySelector('#dmItem'); it.value = String(p.num || p.code); it.oninput(); document.querySelector('#dmHits [data-pid]').click();
  const msg = document.querySelector('#dmMsg').innerText, n0 = S.damages.length; document.querySelector('#dmOk').click(); const d = S.damages[S.damages.length - 1];
  const r = { msg, added: S.damages.length === n0 + 1, short: d.short, stock: p.stock }; p.stock = was; return r });
ok(/books show only 0/i.test(z.msg) && z.added && z.short === 1 && z.stock === -1, 'with nothing on the books the return is still added, and the form says the books go below', z.msg.slice(0, 80));
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
