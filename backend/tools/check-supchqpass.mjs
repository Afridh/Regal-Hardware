// Suppliers: a cheque given that has not passed at the bank stands in its own figure, "Cheques to pass", and
// "Total outstanding" is the outstanding and those cheques together (1 Dec 2026, the owner: "show different column
// cheque to pass and total outstanding").
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-supchqpass.mjs [shot-dir]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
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
const num = t => +String(t).replace(/[^\d.]/g, '');
const r = await pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove());
  const S = window.eval('S'), fmt = window.eval('fmt'), partyBal = window.eval('partyBal');
  const s = S.suppliers.filter(x => x.active !== false).sort((a, b) => partyBal('S', b.id) - partyBal('S', a.id))[0];
  S.cheques = S.cheques.filter(c => !(c.dir === 'ISSUED' && c.party === s.name));
  S.cheques.push({ dir: 'ISSUED', no: 'T900001', bankId: S.banks[0].id, bank: S.banks[0].name, date: '2026-12-20', payee: s.name, party: s.name, supplierId: s.id, amount: 30000, status: 'ISSUED', ref: 'PV-T' },
                 { dir: 'ISSUED', no: 'T900002', bankId: S.banks[0].id, bank: S.banks[0].name, date: '2026-11-20', payee: s.name, party: s.name, supplierId: s.id, amount: 5000, status: 'CLEARED', ref: 'PV-T' });
  window.eval('supSel=' + s.id); S.view = 'suppliers'; window.eval('render')();
  const owed = Math.max(0, partyBal('S', s.id));
  const tiles = [...document.querySelectorAll('.pt-panel *')].filter(e => e.children.length === 0).map(e => e.textContent.trim()).filter(Boolean);
  const at = l => { const i = tiles.indexOf(l); return i < 0 ? null : tiles[i + 1] };
  const row = document.querySelector('.cu-row.sel .bal'), strip = [...document.querySelectorAll('.cu-strip>div')].map(d => d.textContent.trim());
  return { owed, f30: fmt(30000), fTot: fmt(owed + 30000), chqTile: at('Cheques to pass'), totTile: at('Total outstanding'), outTile: at('Outstanding'), row: row ? row.innerText : '', strip } });
ok(num(r.chqTile) === 30000, 'the supplier: "Cheques to pass" is the cheque given and not passed — the passed one is not in it', r.chqTile);
ok(num(r.outTile) === +r.owed.toFixed(2) && num(r.totTile) === +(r.owed + 30000).toFixed(2), '"Total outstanding" is the outstanding and those cheques together', JSON.stringify([r.outTile, r.totTile]));
ok(/cheques to pass/.test(r.row) && r.row.includes(r.f30) && r.row.includes(r.fTot), 'the list shows both for that supplier', r.row.replace(/\n/g, ' | '));
ok(r.strip.length === 3 && /^Outstanding/.test(r.strip[0]) && /^Cheques to pass/.test(r.strip[1]) && /^Total outstanding/.test(r.strip[2]), 'over the list: Outstanding, Cheques to pass, Total outstanding', JSON.stringify(r.strip));
if (OUT) { await wait(1500); fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, 'sup-chq-pass.png') }) }
ok(!errs.length, 'no script errors', errs.slice(0, 2).join(' | '));
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
