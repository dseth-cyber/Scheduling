// test/smoke.js — quick smoke test against the running server
// Usage: node test/smoke.js
// Requires the scheduler container to be up (docker compose up -d)
const BASE = process.env.SMOKE_URL || 'https://localhost';
const AUTH = { username: 'Superadmin', password: 'changeme-admin' };

let TOKEN;

async function get(path) {
  const r = await fetch(`${BASE}${path}`, {
    headers: TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {},
  });
  const body = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}: ${JSON.stringify(body)}`);
  return body;
}

async function post(path, data) {
  const r = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(TOKEN ? { Authorization: `Bearer ${TOKEN}` } : {}) },
    body: JSON.stringify(data),
  });
  const body = await r.json();
  if (!r.ok) throw new Error(`${r.status} ${r.statusText}: ${JSON.stringify(body)}`);
  return body;
}

async function main() {
  let passed = 0, failed = 0;
  function check(name, ok) {
    if (ok) { console.log(`  ✅ ${name}`); passed++; }
    else { console.log(`  ❌ ${name}`); failed++; }
  }

  console.log('\n🔍 Smoke Test — FlexPack Manufacturing Scheduler\n');

  // 1. Health
  console.log('1. Server health');
  const health = await get('/healthz');
  check('healthz returns ok', health.ok === true);

  // 2. Login
  console.log('\n2. Authentication');
  const login = await post('/api/auth/login', AUTH);
  TOKEN = login.token;
  check('login returns token', !!TOKEN);
  check('login returns user with role', login.user?.role === 'superadmin');

  // 3. Get current user
  console.log('\n3. Session');
  const me = await get('/api/auth/me');
  check('GET /auth/me returns user', me.username === AUTH.username);

  // 4. Config
  console.log('\n4. Config');
  const config = await get('/api/config');
  check('GET /config returns object', typeof config === 'object');
  check('config has idle_timeout_minutes', 'idle_timeout_minutes' in config);

  // 5. Machines
  console.log('\n5. Machines');
  const machines = await get('/api/machines');
  check('GET /machines returns array', Array.isArray(machines));
  check('machines count >= 9 (seeded)', machines.length >= 9);

  // 6. Jobs
  console.log('\n6. Jobs');
  const jobs = await get('/api/jobs');
  check('GET /jobs returns array', Array.isArray(jobs));

  // 7. Users
  console.log('\n7. Users');
  const users = await get('/api/users');
  check('GET /users returns array', Array.isArray(users));
  check('users count >= 4 (default)', users.length >= 4);

  // 8. Schedule
  console.log('\n8. Schedule');
  const schedule = await get('/api/schedule');
  check('GET /schedule has entries array', Array.isArray(schedule.entries));
  check('GET /schedule has agingWarnings array', Array.isArray(schedule.agingWarnings));

  // 9. Audit log
  console.log('\n9. Audit log');
  const audit = await get('/api/audit-logs?limit=1');
  check('GET /audit-logs returns object', typeof audit === 'object');
  check('audit has rows array', Array.isArray(audit.rows));

  // 10. Logout
  console.log('\n10. Logout');
  await post('/api/auth/logout', {});
  TOKEN = null;
  check('logout succeeds', true);

  // Summary
  console.log(`\n${'='.repeat(40)}`);
  console.log(`  Total: ${passed + failed}  |  ✅ ${passed}  |  ❌ ${failed}`);
  console.log(`${'='.repeat(40)}\n`);
  process.exit(failed > 0 ? 1 : 0);
}

main().catch(err => {
  console.error(`\n❌ Fatal: ${err.message}`);
  process.exit(1);
});
