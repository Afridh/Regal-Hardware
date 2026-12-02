// LOOK ONLY. Finds where the shop's books went BACKWARDS: a save after which the document counters (the next
// receipt, payment, purchase, journal number) or the number of payments / purchases is LOWER than in the save
// before it. That is a till sending an old copy of the books up as new work (2 Dec 2026: two weeks of customer
// payments, purchases, price changes and messages went out of the books this way; only the bills were kept).
//
//   cd backend
//   node db/find-rollback.js              every saved revision still kept (books_history) and every backup file
//   node db/find-rollback.js --all        the same, printing every revision, not only the ones that matter
//
// It reads one revision at a time, with a short pause, so the database is not loaded. Nothing is changed.
// What it prints at the end is the command for db/undo-rollback.js, which puts the lost work back.
import 'dotenv/config';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { pool, query, dbKind } from '../src/db.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const KEY = 'regal', ALL = process.argv.includes('--all');
const asJson = v => typeof v === 'string' ? (v ? JSON.parse(v) : null) : (v ?? null);
const wait = ms => new Promise(r => setTimeout(r, ms));
const when = d => { try { return new Date(d).toLocaleString('en-GB', { timeZone: process.env.SHOP_TZ || 'Asia/Colombo', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) } catch { return String(d) } };
const SEQ = ['RCT', 'PAY', 'PUR', 'JE', 'EXP', 'QTN', 'VCH'], LEN = ['payments', 'purchases', 'expenses', 'journal', 'sales', 'audit', 'messages', 'products', 'customers', 'employees'];
const lightSql = dbKind === 'mysql'
  ? `SELECT JSON_EXTRACT(data, '$.S.seq') AS seq, ${LEN.map(k => `JSON_LENGTH(data, '$.S.${k}') AS n_${k}`).join(', ')} FROM books_history WHERE id = $1`
  : `SELECT data->'S'->'seq' AS seq, ${LEN.map(k => `jsonb_array_length(CASE WHEN jsonb_typeof(data->'S'->'${k}') = 'array' THEN data->'S'->'${k}' ELSE '[]'::jsonb END) AS n_${k}`).join(', ')} FROM books_history WHERE id = $1`;
const brief = (S) => ({ seq: S?.seq || {}, n: Object.fromEntries(LEN.map(k => [k, Array.isArray(S?.[k]) ? S[k].length : 0])) });
const line = (tag, at, by, x) => `${String(tag).padEnd(12)} ${String(at).padEnd(15)} ${String(by || '').slice(0, 14).padEnd(14)} ` + SEQ.map(k => String(+x.seq[k] || 0).padStart(6)).join('') + '  |' + ['payments', 'purchases', 'journal', 'sales', 'audit', 'messages'].map(k => String(x.n[k]).padStart(7)).join('');
const head = `${'revision'.padEnd(12)} ${'saved'.padEnd(15)} ${'by'.padEnd(14)} ` + SEQ.map(k => k.padStart(6)).join('') + '  |' + ['paymnts', 'purchas', 'journal', 'bills', 'audit', 'msgs'].map(k => k.padStart(7)).join('');
// what dropped between two copies, in words; '' when nothing did
function dropped(a, b) {
  const out = [];
  for (const k of ['RCT', 'PAY', 'PUR', 'JE', 'EXP', 'QTN', 'VCH']) if ((+a.seq[k] || 0) > (+b.seq[k] || 0)) out.push(`${k} ${+a.seq[k] || 0}→${+b.seq[k] || 0}`);
  for (const k of ['payments', 'purchases', 'journal', 'messages', 'audit']) if (a.n[k] >= 20 && b.n[k] < Math.floor(a.n[k] * 0.9)) out.push(`${k} ${a.n[k]}→${b.n[k]}`);
  return out.join(', ');
}

try {
  const { rows: [cur] } = await query(`SELECT rev, data, updated_at, updated_by FROM books WHERE key = $1`, [KEY]);
  if (!cur) throw new Error('There are no books on this server.');
  const now = brief(asJson(cur.data)?.S);
  console.log('\nThe books now: revision', Number(cur.rev), '· saved', when(cur.updated_at), 'by', cur.updated_by);
  console.log(head); console.log(line('now', when(cur.updated_at), cur.updated_by, now));

  const { rows: hist } = await query(`SELECT id, rev, saved_at, saved_by FROM books_history WHERE key = $1 ORDER BY id ASC`, [KEY]);
  console.log(`\nSaved revisions kept: ${hist.length}` + (hist.length ? ` — from ${when(hist[0].saved_at)} (rev ${hist[0].rev}) to ${when(hist[hist.length - 1].saved_at)} (rev ${hist[hist.length - 1].rev}). Reading them one by one…` : ''));
  const rows = [];
  for (let i = 0; i < hist.length; i++) {
    const h = hist[i];
    try { const { rows: [r] } = await query(lightSql, [h.id]); rows.push({ ...h, seq: asJson(r.seq) || {}, n: Object.fromEntries(LEN.map(k => [k, Number(r['n_' + k]) || 0])) }); }
    catch (e) { rows.push({ ...h, seq: {}, n: Object.fromEntries(LEN.map(k => [k, 0])), bad: e.message }); }
    if (i % 25 === 24) process.stdout.write(`  ${i + 1} read\n`);
    await wait(40);
  }
  const events = [];
  console.log('\n' + head);
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i], p = rows[i - 1], d = p && !r.bad && !p.bad ? dropped(p, r) : '';
    if (d) events.push({ i, good: p, bad: r, what: d });
    if (ALL || i === 0 || i === rows.length - 1 || d || (rows[i + 1] && !rows[i + 1].bad && !r.bad && dropped(r, rows[i + 1]))) console.log(line('rev ' + r.rev, when(r.saved_at), r.saved_by, r) + (d ? `   <<< WENT BACKWARDS: ${d}` : '') + (r.bad ? '   (could not be read)' : ''));
  }

  const dir = path.join(here, 'backups'), files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort() : [];
  const backs = [];
  console.log(`\nBackup files in db/backups: ${files.length}`);
  console.log(head.replace('revision    ', 'file        '));
  for (const f of files) {
    try { const st = fs.statSync(path.join(dir, f)); const d = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); const b = brief((d.data || d).S); backs.push({ f, at: st.mtime, rev: d.rev, ...b }); console.log(line(' ', when(st.mtime), 'rev ' + (d.rev ?? '?'), b) + '  ' + f); }
    catch { console.log(`  ${f}   (could not be read)`); }
    await wait(20);
  }

  // the fullest copy anywhere: the one to bring the lost work back from
  const score = x => (+x.seq.RCT || 0) + (+x.seq.PAY || 0) + (+x.seq.PUR || 0);
  const cands = rows.filter(r => !r.bad).map(r => ({ kind: 'rev', id: r.rev, at: r.saved_at, x: r })).concat(backs.map(b => ({ kind: 'file', id: 'db/backups/' + b.f, at: b.at, x: b })));
  cands.sort((a, b) => score(b.x) - score(a.x) || new Date(b.at) - new Date(a.at));
  console.log('\n──────────────────────────────────────────────────────────────────────────────');
  if (!events.length) console.log('No save among the revisions kept took the books backwards.' + (hist.length ? ` (They only reach back to ${when(hist[0].saved_at)}.)` : ''));
  else { console.log(`The books went backwards ${events.length} time${events.length === 1 ? '' : 's'} in the revisions kept:`);
    for (const e of events) console.log(`  rev ${e.bad.rev}, ${when(e.bad.saved_at)}, saved by ${e.bad.saved_by}: ${e.what}   (the save before it: rev ${e.good.rev})`); }
  const best = cands[0];
  if (best && score(best.x) > score(now)) {
    console.log(`\nThe fullest copy found is ${best.kind === 'rev' ? 'revision ' + best.id : best.id} (${when(best.at)}): receipts ${+best.x.seq.RCT || 0}, payments ${+best.x.seq.PAY || 0}, purchases ${+best.x.seq.PUR || 0} — the books now have ${+now.seq.RCT || 0}, ${+now.seq.PAY || 0}, ${+now.seq.PUR || 0}.`);
    const last = events[events.length - 1];
    const good = last ? `--good-rev ${last.good.rev} --bad-rev ${last.bad.rev}` : best.kind === 'rev' ? `--good-rev ${best.id}` : `--good-file ${best.id}`;
    console.log('\nTo see what would come back (still changes nothing):');
    console.log(`   node db/undo-rollback.js ${good}`);
    if (last && best.kind === 'file') console.log(`   (or from the fullest backup:  node db/undo-rollback.js --good-file ${best.id} --bad-rev ${last.bad.rev} )`);
  } else console.log('\nNo copy here holds more than the books do now. If work is missing, the copy that has it is older than what this server kept: send this whole print-out.');
  console.log('\nNothing was changed.\n');
} catch (e) { console.error('\n' + e.message + '\n'); process.exitCode = 1; } finally { await pool.end(); }
