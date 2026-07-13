// test/clock.js — deterministic clock helpers shared by both the sqlite
// (helpers.js) and Postgres (helpers-pg.js) test harnesses. Kept dependency-free
// (no db-compat/db-pg import) so either harness can use it standalone —
// helpers-pg.js previously pulled this in via helpers.js, which drags in
// db-compat.js/sql.js as an unwanted transitive dependency for pg-only test runs.
//
// generateSchedule() reads Date.now() for its baseline. Freeze it so output is
// reproducible. Tests must run with TZ=Asia/Bangkok (the compose default) so
// getDay()/setHours() match production.
function freezeNow(iso) {
  const fixed = new Date(iso).getTime();
  const real = Date.now;
  Date.now = () => fixed;
  return () => { Date.now = real; };
}

// Format an epoch/ISO as Bangkok wall-clock for readable assertions & dumps.
function bkk(v) {
  const d = new Date(v);
  return d.toLocaleString('sv-SE', { timeZone: 'Asia/Bangkok' }).replace(' ', 'T');
}

module.exports = { freezeNow, bkk };
