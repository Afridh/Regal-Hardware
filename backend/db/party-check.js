// Why a customer's or supplier's outstanding does not add up. Look only: it writes nothing.
//
//   node db/party-check.js "hisham"
//
// 14 Dec 2026, the owner: "Hisham Electrical outstanding is confused". The outstanding is shown from two places that
// should agree: the account in the books (the customer list, the side list, statements) and the bills still unpaid
// (each bill's balance). This prints both for every customer and supplier whose name has the words given, what the
// account holds that no bill explains, the bills whose balance does not follow from the entries, and a statement with
// the running balance. Phone numbers are not printed. Works on MySQL (register.lk) and PostgreSQL.
import 'dotenv/config';
import { pool, query } from '../src/db.js';

const r2 = n => +(+n || 0).toFixed(2);
const fmt = n => (n < 0 ? '-' : '') + 'Rs ' + Math.abs(r2(n)).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pad = (s, n) => String(s ?? '').slice(0, n).padEnd(n);
const lpad = (s, n) => String(s ?? '').padStart(n);

async function main() {
  const words = process.argv.slice(2).join(' ').toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) { console.log('Give part of the name, e.g.  node db/party-check.js "hisham"'); return; }
  const { rows: [cur] } = await query(`SELECT rev, data FROM books WHERE key = $1`, ['regal']);
  if (!cur) { console.log('No books here.'); return; }
  const S = (typeof cur.data === 'string' ? JSON.parse(cur.data) : cur.data).S || {};
  const J = S.journal || [];
  const hit = x => x && words.every(w => String(x.name || '').toLowerCase().includes(w));
  const custs = (S.customers || []).filter(hit), sups = (S.suppliers || []).filter(hit);
  console.log(`The books are at save ${cur.rev}. Looking for "${words.join(' ')}": ${custs.length} customer(s), ${sups.length} supplier(s).`);
  for (const c of custs) customer(S, J, c);
  for (const s of sups) supplier(S, J, s);
  if (!custs.length && !sups.length) {
    const near = [...(S.customers || []), ...(S.suppliers || [])].filter(x => words.some(w => String(x.name || '').toLowerCase().includes(w))).map(x => x.name);
    console.log(near.length ? 'Names with some of those words: ' + near.slice(0, 20).join(' · ') : 'No name has those words.');
  }
}

// every entry on one account of one party, oldest first, with what it did
function entries(J, ac, type, id) {
  const out = [];
  for (const j of J) { let dr = 0, cr = 0;
    for (const l of j.lines || []) if (l.ac === ac && l.party && l.party.type === type && l.party.id === id) { dr += +l.dr || 0; cr += +l.cr || 0 }
    if (dr || cr) out.push({ date: j.date, desc: String(j.desc || '').replace(/<[^>]*>/g, ''), ref: String(j.ref ?? ''), dr: r2(dr), cr: r2(cr), no: j.no }) }
  return out;
}

function customer(S, J, c) {
  console.log(`\n=================== CUSTOMER  ${c.name}  (no. ${c.id}${c.code ? ', ' + c.code : ''}) ===================`);
  const E = entries(J, '1100', 'C', c.id);
  const led = r2(E.reduce((a, e) => a + e.dr - e.cr, 0));
  const all = (S.sales || []).filter(s => s.customerId === c.id), byNo = new Map(all.map(s => [String(s.no), s]));
  const live = all.filter(s => !s.cancelled && !s.voided);
  const open = live.filter(s => +s.balance > 0.005);
  const billsLeft = r2(open.reduce((a, s) => a + +s.balance, 0));
  const negBal = live.filter(s => +s.balance < -0.005);
  let held = 0; for (const j of J) for (const l of j.lines || []) if (l.ac === '2050' && l.party && l.party.type === 'C' && l.party.id === c.id) held += (+l.cr || 0) - (+l.dr || 0);
  held = r2(held);
  console.log(`  The account in the books (customer list, statement) .... ${fmt(led)}`);
  console.log(`  Unpaid bills — ${lpad(open.length, 3)} ........................................ ${fmt(billsLeft)}`);
  console.log(`  Difference (account − unpaid bills) .......................... ${fmt(led - billsLeft)}`);
  console.log(`  Paid in advance / overpaid, held as their credit (2050) ...... ${fmt(held)}${c.advance ? `   (the customer card says ${fmt(c.advance)})` : ''}`);
  console.log(`  What they really owe (account − credit held) ................. ${fmt(led - held)}`);
  if (c.limit != null) console.log(`  Credit limit ${fmt(c.limit)}`);
  if (negBal.length) console.log(`  ! ${negBal.length} bill(s) with a balance below zero: ${negBal.map(s => s.no + ' ' + fmt(s.balance)).join(', ')}`);

  // each bill: what the account was told for it, and what the bill itself says is left
  const inAc = new Map(), other = [];
  for (const e of E) { if (byNo.has(e.ref)) inAc.set(e.ref, r2((inAc.get(e.ref) || 0) + e.dr - e.cr)); else other.push(e) }
  const odd = [];
  for (const s of all) {
    const told = inAc.get(String(s.no)) || 0, start = s.credit0 != null ? +s.credit0 : r2((+s.total || 0) - (+s.paid0 ?? +s.paid ?? 0));
    if (s.cancelled || s.voided) { if (Math.abs(told) > 0.005) odd.push([s, `cancelled, but ${fmt(told)} of it is still in the account`]); continue }
    if (Math.abs(told - start) > 0.005 && !(s.returnOf && Math.abs(told) < 0.005)) odd.push([s, `bill left ${fmt(start)} owing when made; the account was told ${fmt(told)}`]);
  }
  const paidAc = r2(other.reduce((a, e) => a + e.cr - e.dr, 0));
  const paidBills = r2(live.reduce((a, s) => a + Math.max(0, (s.credit0 != null ? +s.credit0 : 0) - Math.max(0, +s.balance || 0)), 0));
  console.log(`\n  Not bills (payments, returns, previous balance, corrections): take off ${fmt(paidAc)}`);
  console.log(`  Set against bills (bills marked paid after they were made): ${fmt(paidBills)}`);
  if (Math.abs(paidAc - paidBills) > 0.005) console.log(`  -> ${fmt(Math.abs(paidAc - paidBills))} ${paidAc > paidBills ? 'was paid or credited but not set against any bill (the bills still show it owing)' : 'is marked paid on bills with no payment behind it in the account'}`);
  if (odd.length) { console.log(`\n  Bills where the account and the bill differ — ${odd.length}:`); for (const [s, why] of odd.slice(0, 60)) console.log(`    ${pad(s.no, 10)} ${pad(s.date, 10)} total ${lpad(fmt(s.total), 16)}  now owing ${lpad(fmt(s.balance), 15)}  ${why}`) }
  if (open.length) { console.log(`\n  Unpaid bills:`); for (const s of open.sort((a, b) => String(a.date).localeCompare(String(b.date)))) console.log(`    ${pad(s.no, 10)} ${pad(s.date, 10)} total ${lpad(fmt(s.total), 16)}  paid ${lpad(fmt(s.paid), 15)}  owing ${lpad(fmt(s.balance), 15)}`) }
  const rv = (S.payments || []).filter(p => p.customerId === c.id && p.dir !== 'OUT');
  if (rv.length) { console.log(`\n  Payments taken — ${rv.length}:`); for (const p of rv.slice(-40)) console.log(`    ${pad(p.no, 10)} ${pad(p.date, 10)} ${lpad(fmt(p.amount), 16)} ${pad(p.method, 7)}${+p.advance > 0 ? ' kept as credit ' + fmt(p.advance) : ''}${p.deleted || p.void ? ' (DELETED)' : ''}${(p.against || []).length ? ' against ' + p.against.join(',') : ''}`) }
  statement(E);
}

function supplier(S, J, s) {
  console.log(`\n=================== SUPPLIER  ${s.name}  (no. ${s.id}) ===================`);
  const E = entries(J, '2100', 'S', s.id);
  const led = r2(E.reduce((a, e) => a + e.cr - e.dr, 0));
  const all = (S.purchases || []).filter(p => p.supplierId === s.id), byNo = new Map(all.map(p => [String(p.no), p]));
  const posted = all.filter(p => !(p.onNote && !p.invoiced));
  const left = p => r2((+p.total || 0) - (+p.paid || 0));
  const open = posted.filter(p => left(p) > 0.005), billsLeft = r2(open.reduce((a, p) => a + left(p), 0));
  console.log(`  The account in the books (side list, Outstanding tile) ...... ${fmt(led)}`);
  console.log(`  Unpaid bills — ${lpad(open.length, 3)} ........................................ ${fmt(billsLeft)}`);
  console.log(`  Difference (account − unpaid bills) .......................... ${fmt(led - billsLeft)}`);
  const pend = (S.cheques || []).filter(c => c.dir === 'ISSUED' && (c.supplierId === s.id || c.party === s.name) && ['ISSUED', 'PRINTED'].includes(c.status));
  if (pend.length) console.log(`  Cheques given, not passed yet — ${pend.length}: ${fmt(pend.reduce((a, c) => a + +c.amount, 0))} (${pend.map(c => c.no + ' ' + c.date).join(', ')})`);
  const inAc = new Map(), other = [];
  for (const e of E) { if (byNo.has(e.ref)) inAc.set(e.ref, r2((inAc.get(e.ref) || 0) + e.cr - e.dr)); else other.push(e) }
  const off = posted.map(p => ({ p, ac: r2(inAc.get(String(p.no)) || 0) })).filter(x => Math.abs(x.ac - (+x.p.total || 0)) > 0.005);
  const paidAc = r2(other.reduce((a, e) => a + e.dr - e.cr, 0)), paidBills = r2(posted.reduce((a, p) => a + (+p.paid || 0), 0));
  console.log(`\n  Not bills (payments, returns, cheques, corrections): take off ${fmt(paidAc)}`);
  console.log(`  Marked paid on the bills: ${fmt(paidBills)}`);
  if (Math.abs(paidAc - paidBills) > 0.005) console.log(`  -> ${fmt(Math.abs(paidAc - paidBills))} ${paidAc > paidBills ? 'was paid or credited but not set against any bill' : 'is marked paid on bills with no payment behind it in the account'}`);
  if (off.length) { console.log(`\n  Bills whose amount in the account is not the bill's own — ${off.length}:`); for (const x of off.slice(0, 60)) console.log(`    ${pad(x.p.supInv || x.p.no, 14)} ${pad(x.p.no, 10)} ${pad(x.p.date, 10)} bill ${lpad(fmt(x.p.total), 16)}  in the account ${lpad(fmt(x.ac), 16)}${x.p.onNote && !x.p.invoiced ? '  (delivery note)' : ''}${(x.p.edits || []).length ? '  changed ' + x.p.edits.length + 'x' : ''}`) }
  if (open.length) { console.log(`\n  Unpaid bills:`); for (const p of open.sort((a, b) => String(a.date).localeCompare(String(b.date)))) console.log(`    ${pad(p.supInv || p.no, 14)} ${pad(p.no, 10)} ${pad(p.date, 10)} total ${lpad(fmt(p.total), 16)}  paid ${lpad(fmt(p.paid), 15)}  owing ${lpad(fmt(left(p)), 15)}`) }
  statement(E.map(e => ({ ...e, dr: e.cr, cr: e.dr })));
}

// the account line by line, with the running balance (adds = owed more, takes off = owed less)
function statement(E) {
  console.log(`\n  The account, line by line (last 80 of ${E.length}):`);
  console.log(`    ${pad('Date', 10)} ${pad('Ref', 12)} ${pad('What', 46)} ${lpad('Adds', 14)} ${lpad('Takes off', 14)} ${lpad('Balance', 16)}`);
  let run = 0; const rows = E.map(e => { run = r2(run + e.dr - e.cr); return { ...e, run } });
  for (const e of rows.slice(-80)) console.log(`    ${pad(e.date, 10)} ${pad(e.ref, 12)} ${pad(e.desc, 46)} ${lpad(e.dr ? fmt(e.dr) : '', 14)} ${lpad(e.cr ? fmt(e.cr) : '', 14)} ${lpad(fmt(e.run), 16)}`);
}

main().catch(e => { console.error(e); process.exitCode = 1 }).finally(() => pool.end());
