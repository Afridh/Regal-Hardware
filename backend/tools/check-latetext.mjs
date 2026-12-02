// Late and not checked in (2 Dec 2026): ten minutes after the start, whoever should be in and is not gets one
// text, and the owner one with the names and who is on leave. Nothing on a closed day, nothing before the first
// check-in, nothing to directors, people on leave, or someone who does not use the clock.
//   node backend/tools/check-latetext.mjs        (no server or database needed)
import { lateTexts } from '../src/lib/staffTexts.js';

let pass = 0, fail = 0; const ok = (c, m, x = '') => { c ? pass++ : fail++; console.log((c ? 'PASS ' : 'FAIL ') + m + (x !== '' ? '  ' + x : '')) };
const DAY = '2026-12-02';                                     // a Wednesday, not a Poya day
const at = (hm, day = DAY) => new Date(`${day}T${hm}:00+05:30`).getTime();
const before = (n) => new Date(at('12:00') - n * 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Colombo' });
function books(over = {}) {
  const emp = (id, name, extra = {}) => ({ id, name, userName: name, phone: '07712300' + String(id).padStart(2, '0'), active: true, ...extra });
  const d = {
    CFG: { shop: { name: 'Regal Hardware', owner: '0770000001, 0770000002' }, msg: { live: true }, leave: { groups: { boss: 'director' } } },
    S: {
      employees: [emp(1, 'Kamal Perera'), emp(2, 'Nimal'), emp(3, 'Sunil'), emp(4, 'Boss'), emp(5, 'Ravi'), emp(6, 'Driver Who Never Punches'), emp(7, 'Saman', { phone: '' })],
      users: [{ name: 'Boss', role: 'Admin' }],
      leaves: [{ who: 'Sunil', from: DAY, to: DAY, status: 'approved' }],
      shift: { settings: { startTime: '08:00', graceMin: 5 }, holidays: [], days: {
        [before(1)]: { 1: { in: '08:00' }, 2: { in: '08:00' }, 3: { in: '08:00' }, 4: { in: '09:00' }, 5: { in: '08:00' }, 7: { in: '08:00' } },
        [DAY]: { 2: { status: 'work', in: '07:55' }, 5: { status: 'absent' } } } }
    }
  };
  return typeof over === 'function' ? (over(d), d) : d;
}

let t = lateTexts(books(), at('08:10'));
ok(!t.people.length && !t.owner.length, 'before ten minutes past the start and the grace: nobody is told');
t = lateTexts(books(), at('08:16'));
ok(t.people.length === 1 && t.people[0].name === 'Kamal Perera', 'late with a mobile: that person is texted', t.people.map(x => x.name).join(', '));
ok(/^Dear Team Member,\nKamal, the shop opened at 8:00 am and you have not checked in yet — it is 8:16 am\. You are late\./.test(t.people[0].body), 'the text says when the shop opened and the time now', JSON.stringify(t.people[0].body.split('\n')[1]));
ok(t.owner.length === 2 && /Not in by 8:16 am: Kamal Perera, Saman\. On leave today: Sunil\./.test(t.owner[0].body), 'the owner: who is not in (with or without a mobile) and who is on leave', JSON.stringify(t.owner[0].body.split('\n')[1]));
const names = t.owner[0].body;
ok(!/Nimal|Boss|Ravi|Driver/.test(names), 'left out: the one who is in, the director, the one marked absent, the one who never punches');
ok(t.owner.map(o => o.to).join() === '0770000001,0770000002', 'each of the owner\'s numbers once', t.owner.map(o => o.to).join());

ok(!lateTexts(books(d => { d.S.shift.days[DAY] = { 5: { status: 'absent' } } }), at('08:30')).owner.length, 'nobody has checked in yet (a holiday the server does not know): nothing');
ok(!lateTexts(books(d => { d.S.shift.holidays = [{ date: DAY, name: 'Stock take' }] }), at('08:30')).owner.length, 'a holiday on the shop\'s list: nothing');
ok(!lateTexts(books(d => { d.S.shift.settings.slCalendar = true; d.S.shift.settings.weeklyOff = [3] }), at('08:30')).owner.length, 'the weekly day off: nothing');
ok(lateTexts(books(d => { d.S.shift.settings.slCalendar = true; d.S.shift.settings.weeklyOff = [3]; d.S.shift.openDays = [DAY] }), at('08:30')).owner.length === 2, 'a day off the shop opened anyway: told');
ok(!lateTexts(books(d => { d.CFG.leave.poyaDays = { 2026: [DAY] } }), at('08:30')).owner.length, 'a Poya day everyone has off: nothing');
ok(!lateTexts(books(), at('13:00')).owner.length, 'hours later (the server was down in the morning): nothing');
ok(!lateTexts(books(d => { d.CFG.msg.live = false }), at('08:30')).owner.length, 'sending switched off: nothing');
t = lateTexts(books(d => { d.CFG.msg.staffLate = false }), at('08:30'));
ok(!t.people.length && t.owner.length === 2, 'the staff text switched off: only the owner');
t = lateTexts(books(d => { d.CFG.msg.ownerLate = false }), at('08:30'));
ok(t.people.length === 1 && !t.owner.length, 'the owner text switched off: only the person');
ok(!lateTexts(books(d => { d.S.shift.days[DAY][1] = { status: 'work', in: '08:20' }; d.S.shift.days[DAY][7] = { status: 'work', in: '08:21' } }), at('08:30')).owner.length, 'everyone in by now: nothing');
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
