// test/helpers-pg.js — golden-test harness for the Postgres-backed engine
// (scheduler-pg.js). Mirrors test/helpers.js's seed/read helpers but against
// the real Postgres schema (db/migrations/001_init.sql) instead of an
// in-memory sqlite copy. Each scenario truncates all tables for a clean slate
// rather than creating a fresh database file per test.
const { connect } = require('../db-pg');
const { freezeNow, bkk } = require('./clock');

async function makeDb() {
  // Deliberately falls back to DATABASE_URL only if no test DB is configured —
  // TEST_DATABASE_URL should always be set (see docker-compose.yml) so these
  // TRUNCATE-per-scenario tests never run against the dev/app database.
  const db = await connect(process.env.TEST_DATABASE_URL || process.env.DATABASE_URL);
  await db.exec(
    'TRUNCATE job_machine_prefs, schedule_entries, planned_downtime, job_orders, machines RESTART IDENTITY CASCADE'
  );
  return db;
}

async function cleanup(db) {
  await db.close();
}

// ── Seed helpers ───────────────────────────────────────────────────────────
async function addMachine(db, process, machine_name, opts = {}) {
  const row = await db.prepare(
    'INSERT INTO machines (process,machine_name,is_active,available_from) VALUES (?,?,?,?) RETURNING id'
  ).get(process, machine_name, opts.is_active === 0 ? 0 : 1, opts.available_from || null);
  return row.id;
}

async function seedDefaultMachines(db) {
  return {
    printer: await addMachine(db, 'printing',   'Printer 1'),
    lam1:    await addMachine(db, 'laminating', 'Laminator 1'),
    lam2:    await addMachine(db, 'laminating', 'Laminator 2'),
    rw1:     await addMachine(db, 'rewinding',  'Rewinder 1'),
    rw2:     await addMachine(db, 'rewinding',  'Rewinder 2'),
    rw3:     await addMachine(db, 'rewinding',  'Rewinder 3'),
    rw4:     await addMachine(db, 'rewinding',  'Rewinder 4'),
    bm1:     await addMachine(db, 'bag_making', 'BM 1'),
    bm2:     await addMachine(db, 'bag_making', 'BM 2'),
    bm3:     await addMachine(db, 'bag_making', 'BM 3'),
  };
}

const JOB_COLS = [
  'job_number','product_code','product_series','customer','quantity','due_date','priority','status','notes',
  'needs_printing','print_setup_min','print_run_min',
  'needs_laminating','lam_setup_min','lam_run_min',
  'needs_aging','aging_rolls','aging_setup_min','aging_run_min',
  'needs_rewinding','rewind_setup_min','rewind_run_min',
  'needs_bag_making','bm_setup_min','bm_run_min',
];

const JOB_DEFAULTS = {
  job_number: '', product_code: 'ABC001', product_series: 'ABC', customer: '', quantity: 0,
  due_date: '2099-12-31', priority: 0, status: 'pending', notes: '',
  needs_printing: 0, print_setup_min: 0, print_run_min: 0,
  needs_laminating: 0, lam_setup_min: 0, lam_run_min: 0,
  needs_aging: 0, aging_rolls: 0, aging_setup_min: 0, aging_run_min: 0,
  needs_rewinding: 0, rewind_setup_min: 0, rewind_run_min: 0,
  needs_bag_making: 0, bm_setup_min: 0, bm_run_min: 0,
};

let _jobSeq = 0;
async function addJob(db, o = {}) {
  const j = { ...JOB_DEFAULTS, ...o };
  if (!j.job_number) j.job_number = `JOB-${++_jobSeq}`;
  const placeholders = JOB_COLS.map(() => '?').join(',');
  const row = await db.prepare(
    `INSERT INTO job_orders (${JOB_COLS.join(',')}) VALUES (${placeholders}) RETURNING id`
  ).get(...JOB_COLS.map(c => j[c]));
  return row.id;
}

async function addMachinePref(db, jobId, machineId) {
  await db.prepare(
    'INSERT INTO job_machine_prefs (job_order_id,machine_id) VALUES (?,?) ON CONFLICT DO NOTHING'
  ).run(jobId, machineId);
}

async function addDowntime(db, machineId, startIso, endIso, reason = '') {
  const row = await db.prepare(
    'INSERT INTO planned_downtime (machine_id,start_time,end_time,reason) VALUES (?,?,?,?) RETURNING id'
  ).get(machineId, startIso, endIso, reason);
  return row.id;
}

async function addLockedEntry(db, jobId, process, machineId, startIso, endIso) {
  const row = await db.prepare(
    'INSERT INTO schedule_entries (job_order_id,process,machine_id,start_time,end_time,is_locked) VALUES (?,?,?,?,?,1) RETURNING id'
  ).get(jobId, process, machineId, startIso, endIso);
  return row.id;
}

// ── Read helpers ───────────────────────────────────────────────────────────
async function entriesForJob(db, jobId) {
  return db.prepare(
    'SELECT process,machine_id,start_time,end_time,is_locked FROM schedule_entries WHERE job_order_id=? ORDER BY start_time'
  ).all(jobId);
}

async function allEntries(db) {
  return db.prepare(
    `SELECT se.job_order_id, se.process, se.machine_id, se.start_time, se.end_time, se.is_locked, m.machine_name
     FROM schedule_entries se LEFT JOIN machines m ON se.machine_id=m.id
     ORDER BY se.start_time, se.process`
  ).all();
}

module.exports = {
  makeDb, cleanup, addMachine, seedDefaultMachines, addJob, addMachinePref,
  addDowntime, addLockedEntry, entriesForJob, allEntries, freezeNow, bkk,
};
