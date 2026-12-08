// Files the till attaches to things — the letter or photo of a quotation request, the signed copy of
// what was submitted — and email going out with them.  Files live here (bytea), the books only
// hold signed links, so the shared document stays small.
import { Router } from 'express';
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { query } from '../db.js';
import { HttpError, asyncHandler } from '../lib/errors.js';
import { regalAuth } from './regal.js';
import { readBooks } from '../services/dues.js';
import { sendDayMail, ownerMailTick } from '../services/ownerMail.js';

const r = Router();
const secret = () => process.env.JWT_SECRET || 'regal';
const sig = id => crypto.createHmac('sha256', secret()).update('file|' + id).digest('hex').slice(0, 20);
export const fileUrl = id => `/api/files/${id}?k=${sig(id)}`;
const ALLOWED = /^(image\/(jpeg|png|webp|gif)|application\/pdf|application\/msword|application\/vnd\.openxmlformats-officedocument\.(wordprocessingml\.document|spreadsheetml\.sheet)|application\/vnd\.ms-excel|text\/plain)$/;

let ready = null;
export function ensure() {
  if (!ready) ready = query(`CREATE TABLE IF NOT EXISTS files (
    id bigserial PRIMARY KEY, kind varchar(20) NOT NULL, ref varchar(40) NOT NULL, name varchar(200) NOT NULL, mime varchar(100) NOT NULL,
    data bytea NOT NULL, bytes integer NOT NULL, uploaded_by varchar(80), created_at timestamptz NOT NULL DEFAULT now());
    CREATE INDEX IF NOT EXISTS files_ref ON files (kind, ref);
    -- a file kept only for a while (a bill's camera pictures and clip) says until when
    ALTER TABLE files ADD COLUMN IF NOT EXISTS keep_until timestamptz`).catch(e => { ready = null; throw e; });
  return ready;
}

/** Keeps one file and gives back what the books hold of it. `only` narrows the types (price lists: a
    picture or a PDF). Used by the till's upload below and by the supplier portal. */
export async function saveFile({ kind, ref, name, dataUrl, by, only, keepUntil }) {
  if (!/^[a-z]{2,20}$/.test(kind || '') || !ref) throw new HttpError(400, 'kind and ref required');
  const m = /^data:([\w.+/-]+);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl || ''));
  if (!m || !ALLOWED.test(m[1])) throw new HttpError(400, 'Attach a photo, PDF, Word, Excel or text file');
  if (only && !only.test(m[1])) throw new HttpError(400, 'Attach a photo or a PDF');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 8e6) throw new HttpError(400, 'That file is too big — keep it under 8 MB');
  return saveBuffer({ kind, ref, name, mime: m[1], buf, by, keepUntil });
}
/** The same, from bytes already in hand (a camera's picture or clip). keepUntil: removed after then. */
export async function saveBuffer({ kind, ref, name, mime, buf, by, keepUntil }) {
  await ensure();
  const nm = String(name || 'file').slice(0, 200);
  const { rows: [{ id }] } = await query(`INSERT INTO files (kind, ref, name, mime, data, bytes, uploaded_by, keep_until) VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
    [kind, String(ref).slice(0, 40), nm, mime, buf, buf.length, String(by || '').slice(0, 80), keepUntil || null]);
  return { id: Number(id), url: fileUrl(id), name: nm, mime, bytes: buf.length };
}

/** Upload: { kind, ref, name, dataUrl }.  Returns the id and a link the till keeps in the books. */
r.post('/', regalAuth, asyncHandler(async (req, res) => {
  const { kind, ref, name, dataUrl } = req.body || {};
  res.json({ ok: true, ...(await saveFile({ kind, ref, name, dataUrl, by: req.regalUser.name })) });
}));

/** The file itself, by its signed link (works in <img>, <a> and email attachments). */
r.get('/:id', asyncHandler(async (req, res) => {
  const id = String(+req.params.id || 0);
  if (!id || req.query.k !== sig(id)) return res.status(404).end();
  await ensure();
  const { rows: [f] } = await query(`SELECT name, mime, data FROM files WHERE id = $1`, [id]);
  if (!f) return res.status(404).end();
  res.set('Content-Type', f.mime); res.set('Cache-Control', 'private, max-age=31536000, immutable');
  res.set('Content-Disposition', (req.query.dl ? 'attachment' : 'inline') + `; filename="${encodeURIComponent(f.name)}"`);
  // a video asks for a part at a time (to start playing, and to jump about in it)
  const data = Buffer.from(f.data), rg = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range || ''));
  res.set('Accept-Ranges', 'bytes');
  if (rg && (rg[1] || rg[2])) {
    let a = rg[1] === '' ? data.length - +rg[2] : +rg[1], b = rg[1] !== '' && rg[2] !== '' ? +rg[2] : data.length - 1;
    a = Math.max(0, a); b = Math.min(b, data.length - 1);
    if (a > b) return res.status(416).set('Content-Range', `bytes */${data.length}`).end();
    return res.status(206).set('Content-Range', `bytes ${a}-${b}/${data.length}`).send(data.subarray(a, b + 1));
  }
  res.send(data);
}));

r.delete('/:id', regalAuth, asyncHandler(async (req, res) => {
  await ensure();
  const { rowCount } = await query(`DELETE FROM files WHERE id = $1`, [+req.params.id || 0]);
  res.json({ ok: true, removed: rowCount });
}));

// ---------------------------------------------------------------- email (SMTP, Settings → Messages → Email)
export async function mailCfg() {
  const { rows: [row] } = await query(`SELECT data FROM books WHERE key = 'regal'`);
  const cfg = row?.data?.CFG?.mail || {};
  if (!cfg.host || !cfg.user || !cfg.pass) throw new HttpError(400, 'Email is not set up (Settings → Messages → Email)');
  return { cfg, shop: row?.data?.CFG?.shop || {} };
}
/* Who the mail says it is from. The address is always the mailbox we sign in with: hosts like
   cPanel's discard a message whose From differs from the login at all ("FROM does not match
   SENDER ADDRESS or AUTHENTICATION ID"). "Shown as from" only gives the name in front of it —
   typed as a plain name or as "Name <address>", the name is taken and the address ignored. */
export function fromOf(cfg, shop) {
  const raw = String(cfg.from || '').trim();
  const m = raw.match(/^"?([^"<]*?)"?\s*<[^>]*>\s*$/);
  let name = m ? m[1].trim() : (raw && !raw.includes('@') ? raw : '');
  if (!name) name = String(shop.name || 'Regal Hardware').replace(/^REGAL HARDWARE$/, 'Regal Hardware');
  return { name, address: String(cfg.user || '').trim() };
}
export function transport(cfg) {
  return nodemailer.createTransport({ host: cfg.host, port: +cfg.port || 587, secure: (+cfg.port || 587) === 465 || cfg.secure === true, auth: { user: cfg.user, pass: cfg.pass }, connectionTimeout: 20000 });
}
/** { to, cc?, subject, text, html?, fileIds?, attach? } — attachments are files uploaded above, and/or
    papers the till has just made itself (a bill or a voucher as a PDF): attach = [{ name, mime, data }]
    with data in base64. Only PDFs and pictures, up to 8 MB between them. */
const ATTACH_OK = /^(application\/pdf|image\/(png|jpeg|webp))$/;
r.post('/mail/send', regalAuth, asyncHandler(async (req, res) => {
  const { to, cc, subject, text, html, fileIds, attach } = req.body || {};
  if (!to || !subject) throw new HttpError(400, 'to and subject required');
  if (!/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(to).trim())) throw new HttpError(400, `“${to}” is not an email address`);
  const { cfg, shop } = await mailCfg();
  await ensure();
  const ids = (Array.isArray(fileIds) ? fileIds : []).map(Number).filter(Boolean).slice(0, 10);
  const { rows } = ids.length ? await query(`SELECT id, name, mime, data FROM files WHERE id = ANY($1::bigint[])`, [ids]) : { rows: [] };
  const made = (Array.isArray(attach) ? attach : []).slice(0, 5).map(a => {
    if (!a || !ATTACH_OK.test(String(a.mime || ''))) throw new HttpError(400, 'Only PDFs and pictures can be attached');
    return { filename: String(a.name || 'document.pdf').replace(/[^\w .()-]+/g, '-').slice(0, 120), content: Buffer.from(String(a.data || ''), 'base64'), contentType: a.mime };
  });
  if (made.reduce((n, a) => n + a.content.length, 0) > 8 * 1024 * 1024) throw new HttpError(413, 'The attachments come to more than 8 MB');
  const info = await transport(cfg).sendMail({
    from: fromOf(cfg, shop), to: String(to).trim(), cc: cc || undefined, subject,
    text: text || '', html: html || undefined,
    attachments: [...rows.map(f => ({ filename: f.name, content: f.data, contentType: f.mime })), ...made] });
  res.json({ ok: true, status: 'Sent', id: info.messageId, attachments: rows.length + made.length });
}));
r.post('/mail/test', regalAuth, asyncHandler(async (req, res) => {
  const { cfg, shop } = await mailCfg();
  const to = req.body?.to || cfg.user;
  try { await transport(cfg).verify(); }
  catch (e) { return res.json({ ok: false, status: 'Cannot reach the mail server — ' + e.message }); }
  const info = await transport(cfg).sendMail({ from: fromOf(cfg, shop), to, subject: `${shop.name || 'Regal Hardware'}: test email from the till`, text: 'If you can read this, email from the till is working.' });
  res.json({ ok: true, status: 'Sent to ' + to, id: info.messageId });
}));

/* the owner's day email (services/ownerMail.js): sent now, by hand, from Settings → Messages → Email */
r.post('/mail/owner-day', regalAuth, asyncHandler(async (req, res) => {
  const day = /^d{4}-dd-dd$/.test(String(req.body?.day || '')) ? req.body.day : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
  const data = await readBooks(); if (!data) throw new HttpError(400, 'No books yet');
  try { const to = await sendDayMail(data, day, { transport, fromOf }); res.json({ ok: true, status: `The day email for ${day} went to ${to.join(', ')}` }); }
  catch (e) { throw new HttpError(400, e.message || 'It did not go'); }
}));
/* and once a day by itself, at the time set (not on serverless hosting, where nothing stays running) */
if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') setInterval(() => { ownerMailTick({ transport, fromOf }).catch(e => console.warn('owner day email:', e.message)); }, 60 * 1000).unref?.();

export default r;
