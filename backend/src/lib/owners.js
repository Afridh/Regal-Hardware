// The shop's owners (8 Dec 2026, the owner asked for two). Settings → Shop details → Owners: each with a name, a
// mobile and an email. The first owner's mobile is still CFG.shop.owner, as it always was (it may hold several
// numbers separated by commas, as before); the second is CFG.shop.owner2. Emails: CFG.shop.ownerMail and
// CFG.shop.owner2Mail. Everything that texts or emails "the owner" goes to all of them, through these two.
// Keep in step with ownerPhones()/ownerMails() in frontend/index.html.
import nodemailer from 'nodemailer';
const isMail = (s) => /^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]+$/.test(String(s || '').trim());

/** every owner mobile, as 07XXXXXXXX where it can be, each once */
/* "0771234567, 0777654321" is two numbers; "+94 77 123 4567" is one: split on commas, and on spaces only where
   the piece holds more digits than one number has */
const piecesOf = (v) => String(v || '').split(/[,;/]+/).flatMap(x => x.replace(/\D/g, '').length > 12 ? x.split(/\s+/) : [x]);
export function ownerPhonesOfShop(shop) {
  const raw = [...piecesOf(shop?.owner), ...piecesOf(shop?.owner2)];
  const out = [], seen = new Set();
  for (const x of raw) {
    let d = String(x || '').replace(/\D/g, '');
    if (d.startsWith('94') && d.length === 11) d = '0' + d.slice(2);
    if (d.length < 9 || seen.has(d.slice(-9))) continue;
    seen.add(d.slice(-9)); out.push(d);
  }
  return out;
}
export const ownerPhones = (CFG) => ownerPhonesOfShop(CFG?.shop || {});

/* 8 Dec 2026, the owner: "if a mail address is added then to the mail, if not to the phone". How the owners are
   reached (Settings → Messages → "How the owners get their messages", CFG.msg.ownerVia):
     either — an owner with an email gets the email, an owner without one gets the text (the default);
     both   — every owner mobile is texted and every owner email is mailed;
     text   — texts only.
   ownerTextPhones is who to TEXT under that rule; mailOwners below does the emails. An owner with an email is
   still texted while the mail server is not filled in, so a message is never sent nowhere.
   Keep in step with ownerVia()/ownerTextPhones() in frontend/index.html. */
export function ownerVia(CFG) {
  const v = CFG?.msg?.ownerVia;
  if (v === 'either' || v === 'both' || v === 'text') return v;
  return CFG?.mail?.ownerTexts === false ? 'text' : 'either';
}
export function ownerTextPhones(CFG) {
  const all = ownerPhones(CFG), m = CFG?.mail || {}, sh = CFG?.shop || {};
  if (ownerVia(CFG) !== 'either' || !m.host || !m.user || !m.pass) return all;
  const skip = new Set();
  for (const [p, mail] of [[sh.owner, sh.ownerMail], [sh.owner2, sh.owner2Mail]])
    if (isMail(mail)) for (const d of ownerPhonesOfShop({ owner: p })) skip.add(d.slice(-9));
  return all.filter(d => !skip.has(d.slice(-9)));
}

/** every owner email, each once (CFG.mail.owner kept for any list typed there before) */
export function ownerMails(CFG) {
  const raw = [CFG?.shop?.ownerMail, CFG?.shop?.owner2Mail, ...String(CFG?.mail?.owner || '').split(/[,;\s]+/)];
  const out = [];
  for (const x of raw) { const m = String(x || '').trim().toLowerCase(); if (isMail(m) && !out.includes(m)) out.push(m); }
  return out;
}

/* 8 Dec 2026, the owner: "mail whenever the action is taken, like the local message". Every text the server sends
   the owners (the day's summary, camera alarms, ratings, a customer saying they paid, staff not in) goes to the
   owners' emails as well, the same words, through the shop's mail server (Settings → Messages → Email). Switched
   off with CFG.mail.ownerTexts === false. Never throws: the text has already gone either way. */
export async function mailOwners(CFG, body) {
  try {
    const cfg = CFG?.mail || {}, to = ownerMails(CFG);
    if (ownerVia(CFG) === 'text' || !cfg.host || !cfg.user || !cfg.pass || !to.length || !String(body || '').trim()) return false;
    const shop = String(CFG?.shop?.name || 'Regal Hardware').replace(/^REGAL HARDWARE$/, 'Regal Hardware');
    const raw = String(cfg.from || '').trim(), m = raw.match(/^"?([^"<]*?)"?\s*<[^>]*>\s*$/);
    const name = (m ? m[1].trim() : (raw && !raw.includes('@') ? raw : '')) || shop;
    const first = String(body).split('\n').map(x => x.trim()).find(x => x && !/^(dear|hi|hello|ayubowan)\b/i.test(x)) || 'A message for the owner';
    const line = first.replace(/[.:,;\s]+$/, '');
    const esc = (x) => String(x).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    await nodemailer.createTransport({ host: cfg.host, port: +cfg.port || 587, secure: (+cfg.port || 587) === 465 || cfg.secure === true, auth: { user: cfg.user, pass: cfg.pass }, connectionTimeout: 20000 })
      .sendMail({ from: { name, address: String(cfg.user).trim() }, to: to.join(', '), subject: `${shop}: ${line.length > 80 ? line.slice(0, 77) + '…' : line}`,
        text: String(body), html: '<div style="font:15px/1.55 Arial,Helvetica,sans-serif;color:#1d1b1c">' + esc(body).replace(/\n/g, '<br>') + '</div>' });
    return true;
  } catch (e) { console.warn('owner email:', e.message); return false; }
}
