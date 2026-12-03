// 3 Dec 2026: the print helper can be downloaded from the site (Settings → Printing) as one file,
// Regal-print-setup.cmd, which carries the helper's files inside it. Read-only.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-printkit.mjs
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
const BASE = process.env.BASE || 'http://localhost:4010';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 900 });
const errs = []; pg.on('pageerror', e => { if (!/Failed to fetch/.test(e.message)) errs.push(e.message) }); pg.on('dialog', d => d.accept());
await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url()) || (rq.method() !== 'GET' && /books\/regal(\?|$|\/shift$)/.test(rq.url())) || /shop\/media/.test(rq.url())) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await wait(1500);
const no = await (await fetch(BASE + '/api/print/kit')).status;
ok(no === 401 || no === 403, 'without a sign-in the site does not hand it out', String(no));
const k = await pg.evaluate(async () => { const r = await fetch('/api/print/kit', { headers: { Authorization: 'Bearer ' + regalBridge.token() } }); const t = await r.text();
  return { st: r.status, disp: r.headers.get('content-disposition') || '', len: t.length, head: t.slice(0, 9), files: (t.match(/^::FILE .+$/gm) || []).map(x => x.slice(7).trim()), crlf: /\r\n/.test(t), secret: /"key"\s*:\s*"[^"]+|password|Bearer /i.test(t.slice(0, 2000)) } });
ok(k.st === 200 && /Regal-print-setup\.cmd/.test(k.disp) && k.head === '@echo off' && k.crlf, 'signed in, it comes as Regal-print-setup.cmd', k.len + ' bytes');
ok(['setup.ps1', 'helper\\start.cmd', 'helper\\agent.mjs', 'helper\\print-image.ps1', 'helper\\print-raw.ps1'].every(f => k.files.includes(f)) && !k.secret, 'the helper\'s five files are inside it', k.files.join(', '));
// the button in Settings downloads it
await pg.evaluate(() => { window._dl = []; const cl = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window._dl.push(this.download); return } return cl.call(this) };
  window.eval('setTab="done"'); window.eval('go')('settings') }); await wait(600);
let has = !!(await pg.$('[data-act="printKit"]'));
if (!has) { await pg.evaluate(() => { const t = [...document.querySelectorAll('button,a')].find(x => /^printing$/i.test((x.innerText || '').trim())); if (t) t.click() }); await wait(500); has = !!(await pg.$('[data-act="printKit"]')) }
ok(has, 'Settings has "Download the print helper" with the steps beside it');
if (has) { await pg.evaluate(() => document.querySelector('[data-act="printKit"]').click()); await wait(2500) }
const dl = await pg.evaluate(() => window._dl);
ok(dl.length === 1 && dl[0] === 'Regal-print-setup.cmd', 'pressing it saves the file', dl.join(', '));
ok(!errs.length, 'no script errors', errs.join(' | ').slice(0, 300));
await b.close(); console.log(`\n${pass} passed, ${fail} failed`); process.exit(fail ? 1 : 0);
