// The shop's printers live on one PC. A bill made anywhere — a phone at the counter, a second till,
// the site on the internet — is left here as a job, and the print helper on that PC takes it and
// prints it. The helper only ever calls out, so nothing has to be opened to it from outside.
//
//   POST /api/print            { format, no, html, copies? }   the till leaves a job      (till sign-in)
//                             format 'label': html is ZPL for the label printer (Zebra) on that PC
//   GET  /api/print/next?key=  …                               the helper takes the next  (device key)
//                             the question is held open for up to 25s and answered the moment a
//                             job appears, so a bill does not sit waiting for the next ask.
//                             Add &wait=0 to have it answer at once, empty or not.
//   POST /api/print/:id/done   { ok, error, printer }          the helper says how it went(device key)
//   GET  /api/print/queue      …                               what is waiting and what happened (till sign-in)
//   GET  /api/print/status     …                               whether the helper is listening   (till sign-in)
import { Router } from 'express';
import { EventEmitter } from 'node:events';
import { query, withTransaction, dbKind } from '../db.js';
import { HttpError, asyncHandler } from '../lib/errors.js';
import { regalAuth } from './regal.js';

const r = Router();
/* A job left here wakes the helper's question at once — in this copy of the server. Another copy (the host may
   run more than one) is found by the slower look at the database below. */
const arrived = new EventEmitter(); arrived.setMaxListeners(100);
const jobIn = () => arrived.emit('job');
const KEEP_HOURS = 48;                      // jobs are kept this long so the owner can see what printed
const TAKE_BACK_MS = 90 * 1000;             // a job a helper took but never finished goes back in the queue

let ready = null;
function ensureTable() {
  if (!ready) ready = query(`
    CREATE TABLE IF NOT EXISTS print_jobs (
      id bigserial PRIMARY KEY,
      format varchar(10) NOT NULL,
      no varchar(40),
      copies smallint NOT NULL DEFAULT 1,
      html text NOT NULL,
      by_user varchar(80),
      from_till varchar(20),
      status varchar(10) NOT NULL DEFAULT 'waiting',
      printer varchar(120),
      error text,
      created_at timestamptz NOT NULL DEFAULT now(),
      taken_at timestamptz,
      done_at timestamptz);
    CREATE INDEX IF NOT EXISTS idx_print_jobs_status ON print_jobs (status, id);
    CREATE TABLE IF NOT EXISTS print_helper (
      one boolean PRIMARY KEY DEFAULT true, seen_at timestamptz, printers jsonb);
    CREATE TABLE IF NOT EXISTS print_knock (
      one boolean PRIMARY KEY DEFAULT true, seen_at timestamptz)`)
    .catch(e => { ready = null; throw e; });
  return ready;
}
/* When the helper last asked for work, kept in the database so it is the same answer from every
   copy of the server — a hosted site runs more than one. */
const HELPER_ALIVE_S = 300;
async function helperSeen(printers) {
  await query(`INSERT INTO print_helper (one, seen_at, printers) VALUES (true, now(), $1)
               ON CONFLICT (one) DO UPDATE SET seen_at = now(), printers = COALESCE(EXCLUDED.printers, print_helper.printers)`,
    [printers ? JSON.stringify(printers) : null]);
}
async function helperState() {
  const { rows: [h] } = await query(`SELECT seen_at, printers, EXTRACT(EPOCH FROM (now() - seen_at))::int AS ago FROM print_helper WHERE one`);
  // a helper that is asking, but with a key this server does not have, is a different trouble from one that is off
  const { rows: [k] } = await query(`SELECT EXTRACT(EPOCH FROM (now() - seen_at))::int AS ago FROM print_knock WHERE one`).catch(() => ({ rows: [] }));
  const wrongKey = !!k && k.ago <= HELPER_ALIVE_S && !(h && h.ago <= k.ago);
  return { alive: !!h && h.ago <= HELPER_ALIVE_S, ago: h ? h.ago : null, printers: h ? h.printers : null, wrongKey };
}
/* Someone asked for work with the wrong key (or this server has none set). Kept so the till can say
   "the printer is there, but the server does not know its key" rather than "not heard from in days". */
async function wrongKeyKnock() {
  try { await ensureTable();
    await query(`INSERT INTO print_knock (one, seen_at) VALUES (true, now()) ON CONFLICT (one) DO UPDATE SET seen_at = now()`);
  } catch { /* only for the message */ }
}

const deviceOk = (req) => {
  const key = process.env.PRINT_DEVICE_KEY || process.env.SHIFT_DEVICE_KEY || '';
  const given = String(req.query.key || (req.body && req.body.key) || req.headers['x-print-key'] || '');
  return !!key && given === key;
};

/* ---------------------------------------------------------------- the till leaves a job */
r.post('/', regalAuth, asyncHandler(async (req, res) => {
  const { format, no, html, copies } = req.body || {};
  if (!['r80', 'a5', 'label'].includes(String(format))) throw new HttpError(400, 'format must be r80, a5 or label');
  // a label job carries the Zebra's own language (ZPL) where a bill carries its page
  if (format === 'label' && !String(html || '').includes('^XA')) throw new HttpError(400, 'no labels in that job');
  if (!html || typeof html !== 'string') throw new HttpError(400, 'nothing to print');
  if (html.length > 8e6) throw new HttpError(413, 'that bill is too big to send');
  await ensureTable();
  // a queue nobody collects is worse than no queue: if that PC is not listening, say so and let the till print here
  const h = await helperState();
  if (!h.alive && req.body.force !== true) throw new HttpError(503, h.wrongKey
    ? 'The shop printer PC is asking for bills, but this server does not know its key. In cPanel set PRINT_DEVICE_KEY to the "key" in the print helper\'s config.local.json, then restart the app.'
    : h.ago == null
    ? 'The shop printer has never asked for work — start the print helper on the PC the printers are on'
    : `The shop printer was last heard from ${Math.round(h.ago / 60)} minutes ago`);
  const { rows: [row] } = await query(
    `INSERT INTO print_jobs (format, no, copies, html, by_user, from_till) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id, created_at`,
    [format, String(no || '').slice(0, 40), Math.max(1, Math.min(5, +copies || 1)), html, req.regalUser.name, String(req.body.till || '').slice(0, 20)]);
  await query(`DELETE FROM print_jobs WHERE created_at < now() - ($1 || ' hours')::interval`, [KEEP_HOURS]).catch(() => {});
  jobIn();
  res.json({ ok: true, id: Number(row.id), at: row.created_at });
}));

/* ---------------------------------------------------------------- the helper takes the next one */
/* How long the helper's question may be left hanging. Comfortably under the minute most proxies
   allow themselves, so the connection is closed by us and not by something in between.
   While it hangs, the database is looked at every 2 s (2 Dec 2026). It was every 0.2 s: five queries a second,
   day and night, for a few dozen print jobs a day — register.lk wrote about "continuous database processes"
   from the shop. A job left on this copy of the server wakes the question at once (jobIn), so a bill made here
   still prints straight away; one left on another copy waits at most the 2 s. */
const HOLD_MS = 25000, LOOK_EVERY = 2000;
// until a job comes in, or ms have gone by — whichever is first
const napOrJob = (ms) => new Promise(r => { const done = () => { clearTimeout(t); arrived.off('job', done); r(); }; const t = setTimeout(done, ms); arrived.on('job', done); });

r.get('/next', asyncHandler(async (req, res) => {
  if (!deviceOk(req)) { await wrongKeyKnock(); throw new HttpError(403, 'Wrong device key'); }
  await ensureTable();
  // every ask is the helper saying it is there, and what it can print on
  let printers = null; if (req.query.printers) { try { printers = JSON.parse(String(req.query.printers)) } catch { /* only for the screen */ } }
  await helperSeen(printers);
  // anything a helper took but never finished (it was closed mid-job) comes back
  await query(`UPDATE print_jobs SET status = 'waiting', taken_at = NULL
               WHERE status = 'taken' AND taken_at < now() - ($1 || ' milliseconds')::interval`, [TAKE_BACK_MS]);
  const takeOne = async () => {
    const { rows: [job] } = dbKind === 'mysql'
    // MySQL will not update a table it is reading in the same statement: take the row's lock, then mark it
    ? await withTransaction(async client => {
        const { rows: [w] } = await client.query(`SELECT id FROM print_jobs WHERE status = 'waiting' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED`);
        if (!w) return { rows: [] };
        await client.query(`UPDATE print_jobs SET status = 'taken', taken_at = now() WHERE id = $1`, [w.id]);
        return client.query(`SELECT id, format, no, copies, html, by_user, from_till FROM print_jobs WHERE id = $1`, [w.id]);
      })
    : await query(
    `UPDATE print_jobs SET status = 'taken', taken_at = now()
      WHERE id = (SELECT id FROM print_jobs WHERE status = 'waiting' ORDER BY id LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id, format, no, copies, html, by_user, from_till`);
    return job;
  };

  /* The helper used to ask every couple of seconds, so a bill waited a second on average before
     anything began. Its question is held open now and answered the moment a job appears. Nothing
     is opened to the shop from outside — the helper is still the one that calls. */
  let job = await takeOne();
  if (!job && req.query.wait !== '0') {
    const until = Date.now() + HOLD_MS;
    let gone = false;
    req.on('close', () => { gone = true });              // the helper hung up: stop looking
    while (!job && !gone && Date.now() < until) {
      await napOrJob(Math.min(LOOK_EVERY, Math.max(0, until - Date.now())));
      if (gone) break;
      job = await takeOne();
    }
    if (gone) return;
  }
  if (!job) return res.json({ ok: true, job: null });
  res.json({ ok: true, job: { id: Number(job.id), format: job.format, no: job.no, copies: job.copies, html: job.html, by: job.by_user, till: job.from_till } });
}));

/* ---------------------------------------------------------------- and says how it went */
r.post('/:id/done', asyncHandler(async (req, res) => {
  if (!deviceOk(req)) throw new HttpError(403, 'Wrong device key');
  await ensureTable();
  const ok = req.body && req.body.ok !== false;
  await query(`UPDATE print_jobs SET status = $2, printer = $3, error = $4, done_at = now() WHERE id = $1`,
    [+req.params.id, ok ? 'printed' : 'failed', String((req.body && req.body.printer) || '').slice(0, 120), ok ? null : String((req.body && req.body.error) || '').slice(0, 400)]);
  res.json({ ok: true });
}));

/* ---------------------------------------------------------------- what is waiting, what printed */
r.get('/queue', regalAuth, asyncHandler(async (_req, res) => {
  await ensureTable();
  const { rows } = await query(
    `SELECT id, format, no, copies, by_user, from_till, status, printer, error, created_at, done_at
       FROM print_jobs ORDER BY id DESC LIMIT 40`);
  const { rows: [w] } = await query(`SELECT count(*)::int AS waiting FROM print_jobs WHERE status IN ('waiting','taken')`);
  res.json({ ok: true, waiting: w.waiting, jobs: rows.map(j => ({ ...j, id: Number(j.id) })) });
}));

/* Send one back to the printer. The bill itself was kept with the job, so this is the same
   paper again and not a bill rebuilt from what the books say now — which matters, because a
   bill that was corrected afterwards must reprint as it was, not as it has become. */
/* Sent again as a new job (21 Nov 2026): the helper prints each job once, so the same job handed out a second
   time — after a lost "done" — no longer prints twice; a reprint asked for here is a new job and does print. */
r.post('/:id/again', regalAuth, asyncHandler(async (req, res) => {
  await ensureTable();
  const { rows: [j] } = await query(`SELECT id, format, no, copies, html, from_till FROM print_jobs WHERE id = $1`, [+req.params.id]);
  if (!j) throw new HttpError(404, 'That print job is no longer on the list');
  const { rows: [row] } = await query(
    `INSERT INTO print_jobs (format, no, copies, html, by_user, from_till) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
    [j.format, j.no, j.copies, j.html, req.regalUser.name, j.from_till]);
  jobIn();
  res.json({ ok: true, no: j.no, id: Number(row.id) });
}));

/* Take one off the list. For a job nobody wants any more — a duplicate, or one queued at a
   printer that is not coming back. The bill is not touched; only this piece of paper. */
r.post('/:id/drop', regalAuth, asyncHandler(async (req, res) => {
  await ensureTable();
  const { rowCount } = await query(`DELETE FROM print_jobs WHERE id = $1`, [+req.params.id]);
  if (!rowCount) throw new HttpError(404, 'That print job is no longer on the list');
  res.json({ ok: true });
}));

/* is the helper alive? it says so every time it asks for work */
r.get('/status', regalAuth, asyncHandler(async (_req, res) => {
  await ensureTable();
  const { rows: [w] } = await query(`SELECT count(*)::int AS waiting FROM print_jobs WHERE status IN ('waiting','taken')`);
  const h = await helperState();
  res.json({ ok: true, helper: h.alive, seenSecondsAgo: h.ago, printers: h.printers, waiting: w.waiting, wrongKey: h.wrongKey });
}));

export default r;
