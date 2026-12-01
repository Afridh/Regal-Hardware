// An MRP that is under the price the item was sold at is not shown: on the bill (so on its link), in either design and
// on the 80mm, and on a quotation (1 Dec 2026, the owner: "in the invoice link if the mrp is lower than the selling
// price then also showing").
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-mrplow.mjs
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:4010';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 768 });
const errs = []; pg.on('pageerror', e => { if (!/Failed to fetch/.test(e.message)) errs.push(e.message) }); pg.on('dialog', d => d.accept());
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
// two lines on one bill: one sold over its MRP (MRP 111.11, sold at 150), one under it (MRP 999.99, sold at 800)
const out = await pg.evaluate(() => { const S = window.eval('S'), CFG = window.eval('CFG');
  const ps = S.products.filter(p => p.active !== false).slice(0, 2), keep = ps.map(p => p.mrp); ps[0].mrp = 111.11; ps[1].mrp = 999.99;
  const base = S.sales.find(s => (s.lines || []).length && !s.cancelled);
  const inv = { ...base, lines: [{ pid: ps[0].id, qty: 1, price: 150, disc: 0 }, { pid: ps[1].id, qty: 1, price: 800, disc: 0 }], sub: 950, total: 950, billDisc: 0 };
  const txt = h => { const d = document.createElement('div'); d.innerHTML = h; return d.innerText };
  const was = (CFG.bill || {}).a5Style, r = {};
  CFG.bill = CFG.bill || {};
  for (const k of ['bw', 'sepos']) { CFG.bill.a5Style = k; r['a5' + k] = txt(window.eval('billHtml')(inv, 'a5')) }
  r.r80 = txt(window.eval('billHtml')(inv, 'r80'));
  r.quote = txt(window.eval('billHtml')({ ...inv, docKind: 'QUOTATION' }, 'a5'));
  CFG.bill.a5Style = was; ps.forEach((p, i) => p.mrp = keep[i]); return r });
for (const [k, name] of [['a5bw', 'the large bill'], ['a5sepos', 'the large bill, the old-till design'], ['r80', 'the 80mm receipt'], ['quote', 'a quotation']]) {
  const t = out[k] || '';
  ok(!/111\.11/.test(t) && /999\.99/.test(t), name + ': the MRP under the price is not shown, the one over it is', /111\.11/.test(t) ? 'shows 111.11' : (/999\.99/.test(t) ? '' : 'no 999.99'));
  ok(!/\b150\.00[\s\S]{0,12}150\.00[\s\S]{0,12}150\.00/.test(t), name + ': and the price is not put in the MRP column in its place');
}
ok(!errs.length, 'no script errors', errs.slice(0, 2).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
