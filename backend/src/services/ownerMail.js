// The owner's day email (8 Dec 2026, the owner: "can we send the owner's messages to the owner's mail — invoices,
// cash borrowing, expenses, all of it").
//
// One email for the whole day: the day's figures, every invoice, payments taken from customers, payments made to
// suppliers, supplier bills, expenses, cash borrowed and lent, and what was changed or deleted. Sent by the server at
// the time set (Settings → Messages → Email → The owner's email, CFG.mail.ownerAt, 21:00 if not set), so it goes
// even on a day nobody closes the till. One row a day in owner_mail_runs, claimed before it goes, so a restart never
// sends twice. The till sends the single events straight away itself (ownerMailNow in frontend/index.html).
import { query } from '../db.js';
import { readBooks } from './dues.js';
import { summaryOf, todayHere } from './summary.js';
import { ownerMails } from '../lib/owners.js';

const TZ = 'Asia/Colombo';
const hhmm = () => new Date().toLocaleTimeString('en-GB', { timeZone: TZ, hour12: false }).slice(0, 5);
const money = (n) => 'Rs ' + (+n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = (s) => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const EXP = { '6010': 'Electricity', '6020': 'Water', '6030': 'Rent', '6040': 'Transport', '6050': 'Repairs', '6060': 'Office',
  '6070': 'Staff expenses', '6080': 'Salaries', '6090': 'Bank charges', '6095': 'Cash short in the drawer' };
export const ownerMailsOf = (CFG) => ownerMails(CFG);   // both owners' emails (lib/owners.js)

let ready = null;
function ensure() {
  if (!ready) ready = query(`CREATE TABLE IF NOT EXISTS owner_mail_runs (day varchar(10) PRIMARY KEY, at timestamptz NOT NULL DEFAULT now(), ok boolean, note varchar(300))`)
    .catch(e => { ready = null; throw e; });
  return ready;
}

/* one section: a heading, a table, a total */
function table(title, head, rows, total) {
  if (!rows.length) return `<h3 style="font-size:16px;margin:22px 0 6px">${esc(title)}</h3><p style="color:#888;margin:0">None.</p>`;
  const th = head.map((h, i) => `<th style="text-align:${i === head.length - 1 ? 'right' : 'left'};padding:6px 10px;border-bottom:2px solid #ddd;font-size:13px;color:#555">${esc(h)}</th>`).join('');
  const tr = rows.map(r => '<tr>' + r.map((c, i) => `<td style="padding:6px 10px;border-bottom:1px solid #eee;vertical-align:top;${i === r.length - 1 ? 'text-align:right;white-space:nowrap' : ''}">${c}</td>`).join('') + '</tr>').join('');
  const tot = total ? `<tr><td colspan="${head.length - 1}" style="padding:8px 10px;text-align:right"><b>Total</b></td><td style="padding:8px 10px;text-align:right;white-space:nowrap"><b>${esc(total)}</b></td></tr>` : '';
  return `<h3 style="font-size:16px;margin:22px 0 6px">${esc(title)} <span style="color:#888;font-weight:400">(${rows.length})</span></h3><table style="border-collapse:collapse;width:100%;font-size:14px">${th ? '<tr>' + th + '</tr>' : ''}${tr}${tot}</table>`;
}

/** The day's email: { subject, html, text } */
export function dayMailOf(data, day) {
  const S = data?.S || {}, CFG = data?.CFG || {};
  const shop = (CFG.shop || {}).name || 'Regal Hardware';
  const cust = (id) => ((S.customers || []).find(c => c.id === id) || {}).name || 'Walk-in';
  const sup = (id) => ((S.suppliers || []).find(s => s.id === id) || {}).name || 'Supplier';
  const bank = (id) => ((S.banks || []).find(b => b.id === +id) || {}).name || '';
  const sum = summaryOf(data, day);
  const on = (x) => String(x?.date || '') === day;

  const bills = (S.sales || []).filter(s => s && on(s) && !s.opening).sort((a, b) => String(a.time || '').localeCompare(String(b.time || '')) || String(a.no).localeCompare(String(b.no)));
  const billRows = bills.map(s => {
    const credit = +(s.credit0 ?? s.balance) || 0;
    const how = s.cancelled ? '<b style="color:#a31d24">cancelled</b>' : +s.total < 0 ? 'return' : credit > 0.005 ? `credit ${esc(money(credit))}` : (s.pays || []).map(p => String(p.method || '').toLowerCase()).filter(Boolean).join(' + ') || 'cash';
    return [`${esc(s.no)}<div style="color:#888;font-size:12px">${esc(s.time || '')}</div>`, esc(cust(s.customerId)), esc(s.by || ''), esc((s.lines || []).length) + ' item' + ((s.lines || []).length === 1 ? '' : 's'), how, esc(money(s.total))];
  });
  const billTotal = bills.filter(s => !s.cancelled).reduce((a, s) => a + (+s.total || 0), 0);

  const ins = (S.payments || []).filter(p => p && p.dir === 'IN' && on(p));
  const inRows = ins.map(p => [esc(p.no), esc(cust(p.customerId)), esc(String(p.method || '').toLowerCase() + (p.method === 'CHEQUE' && p.ref ? ' ' + p.ref : '') + (p.bank ? ' · ' + bank(p.bank) : '')), esc(p.by || ''), esc(money(p.amount))]);
  const outs = (S.payments || []).filter(p => p && !p.dir && p.supplierId && on(p));
  const outRows = outs.map(p => [esc(p.no), esc(sup(p.supplierId)), esc((p.lines || []).map(l => l.method === 'CHEQUE' ? `cheque ${l.no || ''}${l.date && l.date !== day ? ' dated ' + l.date : ''}` : String(l.method || '').toLowerCase()).join(' + ')), esc(p.paidBy || ''), esc(money(p.total))]);
  const purs = (S.purchases || []).filter(p => p && on(p) && !p.opening);
  const purRows = purs.map(p => [esc(p.no), esc(sup(p.supplierId)), esc(p.supInv || (p.onNote ? 'on a delivery note' : '')), esc(p.amountOnly && !(p.lines || []).length ? 'by invoice total' : (p.lines || []).length + ' line' + ((p.lines || []).length === 1 ? '' : 's')), esc(money(p.total))]);
  const exps = (S.expenses || []).filter(e => e && on(e));
  const expRows = exps.map(e => [esc(e.no), esc(EXP[e.cat] || e.cat), esc(e.desc || ''), esc(String(e.method || '').toLowerCase() + (e.by ? ' · ' + e.by : '')), esc(money(e.amount))]);

  const people = S.circle || [];
  const circ = (S.journal || []).filter(j => j && j.ref === 'CIRCLE' && on(j));
  const circRows = circ.map(j => {
    const l = (j.lines || []).find(x => x.ac === '2150' && x.party) || {};
    const p = people.find(x => x.id === (l.party || {}).id) || {};
    const amt = +(l.dr || l.cr) || 0, out = +l.dr > 0;
    return [esc(p.name || '—'), esc(j.desc || '') + (j.why ? `<div style="color:#888;font-size:12px">${esc(j.why)}</div>` : ''), esc(j.method === 'BANK' ? 'bank' : 'cash'), esc(j.by || ''), `<span style="color:${out ? '#a31d24' : '#1f7a46'}">${out ? '−' : '+'}${esc(money(amt))}</span>`];
  });
  const owedOut = people.reduce((a, p) => { let d = 0, c = 0; for (const j of S.journal || []) for (const l of j.lines || []) if (l.ac === '2150' && l.party && l.party.type === 'X' && l.party.id === p.id) { d += +l.dr || 0; c += +l.cr || 0; } return a + Math.max(0, c - d); }, 0);

  // changed or deleted: the trail's own words, for the things that move money after the fact
  const CHG = /changed|deleted|cancelled|moved to|taken back|re-made|refund/i;
  const chg = (S.trail || []).filter(t => t && t.date === day && (['billEdit', 'billRemade', 'billCancelled', 'cashRefund'].includes(t.kind) || (t.kind === 'other' && CHG.test(t.what || ''))));
  const chgRows = chg.slice(0, 80).map(t => [esc(t.time || ''), esc(t.what || ''), esc(t.by || ''), t.amount != null ? esc(money(t.amount)) : '']);

  const fig = [['Bills', sum.bills], ['Sales', sum.sales], ['Cash', sum.cash], ['On credit', sum.credit], ['Profit', sum.profit],
    ['Collected from customers', sum.collected], ['Paid to suppliers', money(outs.reduce((a, p) => a + (+p.total || 0), 0))], ['Expenses', sum.expenses],
    ['Drawer', sum.drawer], ['Customers owe', sum.outstanding], ['The shop owes the circle', money(owedOut)]];
  const figHtml = '<table style="border-collapse:collapse;font-size:15px">' + fig.map(([k, v]) => `<tr><td style="padding:3px 18px 3px 0;color:#666">${esc(k)}</td><td style="padding:3px 0"><b>${esc(v)}</b></td></tr>`).join('') + '</table>';

  const html = `<div style="font:14px/1.5 Arial,Helvetica,sans-serif;color:#1d1b1c;max-width:860px">
    <h2 style="font-size:20px;margin:0 0 4px">${esc(shop)}: the day, ${esc(day)}</h2>
    <p style="color:#888;margin:0 0 14px">Everything that happened in the shop today.</p>
    ${figHtml}
    ${table('Invoices', ['Bill', 'Customer', 'By', 'Items', 'How', 'Amount'], billRows, money(billTotal))}
    ${table('Payments taken from customers', ['Receipt', 'Customer', 'How', 'By', 'Amount'], inRows, money(ins.reduce((a, p) => a + (+p.amount || 0), 0)))}
    ${table('Payments made to suppliers', ['Voucher', 'Supplier', 'How', 'By', 'Amount'], outRows, money(outs.reduce((a, p) => a + (+p.total || 0), 0)))}
    ${table('Supplier bills entered', ['Entered as', 'Supplier', 'Their invoice', 'What', 'Amount'], purRows, money(purs.reduce((a, p) => a + (+p.total || 0), 0)))}
    ${table('Expenses', ['No', 'Category', 'For', 'Paid · by', 'Amount'], expRows, money(exps.reduce((a, e) => a + (+e.amount || 0), 0)))}
    ${table('Cash borrowed and lent', ['Who', 'What happened', 'Through', 'By', 'Amount'], circRows, '')}
    ${table('Changed or deleted', ['Time', 'What', 'By', 'Amount'], chgRows, '')}
    <p style="color:#888;font-size:12px;margin-top:24px">${esc(shop)} · sent by the shop's server. Who gets this: Settings → Shop details → Owners. When: Settings → Messages → Email.</p></div>`;

  const line = (r) => r.map(c => String(c).replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim()).join(' | ');
  const part = (t, rows) => `\n${t} (${rows.length})\n` + (rows.length ? rows.map(line).join('\n') : 'None.');
  const text = `${shop}: the day, ${day}\n\n` + fig.map(([k, v]) => `${k}: ${v}`).join('\n')
    + part('Invoices', billRows) + part('Payments taken from customers', inRows) + part('Payments made to suppliers', outRows)
    + part('Supplier bills entered', purRows) + part('Expenses', expRows) + part('Cash borrowed and lent', circRows) + part('Changed or deleted', chgRows);
  return { subject: `${shop}: the day, ${day} · sales ${sum.sales} · ${sum.bills} bills`, html, text };
}

/** Send the day's email now (by hand from Settings, or by the timer). */
export async function sendDayMail(data, day, { transport, fromOf }) {
  const CFG = data?.CFG || {}, cfg = CFG.mail || {};
  if (!cfg.host || !cfg.user || !cfg.pass) throw new Error('Email is not set up (Settings → Messages → Email)');
  const to = ownerMailsOf(CFG);
  if (!to.length) throw new Error('No owner\'s email (Settings → Shop details → Owners)');
  const m = dayMailOf(data, day);
  await transport(cfg).sendMail({ from: fromOf(cfg, CFG.shop || {}), to: to.join(', '), subject: m.subject, text: m.text, html: m.html });
  return to;
}

/** The timer: once a day, at the time set, if it is switched on. */
export async function ownerMailTick(mailer) {
  const data = await readBooks(); if (!data) return;
  const cfg = (data.CFG || {}).mail || {};
  if (cfg.ownerDay === false || !cfg.host || !ownerMailsOf(data.CFG).length) return;
  const day = todayHere(), at = /^\d\d:\d\d$/.test(String(cfg.ownerAt || '')) ? cfg.ownerAt : '21:00';
  if (hhmm() < at) return;
  await ensure();
  const { rows: [had] } = await query(`SELECT day FROM owner_mail_runs WHERE day = $1`, [day]);
  if (had) return;
  await query(`INSERT INTO owner_mail_runs (day) VALUES ($1)`, [day]);
  try { await sendDayMail(data, day, mailer); await query(`UPDATE owner_mail_runs SET ok = true WHERE day = $1`, [day]); }
  catch (e) { await query(`UPDATE owner_mail_runs SET ok = false, note = $1 WHERE day = $2`, [String(e.message || e).slice(0, 300), day]); }
}
