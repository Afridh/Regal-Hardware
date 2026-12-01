// Screenshots of the one-screen product form (new, and editing) at the till's screen size.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/shot-prodone.mjs <shot-dir>
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '.';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
const wait = ms => new Promise(r => setTimeout(r, ms));
const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 768 });
pg.on('pageerror', e => console.log('PAGE ERROR', e.message)); pg.on('dialog', d => d.accept());
await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url()) || (rq.method() === 'PUT' && /books/.test(rq.url()))) return rq.abort(); rq.continue() });
await pg.goto(BASE + '/pos', { waitUntil: 'networkidle2' });
await pg.waitForFunction(() => document.getElementById('lockScreen') || document.querySelector('#nav button'), { timeout: 25000 });
if (await pg.$('#lockScreen')) {
  if (!(await pg.$('#lockUser')) && !(await pg.$('#lockPw'))) await pg.evaluate(() => shopLockPassword());
  if (await pg.$('#lockUser')) await pg.type('#lockUser', 'Afridh');
  await pg.waitForSelector('#lockPw'); await pg.type('#lockPw', 'Afridh123'); await pg.click('#lockGo');
  await pg.waitForFunction(() => !document.getElementById('lockScreen'), { timeout: 20000 });
}
await wait(1500); fs.mkdirSync(OUT, { recursive: true });
await pg.evaluate(() => { document.querySelectorAll('.modal,.toast').forEach(m => m.remove()); const C = window.eval('CFG'); delete C.prodFormOne; C.prodForm = 'updater'; window.eval('productModal')() }); await wait(600);
const info = await pg.evaluate(() => { const bx = document.querySelector('.pm-box'), body = document.querySelector('.pm-body'); const r = id => { const e = document.getElementById(id); return e ? Math.round(e.getBoundingClientRect().bottom) : null };
  return { one: bx.classList.contains('pm-one'), scroll: body.scrollHeight - body.clientHeight, bodyBottom: Math.round(body.getBoundingClientRect().bottom), pweb: r('pweb'), pmin: r('pmin'), sw: r('ponlineSw') } });
console.log(JSON.stringify(info));
await pg.screenshot({ path: path.join(OUT, 'one-new.png') });
await pg.evaluate(() => { document.querySelectorAll('.modal').forEach(m => m.remove()); const S = window.eval('S'); window.eval('productModal')(S.products.find(p => p.active !== false).id) }); await wait(600);
await pg.screenshot({ path: path.join(OUT, 'one-edit.png') });
await pg.setViewport({ width: 390, height: 844, isMobile: true }); await wait(400);
await pg.screenshot({ path: path.join(OUT, 'one-phone.png') });
await b.close();
