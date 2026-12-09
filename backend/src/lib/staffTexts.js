// Texts to a member of staff about their own day, sent the moment the punch reaches the server — from
// the shift clock (regalhw.lk/shift), the fingerprint machine or the till's attendance board alike:
//   checked in        "you checked in at 8:02 am" (and how late, past the start and the grace)
//   checked out       "you checked out at 6:05 pm. Worked 9 h 10 min today."
//   late from a break "you were back from Lunch at 1:42 pm, 12 min late (30 min allowed, took 42)"
// Only for today, so correcting an old day sends nothing. Each can be switched off in Settings →
// Attendance (CFG.msg.staffIn / staffOut / staffBreakLate), and nothing goes when sending is off.
import { letter } from './letter.js';
import { ownerTextPhones } from './owners.js';
import { leaveCfg, poyaOff, group as leaveGroup } from './leaveRules.js';

const toMin = (t) => { const [h, m] = String(t || '0:0').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
const nice = (t) => { const m = toMin(t), h = Math.floor(m / 60) % 24, mm = String(m % 60).padStart(2, '0'); return `${h % 12 || 12}:${mm} ${h < 12 ? 'am' : 'pm'}`; };
const dur = (m) => { m = Math.max(0, Math.round(m)); const h = Math.floor(m / 60); return h ? `${h} h ${m % 60} min` : `${m} min`; };
export const shopToday = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });

/* the mobile for a member of staff: their staff card, or the user they sign in as */
function phoneOf(S, e) {
  const raw = e.phone || (S.users || []).find(u => u && (u.name === e.userName || u.name === e.name))?.phone || '';
  let d = String(raw).replace(/\D/g, ''); if (d.startsWith('94') && d.length === 11) d = '0' + d.slice(2);
  return /^07\d{8}$/.test(d) ? d : '';
}

/** What this punch should tell the person — compares the day as it was (prev) with the day now (next). */
export function staffTexts(data, date, empId, prev, next) {
  const S = data?.S || {}, CFG = data?.CFG || {}, msg = CFG.msg || {};
  if (!next || date !== shopToday() || !msg.live) return [];
  const e = (S.employees || []).find(x => x && String(x.id) === String(empId));
  if (!e || e.active === false) return [];
  const to = phoneOf(S, e); if (!to) return [];
  const set = (S.shift && S.shift.settings) || {}, first = String(e.name || '').split(' ')[0];
  const out = [];
  if (msg.staffIn !== false && next.in && !(prev && prev.in)) {
    const late = toMin(next.in) - toMin(set.startTime || '08:00') - (+set.graceMin || 0);
    out.push(`${first}, you checked in at ${nice(next.in)}.${late > 0 ? ` That is ${dur(late)} late.` : ''}`);
  }
  if (msg.staffBreakLate !== false) {
    for (const b of (next.breaks || [])) {
      if (!b || !b.end) continue;
      const was = (prev && prev.breaks || []).find(x => x && (x.id === b.id) && x.start === b.start);
      if (was && was.end) continue;                                    // ended before: already told
      const def = (set.breaks || []).find(x => x && x.id === b.id);
      if (!def) continue;
      const allow = (+def.mins || Math.max(0, toMin(def.end) - toMin(def.start))) + (+def.extra || 0);
      const took = toMin(b.end) - toMin(b.start);
      if (allow && took > allow) out.push(`${first}, you were back from ${b.name || def.name} at ${nice(b.end)}, ${dur(took - allow)} late (${allow} min allowed, you took ${took}).`);
    }
  }
  if (msg.staffOut !== false && next.out && !(prev && prev.out) && next.in) {
    const brk = (next.breaks || []).reduce((a, b) => a + (b && b.end && b.start ? Math.max(0, toMin(b.end) - toMin(b.start)) : 0), 0);
    out.push(`${first}, you checked out at ${nice(next.out)}. Worked ${dur(toMin(next.out) - toMin(next.in) - brk)} today.`);
  }
  return out.map(body => ({ to, body: letter(CFG, 'staff', body), name: e.name }));
}

/** Everyone on a break right now who has gone past what it allows and has not been warned for this break. */
export function breakOverTexts(data, nowMs = Date.now()) {
  const S = data?.S || {}, CFG = data?.CFG || {}, msg = CFG.msg || {};
  if (!msg.live || msg.staffBreakOver === false) return [];
  const date = shopToday(), day = (S.shift && S.shift.days && S.shift.days[date]) || {};
  const set = (S.shift && S.shift.settings) || {};
  const nowM = (() => { const p = new Date(nowMs).toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo', hour12: false }).split(':'); return (+p[0]) * 60 + (+p[1]); })();
  const out = [];
  for (const [empId, r] of Object.entries(day)) {
    if (!r || !r.in || r.out) continue;
    const b = (r.breaks || []).find(x => x && !x.end); if (!b || b.warnedAt) continue;
    const def = (set.breaks || []).find(x => x && x.id === b.id);
    const allow = def ? (+def.mins || Math.max(0, toMin(def.end) - toMin(def.start))) + (+def.extra || 0) : 0;
    if (!allow) continue;
    const away = b.startAt ? Math.floor((nowMs - Number(b.startAt)) / 60000) : nowM - toMin(b.start);
    if (away <= allow) continue;
    const e = (S.employees || []).find(x => x && String(x.id) === String(empId)); if (!e || e.active === false) continue;
    const to = phoneOf(S, e); if (!to) continue;
    const first = String(e.name || '').split(' ')[0], what = b.name || (def && def.name) || 'break';
    out.push({ to, empId: String(empId), date, start: b.start, name: e.name,
      body: letter(CFG, 'staff', `${first}, your ${what} break time is over — ${allow} min allowed, you have been away ${away} min. Please come back now.`) });
  }
  return out;
}

/** Late, and not checked in (2 Dec 2026). Ten minutes after the start (and the grace) anyone who should be in and
 *  is not gets one text; the owner gets one text with who is not in yet and who is on leave today.
 *  Nothing goes on a day the shop is closed (a holiday on the list, the weekly day off, a Poya day everyone has
 *  off) or before the first person has checked in — so a holiday the server does not know about texts nobody.
 *  Left out: directors and the owner, anyone on approved leave or marked absent, and anyone who has not punched
 *  at all in the last two weeks (someone on the roll who does not use the clock). Switches: Settings →
 *  Attendance (CFG.msg.staffLate, CFG.msg.ownerLate). The caller sends each only once (regal.js lateWatch). */
export function lateTexts(data, nowMs = Date.now()) {
  const S = data?.S || {}, CFG = data?.CFG || {}, msg = CFG.msg || {};
  const date = new Date(nowMs).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
  const none = { date, people: [], owner: [] };
  if (!msg.live || (msg.staffLate === false && msg.ownerLate === false)) return none;
  const sh = S.shift || {}, set = sh.settings || {}, days = sh.days || {}, day = days[date] || {};
  const p = new Date(nowMs).toLocaleTimeString('en-GB', { timeZone: 'Asia/Colombo', hour12: false }).split(':'), nowM = (+p[0]) * 60 + (+p[1]);
  const due = toMin(set.startTime || '08:00') + (+set.graceMin || 0) + Math.max(1, +set.lateTextMin || 10);
  if (nowM < due || nowM > due + 180) return none;
  const c = leaveCfg(CFG);
  if (!(sh.openDays || []).includes(date)) {
    if ((sh.holidays || []).some(h => h && h.date === date)) return none;
    if (set.slCalendar && (set.weeklyOff || []).includes(new Date(date + 'T12:00:00Z').getUTCDay())) return none;
    if (poyaOff(c, date)) return none;
  }
  if (!Object.values(day).some(r => r && r.in)) return none;
  const low = v => String(v || '').toLowerCase().trim();
  const since = new Date(nowMs - 14 * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
  const punches = id => Object.entries(days).some(([d, recs]) => d >= since && d < date && recs && recs[id] && recs[id].in);
  const onLeave = e => (Array.isArray(S.leaves) ? S.leaves : []).some(l => l && l.status === 'approved' && l.from <= date && l.to >= date && (low(l.who) === low(e.name) || low(l.who) === low(e.userName)));
  const late = [], off = [];
  for (const e of (S.employees || [])) {
    if (!e || e.active === false || !e.name || ['demo', 'demo user'].includes(low(e.name))) continue;
    const u = (S.users || []).find(x => x && (low(x.name) === low(e.userName) || low(x.name) === low(e.name)));
    if (u && u.active === false) continue;
    if (['owner', 'super admin', 'superadmin'].includes(low((u && u.role) || e.position)) || leaveGroup(c, (u && u.name) || e.name) === 'director') continue;
    const r = day[e.id];
    if (onLeave(e) || (r && r.status === 'leave')) { off.push(e); continue; }
    if (r && (r.in || r.status === 'absent')) continue;
    if (!punches(e.id)) continue;
    late.push(e);
  }
  if (!late.length) return none;
  const opened = nice(set.startTime || '08:00'), nowT = nice(`${p[0]}:${p[1]}`), people = [], owner = [];
  let ownerBody = '';
  if (msg.staffLate !== false) for (const e of late) {
    const to = phoneOf(S, e); if (!to) continue;
    people.push({ to, empId: String(e.id), date, name: e.name,
      body: letter(CFG, 'staff', `${String(e.name).split(' ')[0]}, the shop opened at ${opened} and you have not checked in yet — it is ${nowT}. You are late. Please check in as soon as you arrive.`) });
  }
  if (msg.ownerLate !== false) {
    const body = `Not in by ${nowT}: ${late.map(e => e.name).join(', ')}.${off.length ? ` On leave today: ${off.map(e => e.name).join(', ')}.` : ''}`;
    const seen = new Set();
    ownerBody = letter(CFG, 'owner', body);   // the email carries it to an owner who has one (routes/regal.js)
    for (const raw of ownerTextPhones(CFG)) {   // both owners (8 Dec 2026); one with an email gets the email
      let d = raw.replace(/\D/g, ''); if (d.startsWith('94') && d.length === 11) d = '0' + d.slice(2);
      if (!/^07\d{8}$/.test(d) || seen.has(d)) continue;
      seen.add(d); owner.push({ to: d, date, name: 'the owner', body: letter(CFG, 'owner', body) });
    }
  }
  return { date, people, owner, ownerBody };
}

/** Send them, one after another, without holding up the punch. */
export function sendStaffTexts(data, list, send) {
  if (!list || !list.length) return;
  const cfg = { ...((data && data.CFG && data.CFG.msg) || {}) };
  (async () => { for (const t of list) { try { await send(cfg, t.to, t.body); } catch (e) { console.warn('staff text to', t.name, 'not sent:', e.message); } } })();
}
