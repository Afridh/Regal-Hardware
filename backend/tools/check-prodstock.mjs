// 3 Dec 2026: stock is added from the product's own form — "＋ Add stock" beside "In stock now" when an item is
// changed (both forms), "Stock to start with" when one is added. It goes in when the form is saved, by the same road
// as Add stock: booked as a stock take line, or waiting for an admin where that is the rule.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-prodstock.mjs [folder for pictures]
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
await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url()) || (rq.method() !== 'GET' && /books\/regal(\?|$|\/shift$)/.test(rq.url())) || /shop\/media/.test(rq.url())) return rq.abort(); rq.continue() });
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

// changing an item, the full form: the box is there, and saving adds the stock
const p0 = await pg.evaluate(() => { const S = window.eval('S'); window.eval('go')('products'); const p = S.products.find(x => x.active !== false && !x.open && !x.serialised && +x.stock > 0 && +x.retail > 0);
  window.eval('productModal')(p.id, { pu: false }); return { id: p.id, name: p.name, stock: p.stock, takes: S.stocktakes.length, has: !!document.querySelector('.modal #padd'), now: /In stock now/.test(document.querySelector('.modal').innerText) } });
ok(p0.has && p0.now, 'changing an item: "In stock now" and an "Add stock" box are on the form');
await pg.type('.modal #padd', '12'); await wait(150);
const say = await pg.evaluate(() => document.querySelector('#paddSay').innerText);
ok(/→/.test(say) && /when you save/.test(say), 'typing a number says what the stock becomes', say.replace(/\s+/g, ' '));
await shot('prodstock-form');
await pg.click('.modal #psave'); await wait(600);
const a1 = await pg.evaluate((id) => { const S = window.eval('S'), p = S.products.find(x => x.id === id), t = S.stocktakes[S.stocktakes.length - 1] || {};
  return { stock: p.stock, takes: S.stocktakes.length, note: t.note, form: !!document.querySelector('.modal #padd'), move: (S.movements[S.movements.length - 1] || {}).type } }, p0.id);
ok(Math.abs(a1.stock - (p0.stock + 12)) < 1e-6 && !a1.form, 'saving adds it: ' + p0.stock + ' → ' + a1.stock, p0.name);
ok(a1.takes === p0.takes + 1 && /stock added on the product form/.test(a1.note || '') && a1.move === 'ADJUST_UP', 'it is booked as a stock take line, like Add stock', a1.note);
await closeAll();

// nothing typed: only the item is saved
const b0 = await pg.evaluate((id) => { window.eval('productModal')(id, { pu: false }); return window.eval('S').stocktakes.length }, p0.id);
await pg.click('.modal #psave'); await wait(400);
const b1 = await pg.evaluate((id) => { const S = window.eval('S'); return { stock: S.products.find(x => x.id === id).stock, takes: S.stocktakes.length } }, p0.id);
ok(b1.stock === a1.stock && b1.takes === b0, 'nothing typed: the stock is left alone');
await closeAll();

// the updater form has the same box
const pu = await pg.evaluate((id) => { window.eval('productModal')(id, { pu: true }); return { has: !!document.querySelector('.modal #padd'), f4: !!document.querySelector('.modal #puStock') } }, p0.id);
ok(pu.has && pu.f4, 'the quick update form has the box too (and Add stock · F4 for correcting a count)');
await pg.type('.modal #padd', '3'); await pg.click('.modal #psave'); await wait(600);
const c1 = await pg.evaluate((id) => window.eval('S').products.find(x => x.id === id).stock, p0.id);
ok(Math.abs(c1 - (a1.stock + 3)) < 1e-6, 'and saving there adds it', a1.stock + ' → ' + c1);
await closeAll();

// someone who is not an admin: it waits for approval
const d1 = await pg.evaluate((id) => { const S = window.eval('S'); window._boss = S.user; S.user = { name: 'Asaath', role: 'Manager' }; window.eval('CFG').approvals = { ...(window.eval('CFG').approvals || {}), stockAdj: true, prodPrice: false };
  const ask = window.eval('stockAsk')(); window.eval('productModal')(id, { pu: false }); const el = document.querySelector('.modal #padd'); el.value = '7'; el.dispatchEvent(new Event('input', { bubbles: true }));
  const say = document.querySelector('#paddSay').innerText, before = S.products.find(x => x.id === id).stock; document.querySelector('.modal #psave').click();
  const a = (S.approvals || []).find(x => x.kind === 'stockAdj' && x.status === 'pending' && x.data && x.data.adds && x.data.adds[id] === 7);
  const r = { ask, say, same: S.products.find(x => x.id === id).stock === before, title: a && a.title }; S.user = window._boss; if (a) window.eval('decideApproval')(a.id, true, ''); r.after = S.products.find(x => x.id === id).stock - before; return r }, p0.id);
ok(d1.ask && /approves it first/.test(d1.say) && d1.same && /Add 7/.test(d1.title || ''), 'not an admin: the stock waits for approval, and the form says so', d1.title);
ok(Math.abs(d1.after - 7) < 1e-6, 'once approved it goes up');
await closeAll();

// a new item: the stock to start with
const n1 = await pg.evaluate(() => { window.eval('productModal')(null, { pu: false }); const m = document.querySelector('.modal'); return { has: !!m.querySelector('#popen'), label: /Stock to start with/.test(m.innerText) } });
ok(n1.has && n1.label, 'adding an item: "Stock to start with" is on the form');
await closeAll();
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
