// The Colour Studio at /colours (1 Dec 2026, the owner: a page where the customer finds colours from a photo, tries
// them on a wall, and asks an AI designer). The page opens with its 2,000-odd shades and works with the designer
// switched off; with it on, the designer's answer becomes three schemes of real shades that paint the room; the
// server gives no design without the shop's key; the shop links to it.
//   node backend/tools/run-e2e.mjs --keep ;  node backend/tools/check-colours.mjs [shot-dir]
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || '';
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p => fs.existsSync(p));
let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const wait = ms => new Promise(r => setTimeout(r, ms));
// ---- the server
const rd = await fetch(BASE + '/api/colour/ready'); const rdj = await rd.json().catch(() => ({}));
ok(rd.ok && typeof rdj.ai === 'boolean', 'the server says whether the designer is switched on', JSON.stringify(rdj));
const noq = await fetch(BASE + '/api/colour/design', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
ok(rdj.ai ? noq.status === 400 : noq.status === 503, rdj.ai ? 'a request with nothing in it is turned away' : 'with no key on the server it gives no design, and says so', noq.status + ' ' + (await noq.text()).slice(0, 90));
const pgRes = await fetch(BASE + '/colours'); const html = await pgRes.text();
ok(pgRes.ok && /Colour Studio/.test(html) && !/sk-ant-/.test(html), 'regalhw.lk/colours serves the page, with no key in it');

const b = await puppeteer.launch({ executablePath: exe, headless: true, args: ['--no-sandbox'] });
const shot = async (pg, n) => { if (OUT) { await wait(700); fs.mkdirSync(OUT, { recursive: true }); await pg.screenshot({ path: path.join(OUT, n + '.png') }) } };
// ---- the page, the designer off (as it is until the shop puts its key in)
{ const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 800 });
  const errs = []; pg.on('pageerror', e => errs.push(e.message));
  await pg.setRequestInterception(true); pg.on('request', rq => { if (/\/api\/colour\/ready/.test(rq.url())) return rq.respond({ status: 200, contentType: 'application/json', body: '{"ok":true,"ai":false}' }); rq.continue() });
  await pg.goto(BASE + '/colours', { waitUntil: 'networkidle2' }); await wait(500);
  const s = await pg.evaluate(() => ({ count: +document.getElementById('count').textContent.replace(/\D/g, ''), form: document.getElementById('aiform').hidden, schemes: document.querySelectorAll('.scheme').length, tab: document.getElementById('t-ai').textContent }));
  ok(s.count > 2000, 'the page opens with more than 2,000 shades', s.count);
  ok(s.form && s.schemes === 6 && /schemes/i.test(s.tab), 'designer off: six ready-made schemes stand in its place, no box that cannot answer', JSON.stringify(s));
  await shot(pg, 'colours-home');
  await pg.evaluate(() => document.querySelector('[data-see="1"]').click()); await wait(400);
  const w = await pg.evaluate(() => ({ tab: document.getElementById('t-wall').getAttribute('aria-selected'), said: document.getElementById('wsaid').textContent }));
  ok(w.tab === 'true' && /Painted with/.test(w.said), 'a scheme paints the sample room', w.said);
  await shot(pg, 'colours-wall');
  // a tap on a wall with a shade picked from the list
  await pg.evaluate(() => { document.getElementById('t-shades').click(); document.getElementById('sq').value = 'teal'; document.getElementById('sq').dispatchEvent(new Event('input')) }); await wait(300);
  const found = await pg.evaluate(() => { const x = document.querySelector('#sgrid .sw'); if (!x) return ''; x.click(); return document.querySelector('#sdetail h3').textContent });
  ok(/teal/i.test(found), 'searching "teal" finds shades, and one can be picked', found);
  await pg.evaluate(() => document.querySelector('#sdetail [data-add]').click()); await wait(200);
  const wa = await pg.evaluate(() => decodeURIComponent(document.getElementById('wa').href));
  ok(/wa\.me\/94772222259/.test(wa) && wa.includes(found), 'the shade kept goes into the WhatsApp message to the shop', wa.slice(0, 120));
  await pg.evaluate(() => document.getElementById('t-photo').click()); await wait(300);
  ok(await pg.evaluate(() => document.querySelectorAll('#pfound .match').length) >= 4, 'the sample photo gives its main colours, each matched to a shade');
  await pg.setViewport({ width: 390, height: 844, isMobile: true }); await wait(300);
  ok(await pg.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'at phone width nothing runs off the side');
  await shot(pg, 'colours-phone');
  ok(!errs.length, 'no page errors', errs.slice(0, 2).join(' | '));
  await pg.close() }
// ---- the designer on: its answer (stood in for here) becomes three schemes of real shades
{ const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 800 });
  const errs = []; pg.on('pageerror', e => errs.push(e.message)); let sent = null;
  await pg.setRequestInterception(true); pg.on('request', rq => { const u = rq.url();
    if (/\/api\/colour\/ready/.test(u)) return rq.respond({ status: 200, contentType: 'application/json', body: '{"ok":true,"ai":true}' });
    if (/\/api\/colour\/design/.test(u)) { sent = JSON.parse(rq.postData() || '{}'); return rq.respond({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, schemes: [
      { title: 'Lagoon calm', why: 'Cool water colours for a quiet room.', main: '#CFE6E5', accent: '#2E9395', trim: '#F3F2EC' },
      { title: '<b>Sand</b>', why: 'Warm and easy.', main: '#E6D6BE', accent: '#8E4B3F', trim: '#F6F3E8' },
      { title: 'Bad one', why: 'x', main: 'red', accent: '#000000', trim: '#FFFFFF' }], walls: [] }) }) }
    rq.continue() });
  await pg.goto(BASE + '/colours', { waitUntil: 'networkidle2' }); await wait(500);
  ok(await pg.evaluate(() => !document.getElementById('aiform').hidden), 'designer on: the box to describe the room shows');
  await pg.evaluate(() => document.querySelector('#aichips [data-q]').click());
  await pg.evaluate(() => document.getElementById('aigo').click()); await wait(700);
  const a = await pg.evaluate(() => ({ n: document.querySelectorAll('.scheme').length, head: document.getElementById('aihead').textContent, first: [...document.querySelectorAll('.scheme')[0].querySelectorAll('li span')].map(x => x.textContent), raw: document.querySelectorAll('.scheme b b').length, said: document.getElementById('aisaid').textContent }));
  ok(sent && sent.q && !sent.image, 'the customer\'s words go to the shop\'s own server (no photo: the sample room is not sent)', JSON.stringify(sent).slice(0, 80));
  ok(a.n === 2 && /designer/.test(a.head) && a.first.length === 3 && a.first.every(t => /: \S/.test(t)), 'the answer becomes schemes of named shades; one with a colour that is not a colour is left out', JSON.stringify(a.first));
  ok(a.raw === 0, 'words in the answer are shown as words, never run as page code');
  await shot(pg, 'colours-ai');
  ok(!errs.length, 'no page errors', errs.slice(0, 2).join(' | '));
  await pg.close() }
// ---- the shop leads to it
{ const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 800 });
  await pg.setRequestInterception(true); pg.on('request', rq => { if (/:41\d\d/.test(rq.url())) return rq.abort(); rq.continue() });
  await pg.goto(BASE + '/', { waitUntil: 'networkidle2' }); await wait(600);
  const l = await pg.evaluate(() => ({ nav: !!document.querySelector('#dnav a.cs[href="/colours"]'), band: !!document.querySelector('.cstudio a[href="/colours"]') }));
  ok(l.nav && l.band, 'the shop\'s menu and home page link to the Colour Studio', JSON.stringify(l));
  await pg.close() }
console.log(`\n${pass} passed, ${fail} failed`);
await b.close();
process.exit(fail ? 1 : 0);
