// 7 Dec 2026, the owner: "I'm totally upset of printing" — a bill of three items came out on three sheets, and bills
// came out twice. What the print log showed, and what is checked here (nothing reaches a printer):
//  · a short bill is never split: six items or fewer stay on one sheet, however the page measures it
//  · a long bill still goes on real pages, and each sending is its own — page 2 of the COPY is not taken for page 2
//    of the bill sent twice (the printer program dropped it)
//  · a job nobody collected in five minutes is not printed: the printer PC coming on in the morning does not pour out
//    last night's bills. It stays on the Printing list as not printed.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-printfix.mjs
import puppeteer from 'puppeteer-core';
import pgm from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const BASE = process.env.BASE || 'http://localhost:4010';
const here = path.dirname(fileURLToPath(import.meta.url));
const env = Object.fromEntries(fs.readFileSync(path.join(here, '../.env'), 'utf8').split(/\r?\n/).map(l => /^([A-Z_]+)=(.*)$/.exec(l)).filter(Boolean).map(m => [m[1], m[2].trim()]));
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 800 });
const errs = []; pg.on('pageerror', e => errs.push(e.message)); pg.on('dialog', d => d.dismiss());
await pg.setRequestInterception(true); pg.on('request', rq => { const u = rq.url(); if (/:41\d\d/.test(u) || (/\/api\/print\b/.test(u) && rq.method() !== 'GET')) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await pg.waitForFunction(() => window.eval('S').sales.length > 0, { timeout: 30000 }); await wait(1200);

// 1. short bills, with the heading made taller than it should be (what a wrong measure looks like to the pager)
const short = await pg.evaluate(async () => {
  const S = window.eval('S'), CFG = window.eval('CFG'), was = { st: CFG.bill.a5Style, sc: CFG.bill.a5Scale }, res = [];
  const base = S.sales.find(s => +s.total > 0 && !s.returnOf && !s.cancelled && s.lines.length >= 3);
  for (const st of ['sepos', 'boxed', 'bw']) for (const sc of [100, 130]) for (const pad of [0, 170, 260, 400]) for (const n of [1, 3, 6]) {
    CFG.bill.a5Style = st; CFG.bill.a5Scale = sc;
    const lines = []; while (lines.length < n) lines.push({ ...base.lines[lines.length % base.lines.length] });
    const html = window.eval('billDocument')({ ...base, lines, reprint: true, copyNo: 1 }, 'a5').replace('</style>', '.sp-head,.x-head,.bhead{padding-bottom:' + pad + 'px!important}</style>');
    const docs = await window.eval('a5PageDocs')(html, base.no);
    res.push({ k: [st, sc, pad, n].join('/'), sheets: docs.length });
  }
  CFG.bill.a5Style = was.st; CFG.bill.a5Scale = was.sc; return res });
const split = short.filter(x => x.sheets !== 1);
ok(short.length === 72 && !split.length, 'a bill of 1, 3 or 6 items is one sheet in every design and size, even when the page measures too tall', split.length ? JSON.stringify(split.slice(0, 5)) : short.length + ' bills');

// 2. a long bill: pages, and each sending its own
const long = await pg.evaluate(async () => {
  const S = window.eval('S'), CFG = window.eval('CFG'), was = CFG.bill.a5Style; CFG.bill.a5Style = 'sepos';
  const base = S.sales.find(s => +s.total > 0 && !s.returnOf && !s.cancelled && s.lines.length >= 3);
  const lines = []; while (lines.length < 40) lines.push({ ...base.lines[lines.length % base.lines.length] });
  const inv = { ...base, lines, proof: true };
  const sent = []; const real = window.printPaperOne; window.printPaperOne = (html, f, no, fb, done) => { sent.push({ html, no }); if (done) done() };
  const P = window.eval('printPaper');
  P(window.eval('billDocument')(inv, 'a5'), 'a5', inv.no, () => {}); await new Promise(r => setTimeout(r, 2500));
  const first = sent.splice(0);
  P(window.eval('billDocument')({ ...inv, reprint: true, copyNo: 1 }, 'a5'), 'a5', inv.no, () => {}); await new Promise(r => setTimeout(r, 2500));
  const copy = sent.splice(0); window.printPaperOne = real; CFG.bill.a5Style = was;
  const strip = h => h.replace(/<!--job [^>]*-->/, '');
  return { n1: first.length, n2: copy.length, sameWithoutMark: first.length > 1 && strip(first[1].html) === strip(copy[1].html), differ: first.length > 1 && first[1].html !== copy[1].html,
    marked: first.every(x => /<!--job \w+ \d+--><body/.test(x.html)), nos: first.map(x => x.no) } });
ok(long.n1 >= 2 && long.n1 === long.n2, 'a 40-line bill still goes on real pages', long.n1 + ' sheets · ' + long.nos.join(', '));
ok(long.marked && long.differ, 'page 2 of the copy is not the same job as page 2 of the bill — the printer program will not drop it', JSON.stringify({ sameWithoutMark: long.sameWithoutMark }));
ok(!errs.length, 'no script errors', errs.slice(0, 2).join(' | '));
await b.close();

// 3. the queue: a job that waited too long is not handed out
if (!env.PRINT_DEVICE_KEY || !env.DATABASE_URL) ok(false, 'the test server has a print key and a database to look in');
else {
  const u = new URL(env.DATABASE_URL); u.pathname = '/' + (process.env.E2E_DB || 'sepos_e2e');
  const db = new pgm.Client({ connectionString: u.href }); await db.connect();
  const next = async () => (await (await fetch(`${BASE}/api/print/next?wait=0&key=${encodeURIComponent(env.PRINT_DEVICE_KEY)}`)).json()).job;
  while (await next()) { /* empty the queue of anything other checks left */ }
  const html = '<html><body><div id="printArea"><div class="print r80">old</div></div></body></html>';
  const { rows: [old] } = await db.query(`INSERT INTO print_jobs (format, no, html, by_user, created_at) VALUES ('r80','OLD-1',$1,'check', now() - interval '9 hours') RETURNING id`, [html]);
  const { rows: [mid] } = await db.query(`INSERT INTO print_jobs (format, no, html, by_user, created_at) VALUES ('r80','OLD-2',$1,'check', now() - interval '6 minutes') RETURNING id`, [html]);
  const { rows: [neu] } = await db.query(`INSERT INTO print_jobs (format, no, html, by_user, created_at) VALUES ('r80','NEW-1',$1,'check', now() - interval '2 minutes') RETURNING id`, [html]);
  const got = await next(), after = await next();
  ok(got && got.no === 'NEW-1' && !after, 'the printer PC, asking for work, is given the bill sent two minutes ago and not the ones from six minutes and nine hours ago', JSON.stringify({ got: got && got.no, then: after && after.no }));
  const { rows } = await db.query(`SELECT no, status, error FROM print_jobs WHERE id = ANY($1) ORDER BY id`, [[old.id, mid.id]]);
  ok(rows.length === 2 && rows.every(x => x.status === 'failed' && /five minutes/.test(x.error || '')), 'the old ones stay on the list as not printed, with the reason', JSON.stringify(rows.map(x => x.no + ':' + x.status)));
  await db.query(`DELETE FROM print_jobs WHERE id = ANY($1)`, [[old.id, mid.id, neu.id]]); await db.end();
}
console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
