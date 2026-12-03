// regalhw.lk/demo: the real till (frontend/index.html) to try, with no sign-in and nothing saved (3 Dec 2026).
// The page is the till itself, changed on the way out in three ways:
//   - demo-sandbox.js runs first: storage kept in memory, no server, no print helper, no other tabs
//   - regal-bridge.js (the link to the shop's books on the server) is left out altogether
//   - the owner's name is "Admin", and there is no signing out
//   - the tests' sample shop (tools/fixtures/sample-shop.js) is filled in when the page has started
// Nothing the visitor does goes anywhere: it is gone when the tab is closed.
import fs from 'node:fs';
import path from 'node:path';
import { SAMPLE_SHOP_JS } from '../../tools/fixtures/sample-shop.js';

const START = `<script src="/demo-sandbox.js"></script>`;
const FILL = `<script>
// no signing out and no sign-in screen in the demo
signOut = function () { toast('This is the demo till: there is no signing out', 'ok'); };
shopLock = function () {};
${SAMPLE_SHOP_JS}
document.addEventListener('DOMContentLoaded', function () {
  try {
    sampleShop();
    CFG.print = Object.assign({}, CFG.print, { agent: '' });   // the browser's own print, never the counter's helper
    S.view = landingView();
    render(); drawPhone();
    setTimeout(function () { toast('Demo till: sample shop, nothing is saved', 'ok'); }, 900);
  } catch (e) { console.error('demo: the sample shop did not load', e); }
});
</script>`;

let kept = { at: 0, html: '' };

export function demoPage(appDir) {
  const file = path.join(appDir, 'index.html');
  const at = fs.statSync(file).mtimeMs;
  if (kept.at === at && kept.html) return kept.html;
  let html = fs.readFileSync(file, 'utf8');
  const bridge = /<script src="\/?regal-bridge\.js[^"]*"><\/script>\s*/;
  if (!bridge.test(html)) throw new Error('demo: regal-bridge.js was not found in index.html, so the demo cannot be cut off from the server');
  html = html.replace(bridge, '');
  // the sandbox goes before every other script on the page
  const firstScript = html.indexOf('<script');
  html = html.slice(0, firstScript) + START + '\n' + html.slice(firstScript);
  // the owner's account is shown as "Admin" in the demo (the update log's author too); the link to the
  // app's releases on GitHub keeps its own address
  html = html.replace(/'Afridh'/g, "'Admin'").replace(/Super Admin Afridh/g, 'Super Admin').replace(/Afridh's/g, "the owner's");
  if (/[^/]Afridh(?!\/Regal|123)/.test(html)) console.warn('demo: the name Afridh is still in the demo page somewhere');
  html = html.replace('<title>Regal Hardware</title>', '<title>Regal Hardware · Demo till</title>');
  const end = html.lastIndexOf('</body>');
  html = html.slice(0, end) + FILL + '\n' + html.slice(end);
  kept = { at, html };
  return html;
}
