// Deep scan for missing products. Look only: it writes nothing.
//
//   node db/scan-products.js                  everything
//   node db/scan-products.js "conduit tee"    and where this item is, or was
//
// 14 Dec 2026, the owner: "some products are missing — please do a deep scan". An item can be missing from the till
// in several ways, and this looks for all of them:
//   1. gone from the books: on an older copy (the saved copies in books_history AND every backup file in db/backups,
//      which reach back up to 60 days) and not on the books now under any number — with the last copy that had it, the
//      copy that went without it and who saved that one, and its stock and price then
//   2. written over: the same item number now holds a different item (its old code and name are nowhere now)
//   3. on bills, purchases, quotations or stock movements but not on the books (lines that point at an item gone)
//   4. on the books but not showing: switched off, hidden, kept off the web shop, no name, or sharing a code or barcode
//      with another item (a search finds only one of them)
//   5. the till's own log of items deleted, and how the number of items changed copy by copy (a sudden drop)
// Works on MySQL (register.lk) and PostgreSQL. Copies are read one at a time: the host is small.
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool, query } from '../src/db.js';

const KEY = 'regal';
const here = path.dirname(fileURLToPath(import.meta.url));
const asDoc = d => (typeof d === 'string' ? JSON.parse(d) : d);
const norm = s => String(s ?? '').toLowerCase().replace(/[‘’'"]/g, '').replace(/\s+/g, ' ').trim();
const hay = p => norm([p.name, p.code, p.short, p.num, p.barcode, p.barcode2, p.cat].join(' '));
const keyOf = p => (p.code ? 'c:' + norm(p.code) : 'n:' + norm(p.name));
const label = p => `${p.name || '(no name)'}  [code ${p.code || '-'} · No. ${p.num || '-'} · id ${p.id}]`;
const money = n => 'Rs ' + (+n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const when = d => String(d || '').replace('T', ' ').slice(0, 16);
const words = norm(process.argv.slice(2).join(' ')).split(' ').filter(Boolean);
const wanted = p => !words.length || words.every(w => hay(p).includes(w));
const LIM = words.length ? 500 : 300;
const head = t => console.log(`\n==== ${t} ${'='.repeat(Math.max(3, 90 - t.length))}`);

async function main() {
  const { rows: [cur] } = await query(`SELECT rev, data FROM books WHERE key = $1`, [KEY]);
  if (!cur) { console.log('No books here.'); return; }
  const S = asDoc(cur.data).S || {}, products = S.products || [];
  const now = new Map(products.map(p => [p.id, p]));
  const nowKeys = new Set(products.map(keyOf)), nowNames = new Set(products.map(p => norm(p.name)));
  const onNow = p => nowKeys.has(keyOf(p)) || nowNames.has(norm(p.name));     // there under any number
  console.log(`The books are at save ${cur.rev}: ${products.length} items, ${products.filter(p => p.active === false).length} switched off.`);
  if (words.length) {
    const f = products.filter(wanted);
    console.log(`\n"${words.join(' ')}" on the books now: ${f.length}`);
    for (const p of f.slice(0, 40)) console.log(`  ${p.active === false ? 'SWITCHED OFF ' : p.hidden ? 'HIDDEN       ' : 'on the till  '}${label(p)}  stock ${p.stock ?? '-'}  ${money(p.retail)}`);
  }

  // ---- every older copy, oldest first: the saved copies and the backup files, in time order
  const copies = [];
  const { rows: hist } = await query(`SELECT id, rev, saved_by, saved_at FROM books_history WHERE key = $1 ORDER BY id`, [KEY]);
  for (const h of hist) copies.push({ src: 'saved copy', at: new Date(h.saved_at).toISOString(), rev: +h.rev, by: h.saved_by, load: async () => (await query(`SELECT data FROM books_history WHERE id = $1`, [h.id])).rows[0].data });
  const dir = path.join(here, 'backups');
  if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) {
    if (!/^books-.*\.json$/.test(f) || f === 'books-latest.json') continue;
    const fp = path.join(dir, f), st = fs.statSync(fp);
    const m = /(\d{4}-\d{2}-\d{2})T(\d{2})-(\d{2})-(\d{2})/.exec(f);
    copies.push({ src: 'backup ' + f, at: m ? `${m[1]}T${m[2]}:${m[3]}:${m[4]}Z` : st.mtime.toISOString(), rev: null, by: '', load: async () => JSON.parse(fs.readFileSync(fp, 'utf8')) });
  }
  copies.sort((a, b) => a.at.localeCompare(b.at));
  console.log(`\nReading ${copies.length} older copies (${hist.length} saved copies, ${copies.length - hist.length} backup files)${copies.length ? `, from ${when(copies[0].at)} to ${when(copies.at(-1).at)}` : ''}.`);

  const ever = new Map();        // key → what the item was the last time it was seen, and when
  const idWas = new Map();       // id → the items that id has held
  const counts = []; let unread = 0, sample = 0, prevKeys = null;
  for (const c of copies) {
    let list;
    try { const d = asDoc(await c.load()); if (c.rev == null) c.rev = d?.rev ?? null; list = (d?.S || d?.data?.S || {}).products; if (!Array.isArray(list)) throw 0 }
    catch { unread++; continue }
    if (list.length < 100) { sample++; continue }      // a copy holding only sample items, not the shop's
    counts.push({ c, n: list.length });
    const keys = new Set();
    for (const p of list) {
      const k = keyOf(p); keys.add(k);
      const x = ever.get(k) || { first: c }; Object.assign(x, { p, last: c }); delete x.went; ever.set(k, x);
      const ids = idWas.get(p.id) || new Map(); ids.set(k, p); idWas.set(p.id, ids);
    }
    if (prevKeys) for (const k of prevKeys) if (!keys.has(k)) { const x = ever.get(k); if (x && !x.went) x.went = c }
    prevKeys = keys;
  }
  if (unread) console.log(`${unread} copies could not be read and were skipped.`);
  if (sample) console.log(`${sample} copies held fewer than 100 items (sample data, not the shop's) and were left out.`);

  // 1. gone from the books
  const gone = [...ever.values()].filter(x => !onNow(x.p) && wanted(x.p)).sort((a, b) => String(b.last.at).localeCompare(String(a.last.at)));
  head(`1. On an older copy, not on the books now under any number — ${gone.length}`);
  for (const x of gone.slice(0, LIM)) {
    console.log(`  ${label(x.p)}  stock then ${x.p.stock ?? '-'} · ${money(x.p.retail)}${x.p.active === false ? ' · was switched off' : ''}`);
    console.log(`      last on ${x.last.src} ${when(x.last.at)}${x.last.rev != null ? ' (save ' + x.last.rev + ')' : ''}${x.went ? ` · gone on ${x.went.src} ${when(x.went.at)}${x.went.rev != null ? ' (save ' + x.went.rev + ')' : ''}${x.went.by ? ' by ' + x.went.by : ''}` : ''}`);
  }
  if (gone.length > LIM) console.log(`  … and ${gone.length - LIM} more`);

  // 2. written over: the same number now holds another item
  const over = [];
  for (const [id, ks] of idWas) { const p = now.get(id); if (!p) continue;
    for (const [k, old] of ks) if (k !== keyOf(p) && norm(old.name) !== norm(p.name) && !onNow(old) && (wanted(old) || wanted(p))) over.push({ old, p }) }
  head(`2. Written over — the item number now holds a different item — ${over.length}`);
  for (const x of over.slice(0, LIM)) console.log(`  id ${x.p.id}: was ${x.old.name} [code ${x.old.code || '-'}], now ${x.p.name} [code ${x.p.code || '-'}]`);

  // 3. lines that point at an item not on the books
  const orphan = new Map();
  const note = (pid, name, where, date, qty) => { if (pid == null || pid === '__open__' || now.has(pid)) return;
    const o = orphan.get(pid) || { pid, names: new Set(), where: new Map(), last: '', qty: 0 }; if (name) o.names.add(name);
    o.where.set(where, (o.where.get(where) || 0) + 1); if (String(date || '') > o.last) o.last = String(date || ''); o.qty += +qty || 0; orphan.set(pid, o) };
  for (const s of S.sales || []) for (const l of s.lines || []) if (!l.open) note(l.pid, l.name, 'bills', s.date, l.qty);
  for (const s of S.purchases || []) for (const l of s.lines || []) note(l.pid, l.name || l.desc, 'purchases', s.date, l.qty);
  for (const s of S.docs || []) for (const l of s.lines || []) if (!l.open) note(l.pid, l.name, 'quotations / notes', s.date, l.qty);
  for (const s of S.heldBills || []) for (const l of s.lines || []) if (!l.open) note(l.pid, l.name, 'held bills', s.date, l.qty);
  for (const m of S.movements || []) note(m.pid, m.name, 'stock movements', m.date, 0);
  for (const s of S.orders || []) for (const l of s.lines || s.items || []) note(l.pid, l.name, 'orders', s.date, l.qty);
  const orph = [...orphan.values()].map(o => { const seen = [...ever.values()].find(x => idWas.get(o.pid)?.has(keyOf(x.p))); return { ...o, seen } })
    .filter(o => !words.length || words.every(w => norm([...o.names].join(' ') + ' ' + (o.seen ? hay(o.seen.p) : '')).includes(w)))
    .sort((a, b) => b.last.localeCompare(a.last));
  head(`3. On bills / purchases / quotations / stock movements, not on the books — ${orph.length}`);
  for (const o of orph.slice(0, LIM)) console.log(`  id ${o.pid}: ${[...o.names].slice(0, 2).join(' / ') || (o.seen ? o.seen.p.name : '(no name on the lines)')} · ${[...o.where].map(([w, n]) => n + ' ' + w).join(', ')} · last ${o.last || '-'}${o.qty ? ' · qty on bills ' + +o.qty.toFixed(3) : ''}`);

  // 4. on the books but not showing
  const off = products.filter(p => p.active === false && wanted(p)), hid = products.filter(p => p.active !== false && p.hidden && wanted(p));
  const listMode = S.web?.settings?.listMode;
  const noWeb = products.filter(p => p.active !== false && !p.hidden && (listMode === 'selected' ? p.web !== true : p.web === false) && wanted(p));
  const noName = products.filter(p => !String(p.name || '').trim());
  head(`4. On the books but not showing`);
  console.log(`  Switched off (not on the till): ${off.length}${off.filter(p => +p.stock > 0).length ? ` — ${off.filter(p => +p.stock > 0).length} of them still have stock` : ''}`);
  for (const p of off.sort((a, b) => (+b.stock || 0) - (+a.stock || 0)).slice(0, LIM)) console.log(`    ${label(p)}  stock ${p.stock ?? '-'}`);
  console.log(`  Hidden: ${hid.length}`); for (const p of hid.slice(0, LIM)) console.log(`    ${label(p)}`);
  console.log(`  Kept off the web shop (on the till): ${noWeb.length}${listMode === 'selected' ? ' — the web shop lists only items ticked for it' : ''}`);
  if (words.length) for (const p of noWeb.slice(0, 40)) console.log(`    ${label(p)}`);
  if (noName.length) { console.log(`  With no name (cannot be found by searching): ${noName.length}`); for (const p of noName.slice(0, 60)) console.log(`    ${label(p)}`) }
  for (const [f, what] of [['code', 'code'], ['barcode', 'barcode'], ['num', 'item No.']]) {
    const by = new Map(); for (const p of products) { const v = norm(p[f]); if (!v) continue; by.set(v, [...(by.get(v) || []), p]) }
    const dup = [...by].filter(([, ps]) => ps.length > 1 && ps.some(wanted));
    if (dup.length) { console.log(`  Sharing one ${what} (scanning or typing it finds only one): ${dup.length}`); for (const [v, ps] of dup.slice(0, 80)) console.log(`    ${what} ${v}: ${ps.map(p => p.name + (p.active === false ? ' (off)' : '')).join(' | ')}`) }
  }

  // 5. the till's log, and the number of items copy by copy
  const log = (S.trail || []).filter(t => /^Product (deleted|taken off the till)|deleted .*item|item.*deleted/i.test(String(t.what || t.text || '')) && (!words.length || words.every(w => norm(t.what || t.text).includes(w))));
  head(`5. The till's log of items deleted or taken off — ${log.length}`);
  for (const t of log.slice(-LIM)) console.log(`  ${t.date || ''} ${t.time || ''}  ${t.who || t.by || t.user || ''}  ${t.what || t.text}`);
  const drops = []; for (let i = 1; i < counts.length; i++) { const d = counts[i].n - counts[i - 1].n; if (d <= -3) drops.push({ ...counts[i], d, from: counts[i - 1].n }) }
  const lastCount = counts.at(-1)?.n; if (lastCount != null && products.length - lastCount <= -3) drops.push({ c: { src: 'the books now', at: new Date().toISOString(), rev: cur.rev }, d: products.length - lastCount, n: products.length, from: lastCount });
  console.log(`\n  Number of items, oldest copy → now: ${counts[0]?.n ?? '-'} → ${products.length}. Falls of 3 or more in one step: ${drops.length}`);
  for (const x of drops.slice(-60)) console.log(`    ${when(x.c.at)}  ${x.c.src}${x.c.rev != null ? ' (save ' + x.c.rev + ')' : ''}${x.c.by ? ' by ' + x.c.by : ''}: ${x.from} → ${x.n} (${x.d})`);

  // the whole list, for a spreadsheet and for putting items back
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [['what', 'id', 'code', 'No.', 'name', 'category', 'stock then', 'retail', 'wholesale', 'cost', 'last seen', 'gone on', 'gone by'].join(',')];
  for (const x of gone) csv.push(['gone', x.p.id, x.p.code, x.p.num, x.p.name, x.p.cat, x.p.stock, x.p.retail, x.p.wholesale, x.p.cost, when(x.last.at), x.went ? when(x.went.at) : '', x.went?.by || ''].map(q).join(','));
  for (const x of over) csv.push(['written over', x.old.id, x.old.code, x.old.num, x.old.name, x.old.cat, x.old.stock, x.old.retail, x.old.wholesale, x.old.cost, '', 'now ' + x.p.name, ''].map(q).join(','));
  for (const o of orph) csv.push(['on old lines only', o.pid, '', '', [...o.names].join(' / '), '', '', '', '', '', o.last, '', ''].map(q).join(','));
  for (const p of off) csv.push(['switched off', p.id, p.code, p.num, p.name, p.cat, p.stock, p.retail, p.wholesale, p.cost, '', '', ''].map(q).join(','));
  let out = '';
  if (csv.length > 1) { try { fs.mkdirSync(dir, { recursive: true }); out = path.join(dir, `missing-products-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.csv`); fs.writeFileSync(out, '﻿' + csv.join('\r\n')) } catch { out = '' } }

  head('Summary');
  console.log(`  Gone from the books: ${gone.length} · written over: ${over.length} · on old lines only: ${orph.length} · switched off: ${off.length} · hidden: ${hid.length}`);
  if (out) console.log(`  The whole list (${csv.length - 1} rows) is in ${path.relative(path.join(here, '..'), out)} — open it in Excel.`);
  console.log('  This scan changed nothing in the books. To bring an item back, send the list to Claude: it is taken from the copy that last had it.');
}
main().catch(e => { console.error(e.message || e); process.exitCode = 1 }).finally(() => pool.end && pool.end());
