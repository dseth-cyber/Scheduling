// test/scheduler.test.js — golden tests locking the current engine behavior.
//
// These assert the CHARACTERIZED output of scheduler.js as of P0. They are the
// safety net for P1 (PostgreSQL + TypeScript): the ported engine must reproduce
// every value here. Run with TZ=Asia/Bangkok:
//   docker compose exec scheduler node --test test/
const { test } = require('node:test');
const assert = require('node:assert/strict');
const h = require('./helpers');
const { generateSchedule, moveEntry, addWorkingMs, skipSunday } = require('../scheduler');

const NOW = '2026-01-05T08:00:00+07:00'; // Monday 08:00 Bangkok

// convenience: run a scenario with a fresh db + frozen clock, auto-cleanup
async function scenario(fn) {
  const db = await h.makeDb();
  const restore = h.freezeNow(NOW);
  try { return fn(db); }
  finally { h.cleanup(db); restore(); }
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

test('S1: one job flows through all five processes in order', () => scenario(db => {
  const m = h.seedDefaultMachines(db);
  const j = h.addJob(db, {
    job_number:'S1', needs_printing:1, print_setup_min:30, print_run_min:240,
    needs_laminating:1, lam_setup_min:20, lam_run_min:180,
    needs_aging:1, aging_rolls:20, aging_setup_min:30, aging_run_min:1440,
    needs_rewinding:1, rewind_setup_min:15, rewind_run_min:120,
    needs_bag_making:1, bm_setup_min:30, bm_run_min:360,
  });
  generateSchedule(db);
  const rows = h.entriesForJob(db, j).map(r => ({
    process:r.process, machine_id:r.machine_id, start:h.bkk(r.start_time), end:h.bkk(r.end_time),
  }));
  assert.deepEqual(rows, [
    { process:'printing',   machine_id:m.printer, start:'2026-01-05T08:00:00', end:'2026-01-05T12:30:00' },
    { process:'laminating', machine_id:m.lam1,    start:'2026-01-05T12:30:00', end:'2026-01-05T15:50:00' },
    { process:'aging',      machine_id:null,      start:'2026-01-05T15:50:00', end:'2026-01-06T16:20:00' },
    { process:'rewinding',  machine_id:m.rw1,     start:'2026-01-06T16:20:00', end:'2026-01-06T18:35:00' },
    { process:'bag_making', machine_id:m.bm1,     start:'2026-01-06T18:35:00', end:'2026-01-07T01:05:00' },
  ]);
  // contract: aging carries no machine; every step starts no earlier than the previous end
  for (let i = 1; i < rows.length; i++) {
    assert.ok(rows[i].start >= rows[i-1].end, `${rows[i].process} starts after ${rows[i-1].process} ends`);
  }
}));

test('S2: two same-process jobs run in parallel on distinct machines', () => scenario(db => {
  const m = h.seedDefaultMachines(db);
  const a = h.addJob(db, { job_number:'S2a', priority:1, needs_laminating:1, lam_run_min:120 });
  const b = h.addJob(db, { job_number:'S2b', priority:2, needs_laminating:1, lam_run_min:120 });
  generateSchedule(db);
  const ea = h.entriesForJob(db, a)[0], eb = h.entriesForJob(db, b)[0];
  assert.equal(h.bkk(ea.start_time), '2026-01-05T08:00:00');
  assert.equal(h.bkk(eb.start_time), '2026-01-05T08:00:00'); // both start now → parallel
  assert.notEqual(ea.machine_id, eb.machine_id);             // on different laminators
  assert.deepEqual([ea.machine_id, eb.machine_id].sort(), [m.lam1, m.lam2].sort());
}));

test('S3: machine preference pins the process to the chosen machine', () => scenario(db => {
  const m = h.seedDefaultMachines(db);
  const j = h.addJob(db, { job_number:'S3', needs_rewinding:1, rewind_run_min:60 });
  h.addMachinePref(db, j, m.rw3);
  generateSchedule(db);
  assert.equal(h.entriesForJob(db, j)[0].machine_id, m.rw3);
}));

test('S4: planned downtime pushes the start past the outage', () => scenario(db => {
  const m = h.seedDefaultMachines(db);
  const j = h.addJob(db, { job_number:'S4', needs_printing:1, print_run_min:120 });
  h.addDowntime(db, m.printer, '2026-01-05T01:00:00.000Z', '2026-01-05T04:00:00.000Z'); // Mon 08–11 BKK
  generateSchedule(db);
  const e = h.entriesForJob(db, j)[0];
  assert.equal(h.bkk(e.start_time), '2026-01-05T11:00:00');
  assert.equal(h.bkk(e.end_time),   '2026-01-05T13:00:00');
}));

test('S5: locked entry survives regen and downstream flows from its end', () => scenario(db => {
  const m = h.seedDefaultMachines(db);
  const j = h.addJob(db, { job_number:'S5', needs_printing:1, print_run_min:60, needs_laminating:1, lam_run_min:60 });
  const lockedId = h.addLockedEntry(db, j, 'printing', m.printer, '2026-01-07T01:00:00.000Z', '2026-01-07T02:00:00.000Z');
  generateSchedule(db);
  const rows = h.entriesForJob(db, j);
  const printing = rows.find(r => r.process === 'printing');
  const lam = rows.find(r => r.process === 'laminating');
  assert.equal(printing.is_locked, 1);
  assert.equal(h.bkk(printing.start_time), '2026-01-07T08:00:00'); // untouched
  assert.equal(h.bkk(lam.start_time), '2026-01-07T09:00:00');      // starts at locked end
  // locked entry id must be preserved (not deleted+recreated)
  assert.ok(db.prepare('SELECT 1 FROM schedule_entries WHERE id=?').get(lockedId));
}));

test('S6: moveEntry rejects moving before a predecessor ends (P0 fix)', () => scenario(db => {
  h.seedDefaultMachines(db);
  const j = h.addJob(db, { job_number:'S6', needs_printing:1, print_run_min:120, needs_laminating:1, lam_run_min:120 });
  generateSchedule(db);
  const lam = db.prepare("SELECT * FROM schedule_entries WHERE job_order_id=? AND process='laminating'").get(j);
  const printEnd = new Date(
    db.prepare("SELECT end_time FROM schedule_entries WHERE job_order_id=? AND process='printing'").get(j).end_time
  ).getTime();

  assert.throws(
    () => moveEntry(db, lam.id, printEnd - 3600000, null),
    /Cannot move before preceding activity ends/,
    'must reject a 1h-early move (was a dead guard before P0)'
  );
  // moving exactly to the predecessor end is allowed and locks the entry
  moveEntry(db, lam.id, printEnd, null);
  const after = db.prepare('SELECT start_time,is_locked FROM schedule_entries WHERE id=?').get(lam.id);
  assert.equal(new Date(after.start_time).getTime(), printEnd);
  assert.equal(after.is_locked, 1);
}));

test('S7: a past-due job is flagged at_risk after generate', () => scenario(db => {
  h.seedDefaultMachines(db);
  const j = h.addJob(db, { job_number:'S7', due_date:'2026-01-04', needs_printing:1, print_run_min:120 });
  generateSchedule(db);
  assert.equal(db.prepare('SELECT status FROM job_orders WHERE id=?').get(j).status, 'at_risk');
}));

test('S8: completed jobs are excluded from scheduling', () => scenario(db => {
  h.seedDefaultMachines(db);
  const j = h.addJob(db, { job_number:'S8', status:'completed', needs_printing:1, print_run_min:120 });
  generateSchedule(db);
  assert.equal(h.entriesForJob(db, j).length, 0);
}));
