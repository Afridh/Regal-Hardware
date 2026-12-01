// Sizes and colours for online sales (1 Dec 2026, the owner: "some products have sizes and colours — this should be for
// online sales"). The till's product form takes them; the online shop makes the customer pick; a size with its own price
// is charged at it; the choice is on the order at the till and goes onto the bill.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-prodopts.mjs [shot-dir]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const shot = async (pg, n) => { if (OUT) { await wait(900); fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n + '.png') }) } };
const login = async pg => { await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
  await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
  if (await pg.$('#lockScreen')) {
    if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
    if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
    await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
    await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
  } await wait(1500) };

// ---- 1. the till's product form takes them (nothing saved to the server from this page)
{ const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 768 }); pg.on('dialog', d => d.accept());
  const errs = []; pg.on('pageerror', e => { if (!/Failed to fetch/.test(e.message)) errs.push(e.message) });
  await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url()) || (rq.method() === 'PUT' && /books/.test(rq.url()))) return rq.abort(); rq.continue() });
  await login(pg);
  const pid = await pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); const S = window.eval('S'); const p = S.products.find(x => x.active !== false && +x.retail > 0); window.eval('productModal')(p.id, { pu: false }); return p.id }); await wait(400);
  const has = await pg.evaluate(() => !!document.getElementById('psizes') && !!document.getElementById('pcolours'));
  ok(has, 'the product form has Sizes and Colours, with the online shop');
  await pg.evaluate(() => { document.getElementById('psizes').value = '1/2", 3/4"=220, 1"=310, 1/2"'; document.getElementById('pcolours').value = 'White, Grey , white'; });
  await shot(pg, 'opts-form');
  await pg.evaluate(() => document.getElementById('psave').click()); await wait(500);
  const sv = await pg.evaluate(id => { const p = window.eval('P')(id); return { sizes: p.sizes, colours: p.colours } }, pid);
  ok(JSON.stringify(sv.sizes) === JSON.stringify([{ n: '1/2"' }, { n: '3/4"', price: 220 }, { n: '1"', price: 310 }]) && JSON.stringify(sv.colours) === JSON.stringify(['White', 'Grey']), 'they are saved: a size with =price keeps its price, the same one typed twice is kept once', JSON.stringify(sv));
  // the order at the till shows the choice, and it goes on the bill
  const t = await pg.evaluate(id => { document.querySelectorAll('.modal').forEach(m => m.remove()); const S = window.eval('S'), c = S.customers.find(x => x.id !== 1), p = window.eval('P')(id);
    S.web.orders.push({ no: 'ONL-OP1', date: '2026-12-01', time: '10:00', cid: c.id, lines: [{ pid: id, qty: 2, price: 310, size: '1"', colour: 'Grey' }], off: 0, del: 0, total: 620, status: 'ready', pay: 'cod', deliver: false, events: [] });
    window.eval('webShow')('ONL-OP1'); const win = document.querySelector('.modal').innerText;
    document.querySelectorAll('.modal').forEach(m => m.remove()); S.pos.lines = []; window.eval('webBill')('ONL-OP1');
    const l = S.pos.lines[0] || {}; const r = { win: /Size 1" · Grey/.test(win), name: l.name || '', price: l.price, pname: p.name };
    S.pos.lines = []; S.pos.fromWeb = null; S.web.orders = S.web.orders.filter(o => o.no !== 'ONL-OP1'); return r }, pid);
  ok(t.win, 'the order window at the till shows the size and colour picked');
  ok(t.name === t.pname + ' — Size 1" · Grey' && t.price === 310, 'billing it puts them on the bill line, at the price of that size', JSON.stringify(t));
  ok(!errs.length, 'till: no script errors', errs.slice(0, 2).join(' | '));
  await pg.close() }

// ---- 2. the online shop
const tok = (await (await fetch(BASE + '/api/books/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'Afridh', password: 'Afridh123' }) })).json()).token;
const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok };
const got = await (await fetch(BASE + '/api/books/regal', { headers: H })).json();
const data = got.data, S = data.S;
S.web = S.web || {}; S.web.settings = Object.assign(S.web.settings || {}, { open: true, listMode: 'all', minOrder: 0, zones: [], promos: [], pays: { cod: true, counter: true } });
const P1 = S.products.find(p => p.active !== false && !p.hidden && p.web !== false && +p.retail > 0); P1.stock = 100000; P1.webPrice = 0; P1.tiers = [];
P1.sizes = [{ n: '1/2"' }, { n: '3/4"', price: 220 }, { n: '1"', price: 310 }]; P1.colours = ['White', 'Grey'];
const put = await fetch(BASE + '/api/books/regal', { method: 'PUT', headers: H, body: JSON.stringify({ data, rev: got.rev }) });
ok(put.ok, 'the product with its sizes and colours is in the books');
const q = async lines => (await (await fetch(BASE + '/api/shop/quote', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ lines }) })).json());
const q1 = await q([{ pid: P1.id, qty: 2, size: '1"', colour: 'Grey' }]), q2 = await q([{ pid: P1.id, qty: 2, size: '1/2"', colour: 'White' }]);
ok(q1.goods === 620 && q2.goods === 2 * P1.retail, 'the total charges a size at its own price, and a size without one at the selling price', JSON.stringify([q1.goods, q2.goods]));
{ const pg = await b.newPage(); await pg.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.setRequestInterception(true); pg.on('request', rq => { const u = rq.url(); if (/:41\d\d/.test(u) || /wa\.me/.test(u)) return rq.abort(); rq.continue() });
  await pg.goto(BASE + '/', { waitUntil: 'networkidle2' }); await pg.evaluate(() => localStorage.clear());
  await pg.goto(BASE + '/#/p/' + P1.id, { waitUntil: 'networkidle2' }); await pg.reload({ waitUntil: 'networkidle2' }); await pg.waitForSelector('#padd');
  const page = await pg.evaluate(() => ({ sizes: [...document.querySelectorAll('#osize [data-size]')].map(x => x.dataset.size), cols: [...document.querySelectorAll('#ocol [data-colour]')].map(x => x.dataset.colour) }));
  ok(page.sizes.length === 3 && page.cols.length === 2, 'the item\'s page offers its sizes and colours', JSON.stringify(page));
  await pg.evaluate(() => document.getElementById('padd').click()); await wait(400);
  const none = await pg.evaluate(() => ({ cart: JSON.parse(localStorage.getItem('rh_cart') || '[]').length, need: !!document.querySelector('.opt.need') }));
  ok(none.cart === 0 && none.need, 'Add to basket with nothing picked: not added, and the choice is pointed out', JSON.stringify(none));
  await pg.evaluate(() => document.querySelector('#osize [data-size=\'1"\']').click()); await wait(200);
  const pr = await pg.evaluate(() => document.getElementById('pprice').textContent.replace(/[^\d.]/g, ''));
  ok(+pr === 310, 'picking a size with its own price shows that price', pr);
  await pg.evaluate(() => document.querySelector('#ocol [data-colour="Grey"]').click()); await wait(200);
  await shot(pg, 'opts-page');
  await pg.evaluate(() => document.getElementById('padd').click()); await wait(500);
  const cart = await pg.evaluate(() => JSON.parse(localStorage.getItem('rh_cart') || '[]'));
  ok(cart.length === 1 && cart[0].size === '1"' && cart[0].colour === 'Grey', 'the basket line carries the size and colour', JSON.stringify(cart));
  // another colour of the same item is its own line
  await pg.evaluate(() => { document.querySelector('#ocol [data-colour="White"]').click(); document.getElementById('padd').click() }); await wait(500);
  const cart2 = await pg.evaluate(() => JSON.parse(localStorage.getItem('rh_cart') || '[]').length);
  ok(cart2 === 2, 'another colour of the same item is a line of its own', cart2);
  // checkout: sign in, order
  await pg.goto(BASE + '/#/checkout', { waitUntil: 'networkidle2' }); await pg.waitForSelector('#fphone'); await wait(800);
  const sum = await pg.evaluate(() => document.querySelector('.osum').innerText);
  ok(/Size 1" · Grey/.test(sum) && /Size 1" · White/.test(sum), 'the checkout lists each with its size and colour');
  await pg.click('#fphone'); await pg.keyboard.type('0775550199'); await pg.keyboard.press('Enter'); await wait(1500);
  const code = ((await pg.evaluate(() => document.getElementById('coform').innerText)).match(/code is (\d{6})/) || [])[1];
  await pg.click('#fcode'); await pg.keyboard.type(code || '000000'); await wait(1800);
  if (await pg.$('#fname')) { await pg.type('#fname', 'Option Test'); await pg.keyboard.press('Enter'); await wait(1500) }
  const radios = await pg.$$('input[name=how]'); await radios[1].click(); await wait(400);
  await pg.evaluate(() => document.getElementById('placeb').click());
  await pg.waitForFunction(() => location.hash === '#/done', { timeout: 20000 }).catch(() => {}); await wait(800);
  const no = ((await pg.evaluate(() => (document.querySelector('.done') || {}).innerText || '')).match(/ONL-\d+/) || [''])[0];
  ok(!!no, 'the order goes through', no);
  await wait(1500);
  const after = await (await fetch(BASE + '/api/books/regal', { headers: H })).json();
  const o = ((after.data.S.web || {}).orders || []).find(x => x.no === no);
  ok(o && o.lines.length === 2 && o.lines.every(l => l.size === '1"' && l.price === 310) && o.lines.map(l => l.colour).sort().join() === 'Grey,White' && o.total === 620,
    'it reaches the till with the size, the colour and the size\'s price on each line', o ? JSON.stringify(o.lines) + ' total ' + o.total : 'order not in the books yet');
  ok(!errs.length, 'shop: no page errors', errs.slice(0, 2).join(' | '));
  await pg.close() }
// the test product goes back to having no sizes or colours, so the other checks can order it as before
{ const g2 = await (await fetch(BASE + '/api/books/regal', { headers: H })).json(); const p = g2.data.S.products.find(x => x.id === P1.id); delete p.sizes; delete p.colours;
  const r2 = await fetch(BASE + '/api/books/regal', { method: 'PUT', headers: H, body: JSON.stringify({ data: g2.data, rev: g2.rev }) }); if (!r2.ok) console.log('clean-up not saved', r2.status, (await r2.text()).slice(0, 160)) }
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
