// Puts back the work that went out of the books when a till sent an old copy up as new work (see find-rollback.js).
//
//   cd backend
//   node db/undo-rollback.js --good-rev 9123 --bad-rev 9124              look only: what would come back
//   node db/undo-rollback.js --good-rev 9123 --bad-rev 9124 --write      do it
//   node db/undo-rollback.js --good-file db/backups/books-….json --bad-rev 9124 [--write]
//   node db/undo-rollback.js --good-file <good.json> --bad-file <bad.json> [--write]
//
//   good = the last copy BEFORE the books went backwards (it has the lost payments, purchases, prices…)
//   bad  = the copy right AFTER (the save that took them out). With --good-rev alone, the next revision is used.
//
// How: the same three-way putting-together the tills use for two tills' saves (frontend/regal-bridge.js, merge3),
// with  base = bad,  mine = the books as they are now,  theirs = good.  So everything the bad save took out or put
// back to an old value returns from the good copy, and everything done SINCE the bad save (bills, stock sold,
// today's changes) stays. Counters and stock are numbers, so they come out as good + what has moved since.
//
// It refuses to write when something made since the bad save has the same number as something coming back
// (a receipt RV-00054 made today and the lost RV-00054): those are listed, to be renumbered by hand first
// (--force writes anyway, keeping both). Before writing, the books as they are go to db/backups/books-before-undo-….json
// and the result is saved as a new revision with its own history row, so this can itself be undone.
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import vm from 'vm';
import { fileURLToPath } from 'url';
import { pool, query } from '../src/db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2), opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const goodRev = opt('--good-rev'), goodFile = opt('--good-file'), badRev = opt('--bad-rev'), badFile = opt('--bad-file');
const write = args.includes('--write'), force = args.includes('--force');
const KEY = 'regal';
const MIN_PRODUCTS = Number(process.env.ROLLBACK_MIN_PRODUCTS) || 100;      // a copy with fewer is sample data, not the shop (the test shop is small: its check lowers this)
const asJson = v => typeof v === 'string' ? (v ? JSON.parse(v) : null) : (v ?? null);
const LOCAL = ['user', 'pos', 'view', 'terminal', 'portal', 'cportal', 'phoneOpen', 'phoneMode', 'notifOpen', 'signedOut', 'drawer', '_fromStore', 'locId', 'isDemo'];
const strip = d => { const c = JSON.parse(JSON.stringify(d)); if (c.S) LOCAL.forEach(k => delete c.S[k]); delete c._sent; delete c._fullRev; delete c._allowWipe; return c; };

// the tills' own merge, taken from the file they run, so the two can never drift apart
function loadMerge() {
  const src = fs.readFileSync(path.join(here, '..', '..', 'frontend', 'regal-bridge.js'), 'utf8');
  const a = src.indexOf('  var same = function'), b = src.indexOf('  function keepLocal');
  if (a < 0 || b < a) throw new Error('The merge code was not found in frontend/regal-bridge.js');
  const box = {}; vm.createContext(box);
  vm.runInContext(src.slice(a, b) + '\nthis.merge3 = merge3; this.keyOf = keyOf;', box);
  return box;
}
async function rev(n) { const { rows: [h] } = await query(`SELECT data, saved_at, saved_by FROM books_history WHERE key = $1 AND rev = $2`, [KEY, Number(n)]); if (!h) throw new Error(`There is no revision ${n} in books_history (it may be too old to be kept).`); return { data: asJson(h.data), label: `revision ${n} (${new Date(h.saved_at).toLocaleString('en-GB')}, by ${h.saved_by})` }; }
function file(f) { const d = JSON.parse(fs.readFileSync(path.resolve(f), 'utf8')); return { data: d.data || d, label: f }; }
const n = a => Array.isArray(a) ? a.length : 0;

try {
  if (!goodRev && !goodFile) throw new Error('Say which copy is the good one: --good-rev <rev> or --good-file <file>. Run  node db/find-rollback.js  to find it.');
  const good = goodRev ? await rev(goodRev) : file(goodFile);
  let bad;
  if (badRev) bad = await rev(badRev); else if (badFile) bad = file(badFile);
  else if (goodRev) { const { rows: [nx] } = await query(`SELECT rev FROM books_history WHERE key = $1 AND rev > $2 ORDER BY rev ASC LIMIT 1`, [KEY, Number(goodRev)]); if (!nx) throw new Error('There is no revision after the good one: say --bad-rev.'); bad = await rev(nx.rev); }
  else throw new Error('With --good-file, say which copy is the bad one: --bad-rev <rev> or --bad-file <file>.');
  const { rows: [curRow] } = await query(`SELECT rev, data FROM books WHERE key = $1`, [KEY]);
  if (!curRow) throw new Error('There are no books on this server.');
  const cur = { rev: Number(curRow.rev), data: asJson(curRow.data) };
  for (const [nm, x] of [['good', good.data], ['bad', bad.data], ['current', cur.data]]) if (!x?.S || n(x.S.products) < MIN_PRODUCTS) throw new Error(`The ${nm} copy has ${n(x?.S?.products)} products — it is not the real books.`);

  const { merge3, keyOf } = loadMerge();
  const B = strip(bad.data), M = strip(cur.data), T = strip(good.data);
  const out = merge3(B, M, T);

  // made since the bad save, with the number or id of something coming back: two different things, one name
  const clashes = [];
  for (const k of Object.keys(out.S || {})) {
    const b = B.S[k], m = M.S[k], t = T.S[k]; if (!Array.isArray(b) || !Array.isArray(m) || !Array.isArray(t) || !m.length) continue;
    const key = keyOf([b, m, t]); if (!key) continue;
    const inB = new Set(b.map(x => x[key])), tBy = new Map(t.filter(x => !inB.has(x[key])).map(x => [x[key], x]));
    for (const x of m) if (!inB.has(x[key]) && tBy.has(x[key]) && JSON.stringify(x) !== JSON.stringify(tBy.get(x[key]))) clashes.push({ list: k, key, id: x[key], now: x, back: tBy.get(x[key]) });
  }

  const row = (k) => `  ${k.padEnd(11)} ${String(n(B.S[k])).padStart(7)} ${String(n(M.S[k])).padStart(7)} ${String(n(T.S[k])).padStart(7)} ${String(n(out.S[k])).padStart(7)}`;
  console.log(`\ngood    = ${good.label}\nbad     = ${bad.label}\ncurrent = revision ${cur.rev}`);
  console.log(`\n  ${'list'.padEnd(11)} ${'bad'.padStart(7)} ${'now'.padStart(7)} ${'good'.padStart(7)} ${'RESULT'.padStart(7)}`);
  for (const k of ['sales', 'payments', 'purchases', 'expenses', 'cheques', 'docs', 'journal', 'movements', 'messages', 'audit', 'trail', 'products', 'customers', 'suppliers', 'employees', 'users']) console.log(row(k));
  const seq = (S) => ['RCT', 'PAY', 'PUR', 'JE', 'EXP', 'QTN', 'VCH'].map(k => `${k} ${+((S.seq || {})[k]) || 0}`).join('  ');
  console.log(`\n  counters now:    ${seq(M.S)}\n  counters after:  ${seq(out.S)}`);
  const pm = new Map((M.S.products || []).map(p => [p.id, p])); let price = 0, web = 0, stock = 0; const ex = [];
  for (const p of out.S.products || []) { const q = pm.get(p.id); if (!q) continue;
    if (['retail', 'wholesale', 'cost', 'mrp', 'webPrice'].some(k => (+p[k] || 0) !== (+q[k] || 0))) { price++; if (ex.length < 12) ex.push(`    ${p.num || p.code || p.id} ${p.name}: ${q.retail} → ${p.retail}${(+p.cost || 0) !== (+q.cost || 0) ? ` (cost ${q.cost} → ${p.cost})` : ''}`); }
    if (p.web !== q.web || !!p.hidden !== !!q.hidden) web++; if ((+p.stock || 0) !== (+q.stock || 0)) stock++; }
  console.log(`\n  products whose prices change back to the good copy's: ${price}`); ex.forEach(x => console.log(x)); if (price > ex.length) console.log(`    … and ${price - ex.length} more`);
  console.log(`  products whose online tick changes: ${web} · whose stock figure changes: ${stock}`);
  const names = S => (S.employees || []).map(e => e.name).join(', ');
  console.log(`  employees now:   ${names(M.S)}\n  employees after: ${names(out.S)}`);
  const cb = new Map((M.S.customers || []).map(c => [c.id, c])); const newC = (out.S.customers || []).filter(c => !cb.has(c.id));
  console.log(`  customers coming back: ${newC.length}${newC.length ? ' — ' + newC.slice(0, 8).map(c => c.name).join(', ') + (newC.length > 8 ? '…' : '') : ''}`);
  if (clashes.length) { console.log(`\n  ${clashes.length} thing${clashes.length === 1 ? '' : 's'} made since the bad save ha${clashes.length === 1 ? 's' : 've'} the number of something coming back:`);
    for (const c of clashes.slice(0, 40)) console.log(`    ${c.list} ${c.key} ${c.id}: now "${String(c.now.name || c.now.party || c.now.date || '').slice(0, 30)}" / coming back "${String(c.back.name || c.back.party || c.back.date || '').slice(0, 30)}"`); }

  if (!write) { console.log('\nNothing was changed. Add --write to do it.\n'); }
  else if (clashes.length && !force) { console.log('\nNOT WRITTEN: the clashes above have to be renumbered first (send this print-out), or add --force to keep both under one number.\n'); process.exitCode = 2; }
  else {
    const bdir = path.join(here, 'backups'); fs.mkdirSync(bdir, { recursive: true });
    const backup = path.join(bdir, `books-before-undo-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(backup, JSON.stringify({ rev: cur.rev, data: cur.data }));
    // the books may have moved while this was working: only write over the revision that was read
    const next = cur.rev + 1; out.at = new Date().toISOString(); out._fullRev = next; if (cur.data._sent) out._sent = cur.data._sent;
    const txt = JSON.stringify(out);
    const r = await query(`UPDATE books SET rev = $2, data = $3, updated_at = now(), updated_by = $4 WHERE key = $1 AND rev = $5`, [KEY, next, txt, 'undo-rollback', cur.rev]);
    if (r.rowCount === 0 || r.affectedRows === 0) throw new Error('A till saved while this was working, so nothing was written. Run the same command again.');
    await query(`INSERT INTO books_history (key, rev, data, saved_by) VALUES ($1,$2,$3,$4)`, [KEY, next, txt, 'undo-rollback']);
    console.log(`\nWritten as revision ${next}. The books as they were are in ${path.relative(process.cwd(), backup)}.`);
    console.log('Each till picks the books up by itself within a minute; press Update on a till that does not.\n');
  }
} catch (e) { console.error('\n' + e.message + '\n'); process.exitCode = 1; } finally { await pool.end(); }
