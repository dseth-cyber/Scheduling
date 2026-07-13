// test/scheduler-pg.test.js — golden tests for the Postgres-backed engine
// (scheduler-pg.js), run against the real db/migrations/001_init.sql schema.
//
// These mirror test/scheduler.test.js scenario-for-scenario, same NOW clock,
// same fixtures, same assertions. Passing here proves the async Postgres port
// reproduces the sqlite engine's behavior exactly — the whole point of P1.2-B.
// Requires DATABASE_URL to point at a reachable Postgres (set in compose).
//   docker compose exec scheduler node --test test/scheduler-pg.test.js
const { test } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers-pg');
const { generateSchedule, moveEntry, addWorkingMs, skipSunday } = require('../scheduler-pg');

const NOW = '2026-01-05T08:00:00+07:00'; // Monday 08:00 Bangkok

async function scenario(fn) {
  const db = await h.makeDb();
  const restore = h.freezeNow(NOW);
  try { return await fn(db); }
  finally { await h.cleanup(db); restore(); }
}

test('TZ guard — tests must run in Asia/Bangkok', () => {
  assert.equal(Intl.DateTimeFormat().resolvedOptions().timeZone, 'Asia/Bangkok',
    'set TZ=Asia/Bangkok (compose default) or the working-time math will differ');
});

test('working-time: addWorkingMs skips Sunday', () => {
  const sat = new Date('2026-01-10T08:00:00+07:00').getTime();
  assert.equal(h.bkk(addWorkingMs(sat, 48 * 3600000)), '2026-01-13T08:00:00');
});

test('working-time: addWorkingMs of 0 is a no-op', () => {
  const t = new Date(NOW).getTime();
  assert.equal(addWorkingMs(t, 0), t);
});

test('working-time: skipSunday bumps Sunday to Monday 00:00', () => {
  const sun = new Date('2026-01-11T05:00:00+07:00').getTime();
  assert.equal(h.bkk(skipSunday(sun)), '2026-01-12T00:00:00');
});

test('S1: one job flows through all five processes in order', () => scenario(async db => {
  const m = await h.seedDefaultMachines(db);
  const j = await h.addJob(db, {
    job_number:'S1', needs_printing:1, print_setup_min:30, print_run_min:240,
    needs_laminating:1, lam_setup_min:20, lam_run_min:180,
    needs_aging:1, aging_rolls:20, aging_setup_min:30, aging_run_min:1440,
    needs_rewinding:1, rewind_setup_min:15, rewind_run_min:120,
    needs_bag_making:1, bm_setup_min:30, bm_run_min:360,
  });
  await generateSchedule(db);
  const rows = (await h.entriesForJob(db, j)).map(r => ({
    process:r.process, machine_id:r.machine_id, start:h.bkk(r.start_time), end:h.bkk(r.end_time),
  }));
  assert.deepEqual(rows, [
    { process:'printing',   machine_id:m.printer, start:'2026-01-05T08:00:00', end:'2026-01-05T12:30:00' },
    { process:'laminating', machine_id:m.lam1,    start:'2026-01-05T12:30:00', end:'2026-01-05T15:50:00' },
    { process:'aging',      machine_id:null,      start:'2026-01-05T15:50:00', end:'2026-01-06T16:20:00' },
    { process:'rewinding',  machine_id:m.rw1,     start:'2026-01-06T16:20:00', end:'2026-01-06T18:35:00' },
    { process:'bag_making', machine_id:m.bm1,     start:'2026-01-06T18:35:00', end:'2026-01-07T01:05:00' },
  ]);
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i].start >= rows[i-1].end, `${rows[i].process} starts after ${rows[i-1].process} ends`);
  }
}));

test('S2: two same-process jobs run in parallel on distinct machines', () => scenario(async db => {
  const m = await h.seedDefaultMachines(db);
  const a = await h.addJob(db, { job_number:'S2a', priority:1, needs_laminating:1, lam_run_min:120 });
  const b = await h.addJob(db, { job_number:'S2b', priority:2, needs_laminating:1, lam_run_min:120 });
  await generateSchedule(db);
  const ea = (await h.entriesForJob(db, a))[0], eb = (await h.entriesForJob(db, b))[0];
  assert.equal(h.bkk(ea.start_time), '2026-01-05T08:00:00');
  assert.equal(h.bkk(eb.start_time), '2026-01-05T08:00:00');
  assert.notEqual(ea.machine_id, eb.machine_id);
  assert.deepEqual([ea.machine_id, eb.machine_id].sort(), [m.lam1, m.lam2].sort());
}));

test('S3: machine preference pins the process to the chosen machine', () => scenario(async db => {
  const m = await h.seedDefaultMachines(db);
  const j = await h.addJob(db, { job_number:'S3', needs_rewinding:1, rewind_run_min:60 });
  await h.addMachinePref(db, j, m.rw3);
  await generateSchedule(db);
  assert.equal((await h.entriesForJob(db, j))[0].machine_id, m.rw3);
}));

test('S4: planned downtime pushes the start past the outage', () => scenario(async db => {
  const m = await h.seedDefaultMachines(db);
  const j = await h.addJob(db, { job_number:'S4', needs_printing:1, print_run_min:120 });
  await h.addDowntime(db, m.printer, '2026-01-05T01:00:00.000Z', '2026-01-05T04:00:00.000Z'); // Mon 08–11 BKK
  await generateSchedule(db);
  const e = (await h.entriesForJob(db, j))[0];
  assert.equal(h.bkk(e.start_time), '2026-01-05T11:00:00');
  assert.equal(h.bkk(e.end_time),   '2026-01-05T13:00:00');
}));

test('S5: locked entry survives regen and downstream flows from its end', () => scenario(async db => {
  const m = await h.seedDefaultMachines(db);
  const j = await h.addJob(db, { job_number:'S5', needs_printing:1, print_run_min:60, needs_laminating:1, lam_run_min:60 });
  const lockedId = await h.addLockedEntry(db, j, 'printing', m.printer, '2026-01-07T01:00:00.000Z', '2026-01-07T02:00:00.000Z');
  await generateSchedule(db);
  const rows = await h.entriesForJob(db, j);
  const printing = rows.find(r => r.process === 'printing');
  const lam = rows.find(r => r.process === 'laminating');
  assert.equal(printing.is_locked, 1);
  assert.equal(h.bkk(printing.start_time), '2026-01-07T08:00:00');
  assert.equal(h.bkk(lam.start_time), '2026-01-07T09:00:00');
  assert.ok(await db.prepare('SELECT 1 FROM schedule_entries WHERE id=?').get(lockedId));
}));

test('S6: moveEntry rejects moving before a predecessor ends (P0 fix)', () => scenario(async db => {
  await h.seedDefaultMachines(db);
  const j = await h.addJob(db, { job_number:'S6', needs_printing:1, print_run_min:120, needs_laminating:1, lam_run_min:120 });
  await generateSchedule(db);
  const lam = await db.prepare("SELECT * FROM schedule_entries WHERE job_order_id=? AND process='laminating'").get(j);
  const printEnd = new Date(
    (await db.prepare("SELECT end_time FROM schedule_entries WHERE job_order_id=? AND process='printing'").get(j)).end_time
  ).getTime();

  await assert.rejects(
    () => moveEntry(db, lam.id, printEnd - 3600000, null),
    /Cannot move before preceding activity ends/,
    'must reject a 1h-early move (was a dead guard before P0)'
  );
  await moveEntry(db, lam.id, printEnd, null);
  const after = await db.prepare('SELECT start_time,is_locked FROM schedule_entries WHERE id=?').get(lam.id);
  assert.equal(new Date(after.start_time).getTime(), printEnd);
  assert.equal(after.is_locked, 1);
}));

test('S7: a past-due job is flagged at_risk after generate', () => scenario(async db => {
  await h.seedDefaultMachines(db);
  const j = await h.addJob(db, { job_number:'S7', due_date:'2026-01-04', needs_printing:1, print_run_min:120 });
  await generateSchedule(db);
  assert.equal((await db.prepare('SELECT status FROM job_orders WHERE id=?').get(j)).status, 'at_risk');
}));

test('S8: completed jobs are excluded from scheduling', () => scenario(async db => {
  await h.seedDefaultMachines(db);
  const j = await h.addJob(db, { job_number:'S8', status:'completed', needs_printing:1, print_run_min:120 });
  await generateSchedule(db);
  assert.equal((await h.entriesForJob(db, j)).length, 0);
}));

test('S9: aging capacity (144 rolls) pushes an overflowing job to the next slot (P1.6)', () => scenario(async db => {
  await h.seedDefaultMachines(db);
  // A (100 rolls) and B (80 rolls) both need only aging, same natural start —
  // combined 180 > 144, so B must be pushed out until A's window frees up.
  const a = await h.addJob(db, { job_number:'S9a', priority:1, needs_aging:1, aging_rolls:100, aging_run_min:1440 });
  const b = await h.addJob(db, { job_number:'S9b', priority:2, needs_aging:1, aging_rolls:80,  aging_run_min:1440 });
  await generateSchedule(db);
  const ea = (await h.entriesForJob(db, a))[0];
  const eb = (await h.entriesForJob(db, b))[0];
  assert.equal(h.bkk(ea.start_time), '2026-01-05T08:00:00'); // A gets the natural slot
  assert.equal(h.bkk(ea.end_time),   '2026-01-06T08:00:00');
  assert.equal(h.bkk(eb.start_time), '2026-01-06T08:00:00'); // B pushed to A's end (100+80>144)
  assert.equal(h.bkk(eb.end_time),   '2026-01-07T08:00:00');
}));

test('S10: aging capacity allows jobs that fit within the cap concurrently', () => scenario(async db => {
  await h.seedDefaultMachines(db);
  // 70 + 70 = 140 <= 144 — both should start together, no push needed.
  const a = await h.addJob(db, { job_number:'S10a', priority:1, needs_aging:1, aging_rolls:70, aging_run_min:1440 });
  const b = await h.addJob(db, { job_number:'S10b', priority:2, needs_aging:1, aging_rolls:70, aging_run_min:1440 });
  await generateSchedule(db);
  const ea = (await h.entriesForJob(db, a))[0];
  const eb = (await h.entriesForJob(db, b))[0];
  assert.equal(h.bkk(ea.start_time), '2026-01-05T08:00:00');
  assert.equal(h.bkk(eb.start_time), '2026-01-05T08:00:00');
}));
