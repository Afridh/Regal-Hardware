// The online shop, finding by brand (1 Dec 2026, the owner: "some categories have brands — the customer should be able to
// find by brand too: switches Kevilton, Orange; motors S-lon, Singer, Agromax, Solex, Kind; tools Men, Kobe").
// The brand typed on the product at the till is the brand online; without one it is read out of the name as before.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-brands.mjs [shot-dir]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const tok = (await (await fetch(BASE + '/api/books/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'Afridh', password: 'Afridh123' }) })).json()).token;
const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok };
const books = async () => (await (await fetch(BASE + '/api/books/regal', { headers: H })).json());
const got = await books(), S = got.data.S;
S.web = S.web || {}; S.web.settings = Object.assign(S.web.settings || {}, { open: true, listMode: 'all' });
const live = S.products.filter(p => p.active !== false && !p.hidden && p.web !== false && +p.retail > 0);
const was = live.slice(0, 4).map(p => [p.id, p.brand, p.dept, p.cat]);
// three items of one kind: two typed "kobe" and "KOBE" at the till, one "Men"; a fourth of the same kind with no brand
live.slice(0, 4).forEach((p, i) => { p.dept = 'Others'; p.cat = 'Test Tools'; p.brand = ['kobe', 'KOBE', 'Men', ''][i]; if (i === 3) p.name = p.name.replace(/bosch|makita|kevilton/ig, 'Plain') });
await fetch(BASE + '/api/books/regal', { method: 'PUT', headers: H, body: JSON.stringify({ data: got.data, rev: got.rev }) });
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
for (const [n, W, Hh, mob] of [['d', 1366, 768, false], ['m', 390, 844, true]]) {
  const pg = await b.newPage(); await pg.setViewport({ width: W, height: Hh, isMobile: mob, hasTouch: mob });
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.setRequestInterception(true); pg.on('request', rq => { const u = rq.url(); if (/:41\d\d/.test(u) || /wa\.me/.test(u)) return rq.abort(); rq.continue() });
  await pg.goto(BASE + '/#/shop?c=' + encodeURIComponent('Test Tools'), { waitUntil: 'networkidle2' }); await pg.reload({ waitUntil: 'networkidle2' }); await pg.waitForSelector('#grid');
  const box = n === 'd' ? '#sbrand' : '#mbrand';
  const br = await pg.evaluate(box => [...document.querySelectorAll(box + ' a')].map(a => a.textContent.replace(/\s+/g, ' ').trim()), box);
  ok(/^Any brand/.test(br[0]) && br.some(x => /^Kobe ?2$/.test(x)) && br.some(x => /^Men ?1$/.test(x)) && !br.some(x => /^kobe|^KOBE/.test(x)), n + ': the kind lists its brands, however they were typed, with how many of each', JSON.stringify(br));
  await pg.evaluate(box => [...document.querySelectorAll(box + ' a')].find(a => /^Kobe/.test(a.textContent.trim())).click(), box); await wait(700);
  const f = await pg.evaluate(() => ({ cards: document.querySelectorAll('#grid .card').length, brands: [...new Set([...document.querySelectorAll('#grid .card .br')].map(x => x.textContent.trim()))], title: document.querySelector('.ptitle').textContent, hash: location.hash }));
  ok(f.cards === 2 && f.brands.join() === 'Kobe' && /Kobe/.test(f.title) && /b=Kobe/.test(f.hash), n + ': picking Kobe shows only Kobe', JSON.stringify(f));
  if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await wait(600); await pg.screenshot({ path: path.join(OUT, 'brands-' + n + '.png') }) }
  await pg.evaluate(box => [...document.querySelectorAll(box + ' a')].find(a => /^Any brand/.test(a.textContent.trim())).click(), box); await wait(700);
  ok(await pg.evaluate(() => document.querySelectorAll('#grid .card').length) === 4, n + ': "Any brand" brings them all back');
  // typing the brand in the search finds it too, and an item's page leads to the rest of its brand
  await pg.goto(BASE + '/#/shop?q=kobe', { waitUntil: 'networkidle2' }); await wait(700);
  ok(await pg.evaluate(() => document.querySelectorAll('#grid .card').length) >= 2, n + ': searching "kobe" finds them');
  await pg.goto(BASE + '/#/p/' + live[0].id, { waitUntil: 'networkidle2' }); await wait(700);
  const link = await pg.evaluate(() => { const a = document.querySelector('.info .lab.br a'); return a ? a.getAttribute('href') : '' });
  ok(/b=Kobe/.test(link), n + ': the brand on an item\'s page leads to more of that brand', link);
  ok(!errs.length, n + ': no page errors', errs.slice(0, 2).join(' | '));
  await pg.close();
}
// the test products go back as they were
{ const g2 = await books(); was.forEach(([id, brand, dept, cat]) => { const p = g2.data.S.products.find(x => x.id === id); if (brand === undefined) delete p.brand; else p.brand = brand; if (dept === undefined) delete p.dept; else p.dept = dept; p.cat = cat });
  const r2 = await fetch(BASE + '/api/books/regal', { method: 'PUT', headers: H, body: JSON.stringify({ data: g2.data, rev: g2.rev }) }); if (!r2.ok) console.log('clean-up not saved', r2.status) }
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
