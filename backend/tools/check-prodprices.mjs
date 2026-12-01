// Products and their prices (1 Dec 2026, the owner: "product updating should be changed into an easy way — sometimes
// the prices are not saving — ask the online price and if online or not — a price for customer category A, B, C, and
// the category picked on the bill").
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-prodprices.mjs [shot-dir]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1440, height: 900 });
const shot = async n => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n + '.png') }) } };
const errs = []; pg.on('pageerror', e => { if (!/Failed to fetch/.test(e.message)) errs.push(e.message) });
let dialogs = []; pg.on('dialog', d => { dialogs.push(d.message()); d.accept() });
// nothing here is saved to the test books
await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url()) || (rq.method() === 'PUT' && /books/.test(rq.url()))) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await wait(1500);
const E = (fn, ...a) => pg.evaluate(fn, ...a);
// a product whose wholesale is its selling price, as most are
const pid = await E(() => { document.querySelectorAll('.modal').forEach(m => m.remove());
  const S = window.eval('S'); const p = S.products.find(x => x.active !== false && +x.retail > 0 && +x.cost > 0 && !(x.tiers || []).length);
  p.wholesale = p.retail; p.mrp = p.retail; delete p.priceA; delete p.priceB; delete p.priceC; p.webPrice = 0; delete p.web; p.hidden = false;
  p.tiers = [{ min: 1, price: p.retail, label: '' }, { min: 50, price: +(p.retail * 0.9).toFixed(2), label: '' }];
  S.web.settings.listMode = 'all'; return p.id });
const P0 = await E(id => { const p = window.eval('P')(id); return { retail: p.retail, cost: p.cost } }, pid);

// ---- the product window
await E(id => window.eval('productModal')(id, { pu: false }), pid); await wait(400);
const form = await E(() => { const g = id => document.getElementById(id); const sec = document.querySelector('.pm-s-price');
  return { a: !!sec.querySelector('#ppA'), b: !!sec.querySelector('#ppB'), c: !!sec.querySelector('#ppC'), web: !!sec.querySelector('#pweb'), on: !!sec.querySelector('#ponline') && g('ponline').checked, whole: g('pwhole').value, ph: g('pwhole').placeholder } });
ok(form.a && form.b && form.c, 'the product window has a price for customer category A, B and C');
ok(form.web && form.on, 'and asks the online price and whether it is on the online shop, beside the prices', JSON.stringify(form));
ok(form.whole === '' && +form.ph === +P0.retail, 'a wholesale that is the selling price shows empty', JSON.stringify([form.whole, form.ph]));
await shot('prod-window');
const NEW = +(P0.retail + 25).toFixed(2);
const setV = (id, v) => E((id, v) => { const i = document.getElementById(id); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })) }, id, String(v));
await setV('pretail', NEW); await setV('ppA', NEW - 5); await setV('ppB', NEW - 10); await setV('pweb', NEW + 7);
await E(() => { document.getElementById('ponline').checked = false; document.getElementById('psave').click() }); await wait(500);
const s1 = await E(id => { const p = window.eval('P')(id); return { retail: p.retail, wholesale: p.wholesale, mrp: p.mrp, a: p.priceA, b: p.priceB, c: p.priceC || 0, web: p.webPrice, on: p.web, t1: p.tiers[0].price, open: !!document.querySelector('.modal') } }, pid);
ok(s1.retail === NEW && !s1.open, 'a new selling price is saved', JSON.stringify(s1));
ok(s1.wholesale === NEW && s1.mrp >= NEW && s1.t1 === NEW, 'the wholesale, the MRP and a "from 1" break that were the old selling price move with it (the till charged the old price)', JSON.stringify([s1.wholesale, s1.mrp, s1.t1]));
ok(s1.a === NEW - 5 && s1.b === NEW - 10 && s1.c === 0, 'category A and B prices are saved, C left empty', JSON.stringify([s1.a, s1.b, s1.c]));
ok(s1.web === NEW + 7 && s1.on === false, 'the online price is saved and the item is off the online shop', JSON.stringify([s1.web, s1.on]));
// below cost: asked, and saved on yes (it used to refuse without saving)
dialogs = [];
await E(id => window.eval('productModal')(id, { pu: false }), pid); await wait(300);
await setV('pretail', +(P0.cost - 1).toFixed(2)); await E(() => document.getElementById('psave').click()); await wait(500);
const s2 = await E(id => window.eval('P')(id).retail, pid);
ok(dialogs.some(d => /below the cost/.test(d)) && s2 === +(P0.cost - 1).toFixed(2), 'a selling price below cost asks, and is saved on yes', JSON.stringify([dialogs, s2]));
await E((id, v) => { const p = window.eval('P')(id); p.retail = v; p.wholesale = v; p.mrp = v; p.tiers = [] }, pid, NEW);

// 35 then / (or the \ key) in any price box takes 35% off the MRP (1 Dec 2026)
await E(id => window.eval('productModal')(id, { pu: false }), pid); await wait(300);
await setV('pmrp', 1000);
await pg.click('#ppA'); await pg.keyboard.type('35'); await pg.keyboard.press('/'); await wait(150);
await pg.click('#pweb'); await pg.keyboard.type('10'); await pg.keyboard.press('\\'); await wait(150);
const pct = await E(() => [document.getElementById('ppA').value, document.getElementById('pweb').value]);
ok(+pct[0] === 650 && +pct[1] === 900, '35/ in the category A box is the MRP less 35%; the backslash key does the same', JSON.stringify(pct));
await E(() => document.querySelectorAll('.modal').forEach(m => m.remove()));
// ---- the bill: the category picked there, and from the customer
const till = await E((id) => { document.querySelectorAll('.modal').forEach(m => m.remove()); const S = window.eval('S');
  S.pos.lines = []; S.pos.customer = null; S.pos.level = null; S.view = 'pos'; window.eval('render')();
  const chips = [...document.querySelectorAll('.till-level i[data-k]')].map(i => i.dataset.k);
  const price = () => window.eval('priceFor')(window.eval('P')(id), 1), out = { chips, retail: price() };
  const a = document.querySelector('.till-level i[data-k="A"]'); if (a) a.click(); out.A = price(); out.onA = (document.querySelector('.till-level i.on') || {}).dataset?.k;
  window.eval('posSetLevel')('C', { quiet: true }); out.C = price();                         // no C price on it: the selling price
  S.pos.level = null; const c = S.customers.find(x => x.id !== 1); const was = c.level; c.level = 'B'; S.pos.customer = c.id; out.B = price(); out.lvl = window.eval('posLevel')();
  c.level = was; S.pos.customer = null; return out }, pid);
ok(['retail', 'wholesale', 'A', 'B', 'C'].every(k => till.chips.includes(k)), 'the bill can be put on retail, wholesale or category A, B, C', JSON.stringify(till.chips));
ok(till.retail === NEW && till.A === NEW - 5 && till.onA === 'A', 'picking A on the bill charges the category A price', JSON.stringify(till));
ok(till.C === NEW, 'a category with no price of its own on the item charges the selling price');
ok(till.B === NEW - 10 && till.lvl === 'B', 'a customer on category B is billed at the B price by themselves');
await shot('till-levels');
// the customer window
await E(() => { const S = window.eval('S'); window.eval('custModal')(S.customers.find(x => x.id !== 1).id) }).catch(() => {}); await wait(300);
const cm = await E(() => [...(document.querySelectorAll('#cmLevel option') || [])].map(o => o.value));
ok(['A', 'B', 'C'].every(k => cm.includes(k)), 'a customer can be put on category A, B or C', JSON.stringify(cm));
await E(() => document.querySelectorAll('.modal').forEach(m => m.remove()));

// ---- Quick prices
await E(() => { const S = window.eval('S'); S.view = 'products'; window.eval('render')() }); await wait(300);
ok(await E(() => !!document.querySelector('[data-act="quickPrices"]')), 'Products has a Quick prices button');
await E(() => document.querySelector('[data-act="quickPrices"]').click()); await wait(400);
const ids = await E(() => [...document.querySelectorAll('#qpBody tr[data-id]')].slice(0, 2).map(r => +r.dataset.id));
const before = await E(ids => ids.map(i => { const p = window.eval('P')(i); p.wholesale = p.retail; return p.retail }), ids);
await E(() => document.getElementById('qpQ').dispatchEvent(new Event('input', { bubbles: true }))); await wait(200);
await pg.click(`#qpBody tr[data-id="${ids[0]}"] [data-qp="retail"]`);
await pg.keyboard.type(String(before[0] + 11)); await pg.keyboard.press('Enter'); await wait(300);
const q1 = await E(ids => { const p = window.eval('P')(ids[0]), a = document.activeElement; return { retail: p.retail, wholesale: p.wholesale, mrp: p.mrp, nextRow: +a.closest('tr').dataset.id, col: a.dataset.qp, say: document.getElementById('qpSay').textContent, whole: document.querySelector(`#qpBody tr[data-id="${ids[0]}"] [data-qp="wholesale"]`).value } }, ids);
ok(q1.retail === before[0] + 11 && /Saved/.test(q1.say), 'a price typed in the sheet and Enter: saved there and then', JSON.stringify(q1));
ok(q1.nextRow === ids[1] && q1.col === 'retail', 'and the cursor is on the next item');
ok(q1.wholesale === before[0] + 11 && q1.whole === '' && q1.mrp >= q1.retail, 'the wholesale that was the selling price follows it');
await pg.click(`#qpBody tr[data-id="${ids[0]}"] [data-qp="priceC"]`); await pg.keyboard.type('77.5'); await pg.keyboard.press('Tab'); await wait(200);
await E(i => document.querySelector(`#qpBody tr[data-id="${i}"] [data-qpw]`).click(), ids[0]); await wait(200);
const q2 = await E(i => { const p = window.eval('P')(i); return { c: p.priceC, web: p.web } }, ids[0]);
ok(q2.c === 77.5 && typeof q2.web === 'boolean', 'a category price and the online tick are saved from the sheet too', JSON.stringify(q2));
{ const mrp = await E(i => window.eval('P')(i).mrp, ids[0]);
  await pg.click(`#qpBody tr[data-id="${ids[0]}"] [data-qp="priceB"]`); await pg.keyboard.type('20'); await pg.keyboard.press('/'); await wait(150); await pg.keyboard.press('Enter'); await wait(300);
  const got = await E(i => window.eval('P')(i).priceB, ids[0]);
  ok(Math.abs(got - mrp * 0.8) < 0.006, 'Quick prices: 20/ then Enter saves the MRP less 20%', JSON.stringify([mrp, got])) }
await shot('quick-prices');
// someone whose price changes need approval: asked for, the price left alone, and told so
const ap = await E(i => { const S = window.eval('S'), p = window.eval('P')(i), was = S.user.role, r0 = p.retail, n0 = (S.approvals || []).length;
  S.user.role = 'Cashier'; const need = window.eval('needsApproval')('prodPrice');
  const r1 = window.eval('prodPriceSet')(p, { retail: r0 + 3 }), r2 = window.eval('prodPriceSet')(p, { priceA: 9 });
  const out = { need, r1, r2, kept: p.retail === r0, asks: (S.approvals || []).length - n0, title: ((S.approvals || [])[0] || {}).title || '' };
  S.user.role = was; if (out.asks > 0) S.approvals.splice(0, out.asks); return out }, ids[1]);
if (ap.need) ok(ap.r1 === 'asked' && ap.kept && ap.asks === 1 && /category A/.test(ap.title), 'a price change that needs approval is asked for once per item, the price left as it was', JSON.stringify(ap));
else ok(true, '(this shop asks no approval for prices)');
ok(!errs.length, 'no script errors', errs.slice(0, 3).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
