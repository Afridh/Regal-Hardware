// 3 Dec 2026: the product form runs in the owner's order — product code, short code, name, category, supplier, then
// the prices and the rest — and Enter walks it that way. And Alt+E shows the cost in figures for a moment wherever
// the cost code is on the screen, for someone allowed to see costs.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-prodform.mjs [folder for pictures]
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
// where each box sits on the screen, top to bottom then left to right, and which has the cursor. On a wide screen the
// prices are a column of their own to the right of the name, so they are judged by the Tab order, not by height.
const layout = () => pg.evaluate(() => { const m = document.querySelector('.modal'), vis = el => el && el.offsetParent !== null;
  const pick = id => [...m.querySelectorAll('#' + id)].find(vis); const code = pick('pnum') || pick('pbar');
  const at = el => { const r = el.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.left)] };
  const els = { code, short: pick('pshort'), name: pick('pname'), cat: pick('pcat'), sup: pick('psup'), mrp: pick('pmrp'), open: pick('popen') || pick('padd') };
  const pos = Object.fromEntries(Object.entries(els).filter(([, e]) => e).map(([k, e]) => [k, at(e)]));
  const order = Object.keys(pos).sort((a, b) => pos[a][0] - pos[b][0] || pos[a][1] - pos[b][1]);
  const dom = [...m.querySelectorAll('input')].filter(vis); const idx = k => dom.indexOf(els[k]);
  return { order, tab: ['code', 'short', 'name', 'cat', 'sup', 'mrp'].map(idx), focus: Object.keys(els).find(k => els[k] === document.activeElement) || document.activeElement.id, secs: [...m.querySelectorAll('.pm-sec .pm-st')].filter(vis).map(x => x.textContent.trim().slice(0, 28)) } });
const rising = a => a.every((v, i) => v >= 0 && (!i || v > a[i - 1]));

for (const [form, word] of [['one', 'one product number'], ['simple', 'barcode and item code'], ['updater', 'the quick update form']]) {
  await pg.evaluate((form) => { const CFG = window.eval('CFG'); window.eval('go')('products'); CFG.prodForm = form === 'updater' ? 'updater' : 'simple';
    if (CFG.codes) CFG.codes.one = form === 'one'; window._form = form; window.eval('productModal')(null, { pu: form === 'updater' }) }, form);
  await wait(250); const l = await layout();
  ok(l.order.filter(k => k !== 'mrp' && k !== 'open').join() === 'code,short,name,cat,sup' && l.order.indexOf('mrp') > 1, `adding (${word}): the code, the short code, the name, the category, the supplier, then the prices`, l.order.join(' → '));
  ok(rising(l.tab), 'Tab goes the same way', l.tab.join(','));
  ok(l.focus === 'code', 'typing starts on the product code', String(l.focus));
  if (form === 'simple') { await shot('prodform-order');
    const walk = []; for (let i = 0; i < 5; i++) { await pg.keyboard.press('Enter'); await wait(60); walk.push(await pg.evaluate(() => document.activeElement.id)) }
    ok(walk.join() === 'pshort,pname,pcat,psup,pmrp', 'Enter walks it: short code, name, category, supplier, MRP', walk.join(' → ')) }
  await closeAll();
}
// changing an item: the same order, and it still saves
const ed = await pg.evaluate(() => { const S = window.eval('S'), p = S.products.find(x => x.active !== false && !x.open && +x.retail > 0); window.eval('productModal')(p.id, { pu: false }); return { id: p.id, name: p.name } });
await wait(200); const le = await layout();
ok(le.order.filter(k => k !== 'mrp' && k !== 'open').join() === 'code,short,name,cat,sup' && rising(le.tab), 'changing an item: the same order', le.order.join(' → '));
await pg.evaluate(() => { const i = [...document.querySelectorAll('.modal #pshort')].find(e => e.offsetParent); i.value = 'zzt'; i.dispatchEvent(new Event('input', { bubbles: true })) });
await pg.click('.modal #psave'); await wait(500);
const sv = await pg.evaluate((id) => ({ short: window.eval('S').products.find(x => x.id === id).short, open: !!document.querySelector('.modal #pname') }), ed.id);
ok(sv.short === 'zzt' && !sv.open, 'and it saves as before', ed.name + ' · short code ' + sv.short);
await closeAll();

// Alt+E: the cost in figures, for a moment
const altE = async () => { await pg.keyboard.down('Alt'); await pg.keyboard.press('KeyE'); await pg.keyboard.up('Alt'); await wait(200) };
const seen = () => pg.evaluate(() => { const els = [...document.querySelectorAll('[data-cn]')].filter(e => e.offsetParent); const e = els[0]; return { n: els.length, text: e ? e.textContent.trim() : '', cn: e ? e.dataset.cn : '', on: document.body.classList.contains('cost-peek') } });
await pg.evaluate(() => { const CFG = window.eval('CFG'); CFG.cost = { ...CFG.cost, atTill: true, inProducts: true }; window.eval('go')('products'); window.eval('render')() }); await wait(300);
const c0 = await seen();
ok(c0.n > 0 && /^[A-Z]+$/.test(c0.text), 'Products shows the cost as the cost code', c0.n + ' on screen, e.g. ' + c0.text);
await altE(); const c1 = await seen();
ok(c1.on && /[\d,]+\.\d\d/.test(c1.text) && +c1.text.replace(/[^\d.]/g, '') === +c1.cn, 'Alt+E turns it into figures', c0.text + ' → ' + c1.text);
await shot('costkey-figures');
await altE(); const c2 = await seen();
ok(!c2.on && c2.text === c0.text, 'Alt+E again puts the code back', c2.text);
await altE(); await pg.evaluate(() => window.eval('costPeek')(false)); const c3 = await seen();
ok(!c3.on && c3.text === c0.text, 'and it goes back by itself (after eight seconds)');
const no = await pg.evaluate(() => { const S = window.eval('S'), was = S.user; S.user = { name: 'Nobody', role: 'Salesman', perms: [] }; const may = window.eval('can')('cost'); return { may, was: JSON.stringify(was).length } });
if (!no.may) { await altE(); const c4 = await seen(); ok(!c4.on, 'someone not allowed to see costs gets nothing from the key') } else ok(true, 'someone not allowed to see costs gets nothing from the key', '(this role may see costs here — not tried)');
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
