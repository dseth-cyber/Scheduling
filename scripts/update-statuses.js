// scripts/update-statuses.js — Update job statuses (run after seed-data.js)
const BASE = process.env.SEED_URL || 'https://localhost';

async function req(method, path, data, token) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!r.ok) throw new Error(`${r.status}: ${await r.text()}`);
  return r.json();
}

const STATUS_MAP = {
  'JOB-011': 'completed', 'JOB-012': 'completed', 'JOB-013': 'completed',
  'JOB-014': 'at_risk',   'JOB-015': 'at_risk',
  'JOB-016': 'in_progress', 'JOB-017': 'in_progress', 'JOB-018': 'in_progress',
};

async function main() {
  const login = await req('POST', '/api/auth/login', { username: 'Superadmin', password: 'changeme-admin' });
  const token = login.token;

  const jobs = await req('GET', '/api/jobs', undefined, token);
  let ok = 0, fail = 0;
  for (const j of jobs) {
    const status = STATUS_MAP[j.job_number];
    if (!status) continue;
    try {
      await req('PUT', `/api/jobs/${j.id}`, { ...j, status }, token);
      console.log(`  ✅ ${j.job_number} → ${status}`);
      ok++;
    } catch (err) {
      console.log(`  ❌ ${j.job_number} — ${err.message}`);
      fail++;
    }
  }
  console.log(`\nUpdated: ${ok}, Failed: ${fail}`);
}

main().catch(console.error);
