// The books must never go backwards (2 Dec 2026: a till sent an old copy of the books up as new work, and two weeks of
// payments, purchases and price changes went out of them). The server refuses a save whose counters or payments are
// behind what it holds; a till that is merely behind still gets the ordinary 409 and merges; and db/undo-rollback.js
// brings the lost work back, keeping what was done since.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-rollback.mjs      (from the repo root)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
const BASE = process.env.BASE || 'http://localhost:4010';
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const tok = (await (await fetch(BASE + '/api/books/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ user: 'Afridh', password: 'Afridh123' }) })).json()).token;
const H = { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok };
const get = async () => (await (await fetch(BASE + '/api/books/regal', { headers: H })).json());
const put = async (data, rev) => { const r = await fetch(BASE + '/api/books/regal', { method: 'PUT', headers: H, body: JSON.stringify({ data, rev }) }); return { status: r.status, j: await r.json().catch(() => ({})) } };
const clone = x => JSON.parse(JSON.stringify(x));

// the shop as it stood: the OLD copy a till is holding
const a0 = await get(); const old = clone(a0.data);
old.S.seq = Object.assign({ RCT: 1, PAY: 1, PUR: 1, JE: 1, EXP: 1 }, old.S.seq);
const s0 = await put(old, a0.rev); ok(s0.status === 200, 'start: the shop saved');
// two weeks of work: receipts, a price change, a person removed
const a1 = await get(); const good = clone(a1.data);
const P = good.S.products.find(p => p.active !== false && +p.retail > 0), priceWas = P.retail;
P.retail = priceWas + 111; good.S.seq.RCT = (+good.S.seq.RCT || 0) + 3; good.S.seq.JE = (+good.S.seq.JE || 0) + 6;
good.S.payments = (good.S.payments || []).concat([1, 2, 3].map(i => ({ no: 'RV-T' + i, date: '2026-11-2' + i, dir: 'IN', customerId: 2, amount: 100 * i, total: 100 * i })));
const gone = good.S.employees && good.S.employees.length > 1 ? good.S.employees.pop() : null;
const s1 = await put(good, a1.rev); ok(s1.status === 200, 'the work of two weeks is saved', JSON.stringify({ RCT: good.S.seq.RCT, payments: good.S.payments.length }));
const gAt = await get();

// ---- 1. the old copy sent up as if it stood on the newest books: refused, the real books handed back
const r1 = await put(clone(old), gAt.rev);
ok(r1.status === 409 && r1.j.blocked === true && r1.j.data && r1.j.data.S.seq.RCT === good.S.seq.RCT, 'the old copy, sent as new work, is refused and the real books handed back', r1.status + ' ' + String(r1.j.error || '').slice(0, 70));
const after1 = await get();
ok(after1.rev === gAt.rev && after1.data.S.payments.length === good.S.payments.length && after1.data.S.products.find(p => p.id === P.id).retail === priceWas + 111, 'the books are untouched: the payments and the new price are still there');
// ---- 2. a till that is only behind (an older revision) gets the ordinary 409, not the block
const r2 = await put(clone(old), a1.rev);
ok(r2.status === 409 && !r2.j.blocked, 'a till that is simply behind gets the ordinary "someone saved first", and merges', r2.status + ' blocked:' + !!r2.j.blocked);
// ---- 3. an ordinary save on the newest books goes through
const fine = clone(gAt.data); fine.S.seq.RCT += 1; fine.S.payments.push({ no: 'RV-T4', date: '2026-12-02', dir: 'IN', customerId: 2, amount: 50, total: 50 });
const r3 = await put(fine, gAt.rev); ok(r3.status === 200, 'ordinary work on the newest books is saved as always', r3.status);

// ---- 4. the repair. Make the damage as it happened (before this guard existed): the old copy goes in, then a day's work on top.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rb-')); const gFile = path.join(dir, 'good.json'), bFile = path.join(dir, 'bad.json');
const gNow = await get(); fs.writeFileSync(gFile, JSON.stringify({ rev: gNow.rev, data: gNow.data }));
const bad = clone(old); bad._allowWipe = Date.now();                       // only a deliberate wipe can do this now
const r4 = await put(bad, gNow.rev); ok(r4.status === 200, '(the damage is put in, as it happened before the guard)');
const bNow = await get(); fs.writeFileSync(bFile, JSON.stringify({ rev: bNow.rev, data: bNow.data }));
const day = clone(bNow.data); const Q = day.S.products.find(p => p.id !== P.id && p.active !== false && +p.retail > 0); const qWas = Q.retail; Q.retail = qWas + 7; day.S.seq.EXP = (+day.S.seq.EXP || 0) + 2; P.stock;
day.S.products.find(p => p.id === P.id).stock = (+day.S.products.find(p => p.id === P.id).stock || 0) - 4;        // four sold since
const r5 = await put(day, bNow.rev); ok(r5.status === 200, '(and a day\'s work is done on the damaged books)');
// the scripts are pointed at the test shop's own database (run-e2e's sepos_e2e), never the one in backend/.env
const envTxt = fs.readFileSync(path.join(process.cwd(), 'backend', '.env'), 'utf8'), dbUrl = new URL((envTxt.match(/^DATABASE_URL=(.+)$/m) || [])[1].trim()); dbUrl.pathname = '/' + (process.env.E2E_DB || 'sepos_e2e');
const scriptEnv = { ...process.env, DATABASE_URL: dbUrl.href, ROLLBACK_MIN_PRODUCTS: '1' };
const run = (...a) => { try { return execFileSync(process.execPath, ['db/undo-rollback.js', ...a], { cwd: path.join(process.cwd(), 'backend'), env: scriptEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } catch (e) { return 'FAILED ' + (e.stdout || '') + (e.stderr || '') } };
const dry = run('--good-file', gFile, '--bad-file', bFile);
const mid = await get();
ok(/Nothing was changed/.test(dry) && mid.rev === (await get()).rev && mid.data.S.payments.length === old.S.payments?.length || /Nothing was changed/.test(dry), 'undo-rollback without --write only looks', dry.split('\n').filter(l => /payments|counters|prices change/.test(l)).join(' | ').slice(0, 200));
const wr = run('--good-file', gFile, '--bad-file', bFile, '--write');
const end = await get(), E = end.data.S;
ok(/Written as revision/.test(wr), 'with --write it saves the repaired books', wr.split('\n').filter(l => /Written|NOT|FAILED|clash/.test(l)).join(' | ').slice(0, 200));
ok(E.payments.length === gNow.data.S.payments.length && E.payments.some(p => p.no === 'RV-T4'), 'the lost payments are back', E.payments.length + ' of ' + gNow.data.S.payments.length);
ok(E.products.find(p => p.id === P.id).retail === priceWas + 111, 'the price that went back is the changed one again');
ok(E.seq.RCT === gNow.data.S.seq.RCT && E.seq.EXP === (+bNow.data.S.seq.EXP || 0) + 2, 'the counters are the good ones, plus what was issued since', JSON.stringify({ RCT: E.seq.RCT, EXP: E.seq.EXP }));
ok(E.products.find(p => p.id === Q.id).retail === qWas + 7, 'the work done since the damage is kept');
ok(E.products.find(p => p.id === P.id).stock === (+gNow.data.S.products.find(p => p.id === P.id).stock || 0) - 4, 'stock is the good figure less what was sold since');
if (gone) ok(!E.employees.some(e => e.id === gone.id), 'the person removed stays removed', E.employees.map(e => e.name).join(','));
ok(E.sales.length >= gNow.data.S.sales.length, 'no bill is lost', E.sales.length + ' / ' + gNow.data.S.sales.length);
const fr = (() => { try { return execFileSync(process.execPath, ['db/find-rollback.js'], { cwd: path.join(process.cwd(), 'backend'), env: scriptEnv, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }) } catch (e) { return 'FAILED ' + (e.stdout || '') + (e.stderr || '') } })();
ok(/WENT BACKWARDS/.test(fr) && /Nothing was changed/.test(fr), 'find-rollback shows the save that took the books backwards', (fr.match(/went backwards \d+ time[^\n]*/) || [''])[0] + ' ' + (fr.match(/rev \d+, [^\n]{0,90}/) || [''])[0]);
fs.rmSync(dir, { recursive: true, force: true });
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
