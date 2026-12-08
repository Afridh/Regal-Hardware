// The shop's owners (8 Dec 2026, the owner asked for two). Settings → Shop details → Owners: each with a name, a
// mobile and an email. The first owner's mobile is still CFG.shop.owner, as it always was (it may hold several
// numbers separated by commas, as before); the second is CFG.shop.owner2. Emails: CFG.shop.ownerMail and
// CFG.shop.owner2Mail. Everything that texts or emails "the owner" goes to all of them, through these two.
// Keep in step with ownerPhones()/ownerMails() in frontend/index.html.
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

/** every owner email, each once (CFG.mail.owner kept for any list typed there before) */
export function ownerMails(CFG) {
  const raw = [CFG?.shop?.ownerMail, CFG?.shop?.owner2Mail, ...String(CFG?.mail?.owner || '').split(/[,;\s]+/)];
  const out = [];
  for (const x of raw) { const m = String(x || '').trim().toLowerCase(); if (isMail(m) && !out.includes(m)) out.push(m); }
  return out;
}
