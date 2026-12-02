// The print queue's waiting question: how often does it look at the database while nothing is printing, and does a
// bill left on the queue still go out at once? (register.lk, 2 Dec 2026: "continuous database processes" — it looked
// every 0.2 s, day and night.) A stand-in database counts every query; nothing real is touched.
//   node backend/tools/check-printq-poll.mjs        (about 20 seconds)
import { register } from 'node:module';
import http from 'node:http';

// print.js asks ../db.js and ./regal.js: stand-ins for both, so this needs no database and no sign-in
const fakeDb = `
  export const dbKind = 'postgres';
  const S = globalThis.__q = globalThis.__q || { queries: 0, takes: 0, jobs: [], nextId: 1 };
  export async function query(sql, p = []) {
    S.queries++;
    if (/FROM print_helper/.test(sql)) return { rows: [{ seen_at: new Date(), printers: null, ago: 1 }] };
    if (/FROM print_knock/.test(sql)) return { rows: [] };
    if (/^\\s*INSERT INTO print_jobs/.test(sql)) { const id = S.nextId++; S.jobs.push({ id, format: p[0], no: p[1], copies: 1, html: p[3], status: 'waiting' }); return { rows: [{ id, created_at: new Date() }] }; }
    if (/SET status = 'taken', taken_at = now\\(\\)\\s+WHERE id = \\(SELECT/.test(sql)) { S.takes++; const j = S.jobs.find(x => x.status === 'waiting'); if (!j) return { rows: [] }; j.status = 'taken'; return { rows: [j] }; }
    return { rows: [{ waiting: 0 }], rowCount: 0 };
  }
  export async function withTransaction(fn) { return fn({ query }); }`;
const fakeRegal = `export const regalAuth = (req, _res, next) => { req.regalUser = { name: 'check' }; next(); };`;
register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(spec, ctx, next) {
    if (spec === '../db.js' && /routes\\/print\\.js$/.test(ctx.parentURL || '')) return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(fakeDb)}), shortCircuit: true };
    if (spec === './regal.js' && /routes\\/print\\.js$/.test(ctx.parentURL || '')) return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(fakeRegal)}), shortCircuit: true };
    return next(spec, ctx);
  }`), import.meta.url);

process.env.PRINT_DEVICE_KEY = 'check-key';
const express = (await import('express')).default;
const { default: printRoutes } = await import('../src/routes/print.js');
const app = express(); app.use(express.json({ limit: '10mb' })); app.use('/api/print', printRoutes);
app.use((e, _req, res, _next) => res.status(e.status || 500).json({ ok: false, error: e.message }));
const srv = app.listen(0); const port = srv.address().port;
const S = globalThis.__q;

let pass = 0, fail = 0;
const ok = (c, w, x = '') => { c ? (pass++, console.log('PASS ' + w + (x ? '  ' + x : ''))) : (fail++, console.log('FAIL ' + w + (x ? '  ' + x : ''))) };
const nap = (ms) => new Promise(r => setTimeout(r, ms));
// the helper's question, cut off after ms if it has not been answered
const ask = (ms) => new Promise(res => {
  const t0 = Date.now();
  const rq = http.get(`http://localhost:${port}/api/print/next?key=check-key`, r => { let b = ''; r.on('data', d => b += d); r.on('end', () => res({ ms: Date.now() - t0, body: JSON.parse(b) })); });
  rq.on('error', () => res({ ms: Date.now() - t0, cut: true }));
  if (ms) setTimeout(() => { rq.destroy(); res({ ms: Date.now() - t0, cut: true }); }, ms);
});
const post = (body) => fetch(`http://localhost:${port}/api/print`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());

// 1. nothing to print: how often is the database looked at while the helper waits?
S.takes = 0;
await ask(10000);
await nap(2100);                                          // let the question notice it was cut off
const perSec = S.takes / 10;
ok(perSec <= 0.7, 'nothing to print: the queue is looked at about every 2 s, not 5 times a second', `${S.takes} looks in 10 s (it was about 50)`);

// 2. a bill left while the helper waits: it goes out at once, not on the next look
S.takes = 0;
const waiting = ask(0);
await nap(700);
const t0 = Date.now(); await post({ format: 'r80', no: 'INV-1', html: '<p>bill</p>' });
const got = await waiting;
ok(got.body && got.body.job && got.body.job.no === 'INV-1', 'a bill left while the helper waits is handed over', got.body && got.body.job ? got.body.job.no : JSON.stringify(got.body));
ok(Date.now() - t0 < 600, 'and at once, not on the next 2-second look', `${Date.now() - t0} ms after it was left`);

// 3. a bill already waiting when the helper asks: straight away
await post({ format: 'a5', no: 'INV-2', html: '<p>bill</p>' });
const now = await ask(0);
ok(now.body.job && now.body.job.no === 'INV-2' && now.ms < 500, 'a bill already waiting is handed over straight away', `${now.ms} ms`);

srv.closeAllConnections(); srv.close();
console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;   // ends by itself once the server has closed (process.exit tripped an assertion on Windows)
