// Online orders, every stage in sight (1 Dec 2026, the owner: "if the order is accepted there is no way to see the next
// step — show in the action area every stage"). The open order window is drawn again with the next button after each
// step; the list follows the order to its new stage; the Action centre has the order at every stage, with the road and
// what to press next.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-ordstages.mjs [shot-dir]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 768 });
const shot = async n => { if (OUT) { await wait(1200); fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n + '.png') }) } };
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
// one new order, to collect
await pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); const S = window.eval('S');
  const p = S.products.find(x => x.active !== false && +x.retail > 0), c = S.customers.find(x => x.id !== 1);
  S.web = S.web || {}; S.web.orders = (S.web.orders || []).filter(o => o.no !== 'ONL-ST1');
  S.web.orders.push({ no: 'ONL-ST1', date: '2026-12-01', time: '10:00', cid: c.id, lines: [{ pid: p.id, qty: 1, price: +p.retail }], off: 0, del: 0, total: +p.retail, status: 'placed', pay: 'cod', deliver: true, address: '1 Lake Rd', events: [] });
  window.eval("storeOrdF='new'"); window.eval('webShow')('ONL-ST1') }); await wait(300);
const win = () => pg.evaluate(() => { const m = document.querySelector('.modal'); return m ? { next: (m.querySelector('.od-next') || {}).innerText || '', btns: [...m.querySelectorAll('.od-mact button')].map(x => x.innerText.trim()).filter(Boolean), road: !!m.querySelector('.od-prog') } : null });
const w0 = await win();
ok(w0 && /Accept/.test(w0.next) && w0.btns.includes('Accept') && w0.road, 'a new order\'s window says what to press next', JSON.stringify(w0));
await pg.evaluate(() => document.querySelector('.modal .od-mact [data-s="accepted"]').click()); await wait(400);
const w1 = await win(), f1 = await pg.evaluate(() => window.eval('storeOrdF'));
ok(w1 && /Packed/.test(w1.next) && w1.btns.some(t => /Packed/.test(t)) && !w1.btns.includes('Accept'), 'after Accept the window stays, now with the next step and its button', JSON.stringify(w1));
ok(f1 === 'pack', 'and the list has gone to Packing with the order', f1);
await shot('ord-accepted');
await pg.evaluate(() => document.querySelector('.modal .od-mact [data-s="ready"]').click()); await wait(400);
const w2 = await win();
ok(w2 && /Bill it at the till/.test(w2.next) && w2.btns.some(t => /Bill it/.test(t)), 'after Packed: next is to bill it', JSON.stringify(w2));
// the action centre has the order at every stage, each with the road and the next step
const stages = await pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); const S = window.eval('S'), o = S.web.orders.find(x => x.no === 'ONL-ST1'), out = {};
  for (const st of ['placed', 'accepted', 'ready', 'invoiced', 'despatched', 'done']) { o.status = st; o.cod = st === 'done' ? { state: 'with', amount: 500 } : undefined;
    const it = window.eval('actionItems')().find(x => x.key === 'ONL-ST1');
    out[st] = it ? { title: it.title, road: /od-prog/.test(it.list || ''), next: ((it.list || '').match(/od-next[^>]*>([^<]*)/) || [])[1] || '', acts: it.acts.join(' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() } : null }
  o.status = 'accepted'; o.cod = undefined; return out });
for (const [st, what] of [['placed', /Accept/], ['accepted', /Picked|Packed/], ['ready', /Bill it/], ['invoiced', /Send out/], ['despatched', /Delivered/], ['done', /Cash handed in/]]) {
  const x = stages[st];
  ok(x && x.road && x.next && what.test(x.acts), `Action centre, ${st === 'done' ? 'delivered with cash still out' : st}: the order is there with its road, the next step and its button`, x ? x.next + ' [' + x.acts + ']' : 'not there');
}
// on the Action centre page: a new order is under Decisions; Accept there, and the page goes to To do with it
await pg.evaluate(() => { const S = window.eval('S'); S.web.orders.find(x => x.no === 'ONL-ST1').status = 'placed'; window.eval("inTab='decide'"); S.view = 'actions'; window.eval('render')() }); await wait(400);
const a0 = await pg.evaluate(() => { const it = [...document.querySelectorAll('.act-item')].find(e => /ONL-ST1/.test(e.innerText)); if (!it) return null; const r = { road: !!it.querySelector('.act-road .od-prog'), next: (it.querySelector('.od-next') || {}).innerText || '' }; it.querySelector('[data-s="accepted"]').click(); return r }); await wait(500);
ok(a0 && a0.road && /Accept/.test(a0.next), 'the Action centre page draws the new order with its road and the next step', JSON.stringify(a0));
const a1 = await pg.evaluate(() => { const it = [...document.querySelectorAll('.act-item')].find(e => /ONL-ST1/.test(e.innerText)); return { tray: window.eval('inTab'), there: !!it, next: it ? (it.querySelector('.od-next') || {}).innerText || '' : '', btn: it ? !!it.querySelector('[data-s="ready"]') : false } });
ok(a1.tray === 'todo' && a1.there && /Packed/.test(a1.next) && a1.btn, 'Accept there: the page goes to To do with the order, the next step and its button in sight', JSON.stringify(a1));
await shot('ord-actions');
await pg.evaluate(() => { const S = window.eval('S'); S.web.orders = S.web.orders.filter(o => o.no !== 'ONL-ST1') });
ok(!errs.length, 'no script errors', errs.slice(0, 2).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
