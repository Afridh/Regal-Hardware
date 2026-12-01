// A screenshot of an item's page on the online shop at a laptop's size, with a tall test picture in the photo box.
import puppeteer from 'puppeteer-core';
const BASE = process.env.BASE || 'http://localhost:4010', OUT = process.argv[2] || 'pdp.png';
const b = await puppeteer.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', headless: true, args: ['--no-sandbox'] });
const pg = await b.newPage(); await pg.setViewport({ width: 1366, height: 650 });
await pg.goto(BASE + '/#/p/1', { waitUntil: 'networkidle2' }); await pg.reload({ waitUntil: 'networkidle2' }); await pg.waitForSelector('#gmain');
const r = await pg.evaluate(async () => { const g = document.getElementById('gmain');
  const c = document.createElement('canvas'); c.width = 900; c.height = 900; const x = c.getContext('2d'); x.fillStyle = '#f3d9db'; x.fillRect(0, 0, 900, 900); x.fillStyle = '#333'; x.fillRect(250, 300, 400, 400);
  g.innerHTML = '<img id="pimg" src="' + c.toDataURL() + '">'; await new Promise(r => setTimeout(r, 600));
  const a = g.getBoundingClientRect(), i = g.querySelector('img').getBoundingClientRect();
  return { box: [Math.round(a.width), Math.round(a.height)], boxBottom: Math.round(a.bottom), img: [Math.round(i.width), Math.round(i.height)], win: innerHeight } });
console.log(JSON.stringify(r));
await pg.screenshot({ path: OUT }); await b.close();
