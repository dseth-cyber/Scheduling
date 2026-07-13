// scheduler-pg.ts — async Postgres scheduling engine (TypeScript port, P1
// closing item). Faithful line-by-line port of the original scheduler-pg.js:
// every db.prepare(...).run/get/all(...) call is async/await, and the two
// mutually-recursive functions (cascadeDownstream, pushConflicts) are async.
// Pure helpers (skipSunday, addWorkingMs, skipDowntime, durMs) are logically
// identical to scheduler.js — they touch no database. Golden tests
// (test/scheduler-pg.test.js) assert this produces IDENTICAL schedules to
// the frozen sqlite baseline given the same fixtures.
import { PgDb } from './db-pg';
import { getConfigNumber } from './config';

export type Process = 'printing' | 'laminating' | 'aging' | 'rewinding' | 'bag_making';

const PROC_ORDER: Process[] = ['printing', 'laminating', 'aging', 'rewinding', 'bag_making'];

export interface JobOrder {
  id: number;
  job_number: string;
  product_code: string;
  product_series: string;
  customer: string;
  quantity: number;
  due_date: string | Date;
  priority: number;
  status: string;
  notes: string;
  needs_printing: number;   print_setup_min: number;  print_run_min: number;
  needs_laminating: number; lam_setup_min: number;     lam_run_min: number;
  needs_aging: number;      aging_rolls: number;       aging_setup_min: number; aging_run_min: number;
  needs_rewinding: number;  rewind_setup_min: number;  rewind_run_min: number;
  needs_bag_making: number; bm_setup_min: number;      bm_run_min: number;
}

export interface Machine {
  id: number;
  process: Process;
  machine_name: string;
  is_active: number;
  available_from: string | Date | null;
}

export interface PlannedDowntime {
  id: number;
  machine_id: number | null;
  start_time: string | Date;
  end_time: string | Date;
  reason: string;
}

export interface ScheduleEntry {
  id: number;
  job_order_id: number;
  process: Process;
  machine_id: number | null;
  start_time: string | Date;
  end_time: string | Date;
  is_locked: number;
}

interface JobMachinePref { job_order_id: number; machine_id: number }
interface AgingWindow { start: number; end: number; rolls: number }

// ── Working-time helpers (pure) ────────────────────────────────────────────

export function skipSunday(ms: number): number {
  const d = new Date(ms);
  if (d.getDay() === 0) {
    d.setDate(d.getDate() + 1);
    d.setHours(0, 0, 0, 0);
    return d.getTime();
  }
  return ms;
}

export function addWorkingMs(startMs: number, durationMs: number): number {
  if (durationMs <= 0) return startMs;
  let current = skipSunday(startMs);
  let remaining = durationMs;
  while (remaining > 0) {
    const dow = new Date(current).getDay();
    const daysToSun = 7 - dow;
    const nextSun = new Date(current);
    nextSun.setDate(new Date(current).getDate() + daysToSun);
    nextSun.setHours(0, 0, 0, 0);
    const msToSun = nextSun.getTime() - current;
    if (remaining <= msToSun) { current += remaining; remaining = 0; }
    else { remaining -= msToSun; current = nextSun.getTime() + 24 * 3600000; }
  }
  return current;
}

function skipDowntime(startMs: number, durationMs: number, machineId: number, downtimes: PlannedDowntime[]): number {
  const rel = downtimes
    .filter(d => d.machine_id === machineId || d.machine_id === null)
    .map(d => ({ s: new Date(d.start_time).getTime(), e: new Date(d.end_time).getTime() }));
  let start = startMs;
  let iter = 0, changed = true;
  while (changed && iter++ < 100) {
    changed = false;
    const end = addWorkingMs(start, durationMs);
    for (const dt of rel) {
      if (dt.s < end && dt.e > start) { start = skipSunday(dt.e); changed = true; break; }
    }
  }
  return start;
}

function durMs(proc: Process, job: JobOrder): number {
  const mins: Record<Process, number> = {
    printing:   (job.print_setup_min   || 0) + (job.print_run_min   || 0),
    laminating: (job.lam_setup_min     || 0) + (job.lam_run_min     || 0),
    aging:      (job.aging_setup_min   || 0) + (job.aging_run_min   || 0),
    rewinding:  (job.rewind_setup_min  || 0) + (job.rewind_run_min  || 0),
    bag_making: (job.bm_setup_min      || 0) + (job.bm_run_min      || 0),
  };
  return (mins[proc] || 0) * 60000;
}

const NEEDS: Record<Process, keyof JobOrder> = {
  printing: 'needs_printing', laminating: 'needs_laminating', aging: 'needs_aging',
  rewinding: 'needs_rewinding', bag_making: 'needs_bag_making',
};

// Find the earliest start >= candidateStart whose [start,start+dur) window
// keeps total concurrent aging rolls (existing windows + this job's rolls)
// within maxRolls. Conservative like the /api/schedule warning calc: sums
// every window that overlaps at all, not just the true instantaneous peak,
// so it never under-counts. Mutates nothing — caller pushes the accepted
// window onto `windows` itself.
function placeAgingWindow(
  candidateStart: number, dur: number, rolls: number, maxRolls: number, windows: AgingWindow[]
): { s: number; e: number } {
  let s = skipSunday(candidateStart);
  let e = addWorkingMs(s, dur);
  for (let iter = 0; iter < 500; iter++) {
    const overlapping = windows.filter(w => w.start < e && w.end > s);
    const total = overlapping.reduce((sum, w) => sum + w.rolls, 0) + rolls;
    if (total <= maxRolls) return { s, e };
    const nextRelease = Math.min(...overlapping.map(w => w.end));
    s = skipSunday(nextRelease);
    e = addWorkingMs(s, dur);
  }
  return { s, e }; // give up after 500 iterations rather than loop forever
}

// ── Cascade downstream entries for one job ────────────────────────────────────
async function cascadeDownstream(db: PgDb, jobOrderId: number, fromProc: Process, prevEndMs: number): Promise<void> {
  const startIdx = PROC_ORDER.indexOf(fromProc) + 1;
  for (const proc of PROC_ORDER.slice(startIdx)) {
    const e = await db.prepare<ScheduleEntry>(
      'SELECT * FROM schedule_entries WHERE job_order_id=? AND process=? AND is_locked=0'
    ).get(jobOrderId, proc);
    if (!e) continue;
    const dur = new Date(e.end_time).getTime() - new Date(e.start_time).getTime();
    const ns = skipSunday(Math.max(prevEndMs, new Date(e.start_time).getTime()));
    const ne = addWorkingMs(ns, dur);
    await db.prepare('UPDATE schedule_entries SET start_time=?, end_time=? WHERE id=?')
      .run(new Date(ns).toISOString(), new Date(ne).toISOString(), e.id);
    if (e.machine_id) await pushConflicts(db, e.machine_id, e.id, ns, ne);
    prevEndMs = ne;
  }
}

// Push conflicting unlocked entries on a machine forward
async function pushConflicts(db: PgDb, machineId: number, excludeId: number, newStart: number, newEnd: number): Promise<void> {
  const conflicts = await db.prepare<ScheduleEntry>(`
    SELECT * FROM schedule_entries
    WHERE machine_id=? AND id!=? AND is_locked=0
      AND start_time < ? AND end_time > ?
    ORDER BY start_time ASC
  `).all(machineId, excludeId,
    new Date(newEnd).toISOString(), new Date(newStart).toISOString());
  let bump = newEnd;
  for (const c of conflicts) {
    const dur = new Date(c.end_time).getTime() - new Date(c.start_time).getTime();
    const cs = skipSunday(bump);
    const ce = addWorkingMs(cs, dur);
    await db.prepare('UPDATE schedule_entries SET start_time=?, end_time=? WHERE id=?')
      .run(new Date(cs).toISOString(), new Date(ce).toISOString(), c.id);
    await cascadeDownstream(db, c.job_order_id, c.process, ce);
    bump = ce;
  }
}

interface JobStatusRow { id: number; due_date: string | Date; status: string }
interface MaxEndRow { le: string | Date | null }

// Update at-risk flags on all non-completed jobs
async function updateStatuses(db: PgDb): Promise<void> {
  const jobs = await db.prepare<JobStatusRow>(
    "SELECT id, due_date, status FROM job_orders WHERE status NOT IN ('completed')"
  ).all();
  const upd = db.prepare('UPDATE job_orders SET status=? WHERE id=?');
  for (const job of jobs) {
    const last = await db.prepare<MaxEndRow>(
      'SELECT MAX(end_time) as le FROM schedule_entries WHERE job_order_id=?'
    ).get(job.id);
    if (!last || !last.le) continue;
    // pg returns DATE columns as JS Date objects built from LOCAL y/m/d
    // (sqlite returned a plain 'YYYY-MM-DD' string) — two issues to guard:
    // (1) `Date + string` silently produces "Invalid Date" via
    //     Date.prototype.toString() coercion, so normalize to a string first;
    // (2) toISOString() is UTC and shifts the date backward by the server's
    //     UTC offset since the Date was built from local components — use
    //     local getters instead (confirmed empirically, see server.ts toDateStr).
    const dueStr = job.due_date instanceof Date
      ? `${job.due_date.getFullYear()}-${String(job.due_date.getMonth()+1).padStart(2,'0')}-${String(job.due_date.getDate()).padStart(2,'0')}`
      : job.due_date;
    const atRisk = new Date(last.le).getTime() > new Date(dueStr + 'T23:59:59').getTime();
    if (atRisk  && job.status !== 'at_risk') await upd.run('at_risk', job.id);
    if (!atRisk && job.status === 'at_risk') await upd.run('pending', job.id);
  }
}

// ── Main generate ─────────────────────────────────────────────────────────────
export async function generateSchedule(db: PgDb): Promise<void> {
  const nowMs = Date.now();
  const jobs = await db.prepare<JobOrder>(
    "SELECT * FROM job_orders WHERE status NOT IN ('completed') ORDER BY priority ASC, due_date ASC"
  ).all();
  const machines = await db.prepare<Machine>('SELECT * FROM machines WHERE is_active=1').all();
  const downtimes = await db.prepare<PlannedDowntime>('SELECT * FROM planned_downtime').all();
  const maxAgingRolls = await getConfigNumber(db, 'aging_max_rolls');

  // Seed aging capacity windows with existing locked aging entries so newly
  // generated aging placements respect rolls already committed there.
  interface LockedAgingRow { start_time: string | Date; end_time: string | Date; aging_rolls: number }
  const agingWindows: AgingWindow[] = (await db.prepare<LockedAgingRow>(`
    SELECT se.start_time, se.end_time, jo.aging_rolls
    FROM schedule_entries se JOIN job_orders jo ON se.job_order_id=jo.id
    WHERE se.process='aging' AND se.is_locked=1
  `).all()).map(w => ({
    start: new Date(w.start_time).getTime(),
    end: new Date(w.end_time).getTime(),
    rolls: w.aging_rolls || 0,
  }));

  // Build per-job machine preference map: { jobId: Set<machineId> }
  const allPrefs = await db.prepare<JobMachinePref>('SELECT * FROM job_machine_prefs').all();
  const prefMap: Record<number, Set<number>> = {};
  allPrefs.forEach(p => { (prefMap[p.job_order_id] = prefMap[p.job_order_id] || new Set()).add(p.machine_id); });

  await db.exec('DELETE FROM schedule_entries WHERE is_locked=0');

  // Machine availability — start at now, bump up for locked entries
  const machAvail: Record<number, number> = {};
  machines.forEach(m => { machAvail[m.id] = nowMs; });
  (await db.prepare<ScheduleEntry>('SELECT * FROM schedule_entries WHERE is_locked=1').all()).forEach(e => {
    if (e.machine_id) {
      const t = new Date(e.end_time).getTime();
      if (t > (machAvail[e.machine_id] || 0)) machAvail[e.machine_id] = t;
    }
  });

  const ins = db.prepare(
    'INSERT INTO schedule_entries (job_order_id,process,machine_id,start_time,end_time,is_locked) VALUES (?,?,?,?,?,0)'
  );

  await db.exec('BEGIN');
  try {
    for (const job of jobs) {
      let prevEnd = nowMs;
      for (const proc of PROC_ORDER) {
        if (!job[NEEDS[proc]]) continue;

        // Skip processes that already have a locked entry; use its end as prevEnd
        const lockedEntry = await db.prepare<ScheduleEntry>(
          'SELECT * FROM schedule_entries WHERE job_order_id=? AND process=? AND is_locked=1'
        ).get(job.id, proc);
        if (lockedEntry) {
          prevEnd = Math.max(prevEnd, new Date(lockedEntry.end_time).getTime());
          continue;
        }

        const dur = durMs(proc, job);
        if (dur <= 0) continue;

        if (proc === 'aging') {
          const rolls = job.aging_rolls || 0;
          const { s, e } = placeAgingWindow(prevEnd, dur, rolls, maxAgingRolls, agingWindows);
          await ins.run(job.id, 'aging', null, new Date(s).toISOString(), new Date(e).toISOString());
          agingWindows.push({ start: s, end: e, rolls });
          prevEnd = e;
        } else {
          let candidates = machines.filter(m => m.process === proc);
          const jobPrefs = prefMap[job.id];
          if (jobPrefs && jobPrefs.size > 0) {
            const allowed = candidates.filter(m => jobPrefs.has(m.id));
            if (allowed.length) candidates = allowed;
          }
          if (!candidates.length) continue;
          candidates.sort((a, b) => (machAvail[a.id]||0) - (machAvail[b.id]||0));
          const m = candidates[0];
          let s = skipSunday(Math.max(prevEnd, machAvail[m.id] || 0));
          s = skipDowntime(s, dur, m.id, downtimes);
          const e = addWorkingMs(s, dur);
          await ins.run(job.id, proc, m.id, new Date(s).toISOString(), new Date(e).toISOString());
          machAvail[m.id] = e;
          prevEnd = e;
        }
      }
    }
    await db.exec('COMMIT');
  } catch (err) { await db.exec('ROLLBACK'); throw err; }

  await updateStatuses(db);
}

// ── Move a single entry ───────────────────────────────────────────────────────
export async function moveEntry(
  db: PgDb, entryId: number, newStartMs: number, newMachineId: number | null
): Promise<void> {
  const e = await db.prepare<ScheduleEntry>('SELECT * FROM schedule_entries WHERE id=?').get(entryId);
  if (!e) throw new Error('Entry not found');

  if (newMachineId && newMachineId !== e.machine_id) {
    const om = await db.prepare<Machine>('SELECT * FROM machines WHERE id=?').get(e.machine_id);
    const nm = await db.prepare<Machine>('SELECT * FROM machines WHERE id=?').get(newMachineId);
    if (!nm) throw new Error('Machine not found');
    if (om && nm.process !== om.process) throw new Error('Cannot move across processes');
  }

  // Cannot start before any preceding process ends for the same job
  const PROC_SEQ: Process[] = ['printing', 'laminating', 'aging', 'rewinding', 'bag_making'];
  const procIdx = PROC_SEQ.indexOf(e.process);
  if (procIdx > 0) {
    interface EndTimeRow { end_time: string | Date }
    const predecessors = await db.prepare<EndTimeRow>(
      `SELECT end_time FROM schedule_entries WHERE job_order_id=? AND process IN (${PROC_SEQ.slice(0,procIdx).map(()=>'?').join(',')})`
    ).all(e.job_order_id, ...PROC_SEQ.slice(0, procIdx));
    if (predecessors.length) {
      const maxPredEnd = Math.max(...predecessors.map(p => new Date(p.end_time).getTime()));
      if (newStartMs < maxPredEnd) throw new Error('Cannot move before preceding activity ends');
    }
  }

  const machId = newMachineId || e.machine_id;
  newStartMs = skipSunday(newStartMs);
  const dur = new Date(e.end_time).getTime() - new Date(e.start_time).getTime();
  const newEndMs = addWorkingMs(newStartMs, dur);

  await db.prepare('UPDATE schedule_entries SET start_time=?,end_time=?,machine_id=?,is_locked=1 WHERE id=?')
    .run(new Date(newStartMs).toISOString(), new Date(newEndMs).toISOString(), machId, entryId);

  await cascadeDownstream(db, e.job_order_id, e.process, newEndMs);
  if (machId) await pushConflicts(db, machId, entryId, newStartMs, newEndMs);
  await updateStatuses(db);
}
