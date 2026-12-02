// Suppliers: pressing Outstanding shows the bills not paid, pressing Cheques to pass shows those cheques (2 Dec 2026).
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-suptiles.mjs [shot-dir]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 768 });
const shot = async n => { if (OUT) { fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n + '.png') }) } };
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
// a supplier with an unpaid bill and a cheque still to pass
const who = await pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); const S = window.eval('S');
  const pass = c => c.dir === 'ISSUED' && ['ISSUED', 'PRINTED'].includes(c.status);
  let s = S.suppliers.find(x => x.active !== false && S.purchases.some(p => p.supplierId === x.id && p.total - p.paid > 0.005) && S.cheques.some(c => pass(c) && c.party === x.name));
  if (!s) { s = S.suppliers.find(x => x.active !== false && S.purchases.some(p => p.supplierId === x.id && p.total - p.paid > 0.005)); if (s) S.cheques.push({ no: 'T-900001', dir: 'ISSUED', party: s.name, bank: 'HNB', date: '2026-12-20', amount: 12345, status: 'ISSUED' }, { no: 'T-900002', dir: 'ISSUED', party: s.name, bank: 'HNB', date: '2026-11-01', amount: 500, status: 'CLEARED' }) }
  if (!s) return null; window.eval('supSel=' + s.id + ';supTab="overview";supBillsF="all";supChqF="all";supFilter="all"'); S.view = 'suppliers'; window.eval('render')();
  return { id: s.id, name: s.name, unpaid: S.purchases.filter(p => p.supplierId === s.id && p.total - p.paid > 0.005 && !p.bf).length, pass: S.cheques.filter(c => pass(c) && c.party === s.name).length, all: S.cheques.filter(c => c.dir === 'ISSUED' && c.party === s.name).length } });
if (!who) { console.log('no supplier with an unpaid bill in the test books'); await b.close(); process.exit(1) }
await wait(500);
const tiles = await pg.evaluate(() => [...document.querySelectorAll('.pt-tile')].map(t => t.querySelector('small').textContent + (t.dataset.act ? ' >' + t.dataset.act : '')));
ok(tiles.some(t => /^Outstanding >supTileBills/.test(t)) && tiles.some(t => /^Cheques to pass >supTileChq/.test(t)), 'the Outstanding and Cheques to pass tiles can be pressed', tiles.slice(0, 3).join(' | '));
await pg.click('.pt-tile[data-act="supTileBills"]'); await wait(500);
const b1 = await pg.evaluate(() => ({ tab: (document.querySelector('.cu-tabs button.on') || {}).textContent, chip: (document.querySelector('[data-supbills].on') || {}).textContent, rows: [...document.querySelectorAll('.cu-tab-body table tr')].slice(1).map(r => r.innerText), }));
ok(/Their bills/.test(b1.tab) && b1.chip === 'Unpaid' && b1.rows.length >= 1 && b1.rows.every(r => !/\bpaid\b\s*$/m.test(r.split('\t').slice(-2)[0] || '') ) && !b1.rows.some(r => /\tpaid\t|\tpaid$/.test(r)), 'pressing Outstanding shows only the bills not paid', JSON.stringify({ tab: b1.tab, chip: b1.chip, n: b1.rows.length }));
await pg.click('.pt-tile[data-act="supTileChq"]'); await wait(500);
const c1 = await pg.evaluate(() => ({ tab: (document.querySelector('.cu-tabs button.on') || {}).textContent, chip: (document.querySelector('[data-act="supChqF"].on') || {}).textContent, rows: [...document.querySelectorAll('.cu-tab-body table tr')].slice(1).map(r => r.innerText) }));
ok(/Cheques/.test(c1.tab) && /^To pass/.test(c1.chip) && c1.rows.length === who.pass && !c1.rows.some(r => /cleared|bounced|cancelled/i.test(r)), 'pressing Cheques to pass shows only the cheques still to pass', JSON.stringify({ tab: c1.tab, chip: c1.chip, n: c1.rows.length, want: who.pass }));
await pg.evaluate(() => document.querySelector('[data-act="supChqF"][data-v="all"]').click()); await wait(400);
const c2 = await pg.evaluate(() => [...document.querySelectorAll('.cu-tab-body table tr')].slice(1).length);
ok(c2 === who.all, 'All shows every cheque again', c2 + ' / ' + who.all);
await pg.evaluate(() => document.querySelector('[data-act="supStripChq"]').click()); await wait(400);
const l1 = await pg.evaluate(() => ({ n: document.querySelectorAll('.cu-rows .cu-row').length, f: window.eval('supFilter') }));
ok(l1.f === 'cheques' && l1.n >= 1, 'over the list, Cheques to pass lists only the suppliers holding one', JSON.stringify(l1));
await pg.evaluate(() => document.querySelector('[data-act="supStripChq"]').click()); await wait(300);
ok(await pg.evaluate(() => window.eval('supFilter')) === 'all', 'pressing it again shows everyone');
await shot('suptiles');
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 200));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
