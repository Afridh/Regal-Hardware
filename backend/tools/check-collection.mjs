// 3 Dec 2026: unpaid bills sent for collection — tick the bills, say who takes them, the sheet prints; the sheets
// are listed on the Accounts desk; the money is taken from the sheet; the customer's page shows it all.
// Nothing is saved to the server by this check.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-collection.mjs [folder for pictures]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const shot = async (pg, n) => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n) }) } };
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 900 });
const errs = []; pg.on('pageerror', e => { if (!/Failed to fetch/.test(e.message)) errs.push(e.message) }); pg.on('dialog', d => d.accept());
await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url()) || (rq.method() !== 'GET' && /books\/regal(\?|$|\/shift$)/.test(rq.url())) || /shop\/media/.test(rq.url()) || /api\/print/.test(rq.url())) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await wait(1500);
// a customer with two unpaid bills (one is made if the test copy has none)
const pre = await pg.evaluate(() => { const S = window.eval('S'); S.collections = [];
  window._sheets = []; window.open = () => ({ document: { write: h => window._sheets.push(h), close() {} } });
  const open = s => s.customerId !== 1 && !s.cancelled && +s.balance > 0.005 && !s.docKind;
  const by = {}; S.sales.filter(open).forEach(s => (by[s.customerId] = by[s.customerId] || []).push(s));
  let cid = +Object.keys(by).find(k => by[k].length >= 2 && S.customers.find(c => c.id === +k && c.active !== false)) || 0, made = false;
  if (!cid) { const one = S.sales.find(open); cid = one.customerId; const cp = JSON.parse(JSON.stringify(one)); cp.no = one.no + '-T2'; S.sales.push(cp); made = true }
  const bills = S.sales.filter(s => s.customerId === cid && open(s)).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 2);
  window._cid = cid; window._b = bills.map(s => s.no); window.eval('custSel=' + cid); window.eval('go')('customers');
  return { cid, name: window.eval('C')(cid).name, nos: window._b, bal: bills.map(s => +s.balance), owes: window.eval('partyBal')('C', cid), made } });
await wait(500);
ok(!!(await pg.$('.pt-ribbon [data-act="collSend"]:not([disabled])')), 'the customer\'s page has "Send for collection"', pre.name);
await pg.click('.pt-ribbon [data-act="collSend"]'); await wait(300);
const f0 = await pg.evaluate(() => ({ to: !!document.querySelector('.modal #clTo'), rows: [...document.querySelectorAll('.modal [data-clb]')].map(x => x.dataset.clb), custs: document.querySelectorAll('.modal [data-clc]').length, dis: document.querySelector('.modal #clOk').disabled }));
ok(f0.to && f0.custs === 1 && pre.nos.every(n => f0.rows.includes(n)) && f0.dis, 'the window lists that customer\'s unpaid bills, nothing ticked yet', f0.rows.length + ' bills');
for (const n of pre.nos) { await pg.evaluate(n => document.querySelector(`.modal [data-clb="${n}"]`).click(), n); await wait(120) }
await pg.click('.modal #clOk'); await wait(200);
ok(await pg.evaluate(() => window.eval('S').collections.length === 0 && !!document.querySelector('.modal #clTo')), 'it will not go without saying who takes the bills');
await pg.type('.modal #clTo', 'Kamal'); await pg.type('.modal #clNote', 'Polonnaruwa side'); await shot(pg, 'coll-new.png');
await pg.click('.modal #clOk'); await wait(500);
const s1 = await pg.evaluate(() => { const S = window.eval('S'), k = S.collections[0] || {}; return { n: S.collections.length, no: k.no, to: k.to, lines: (k.lines || []).map(l => [l.no, l.amt]), sheet: (window._sheets[0] || '').replace(/<[^>]+>/g, ' '),
  a5: /@page\{size:A5 landscape/.test(window._sheets[0] || ''), raw: window._sheets[0] || '', win: !!document.querySelector('.modal.coll-win'), owes: window.eval('partyBal')('C', window._cid), of: (window.eval('collOf')(window._b[0]) || {}).no } });
ok(s1.n === 1 && s1.no === 'COL-0001' && s1.to === 'Kamal' && s1.lines.length === 2 && s1.lines.every((l, i) => l[0] === pre.nos[i] && Math.abs(l[1] - pre.bal[i]) < 0.005), 'the sheet is made: COL-0001 with the two bills and what each owes', JSON.stringify(s1.lines));
ok(pre.nos.every(n => s1.sheet.includes(n)) && s1.sheet.includes(pre.name) && /Kamal/.test(s1.sheet) && /bills sent for collection/i.test(s1.sheet) && /Taken by/.test(s1.sheet), 'the summary sheet prints: the customer, the bills, the total, places to sign');
ok(Math.abs(s1.owes - pre.owes) < 0.005 && s1.of === 'COL-0001', 'the customer still owes the same — the bills are only marked as out');
ok(s1.a5, 'the sheet is set to A5 paper, landscape');
if (OUT) { const p2 = await b.newPage(); await p2.setContent(s1.raw); await p2.pdf({ path: path.join(OUT, 'coll-sheet.pdf'), preferCSSPageSize: true }); await p2.setViewport({ width: 900, height: 640 }); await p2.screenshot({ path: path.join(OUT, 'coll-paper.png') }); await p2.close() }
ok(s1.win, 'the sheet opens on the screen'); await shot(pg, 'coll-sheet.png');
// take the payment from the sheet
await pg.click('.modal.coll-win [data-act="collPay"]'); await wait(400);
const p1 = await pg.evaluate(() => ({ pay: !!document.querySelector('.modal .pay-win'), ticked: [...document.querySelectorAll('.modal [data-pick]')].filter(x => x.checked).map(x => x.dataset.pick) }));
ok(p1.pay && p1.ticked.length === 2 && pre.nos.every(n => p1.ticked.includes(n)), '"Take payment" opens the payment window with those bills already ticked', p1.ticked.join(', '));
const s2 = await pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); const S = window.eval('S'), k = S.collections[0];
  window.eval('receiveCustomer')({ customerId: window._cid, amount: k.lines[0].amt, method: 'CASH', against: [k.lines[0].no], quiet: true });
  const x = window.eval('collSum')(k); return { got: x.got, out: x.out, nOut: x.nOut, open: x.open, st: x.ls.map(y => y.state) } });
ok(Math.abs(s2.got - pre.bal[0]) < 0.005 && Math.abs(s2.out - pre.bal[1]) < 0.005 && s2.nOut === 1 && s2.st[0] === 'paid' && s2.st[1] === 'out', 'the first bill paid: the sheet shows it received, the other still out', JSON.stringify(s2));
// the Accounts desk
await pg.evaluate(() => { window.eval('acTab="coll"'); window.eval('go')('acctdesk') }); await wait(400);
const d1 = await pg.evaluate(() => ({ tile: (document.querySelector('.ac-tile.on') || {}).innerText || '', row: (document.querySelector('.ac-tbl') || {}).innerText || '', btn: !!document.querySelector('[data-act="collNew"]') }));
ok(/Sent for collection/.test(d1.tile) && /1 bill out/.test(d1.tile) && /COL-0001/.test(d1.row) && /Kamal/.test(d1.row) && d1.btn, 'the Accounts desk lists the sheets: who has them, sent, received, still out', d1.tile.replace(/\s+/g, ' '));
await shot(pg, 'coll-desk.png');
// the customer's page
await pg.evaluate(() => { window.eval('custSel=' + window._cid); window.eval('custTab="colls"'); window.eval('go')('customers') }); await wait(400);
const c1 = await pg.evaluate(() => ({ card: [...document.querySelectorAll('.cu-panel .card.note')].map(x => x.innerText).find(t => /out for collection/.test(t)) || '', tab: (document.querySelector('.cu-tab-body') || {}).innerText || '',
  sub: [...document.querySelectorAll('.pt-bl')].map(x => x.innerText).find(t => /out for collection/.test(t)) || '' }));
ok(/1 bill out for collection/.test(c1.card) && /Kamal/.test(c1.card) && /COL-0001/.test(c1.sub), 'the customer\'s page says which bill is out, and with whom', c1.card.replace(/\s+/g, ' ').slice(0, 90));
ok(/COL-0001/.test(c1.tab) && /Kamal/.test(c1.tab) && /received/i.test(c1.tab) && /still out/i.test(c1.tab), 'their Collections tab keeps the summary: sent, received, still out');
await shot(pg, 'coll-cust.png');
// a bill that comes back unpaid can go out again
const s3 = await pg.evaluate(() => { const S = window.eval('S'), k = S.collections[0]; window.eval('collBack')(k.no, k.lines[1].no, 'nobody at the office');
  const x = window.eval('collSum')(k), free = !window.eval('collOf')(k.lines[1].no); const k2 = window.eval('collMake')([k.lines[1].no], 'Sunil', '');
  let twice = false; try { window.eval('collMake')([k.lines[1].no], 'Someone', '') } catch (e) { twice = true }
  return { open: x.open, st: x.ls[1].state, free, no2: k2.no, n2: k2.lines.length, twice, owes: window.eval('partyBal')('C', window._cid) } });
ok(!s3.open && s3.st === 'back' && s3.free, 'a bill brought back unpaid closes its sheet and is free again');
ok(s3.no2 === 'COL-0002' && s3.n2 === 1 && s3.twice, 'it goes out on a new sheet — and a bill cannot be on two sheets at once', s3.no2);
ok(Math.abs(s3.owes - (pre.owes - pre.bal[0])) < 0.005, 'the books moved only by the payment taken', String(s3.owes));
// categories over the list of bills, to find them easily
const g1 = await pg.evaluate(() => { const S = window.eval('S'); S.collections = [];
  const open = s => s.customerId !== 1 && !s.cancelled && +s.balance > 0.005 && !s.docKind;
  const ids = [...new Set(S.sales.filter(open).map(s => s.customerId))]; ids.forEach((id, i) => { window.eval('C')(id).cat = i === 0 ? 'Government' : i === 1 ? 'Town' : '' });
  window._gov = ids[0]; window.eval('collNewModal')({});
  return { ids: ids.length, chips: [...document.querySelectorAll('.modal [data-clcat]')].map(x => x.innerText.replace(/\s+/g, ' ').trim()), custs: document.querySelectorAll('.modal [data-clc]').length } });
if (g1.ids >= 2) {
  ok(g1.chips.some(t => /^All/.test(t)) && g1.chips.some(t => /^Government 1/.test(t)) && g1.chips.some(t => /^Town 1/.test(t)), 'the window has the customers\' categories, each with how many owe', g1.chips.join(' | '));
  await pg.evaluate(() => [...document.querySelectorAll('.modal [data-clcat]')].find(x => x.dataset.clcat === 'Government').click()); await wait(200);
  const g2 = await pg.evaluate(() => ({ custs: [...document.querySelectorAll('.modal [data-clc]')].map(x => +x.dataset.clc), all: !!document.querySelector('.modal #clCatAll') }));
  ok(g2.custs.length === 1 && g2.all, 'a category pressed: only its customers\' bills are listed', g2.custs.length + ' of ' + g1.custs);
  await shot(pg, 'coll-cats.png');
  await pg.click('.modal #clCatAll'); await wait(200);
  const g3 = await pg.evaluate(() => { const S = window.eval('S'); const want = S.sales.filter(s => s.customerId === window._gov && !s.cancelled && +s.balance > 0.005 && !s.docKind).length;
    return { want, ticked: [...document.querySelectorAll('.modal [data-clb]')].filter(x => x.checked).length, n: +document.querySelector('.modal #clN').innerText } });
  ok(g3.ticked === g3.want && g3.n === g3.want, '"tick all of these" ticks every bill of that category', String(g3.n));
} else console.log('SKIP the category checks — the test copy has only one customer who owes');
await pg.evaluate(() => document.querySelectorAll('.modal').forEach(m => m.remove()));
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
