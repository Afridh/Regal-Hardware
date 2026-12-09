// The public shop site (frontend/shop.html) — what a customer reaches at regalhw.lk.
//
// Customers never see the books.  This router reads only what the storefront needs
// (products, prices, stock, opening hours) and writes orders into its own table,
// `shop_orders`.  The tills pick those up: every books read merges the pending orders
// in (injectInbox) and a books save that contains them marks them imported
// (markImported).  So the shared books are still only ever written by a till, and an
// order can never be lost to a save conflict — it stays pending until a till has
// saved it.
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import { query } from '../db.js';
import { HttpError, asyncHandler } from '../lib/errors.js';
import { letter } from '../lib/letter.js';
import { guardCode, guardPassword, sendingCode } from '../lib/tries.js';
import { sendViaProvider, regalAuth, mayRevealCode } from './regal.js';

const r = Router();
const NO_TEXT = 'Sorry — we could not text you just now. Please ring the shop.';
const TZ = process.env.SHOP_TZ || 'Asia/Colombo';
const OTP_WINDOW_MS = 5 * 60 * 1000;

// ---------------------------------------------------------------- tables
// shop_media holds the pictures the site shows — product photos (p:<id>), category pictures
// (c:<name>), the slides and banners on the home page (s:1…, b:1…) and the site logo.  They are
// uploaded from the till and never go into the books document, which stays small.
let ready = null;
export function ensureShopTables() {
  if (!ready) ready = query(`
    CREATE TABLE IF NOT EXISTS shop_orders (
      id          bigserial PRIMARY KEY,
      no          varchar(20) UNIQUE NOT NULL,
      phone       varchar(20) NOT NULL,
      name        varchar(120) NOT NULL,
      data        jsonb NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      imported_at timestamptz
    );
    CREATE INDEX IF NOT EXISTS shop_orders_phone ON shop_orders (phone);
    CREATE INDEX IF NOT EXISTS shop_orders_pending ON shop_orders (imported_at) WHERE imported_at IS NULL;
    CREATE TABLE IF NOT EXISTS shop_quote_reqs (
      id          bigserial PRIMARY KEY,
      no          varchar(20) UNIQUE NOT NULL,
      phone       varchar(20) NOT NULL,
      name        varchar(120) NOT NULL,
      data        jsonb NOT NULL,
      created_at  timestamptz NOT NULL DEFAULT now(),
      imported_at timestamptz
    );
    CREATE TABLE IF NOT EXISTS shop_media (
      key         varchar(80) PRIMARY KEY,
      mime        varchar(40) NOT NULL,
      data        bytea NOT NULL,
      link        varchar(300),
      updated_at  timestamptz NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS shop_customers (
      phone       varchar(20) PRIMARY KEY,
      name        varchar(120) NOT NULL,
      first_at    timestamptz NOT NULL DEFAULT now(),
      last_at     timestamptz NOT NULL DEFAULT now(),
      logins      integer NOT NULL DEFAULT 0,
      blocked     boolean NOT NULL DEFAULT false,
      note        varchar(500)
    );`).catch(e => { ready = null; throw e; });
  return ready;
}

/** Every picture the site has, keyed, with a version stamp so browsers can cache them hard. */
async function mediaIndex() {
  await ensureShopTables();
  const { rows } = await query(`SELECT key, link, extract(epoch from updated_at)::bigint AS v FROM shop_media`);
  const m = {};
  for (const r of rows) m[r.key] = { v: r.v, link: r.link || '' };
  return m;
}

// ---------------------------------------------------------------- helpers
const digits = s => String(s || '').replace(/\D/g, '');
const localDate = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });                     // YYYY-MM-DD
const localTime = () => new Date().toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const money = n => 'Rs ' + Number(n || 0).toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const round2 = n => Math.round((Number(n) || 0) * 100) / 100;

export async function shopBooks() { return books() }
async function books() {
  const { rows: [row] } = await query(`SELECT data FROM books WHERE key = 'regal'`);
  return row?.data || null;
}

/** What the storefront may know: settings, the shop's contact line, and the sellable list. */
function catalogOf(data, pending = [], media = {}) {
  const S = data?.S || {}, CFG = data?.CFG || {};
  const w = { open: true, name: 'Regal Hardware Online', domain: 'regalhw.lk', staffPath: '/pos', hours: '', delivery: 0, freeOver: 0, minOrder: 0, payNote: '', level: 'retail', showOutOfStock: false,
    zones: [], promos: [], pays: { cod: true, counter: true, bank: false, card: false }, holdStock: true, lowAt: 5,
    tagline: '', about: '', email: '', whatsapp: '', facebook: '', instagram: '', youtube: '', color: '', featured: '', ...(S.web?.settings || {}) };
  const held = {};
  for (const o of (S.web?.orders || [])) if (o.status === 'accepted') for (const l of (o.lines || [])) held[l.pid] = (held[l.pid] || 0) + (+l.qty || 0);
  // and the ones that came in off the website and are still waiting for a till to take them
  for (const row of pending) for (const l of (row.data?.lines || [])) held[l.pid] = (held[l.pid] || 0) + (+l.qty || 0);
  const tracked = !(CFG.stock && CFG.stock.track === false);       // a shop that does not count stock sells everything it lists
  // what sold in the last 90 days, so the site can show its best sellers
  const since = new Date(Date.now() - 90 * 864e5).toLocaleDateString('en-CA', { timeZone: TZ });
  const sold = {};
  for (const s of (S.sales || [])) if ((s.date || '') >= since) for (const l of (s.lines || [])) sold[l.pid] = (sold[l.pid] || 0) + (+l.qty || 0);
  const pic = key => media[key] ? `/api/shop/media/${encodeURIComponent(key)}?v=${media[key].v}` : '';
  // which items go online: everything not switched off, or only the ones the shop ticked
  const listed = p => w.listMode === 'selected' ? p.web === true : p.web !== false;
  const products = (S.products || []).filter(p => p.active !== false && !p.hidden && listed(p)).map(p => ({
    id: p.id, code: p.code, num: p.num || '', short: p.short || '', name: p.name, cat: p.cat || 'Other', unit: p.unit || '',
    brand: String(p.brand || '').trim() || undefined,   // the brand typed on the product at the till: customers find by it (1 Dec 2026)
    // the department the till keeps the category in (Products → Categories), and the code it had before
    dept: p.dept || (CFG.catalog && CFG.catalog.deptOf && CFG.catalog.deptOf[p.cat]) || '', oldCode: p.oldCode || undefined,
    // a product may carry a price of its own for the site; where it does, that is the price
    mrp: +p.mrp || 0, price: +(+p.webPrice > 0 ? p.webPrice : (w.level === 'wholesale' ? p.wholesale : p.retail)) || 0,
    ownPrice: +p.webPrice > 0 || undefined,
    stock: tracked ? Math.max(0, (+p.stock || 0) - (held[p.id] || 0)) : null,
    // sizes and colours the customer picks from on the website (1 Dec 2026); a size may carry a price of its own
    sizes: Array.isArray(p.sizes) && p.sizes.length ? p.sizes.filter(s => s && s.n).map(s => ({ n: String(s.n), price: +s.price > 0 ? +s.price : 0 })) : undefined,
    colours: Array.isArray(p.colours) && p.colours.length ? p.colours.map(String).filter(Boolean) : undefined,
    img: pic('p:' + p.id), desc: p.desc || '', warranty: +p.warrantyMonths || 0, sold: sold[p.id] || 0, featured: p.featured === true,
    // an item priced for the site does not take the counter's quantity breaks: a break set
    // for the counter could otherwise undercut the price put up for the site
    tiers: !(+p.webPrice > 0) && Array.isArray(p.tiers) && p.tiers.length ? p.tiers.map(t => ({ min: +t.min, price: +t.price, label: t.label || '' })) : undefined,
  }));
  const counts = {};
  for (const p of products) counts[p.cat] = (counts[p.cat] || 0) + 1;
  const categories = Object.keys(counts).sort((a, b) => counts[b] - counts[a]).map(c => ({ name: c, count: counts[c], img: pic('c:' + c) }));
  const strip = prefix => Object.keys(media).filter(k => k.startsWith(prefix)).sort().map(k => ({ src: pic(k), link: media[k].link || '' }));
  return {
    shop: { name: CFG.shop?.name || 'Regal Hardware', addr: CFG.shop?.addr || '', phone: CFG.shop?.phone || '', land: CFG.shop?.land || '', tags: CFG.shop?.tags || '', hours: CFG.shop?.hours || '', logo: pic('logo') || CFG.shop?.logo || '' },
    settings: { depts: (CFG.catalog && Array.isArray(CFG.catalog.depts)) ? CFG.catalog.depts : [], open: !!w.open, name: w.name, domain: w.domain, staffPath: w.staffPath || '/pos', hours: w.hours, delivery: +w.delivery || 0, freeOver: +w.freeOver || 0, minOrder: +w.minOrder || 0, payNote: w.payNote, showOutOfStock: !!w.showOutOfStock || !tracked, tracked,
      /* Only what a customer may see: a zone's name and what it costs, never the shop's notes.
         Codes are never listed — a code has to be typed to be worth anything. */
      zones: (Array.isArray(w.zones) ? w.zones : []).filter(z => z && z.name)
        .map(z => ({ id: String(z.id || z.name), name: String(z.name).slice(0, 60), charge: +z.charge || 0,
                     freeOver: +z.freeOver || 0, days: String(z.days || '').slice(0, 40) })),
      pays: { cod: w.pays?.cod !== false, counter: w.pays?.counter !== false,
              bank: !!w.pays?.bank, card: !!w.pays?.card },
      lowAt: Math.max(0, +w.lowAt || 0), holdStock: w.holdStock !== false,
      tagline: w.tagline, about: w.about, email: w.email, whatsapp: w.whatsapp, facebook: w.facebook, instagram: w.instagram, youtube: w.youtube, color: w.color,
      // the pop-up poster (Online store → Posters & banners): only when switched on, and only what a visitor sees
      poster: w.poster && w.poster.on ? { title: String(w.poster.title || '').slice(0, 80), text: String(w.poster.text || '').slice(0, 240),
        button: String(w.poster.button || '').slice(0, 30), link: String(w.poster.link || '').slice(0, 300), every: ['visit', 'day', 'once'].includes(w.poster.every) ? w.poster.every : 'day',
        img: pic('poster'), v: (media.poster && media.poster.v) || 0 } : null,
      theme: (S.web?.theme && typeof S.web.theme === 'object') ? S.web.theme : {} },
    categories,
    slides: strip('s:'), banners: strip('b:'),
    products,
    pendingOnline: pending.length,
  };
}

/** Six digits from the phone and the 5-minute window — nothing to store, and the previous window still counts. */
function otpFor(phone, when = Date.now()) {
  const win = Math.floor(when / OTP_WINDOW_MS);
  const h = crypto.createHmac('sha256', process.env.JWT_SECRET || 'regal').update(digits(phone) + '|' + win).digest();
  return String(h.readUInt32BE(0) % 1000000).padStart(6, '0');
}
const otpOk = (phone, code) => [0, 1].some(back => otpFor(phone, Date.now() - back * OTP_WINDOW_MS) === String(code || '').trim());

function signShop(phone, name) { return jwt.sign({ kind: 'shop', phone: digits(phone), name }, process.env.JWT_SECRET, { expiresIn: '30d' }); }
function shopAuth(req, _res, next) {
  try {
    const h = req.headers.authorization || '';
    const token = h.startsWith('Bearer ') ? h.slice(7) : null;
    if (!token) throw new HttpError(401, 'Sign in with your mobile first');
    const p = jwt.verify(token, process.env.JWT_SECRET);
    if (p.kind !== 'shop') throw new HttpError(401, 'Wrong kind of token');
    req.shopUser = p; next();
  } catch (e) {
    if (e.name === 'JsonWebTokenError' || e.name === 'TokenExpiredError') return next(new HttpError(401, 'Please sign in again'));
    next(e);
  }
}
const optionalAuth = (req, _res, next) => { const h = req.headers.authorization || ''; if (!h.startsWith('Bearer ')) return next(); shopAuth(req, _res, next); };

/** What is already promised to orders nobody has picked yet. A website order sits in this
   table until a till takes it in, and until then the goods are spoken for — so the last bag
   cannot be sold to a second customer while the first order is still on the counter. */
export async function heldStock() {
  await ensureShopTables();
  const { rows } = await query(`SELECT data FROM shop_orders WHERE imported_at IS NULL`);
  const held = new Map();
  for (const r of rows) for (const l of (r.data?.lines || [])) {
    const pid = +l.pid, qty = +l.qty;
    if (pid && qty > 0) held.set(pid, (held.get(pid) || 0) + qty);
  }
  return held;
}

export async function pendingOrders() {
  await ensureShopTables();
  const { rows } = await query(`SELECT id, no, phone, name, data, created_at FROM shop_orders WHERE imported_at IS NULL ORDER BY id`);
  return rows;
}

/** Merge the pending online orders into a books document about to be handed to a till. Returns how many went in. */
export async function injectInbox(data) {
  if (!data || !data.S) return 0;
  const asked = await injectQuoteReqs(data);
  const pending = await pendingOrders();
  if (!pending.length) return asked;
  const S = data.S;
  S.web = S.web || {}; S.web.orders = S.web.orders || []; S.customers = S.customers || []; S.notif = S.notif || [];
  let added = 0;
  for (const row of pending) {
    if (S.web.orders.some(o => o.no === row.no)) continue;
    let c = S.customers.find(x => digits(x.phone) && digits(x.phone) === digits(row.phone));
    if (!c) {
      c = { id: S.customers.reduce((m, x) => Math.max(m, +x.id || 0), 0) + 1, code: 'C' + String(S.customers.length + 1).padStart(4, '0'),
        name: row.name, phone: row.phone, level: 'retail', limit: 25000, address: row.data.address || '', portal: false, lastLogin: null, points: 0, online: true };
      S.customers.push(c);
    }
    const o = { ...row.data, no: row.no, cid: c.id, status: 'placed', invoice: null, online: true };
    S.web.orders.push(o);
    S.notif.unshift({ id: 'n' + row.id.toString(36), kind: 'order', text: `${c.name} ordered ${money(o.total)} on the website`, view: 'weborders', at: o.time || localTime(), read: false });
    added++;
  }
  S.notif = S.notif.slice(0, 40);
  return added + asked;
}

/* 7 Dec 2026, the owner asked for "Get a quote" on the site. A request waits in shop_quote_reqs, goes into the
   books (S.web.quotes) the same way an order does, and shows on the till's Online orders page with a notice. */
async function pendingQuoteReqs() {
  await ensureShopTables();
  const { rows } = await query(`SELECT id, no, phone, name, data FROM shop_quote_reqs WHERE imported_at IS NULL AND no <> 'pending' ORDER BY id`);
  return rows;
}
async function injectQuoteReqs(data) {
  let rows = [];
  try { rows = await pendingQuoteReqs(); } catch (e) { console.error('quote requests could not be read:', e.message); return 0; }
  if (!rows.length) return 0;
  const S = data.S;
  S.web = S.web || {}; S.web.quotes = Array.isArray(S.web.quotes) ? S.web.quotes : []; S.notif = S.notif || [];
  let added = 0;
  for (const row of rows) {
    if (S.web.quotes.some(q => q.no === row.no)) continue;
    // MariaDB hands a JSON column back as text unless it is on the MySQL layer's list: read it either way
    let d = row.data; if (typeof d === 'string') { try { d = JSON.parse(d); } catch { d = {}; } } d = d || {};
    S.web.quotes.push({ ...d, no: row.no, name: row.name, phone: row.phone, status: 'new' });
    S.notif.unshift({ id: 'nq' + Number(row.id).toString(36), kind: 'order', text: `${row.name} (${row.phone}) asks for a quotation on the website: ${String(d.items || '').replace(/\s+/g, ' ').slice(0, 90)}`, view: 'weborders', at: d.time || localTime(), read: false });
    added++;
  }
  S.web.quotes = S.web.quotes.slice(-300);
  return added;
}

/** A till has saved books that contain these orders — they are in the shop's hands now. */
export async function markImported(data) {
  try {
    const qn = (data?.S?.web?.quotes || []).map(q => q.no).filter(n => typeof n === 'string' && n.startsWith('QR-'));
    if (qn.length) { await ensureShopTables(); await query(`UPDATE shop_quote_reqs SET imported_at = now() WHERE imported_at IS NULL AND no = ANY($1::varchar[])`, [qn]); }
  } catch (e) { console.error('quote requests could not be marked:', e.message); }
  const nos = (data?.S?.web?.orders || []).map(o => o.no).filter(n => typeof n === 'string' && n.startsWith('ONL-'));
  if (!nos.length) return 0;
  await ensureShopTables();
  const { rowCount } = await query(`UPDATE shop_orders SET imported_at = now() WHERE imported_at IS NULL AND no = ANY($1::varchar[])`, [nos]);
  return rowCount;
}

export async function pendingCount() {
  await ensureShopTables();
  const { rows: [{ n }] } = await query(`SELECT count(*)::int AS n FROM shop_orders WHERE imported_at IS NULL`);
  let q = 0;
  try { q = (await query(`SELECT count(*)::int AS n FROM shop_quote_reqs WHERE imported_at IS NULL AND no <> 'pending'`)).rows[0].n; } catch (e) { /* the table is made on first use */ }
  return n + q;
}

// ---------------------------------------------------------------- public API
r.get('/catalog', asyncHandler(async (_req, res) => {
  const data = await books();
  if (!data) return res.json({ shop: { name: 'Regal Hardware' }, settings: { open: false, name: 'Regal Hardware Online', hours: 'The shop has not opened its books yet.' }, categories: [], products: [], slides: [], banners: [] });
  res.set('Cache-Control', 'no-store');
  res.json(catalogOf(data, await pendingOrders(), await mediaIndex()));
}));

// ---------------------------------------------------------------- pictures
const MEDIA_KEY = /^(p:\d+|c:.{1,60}|s:[1-9]|b:[1-9]|logo|poster)$/;

/** Just the keys that have a picture — the till asks once instead of trying every product's photo. */
r.get('/media', asyncHandler(async (_req, res) => {
  const m = await mediaIndex();
  res.set('Cache-Control', 'no-store');
  res.json({ keys: Object.keys(m), links: Object.fromEntries(Object.entries(m).map(([k, x]) => [k, x.link || ''])), v: Object.fromEntries(Object.entries(m).map(([k, x]) => [k, x.v])) });
}));

/** A picture, cached for a year — the catalogue changes the ?v= when it is replaced. */
r.get('/media/:key', asyncHandler(async (req, res) => {
  await ensureShopTables();
  const { rows: [row] } = await query(`SELECT mime, data FROM shop_media WHERE key = $1`, [req.params.key]);
  if (!row) return res.status(404).end();
  res.set('Content-Type', row.mime);
  res.set('Cache-Control', req.query.v ? 'public, max-age=31536000, immutable' : 'no-cache');
  res.send(row.data);
}));

/** Staff put a picture up from the till: { dataUrl: 'data:image/jpeg;base64,…', link? }. */
r.post('/media/:key', regalAuth, asyncHandler(async (req, res) => {
  const key = req.params.key;
  if (!MEDIA_KEY.test(key)) throw new HttpError(400, 'Not a picture the site uses');
  const m = /^data:(image\/(?:jpeg|png|webp|gif));base64,([A-Za-z0-9+/=]+)$/.exec(String(req.body?.dataUrl || ''));
  if (!m) throw new HttpError(400, 'Send a JPEG, PNG or WebP picture');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > 1.5e6) throw new HttpError(400, 'The picture is too big — keep it under 1.5 MB');
  const link = String(req.body?.link || '').slice(0, 300);
  await ensureShopTables();
  await query(`INSERT INTO shop_media (key, mime, data, link, updated_at) VALUES ($1, $2, $3, $4, now())
               ON CONFLICT (key) DO UPDATE SET mime = EXCLUDED.mime, data = EXCLUDED.data, link = EXCLUDED.link, updated_at = now()`, [key, m[1], buf, link]);
  res.json({ ok: true, key, bytes: buf.length });
}));

/** Where a tap on a picture goes, changed without sending the picture again. */
r.post('/media/:key/link', regalAuth, asyncHandler(async (req, res) => {
  await ensureShopTables();
  const { rowCount } = await query(`UPDATE shop_media SET link = $2 WHERE key = $1`, [req.params.key, String(req.body?.link || '').slice(0, 300)]);
  if (!rowCount) throw new HttpError(404, 'Put the picture up first');
  res.json({ ok: true });
}));

/* A product's picture from the maker's website (15 Nov 2026, the owner: "get the paint products' images from their
   company website"). A browser cannot read a picture off another site to shrink it — the other site does not allow
   it — so the till sends the picture's link here, this fetches it and hands it back as a data URL, and the till
   shrinks it and saves it the usual way (POST /media/:key). Only public web addresses are fetched: anything that
   points into the shop's own server or network is refused, and so is anything that is not a picture or is too big. */
const PRIVATE_IP = (ip) => {
  const v = String(ip || '').replace(/^::ffff:/, '');
  if (net.isIPv4(v)) { const [a, b] = v.split('.').map(Number); return a === 10 || a === 127 || a === 0 || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 100 && b >= 64 && b <= 127) || a >= 224; }
  if (net.isIPv6(v)) { const x = v.toLowerCase(); return x === '::1' || x === '::' || x.startsWith('fc') || x.startsWith('fd') || x.startsWith('fe80'); }
  return true;
};
async function publicUrl(raw) {
  let u; try { u = new URL(String(raw || '').trim()); } catch { throw new HttpError(400, 'That is not a web address — copy the picture\'s link (right-click the picture → Copy image address)'); }
  if (!/^https?:$/.test(u.protocol)) throw new HttpError(400, 'Only http and https links');
  if (u.username || u.password) throw new HttpError(400, 'A link with a password in it is not fetched');
  const addrs = await dns.lookup(u.hostname, { all: true }).catch(() => []);
  if (!addrs.length) throw new HttpError(400, `${u.hostname} could not be found`);
  if (addrs.some(a => PRIVATE_IP(a.address))) throw new HttpError(400, 'That address is not on the public web');
  return u;
}
r.post('/fetch-image', regalAuth, asyncHandler(async (req, res) => {
  let u = await publicUrl(req.body?.url), resp;
  for (let hop = 0; ; hop++) {                       // redirects are followed by hand, each one checked again
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 15000);
    try { resp = await fetch(u, { redirect: 'manual', signal: ac.signal, headers: { 'User-Agent': 'Mozilla/5.0 (compatible; RegalHardwareShop/1.0)', Accept: 'image/avif,image/webp,image/png,image/jpeg,image/*;q=0.8' } }); }
    catch (e) { throw new HttpError(400, e.name === 'AbortError' ? 'That website took too long to answer' : 'That website could not be reached'); }
    finally { clearTimeout(t); }
    if (resp.status >= 300 && resp.status < 400 && resp.headers.get('location')) {
      if (hop >= 3) throw new HttpError(400, 'That link goes round in circles');
      u = await publicUrl(new URL(resp.headers.get('location'), u).href); continue;
    }
    break;
  }
  if (!resp.ok) throw new HttpError(400, `That website said ${resp.status} — the picture may have moved`);
  const type = String(resp.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
  if (!/^image\/(jpeg|jpg|png|webp|gif|avif)$/.test(type)) throw new HttpError(400, type.startsWith('text/html') ? 'That link is a web page, not a picture — right-click the picture itself and choose "Copy image address"' : 'That link is not a picture');
  const len = +resp.headers.get('content-length') || 0;
  if (len > 8e6) throw new HttpError(400, 'That picture is too big (over 8 MB)');
  const buf = Buffer.from(await resp.arrayBuffer());
  if (buf.length > 8e6) throw new HttpError(400, 'That picture is too big (over 8 MB)');
  res.json({ ok: true, dataUrl: `data:${type === 'image/jpg' ? 'image/jpeg' : type};base64,${buf.toString('base64')}`, bytes: buf.length, from: u.hostname });
}));

r.delete('/media/:key', regalAuth, asyncHandler(async (req, res) => {
  await ensureShopTables();
  const { rowCount } = await query(`DELETE FROM shop_media WHERE key = $1`, [req.params.key]);
  res.json({ ok: true, removed: rowCount });
}));

/* What a customer may see of an order: the lines with their names (the order keeps only the product id),
   the shop's reason if it was stopped, the events in one shape, and who is bringing it — the rider's name
   and mobile, or the courier and its tracking number, as the till set them when it went out. */
const namedLines = (lines, S) => (lines || []).map(l => {
  const p = (S?.products || []).find(x => String(x.id) === String(l.pid));
  const opt = [l.size ? 'Size ' + l.size : '', l.colour || ''].filter(Boolean).join(', ');
  return { ...l, name: (l.name || p?.name || 'Item') + (opt ? ' (' + opt + ')' : ''), unit: l.unit || p?.unit || '' };
});
const evView = (evs) => (evs || []).map(e => ({ by: e.by || e.who || '', at: e.at || '', what: e.what || e.text || '' }));
const shipView = (b) => { const s = b?.ship; if (!s || !s.mode) return null;
  return { mode: s.mode, rider: s.rider || '', riderPhone: s.riderPhone || '', courier: s.courier || '', trackNo: s.trackNo || '', trackUrl: s.trackUrl || '', at: s.at || '' }; };
const orderView = (row, b, S) => ({ no: row.no, date: row.data.date, time: row.data.time, lines: namedLines(row.data.lines, S), total: row.data.total,
  del: row.data.del, off: row.data.off || 0, deliver: row.data.deliver, address: row.data.address || '', zone: row.data.zone || '', pay: row.data.pay || '',
  note: row.data.note, status: b?.status || 'placed', invoice: b?.invoice || null, reason: b?.note2 || '', events: evView(b?.events || row.data.events), ship: shipView(b) });

/** Where an order is, for someone who has the order number and the mobile it was placed with. */
r.post('/track', asyncHandler(async (req, res) => {
  const no = String(req.body?.no || '').trim().toUpperCase();
  const phone = digits(req.body?.phone);
  if (!no || !phone) throw new HttpError(400, 'Enter the order number and the mobile it was placed with');
  await ensureShopTables();
  const { rows: [row] } = await query(`SELECT no, data FROM shop_orders WHERE no = $1 AND phone = $2`, [no, phone]);
  if (!row) throw new HttpError(404, 'No order with that number for that mobile');
  const data = await books();
  const b = (data?.S?.web?.orders || []).find(o => o.no === row.no);
  res.json({ ok: true, order: orderView(row, b, data?.S) });
}));

/* The people who sign in on the site, kept in shop_customers: when they first and last came, how often,
   and whether the shop has paused them (Online store → Customers). A paused number cannot get a code,
   sign in or order — it is told to call the shop. */
const PAUSED = 'This number is paused on the site — please call the shop and we will sort it out';
async function isBlocked(phone) {
  await ensureShopTables();
  const { rows: [row] } = await query(`SELECT blocked FROM shop_customers WHERE phone = $1`, [phone]);
  return !!(row && row.blocked);
}
async function sawCustomer(phone, name) {
  await ensureShopTables();
  await query(`INSERT INTO shop_customers (phone, name, first_at, last_at, logins) VALUES ($1, $2, now(), now(), 1)
               ON CONFLICT (phone) DO UPDATE SET name = EXCLUDED.name, last_at = now(), logins = shop_customers.logins + 1`, [phone, String(name || '').slice(0, 120)]);
}

/** Step 1 of signing in: a code by SMS. If SMS is not set up, the code comes back in the reply so the site still works. */
r.post('/otp', asyncHandler(async (req, res) => {
  const phone = digits(req.body?.phone);
  if (!/^0\d{9}$/.test(phone)) throw new HttpError(400, 'Enter a mobile like 0771234567');
  if (await isBlocked(phone)) throw new HttpError(403, PAUSED);
  sendingCode(phone, req.ip);
  const code = otpFor(phone);
  const data = await books();
  const cfg = data?.CFG?.msg;
  const name = data?.S?.web?.settings?.name || 'Regal Hardware';
  if (cfg?.live && cfg.apiUrl && cfg.apiKey) {
    try { await sendViaProvider(cfg, phone, letter(data?.CFG, 'customer', `Your sign-in code for ${name} is ${code}.\nIt works for 5 minutes. Please do not share it.`)); return res.json({ ok: true, sent: true }); }
    catch (e) { console.error('shop otp sms failed', e.message); }
  }
  // the code only comes back on a shop's own machine with no gateway — never on the live site
  res.json({ ok: true, sent: false, ...(mayRevealCode(req) ? { code } : { note: NO_TEXT }) });
}));

/** Step 2: the code, plus a name if we have not met this customer before. */
r.post('/login', asyncHandler(async (req, res) => {
  const phone = digits(req.body?.phone);
  guardCode(phone, req.ip, () => otpOk(phone, req.body?.code));
  if (await isBlocked(phone)) throw new HttpError(403, PAUSED);
  const data = await books();
  const known = (data?.S?.customers || []).find(x => digits(x.phone) === phone);
  const name = (known?.name || String(req.body?.name || '').trim()).slice(0, 120);
  if (!name) return res.json({ ok: false, needName: true });
  await sawCustomer(phone, name).catch(e => console.error('shop customer not recorded', e.message));
  res.json({ ok: true, token: signShop(phone, name), name, phone, known: !!known });
}));

/* ---- the shop's own view of the people on its site (staff only) ---- */
r.get('/admin/customers', regalAuth, asyncHandler(async (_req, res) => {
  await ensureShopTables();
  const { rows } = await query(`SELECT phone, name, first_at, last_at, logins, blocked, note FROM shop_customers ORDER BY last_at DESC LIMIT 5000`);
  const { rows: ords } = await query(`SELECT phone, no, data, created_at FROM shop_orders ORDER BY id DESC LIMIT 20000`);
  const data = await books();
  const S = data?.S || {};
  const inBooks = new Map((S.web?.orders || []).map(o => [o.no, o]));
  const byPhone = new Map();
  for (const o of ords) {
    const p = digits(o.phone), b = inBooks.get(o.no), status = b?.status || 'placed';
    const s = byPhone.get(p) || { orders: 0, spent: 0, last: null, open: 0 };
    s.orders++; if (!['rejected', 'cancelled'].includes(status)) s.spent = round2(s.spent + (+o.data?.total || 0));
    if (['placed', 'accepted', 'ready'].includes(status)) s.open++;
    if (!s.last) s.last = { no: o.no, at: o.created_at, status };
    byPhone.set(p, s);
  }
  const people = rows.map(r => ({ ...r, blocked: !!r.blocked }));
  // people who ordered before sign-ins were kept still belong on the list
  for (const [p, s] of byPhone) if (!people.some(x => digits(x.phone) === p)) {
    const o = ords.find(x => digits(x.phone) === p);
    people.push({ phone: p, name: o?.data?.name || '', first_at: o?.created_at, last_at: s.last?.at, logins: 0, blocked: false, note: '' });
  }
  res.json({ ok: true, customers: people.map(x => {
    const p = digits(x.phone), s = byPhone.get(p) || { orders: 0, spent: 0, last: null, open: 0 };
    const c = (S.customers || []).find(y => digits(y.phone) === p);
    return { phone: p, name: x.name || c?.name || '', firstAt: x.first_at, lastAt: x.last_at, logins: +x.logins || 0, blocked: !!x.blocked, note: x.note || '',
      orders: s.orders, spent: s.spent, open: s.open, lastOrder: s.last, cid: c ? c.id : null };
  }) });
}));
r.post('/admin/customers/:phone', regalAuth, asyncHandler(async (req, res) => {
  const phone = digits(req.params.phone);
  if (!/^0\d{9}$/.test(phone)) throw new HttpError(400, 'Not a mobile number');
  await ensureShopTables();
  const b = req.body || {};
  const { rows: [had] } = await query(`SELECT phone FROM shop_customers WHERE phone = $1`, [phone]);
  if (!had) await query(`INSERT INTO shop_customers (phone, name, logins) VALUES ($1, $2, 0)`, [phone, String(b.name || '').slice(0, 120)]);
  if (b.blocked !== undefined) await query(`UPDATE shop_customers SET blocked = $2 WHERE phone = $1`, [phone, !!b.blocked]);
  if (b.note !== undefined) await query(`UPDATE shop_customers SET note = $2 WHERE phone = $1`, [phone, String(b.note || '').slice(0, 500)]);
  res.json({ ok: true });
}));

r.get('/me', shopAuth, asyncHandler(async (req, res) => {
  const { phone, name } = req.shopUser;
  const data = await books();
  const S = data?.S || {};
  const c = (S.customers || []).find(x => digits(x.phone) === phone);
  const inBooks = new Map((S.web?.orders || []).map(o => [o.no, o]));
  await ensureShopTables();
  const { rows } = await query(`SELECT no, data, created_at, imported_at FROM shop_orders WHERE phone = $1 ORDER BY id DESC LIMIT 50`, [phone]);
  const orders = rows.map(row => orderView(row, inBooks.get(row.no), S));
  // orders the shop keyed for this customer at the counter show too
  for (const o of (S.web?.orders || [])) if (c && o.cid === c.id && !rows.some(x => x.no === o.no)) orders.push(orderView({ no: o.no, data: o }, o, S));
  const owing = c ? (S.sales || []).filter(s => s.customerId === c.id).reduce((a, s) => a + (+s.balance || 0), 0) : 0;
  const bills = c ? (S.sales || []).filter(s => s.customerId === c.id).length : 0;
  const spent = round2(orders.filter(o => !['rejected', 'cancelled'].includes(o.status)).reduce((a, o) => a + (+o.total || 0), 0));
  res.json({ ok: true, name: c?.name || name, phone, known: !!c, owing: round2(owing), bills, points: c?.points || 0, address: c?.address || '', spent, orders });
}));

/** What a discount code is worth on this basket, or why it is worth nothing. Checked here and
    nowhere else: a code typed into a page the customer controls proves nothing. */
/** How many orders have carried a code. Counted from the orders themselves, so it can never
   drift from the truth and is not lost when a till writes the books over the top. */
export async function promoUsed(code) {
  if (!String(code || '').trim()) return 0;   // no code typed: nothing to count (and no query to fail an order over)
  await ensureShopTables();
  const { rows: [r] } = await query(
    `SELECT count(*)::int AS n FROM shop_orders WHERE upper(data->>'code') = upper($1)`, [String(code || '')]);
  return r ? r.n : 0;
}

function promoOn(data, code, goods, used = 0) {
  const list = Array.isArray(data?.S?.web?.settings?.promos) ? data.S.web.settings.promos : [];
  const c = String(code || '').trim().toUpperCase();
  if (!c) return { off: 0 };
  const p = list.find(x => String(x.code || '').trim().toUpperCase() === c);
  if (!p) return { off: 0, why: 'There is no such code' };
  if (p.off) return { off: 0, why: 'That code has been switched off' };
  const today = localDate();
  if (p.from && today < p.from) return { off: 0, why: 'That code is not in use yet' };
  if (p.until && today > p.until) return { off: 0, why: 'That code has run out of time' };
  if (+p.limit > 0 && used >= +p.limit) return { off: 0, why: 'That code has been used up' };
  if (goods < (+p.minOrder || 0)) return { off: 0, why: `That code needs an order of ${money(+p.minOrder)}` };
  const off = p.kind === 'pct'
    ? round2(goods * Math.min(100, Math.max(0, +p.value || 0)) / 100)
    : round2(Math.min(goods, Math.max(0, +p.value || 0)));
  return { off, code: String(p.code).toUpperCase(), kind: p.kind, value: +p.value || 0 };
}

/* The price of a line, with the quantity breaks the catalogue shows (10 or more at a lower price): the page has always
   shown them, and the order now charges them too, so the total on the screen is the total on the order (8 Nov 2026). */
const linePrice = (p, qty, size) => { const sz = size ? (p.sizes || []).find(s => s.n === size) : null; if (sz && sz.price > 0) return sz.price;   // a size with its own price is that price
  let pr = +p.price || 0; for (const t of (p.tiers || [])) if (qty >= +t.min && +t.price > 0 && +t.price < pr) pr = +t.price; return pr; };
// the size and colour asked for, if the product has them: anything else is not taken
const lineOpt = (p, l) => { const size = (p.sizes || []).find(s => s.n === String(l.size || '')), colour = (p.colours || []).find(c => c === String(l.colour || ''));
  return { size: size ? size.n : '', colour: colour || '' }; };

/** What a basket comes to: the goods, the delivery for the zone chosen, and any code. */
r.post('/quote', optionalAuth, asyncHandler(async (req, res) => {
  const data = await books();
  if (!data) throw new HttpError(503, 'The shop has not opened its books yet');
  const cat = catalogOf(data);
  const byId = new Map(cat.products.map(p => [p.id, p]));
  let goods = 0;
  for (const l of (req.body?.lines || [])) {
    const p = byId.get(+l.pid), qty = +l.qty;
    if (p && qty > 0) goods += qty * linePrice(p, qty, lineOpt(p, l).size);
  }
  goods = round2(goods);
  const deliver = !!req.body?.deliver;
  const zone = cat.settings.zones.find(z => z.id === String(req.body?.zone || '')) || null;
  const del = 0;   // 28 Nov 2026, the owner asked: the shop contacts the customer with the delivery charge once the order is confirmed
  const promo = promoOn(data, req.body?.code, goods, await promoUsed(req.body?.code));
  res.json({ ok: true, goods, del, off: promo.off || 0, why: promo.why || '',
    code: promo.code || '', total: round2(Math.max(0, goods - (promo.off || 0)) + del),
    minOrder: cat.settings.minOrder, under: goods < cat.settings.minOrder });
}));

/** "Get a quote" on the site: a list of what is wanted and a mobile to call. No sign-in; a few an hour from one place. */
const quoteAsks = new Map();
r.post('/quote-request', optionalAuth, asyncHandler(async (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim().replace(/\s+/g, ' ').slice(0, 80);
  const phone = digits(b.phone).replace(/^94/, '0');
  const items = String(b.items || '').replace(/\r/g, '').trim().slice(0, 2000);
  if (name.length < 2) throw new HttpError(400, 'Please give your name');
  if (!/^0\d{9}$/.test(phone)) throw new HttpError(400, 'Please give a mobile number we can call');
  if (items.length < 3) throw new HttpError(400, 'Please list what you need');
  if (await isBlocked(phone)) throw new HttpError(403, PAUSED);
  const now = Date.now(), who = String(req.ip || 'unknown');
  for (const k of [who, phone]) {
    const l = (quoteAsks.get(k) || []).filter(t => now - t < 3600e3);
    if (l.length >= 5) throw new HttpError(429, 'That is a lot of requests in one hour. Please call the shop and we will take it by phone.');
    l.push(now); quoteAsks.set(k, l);
  }
  if (quoteAsks.size > 5000) quoteAsks.clear();
  await ensureShopTables();
  const { rows: [{ id }] } = await query(`INSERT INTO shop_quote_reqs (no, phone, name, data) VALUES ('pending', $1, $2, '{}') RETURNING id`, [phone, name]);
  const no = 'QR-' + String(id).padStart(5, '0');
  const clip = (v, n) => String(v || '').trim().slice(0, n);
  const data = { date: localDate(), time: localTime(), items, town: clip(b.town, 80), when: clip(b.when, 40), note: clip(b.note, 200), signedIn: !!req.shopUser };
  await query(`UPDATE shop_quote_reqs SET no = $2, data = $3 WHERE id = $1`, [id, no, JSON.stringify(data)]);
  res.json({ ok: true, no });
}));

r.post('/order', shopAuth, asyncHandler(async (req, res) => {
  const { phone, name } = req.shopUser;
  if (await isBlocked(digits(phone))) throw new HttpError(403, PAUSED);
  const data = await books();
  if (!data) throw new HttpError(503, 'The shop has not opened its books yet');
  const cat = catalogOf(data);
  if (!cat.settings.open) throw new HttpError(400, 'The shop is not taking online orders just now');
  const byId = new Map(cat.products.map(p => [p.id, p]));
  const lines = [];
  for (const l of (req.body?.lines || [])) {
    const p = byId.get(+l.pid); const qty = +l.qty;
    if (!p || !(qty > 0)) continue;
    const opt = lineOpt(p, l);
    if ((p.sizes || []).length && !opt.size) throw new HttpError(400, `Please choose a size for ${p.name}`);
    if ((p.colours || []).length && !opt.colour) throw new HttpError(400, `Please choose a colour for ${p.name}`);
    lines.push({ pid: p.id, qty, price: linePrice(p, qty, opt.size), name: p.name, unit: p.unit, ...(opt.size ? { size: opt.size } : {}), ...(opt.colour ? { colour: opt.colour } : {}) });
  }
  if (!lines.length) throw new HttpError(400, 'The basket is empty');
  const goods = round2(lines.reduce((a, l) => a + l.qty * l.price, 0));
  if (goods < cat.settings.minOrder) throw new HttpError(400, `Smallest online order is ${money(cat.settings.minOrder)}`);
  const deliver = !!req.body?.deliver;
  const zone = cat.settings.zones.find(z => z.id === String(req.body?.zone || '')) || null;
  const del = 0;   // 28 Nov 2026, the owner asked: the shop contacts the customer with the delivery charge once the order is confirmed

  /* An order for goods the shop has not got is not an order, it is a disappointed customer and a
     telephone call. What is already promised to other orders counts as gone, so the last bag
     cannot be sold twice while the first order is still being picked. */
  const held = await heldStock();
  const short = lines.filter(l => {
    const p = byId.get(l.pid);
    if (p.stock === null) return false;                      // not a tracked line
    return p.stock - (held.get(l.pid) || 0) < l.qty;
  }).map(l => ({ name: l.name, want: l.qty, have: Math.max(0, round2(byId.get(l.pid).stock - (held.get(l.pid) || 0))) }));
  if (short.length && cat.settings.holdStock)
    throw new HttpError(409, short.length === 1
      ? `We have only ${short[0].have} of ${short[0].name} left — please change the quantity`
      : `Some of these are short: ${short.map(s => `${s.name} (${s.have} left)`).join(', ')}`);
  const address = String(req.body?.address || '').trim().slice(0, 300);
  const note = String(req.body?.note || '').trim().slice(0, 300);
  const pay = { cod: 'cash on delivery', counter: 'pays at the counter', bank: 'bank transfer', card: 'card online' }[req.body?.pay] || '';
  const promo = promoOn(data, req.body?.code, goods, await promoUsed(req.body?.code));
  await ensureShopTables();
  const { rows: [{ id }] } = await query(`INSERT INTO shop_orders (no, phone, name, data) VALUES ('pending', $1, $2, '{}') RETURNING id`, [phone, name]);
  const no = 'ONL-' + String(id).padStart(5, '0');
  const order = {
    date: localDate(), time: localTime(),
    lines: lines.map(l => ({ pid: l.pid, qty: l.qty, price: l.price, ...(l.size ? { size: l.size } : {}), ...(l.colour ? { colour: l.colour } : {}) })),
    del, goods, off: promo.off || 0, code: promo.code || '',
    zone: zone ? zone.name : '', total: round2(Math.max(0, goods - (promo.off || 0)) + del),
    deliver, address, pay: req.body?.pay || '',
    note: [address, zone ? 'to ' + zone.name : '', pay, promo.code ? 'code ' + promo.code : '', note].filter(Boolean).join(' · '),
    events: [{ by: name, at: localTime(), what: 'Order placed on the website' }],
  };
  await query(`UPDATE shop_orders SET no = $2, data = $3 WHERE id = $1`, [id, no, JSON.stringify(order)]);
  /* A code that has been spent is counted here, where the order is made, and not on the page
     that offered it. The count goes up with the order or not at all. */
  if (promo.code) {
    const list = data.S?.web?.settings?.promos;
    const row = Array.isArray(list) ? list.find(x => String(x.code || '').toUpperCase() === promo.code) : null;
    if (row) { row.used = (+row.used || 0) + 1; row.last = localDate();
      await query(`INSERT INTO shop_inbox (kind, data) VALUES ('promo', $1)`,
        [JSON.stringify({ code: promo.code, no, off: promo.off, at: localDate() })]).catch(() => {}); }
  }
  const cfg = data.CFG?.msg;
  if (cfg?.live && cfg.apiUrl && cfg.apiKey) sendViaProvider(cfg, phone, letter(data.CFG, 'customer', `We have received your online order.\nOrder No: ${no}\nAmount: ${money(order.total)}\nWe will confirm it shortly.`)).catch(e => console.error('shop order sms failed', e.message));
  res.json({ ok: true, no, total: order.total, goods, del: order.del, off: order.off, code: order.code, short });
}));

/** The little helper on the site: prices, stock, hours, and — signed in — where an order is or what is owed. */
r.post('/ask', optionalAuth, asyncHandler(async (req, res) => {
  const q = String(req.body?.q || '').toLowerCase().trim();
  if (!q) return res.json({ answer: 'Ask me something — a price, whether we have it, delivery, or where your order is.' });
  const data = await books();
  const cat = data ? catalogOf(data) : { products: [], settings: {}, shop: {} };
  const phone = cat.shop.phone ? ' Call the shop on ' + cat.shop.phone + '.' : '';
  const me = req.shopUser;
  const words = q.split(/[^a-z0-9]+/).filter(w => w.length > 3);
  const hit = cat.products.find(p => words.some(w => p.name.toLowerCase().split(/\s+/).includes(w)))
    || cat.products.find(p => words.some(w => p.name.toLowerCase().includes(w)));
  if (/where|track/.test(q) && /order/.test(q)) {
    if (!me) return res.json({ answer: 'Sign in with your mobile and I can tell you where your order is.' });
    await ensureShopTables();
    const { rows: [row] } = await query(`SELECT no, data FROM shop_orders WHERE phone = $1 ORDER BY id DESC LIMIT 1`, [me.phone]);
    if (!row) return res.json({ answer: 'You have no orders with us yet.' });
    const b = (data?.S?.web?.orders || []).find(o => o.no === row.no);
    const st = b?.status || 'placed';
    const words2 = { placed: 'the shop has it and will confirm shortly', accepted: 'being picked at the shop', picking: 'being picked at the shop', ready: row.data.deliver ? 'ready — the lorry will bring it' : 'ready to collect at the counter', despatched: 'on the way to you', done: 'delivered', collected: 'collected', rejected: 'the shop could not take it' + (b?.note ? ' — ' + b.note : ''), cancelled: 'cancelled' };
    return res.json({ answer: `Your order ${row.no} of ${row.data.date}: ${words2[st] || st}.` });
  }
  if (/owe|balance|outstanding|account/.test(q)) {
    if (!me) return res.json({ answer: 'Sign in with your mobile and I can tell you your balance.' });
    const S = data?.S || {}; const c = (S.customers || []).find(x => digits(x.phone) === me.phone);
    const owing = c ? (S.sales || []).filter(s => s.customerId === c.id).reduce((a, s) => a + (+s.balance || 0), 0) : 0;
    return res.json({ answer: owing > 0 ? `You owe ${money(owing)}.` : 'Your account is clear — nothing owing.' });
  }
  if (/deliver/.test(q)) return res.json({ answer: `The shop will contact you once the order is confirmed for the delivery charge. ${cat.settings.payNote || ''}`.trim() });
  if (/open|hours|time|close/.test(q)) return res.json({ answer: `${cat.settings.hours || 'See the foot of the page for hours.'}${phone}` });
  if (hit) {
    if (hit.stock === null) return res.json({ answer: `${hit.name} is ${money(hit.price)} per ${hit.unit}${hit.mrp > hit.price ? ` (MRP ${money(hit.mrp)})` : ''}. Order it on the site, or call the shop to check it is on the shelf.` });
    if (/stock|have|available|got/.test(q)) return res.json({ answer: hit.stock > 0 ? `Yes — ${hit.name} is ${money(hit.price)} per ${hit.unit}, ${hit.stock} in stock.` : `${hit.name} is out of stock at the moment.${phone}` });
    return res.json({ answer: `${hit.name} is ${money(hit.price)} per ${hit.unit}${hit.mrp > hit.price ? ` (MRP ${money(hit.mrp)}, you save ${money(hit.mrp - hit.price)})` : ''}. ${hit.stock > 0 ? hit.stock + ' in stock.' : 'Out of stock just now.'}` });
  }
  res.json({ answer: `I could not find that in our list. Try the item name as it is printed on the shelf.${phone}` });
}));

export default r;
