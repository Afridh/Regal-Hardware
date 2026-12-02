// LOOK ONLY. Why does a till say "the shop's server had a problem (500): Connection lost: The server closed the
// connection"? The usual reasons on shared hosting, each of which this prints the numbers for:
//   1. the books have grown past the largest packet the database accepts (max_allowed_packet): every save of the
//      whole books is then cut off by the database itself, every time, until the limit is raised;
//   2. the database closes idle connections quickly (wait_timeout) and the app was handed a dead one;
//   3. the database was restarted or was out of room for a moment (uptime, connections).
//
//   cd backend
//   node db/db-health.js
//
// Nothing is changed. Send the whole print-out.
import 'dotenv/config';
import { pool, query, dbKind } from '../src/db.js';

const mb = n => (Number(n) / 1048576).toFixed(2) + ' MB';
const say = (k, v, note = '') => console.log('  ' + String(k).padEnd(34) + String(v).padEnd(16) + note);
try {
  console.log('\nDatabase: ' + dbKind);
  const t0 = Date.now(); await query('SELECT 1'); say('answers in', (Date.now() - t0) + ' ms');
  const len = dbKind === 'mysql' ? 'LENGTH(data)' : 'octet_length(data::text)';
  const { rows: books } = await query(`SELECT key, rev, ${len} AS bytes, updated_at, updated_by FROM books`);
  console.log('\nThe books:');
  let biggest = 0;
  for (const b of books) { biggest = Math.max(biggest, Number(b.bytes) || 0); say(b.key + ' (rev ' + b.rev + ')', mb(b.bytes), 'saved ' + new Date(b.updated_at).toISOString().slice(0, 16).replace('T', ' ') + ' UTC by ' + b.updated_by); }
  const { rows: [h] } = await query(`SELECT COUNT(*) AS n, COALESCE(SUM(${len}),0) AS bytes, MAX(${len}) AS top FROM books_history`);
  say('saved revisions kept', h.n, mb(h.bytes) + ' in all, the largest ' + mb(h.top || 0));

  if (dbKind === 'mysql') {
    const vars = {};
    const { rows } = await query(`SHOW VARIABLES WHERE Variable_name IN ('max_allowed_packet','wait_timeout','interactive_timeout','net_read_timeout','net_write_timeout','max_user_connections','max_connections','version','innodb_log_file_size')`);
    for (const r of rows) vars[r.Variable_name || r.variable_name] = r.Value ?? r.value;
    const st = {};
    const { rows: srows } = await query(`SHOW GLOBAL STATUS WHERE Variable_name IN ('Uptime','Threads_connected','Aborted_clients','Aborted_connects','Max_used_connections')`);
    for (const r of srows) st[r.Variable_name || r.variable_name] = r.Value ?? r.value;
    console.log('\nWhat the database allows:');
    const map = Number(vars.max_allowed_packet) || 0;
    say('version', vars.version || '?');
    say('max_allowed_packet', mb(map), biggest * 1.15 > map ? '<<< TOO SMALL for the books: a save is cut off. Ask the host to raise it.' : 'room for books up to this size in one save');
    say('wait_timeout', (vars.wait_timeout || '?') + ' s', 'an idle connection is closed after this');
    say('net_write_timeout', (vars.net_write_timeout || '?') + ' s');
    say('net_read_timeout', (vars.net_read_timeout || '?') + ' s');
    say('max_user_connections', vars.max_user_connections || '?', '0 means no limit of its own');
    console.log('\nHow it has been running:');
    const up = Number(st.Uptime) || 0;
    say('running for', up > 172800 ? Math.round(up / 86400) + ' days' : Math.round(up / 60) + ' minutes', up < 3600 ? '<<< restarted within the last hour' : '');
    say('connections open now', st.Threads_connected || '?', 'the most at once: ' + (st.Max_used_connections || '?'));
    say('connections cut off (Aborted_clients)', st.Aborted_clients || '?');
    console.log('\nIn short:');
    if (biggest * 1.15 > map) console.log(`  The books are ${mb(biggest)} and the database takes at most ${mb(map)} in one piece. That is the reason. The host has to raise max_allowed_packet (64 MB is usual).`);
    else if (biggest * 2 > map) console.log(`  The books (${mb(biggest)}) fit, but are over half of the limit (${mb(map)}): ask the host to raise max_allowed_packet to 64 MB before they outgrow it.`);
    else console.log(`  The books (${mb(biggest)}) fit well inside the limit (${mb(map)}). The drop was the connection itself (idle too long, or the database busy or restarting): the app now does the save again by itself when that happens.`);
  }
  console.log('\nNothing was changed.\n');
} catch (e) { console.error('\n' + e.message + '\n'); process.exitCode = 1; } finally { await pool.end(); }
