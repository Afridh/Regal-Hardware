// Stock from a phone (regalhw.lk/stockup?k=…): a member of staff scans or finds an item, sees what the books
// say, and sends what is really there (a count) or what came or went (add / remove, with why).
// Nobody signs in — the link carries the person's own key, which the shop makes on the Stock take page
// (S.stockers[].key) and can change or switch off at any time. Nothing touches the stock from here: each
// entry waits in S.phoneCounts until someone on a till posts it (or turns it down) on the Stock take page,
// where the money side is booked as any stock take is.
//   GET  /api/stockup/me?k=           { who, shop, products, mine }
//   POST /api/stockup/entry  { k, pid, mode: count|add|remove, qty, reason, note, at }
//   POST /api/stockup/damage { k, pid, qty, reason, sid, note }   a damaged piece to go back to its supplier (3 Dec 2026)
//        It waits in S.phoneDamages. The first till that is signed in takes it (POST /damage/claim, till sign-in —
//        only one till is given it), books it as a damage return, prints its labels and tells the supplier.
import { Router } from 'express';
import { HttpError, asyncHandler } from '../lib/errors.js';
import { booksEdit, regalAuth } from './regal.js';
import { readBooks } from '../services/dues.js';

const r = Router();
const TZ = 'Asia/Colombo';
const stamp = () => new Date().toLocaleString('en-CA', { timeZone: TZ, hour12: false }).replace(',', '').slice(0, 16);
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });
const personOf = (S, k) => { const key = String(k || '').trim(); return key.length >= 12 ? (S.stockers || []).find(p => p && p.key === key && p.active !== false) : null; };
const REASONS = { add: ['Received', 'Found', 'Returned to the shelf', 'Other'], remove: ['Damaged', 'Used in the shop', 'Missing', 'Expired', 'Other'],
  damage: ['Broken in the box', 'Leaking', 'Not working', 'Wrong item sent', 'Short delivered', 'Other'] };

r.get('/me', asyncHandler(async (req, res) => {
  const data = await readBooks(); const S = (data && data.S) || {};
  if (data?.CFG?.features?.stockphone === false) throw new HttpError(403, 'Stock from phones is switched off at this shop');
  const who = personOf(S, req.query.k); if (!who) throw new HttpError(403, 'This link is not for anyone at this shop — ask the shop for yours');
  // who each item was last bought from: the supplier a damaged piece most likely goes back to
  const lastSup = {}; for (const pu of (S.purchases || [])) for (const l of (pu && pu.lines) || []) if (l && l.pid) lastSup[l.pid] = pu.supplierId;
  const suppliers = (S.suppliers || []).filter(s => s && s.active !== false).map(s => ({ id: s.id, name: s.name }));
  const products = (S.products || []).filter(p => p && p.active !== false && p.id > 0).map(p => ({
    id: p.id, name: p.name, code: p.code || '', num: p.num || '', short: p.short || '', barcode: p.barcode || '', barcode2: p.barcode2 || '',
    unit: p.unit || '', cat: p.cat || '', stock: +(+p.stock || 0).toFixed(3), sup: lastSup[p.id] || 0 }));
  const mine = (S.phoneCounts || []).filter(x => x.who === who.id && String(x.at).slice(0, 10) === today()).slice(-60).reverse()
    .map(x => ({ id: x.id, pid: x.pid, name: x.name, mode: x.mode, qty: x.qty, reason: x.reason || '', at: x.at, status: x.status }));
  const dmgWord = { pending: 'pending', taking: 'pending', problem: 'pending', posted: 'posted', dropped: 'rejected' };
  const dmg = (S.phoneDamages || []).filter(x => x.who === who.id && String(x.at).slice(0, 10) === today()).slice(-30).reverse()
    .map(x => ({ id: x.id, pid: x.pid, name: x.name, mode: 'damage', qty: x.qty, reason: x.reason || '', at: x.at, status: dmgWord[x.status] || 'pending', ref: x.ref || '' }));
  const all = dmg.concat(mine).sort((a, b) => String(b.at).localeCompare(String(a.at)));
  res.json({ ok: true, who: { id: who.id, name: who.name }, shop: { name: data.CFG?.shop?.name || '' }, reasons: REASONS, products, suppliers, mine: all });
}));

r.post('/entry', asyncHandler(async (req, res) => {
  const b = req.body || {}, mode = String(b.mode || ''), qty = +b.qty;
  if (!['count', 'add', 'remove'].includes(mode)) throw new HttpError(400, 'Count, add or remove?');
  if (!Number.isFinite(qty) || qty < 0 || (mode !== 'count' && qty <= 0) || qty > 1e6) throw new HttpError(400, 'How many?');
  const data = await readBooks(); const S = (data && data.S) || {};
  if (data?.CFG?.features?.stockphone === false) throw new HttpError(403, 'Stock from phones is switched off at this shop');
  const who = personOf(S, b.k); if (!who) throw new HttpError(403, 'This link is not for anyone at this shop');
  const reason = mode === 'count' ? '' : String(b.reason || '').slice(0, 40);
  if (mode !== 'count' && !reason) throw new HttpError(400, 'Why — received, damaged…?');
  const cid = String(b.cid || '').slice(0, 40);              // the phone's own id for this entry: sent twice, kept once
  let out = null;
  await booksEdit('regal', 'phone ' + who.name, (d) => {
    const S2 = d.S; S2.phoneCounts = Array.isArray(S2.phoneCounts) ? S2.phoneCounts : [];
    if (cid && S2.phoneCounts.some(x => x.cid === cid && x.who === who.id)) { out = { dup: true }; return; }
    const p = (S2.products || []).find(x => x.id === +b.pid && x.active !== false);
    if (!p) throw new HttpError(404, 'That item is not on the list any more');
    const e = { id: 'pc' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), cid, who: who.id, by: who.name, pid: p.id, name: p.name, unit: p.unit || '',
      mode, qty: +qty.toFixed(3), reason, note: String(b.note || '').slice(0, 120), book: +(+p.stock || 0).toFixed(3), at: stamp(), status: 'pending' };
    S2.phoneCounts.push(e);
    if (S2.phoneCounts.length > 3000) S2.phoneCounts = S2.phoneCounts.filter(x => x.status === 'pending').concat(S2.phoneCounts.filter(x => x.status !== 'pending').slice(-1500));
    // one note on the tills per person, kept up to date, rather than one for every item counted
    S2.notif = Array.isArray(S2.notif) ? S2.notif : [];
    const waiting = S2.phoneCounts.filter(x => x.who === who.id && x.status === 'pending').length, nid = 'nstk' + who.id;
    S2.notif = S2.notif.filter(n => n.id !== nid);
    S2.notif.unshift({ id: nid, kind: 'stock', text: `${who.name} sent ${waiting} stock entr${waiting === 1 ? 'y' : 'ies'} from the phone — to post on Stock take`, view: 'stocktake', at: stamp().slice(11), read: false, forApprovers: true });
    S2.notif = S2.notif.slice(0, 60);
    out = { id: e.id, book: e.book };
  }, { full: true });
  res.json({ ok: true, ...out });
}));

/* a damaged piece, from the phone */
r.post('/damage', asyncHandler(async (req, res) => {
  const b = req.body || {}, qty = +b.qty;
  if (!Number.isFinite(qty) || qty <= 0 || qty > 1e6) throw new HttpError(400, 'How many?');
  const reason = String(b.reason || '').slice(0, 40); if (!reason) throw new HttpError(400, 'What is wrong with it?');
  const data = await readBooks(); const S = (data && data.S) || {};
  if (data?.CFG?.features?.stockphone === false) throw new HttpError(403, 'Stock from phones is switched off at this shop');
  const who = personOf(S, b.k); if (!who) throw new HttpError(403, 'This link is not for anyone at this shop');
  const cid = String(b.cid || '').slice(0, 40);
  let out = null;
  await booksEdit('regal', 'phone ' + who.name, (d) => {
    const S2 = d.S; S2.phoneDamages = Array.isArray(S2.phoneDamages) ? S2.phoneDamages : [];
    if (cid && S2.phoneDamages.some(x => x.cid === cid && x.who === who.id)) { out = { dup: true }; return; }
    const p = (S2.products || []).find(x => x.id === +b.pid && x.active !== false);
    if (!p) throw new HttpError(404, 'That item is not on the list any more');
    const sup = (S2.suppliers || []).find(x => x.id === +b.sid && x.active !== false);
    const e = { id: 'pd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), cid, who: who.id, by: who.name, pid: p.id, name: p.name, unit: p.unit || '',
      qty: +qty.toFixed(3), reason, note: String(b.note || '').slice(0, 120), sid: sup ? sup.id : 0, supName: sup ? sup.name : '', at: stamp(), status: 'pending' };
    S2.phoneDamages.push(e);
    if (S2.phoneDamages.length > 600) S2.phoneDamages = S2.phoneDamages.filter(x => x.status !== 'posted' && x.status !== 'dropped').concat(S2.phoneDamages.filter(x => x.status === 'posted' || x.status === 'dropped').slice(-300));
    out = { id: e.id };
  }, { full: true });
  res.json({ ok: true, ...out });
}));

/* a till asks for one: the first to ask has it, so it is booked and its labels printed once */
r.post('/damage/claim', regalAuth, asyncHandler(async (req, res) => {
  const id = String(req.body?.id || ''); if (!id) throw new HttpError(400, 'Which one?');
  let mine = false;
  await booksEdit('regal', 'till ' + (req.regalUser?.name || ''), (d) => {
    const e = (d.S.phoneDamages || []).find(x => x.id === id);
    if (!e || e.status !== 'pending') return;
    e.status = 'taking'; e.takenAt = Date.now(); e.till = String(req.body?.till || '').slice(0, 20); mine = true;
  });
  res.json({ ok: true, mine });
}));

export default r;
