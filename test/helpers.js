// test/helpers.js — golden-test harness for the scheduling engine.
//
// Builds a fresh in-memory (temp-file) database with the same schema the app
// uses, plus seed helpers and a deterministic clock. The schema below is a
// verbatim copy of server.js initSchema() — kept here so tests never touch the
// production bootstrap. P1.2 will replace both with real SQL migrations.

const path = require('path');
const os   = require('os');
const fs   = require('fs');
const { createDatabase } = require('../db-compat');

const SCHEMA = `
CREATE TABLE job_orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_number TEXT UNIQUE NOT NULL,
  product_code TEXT NOT NULL DEFAULT '',
  product_series TEXT DEFAULT '',
  customer TEXT DEFAULT '',
  quantity INTEGER DEFAULT 0,
  due_date DATE NOT NULL,
  priority INTEGER DEFAULT 0,
  status TEXT DEFAULT 'pending',
  notes TEXT DEFAULT '',
  needs_printing INTEGER DEFAULT 1,
  print_setup_min INTEGER DEFAULT 0,
  print_run_min INTEGER DEFAULT 0,
  needs_laminating INTEGER DEFAULT 1,
  lam_setup_min INTEGER DEFAULT 0,
  lam_run_min INTEGER DEFAULT 0,
  needs_aging INTEGER DEFAULT 1,
  aging_rolls INTEGER DEFAULT 0,
  aging_setup_min INTEGER DEFAULT 0,
  aging_run_min INTEGER DEFAULT 0,
  needs_rewinding INTEGER DEFAULT 1,
  rewind_setup_min INTEGER DEFAULT 0,
  rewind_run_min INTEGER DEFAULT 0,
  needs_bag_making INTEGER DEFAULT 1,
  bm_setup_min INTEGER DEFAULT 0,
  bm_run_min INTEGER DEFAULT 0,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE machines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  process TEXT NOT NULL,
  machine_name TEXT NOT NULL,
  is_active INTEGER DEFAULT 1,
  available_from DATE);
CREATE TABLE planned_downtime (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  machine_id INTEGER,
  start_time DATETIME NOT NULL,
  end_time DATETIME NOT NULL,
  reason TEXT DEFAULT '');
CREATE TABLE schedule_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  job_order_id INTEGER NOT NULL,
  process TEXT NOT NULL,
  machine_id INTEGER,
  start_time DATETIME NOT NULL,
  end_time DATETIME NOT NULL,
  is_locked INTEGER DEFAULT 0);
CREATE TABLE job_machine_prefs (
  job_order_id INTEGER NOT NULL,
  machine_id INTEGER NOT NULL,
  PRIMARY KEY (job_order_id, machine_id));
`;

async function makeDb() {
  const file = path.join(os.tmpdir(),
    `sched-test-${Date.now()}-${Math.random().toString(36).slice(2)}.db`);
  const db = await createDatabase(file);
  db.exec(SCHEMA);
  db._testFile = file;
  return db;
}

function cleanup(db) {
  try { db.close(); } catch (_) {}
  try { fs.unlinkSync(db._testFile); } catch (_) {}
}

// ── Seed helpers ───────────────────────────────────────────────────────────
function addMachine(db, process, machine_name, opts = {}) {
  return db.prepare(
    'INSERT INTO machines (process,machine_name,is_active,available_from) VALUES (?,?,?,?)'
  ).run(process, machine_name, opts.is_active === 0 ? 0 : 1, opts.available_from || null)
   .lastInsertRowid;
}

// Mirrors server.js seedDefaults(); returns a name→id map keyed for convenience.
function seedDefaultMachines(db) {
  return {
    printer: addMachine(db, 'printing',   'Printer 1'),
    lam1:    addMachine(db, 'laminating', 'Laminator 1'),
    lam2:    addMachine(db, 'laminating', 'Laminator 2'),
    rw1:     addMachine(db, 'rewinding',  'Rewinder 1'),
    rw2:     addMachine(db, 'rewinding',  'Rewinder 2'),
    rw3:     addMachine(db, 'rewinding',  'Rewinder 3'),
    rw4:     addMachine(db, 'rewinding',  'Rewinder 4'),
    bm1:     addMachine(db, 'bag_making', 'BM 1'),
    bm2:     addMachine(db, 'bag_making', 'BM 2'),
    bm3:     addMachine(db, 'bag_making', 'BM 3'),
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

// All processes OFF by default; opt in per test. due_date far in the future.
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
function addJob(db, o = {}) {
  const j = { ...JOB_DEFAULTS, ...o };
  if (!j.job_number) j.job_number = `JOB-${++_jobSeq}`;
  const placeholders = JOB_COLS.map(() => '?').join(',');
  return db.prepare(`INSERT INTO job_orders (${JOB_COLS.join(',')}) VALUES (${placeholders})`)
    .run(...JOB_COLS.map(c => j[c]))
    .lastInsertRowid;
}

function addMachinePref(db, jobId, machineId) {
  db.prepare('INSERT OR IGNORE INTO job_machine_prefs (job_order_id,machine_id) VALUES (?,?)')
    .run(jobId, machineId);
}

function addDowntime(db, machineId, startIso, endIso, reason = '') {
  return db.prepare(
    'INSERT INTO planned_downtime (machine_id,start_time,end_time,reason) VALUES (?,?,?,?)'
  ).run(machineId, startIso, endIso, reason).lastInsertRowid;
}

function addLockedEntry(db, jobId, process, machineId, startIso, endIso) {
  return db.prepare(
    'INSERT INTO schedule_entries (job_order_id,process,machine_id,start_time,end_time,is_locked) VALUES (?,?,?,?,?,1)'
  ).run(jobId, process, machineId, startIso, endIso).lastInsertRowid;
}

// ── Read helpers ───────────────────────────────────────────────────────────
function entriesForJob(db, jobId) {
  return db.prepare(
    'SELECT process,machine_id,start_time,end_time,is_locked FROM schedule_entries WHERE job_order_id=? ORDER BY start_time'
  ).all(jobId);
}

function allEntries(db) {
  return db.prepare(
    `SELECT se.job_order_id, se.process, se.machine_id, se.start_time, se.end_time, se.is_locked, m.machine_name
     FROM schedule_entries se LEFT JOIN machines m ON se.machine_id=m.id
     ORDER BY se.start_time, se.process`
  ).all();
}

// ── Deterministic clock (shared with helpers-pg.js — see test/clock.js) ────
const { freezeNow, bkk } = require('./clock');

module.exports = {
  makeDb, cleanup, addMachine, seedDefaultMachines, addJob, addMachinePref,
  addDowntime, addLockedEntry, entriesForJob, allEntries, freezeNow, bkk,
};
