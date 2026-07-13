// test/_characterize.js — run the real engine and DUMP its output (Bangkok time)
// so we can bake the observed values into golden assertions. Not a test.
//   docker compose exec scheduler node test/_characterize.js
const h = require('./helpers');
const { generateSchedule, moveEntry, addWorkingMs, skipSunday } = require('../scheduler');

const NOW = '2026-01-05T08:00:00+07:00'; // a Monday, 08:00 Bangkok

function dump(title, rows) {
  console.log(`\n### ${title}`);
  rows.forEach(r => console.log(
    `  ${String(r.process).padEnd(11)} m=${String(r.machine_id ?? '·').padStart(2)} ` +
    `${h.bkk(r.start_time)} → ${h.bkk(r.end_time)}${r.is_locked ? ' [locked]' : ''}`
  ));
}

(async () => {
  console.log('TZ =', Intl.DateTimeFormat().resolvedOptions().timeZone, '| NOW =', NOW);

  // ── working-time primitives (pure, no clock) ──
  console.log('\n### primitives');
  const sat = new Date('2026-01-10T08:00:00+07:00').getTime(); // Saturday
  console.log('  addWorkingMs(Sat 08:00, +48h) =', h.bkk(addWorkingMs(sat, 48*3600000)));
  const sun = new Date('2026-01-11T05:00:00+07:00').getTime(); // Sunday
  console.log('  skipSunday(Sun 05:00)         =', h.bkk(skipSunday(sun)));

  // ── S1: one job, all five processes ──
  {
    const db = await h.makeDb();
    const restore = h.freezeNow(NOW);
    const m = h.seedDefaultMachines(db);
    const j = h.addJob(db, {
      job_number: 'S1', needs_printing:1, print_setup_min:30, print_run_min:240,
      needs_laminating:1, lam_setup_min:20, lam_run_min:180,
      needs_aging:1, aging_rolls:20, aging_setup_min:30, aging_run_min:1440,
      needs_rewinding:1, rewind_setup_min:15, rewind_run_min:120,
      needs_bag_making:1, bm_setup_min:30, bm_run_min:360,
    });
    generateSchedule(db);
    dump('S1 single job, all processes  (machine ids: printer=' + m.printer + ' lam1=' + m.lam1 + ' rw1=' + m.rw1 + ' bm1=' + m.bm1 + ')', h.entriesForJob(db, j));
    h.cleanup(db); restore();
  }

  // ── S2: two jobs both laminating-only → parallel on two laminators ──
  {
    const db = await h.makeDb();
    const restore = h.freezeNow(NOW);
    h.seedDefaultMachines(db);
    const a = h.addJob(db, { job_number:'S2a', priority:1, needs_laminating:1, lam_setup_min:0, lam_run_min:120 });
    const b = h.addJob(db, { job_number:'S2b', priority:2, needs_laminating:1, lam_setup_min:0, lam_run_min:120 });
    generateSchedule(db);
    dump('S2 job A', h.entriesForJob(db, a));
    dump('S2 job B', h.entriesForJob(db, b));
    h.cleanup(db); restore();
  }

  // ── S3: machine preference restricts rewinding to Rewinder 3 ──
  {
    const db = await h.makeDb();
    const restore = h.freezeNow(NOW);
    const m = h.seedDefaultMachines(db);
    const j = h.addJob(db, { job_number:'S3', needs_rewinding:1, rewind_setup_min:0, rewind_run_min:60 });
    h.addMachinePref(db, j, m.rw3);
    generateSchedule(db);
    dump('S3 pref rewinder=rw3(' + m.rw3 + ')', h.entriesForJob(db, j));
    h.cleanup(db); restore();
  }

  // ── S4: downtime on the printer pushes printing start ──
  {
    const db = await h.makeDb();
    const restore = h.freezeNow(NOW);
    const m = h.seedDefaultMachines(db);
    const j = h.addJob(db, { job_number:'S4', needs_printing:1, print_setup_min:0, print_run_min:120 });
    // downtime Mon 08:00–11:00 Bangkok covers the natural start
    h.addDowntime(db, m.printer, '2026-01-05T01:00:00.000Z', '2026-01-05T04:00:00.000Z', 'maint');
    generateSchedule(db);
    dump('S4 downtime-pushed printing', h.entriesForJob(db, j));
    h.cleanup(db); restore();
  }

  // ── S5: locked entry is preserved and its process skipped in regen ──
  {
    const db = await h.makeDb();
    const restore = h.freezeNow(NOW);
    const m = h.seedDefaultMachines(db);
    const j = h.addJob(db, { job_number:'S5', needs_printing:1, print_setup_min:0, print_run_min:60,
      needs_laminating:1, lam_setup_min:0, lam_run_min:60 });
    // Pre-lock printing at Wed 08:00–09:00 Bangkok
    h.addLockedEntry(db, j, 'printing', m.printer, '2026-01-07T01:00:00.000Z', '2026-01-07T02:00:00.000Z');
    generateSchedule(db);
    dump('S5 locked printing + generated laminating', h.entriesForJob(db, j));
    h.cleanup(db); restore();
  }

  // ── S6: moveEntry predecessor guard (the P0 fix) ──
  {
    const db = await h.makeDb();
    const restore = h.freezeNow(NOW);
    h.seedDefaultMachines(db);
    const j = h.addJob(db, { job_number:'S6', needs_printing:1, print_setup_min:0, print_run_min:120,
      needs_laminating:1, lam_setup_min:0, lam_run_min:120 });
    generateSchedule(db);
    const lam = db.prepare("SELECT * FROM schedule_entries WHERE job_order_id=? AND process='laminating'").get(j);
    const printEnd = new Date(db.prepare("SELECT end_time FROM schedule_entries WHERE job_order_id=? AND process='printing'").get(j).end_time).getTime();
    let guardMsg = 'NO THROW';
    try { moveEntry(db, lam.id, printEnd - 3600000, null); } catch (e) { guardMsg = e.message; }
    console.log('\n### S6 move laminating 1h before printing ends →', JSON.stringify(guardMsg));
    // valid move: exactly at printEnd should succeed
    let okMsg = 'ok';
    try { moveEntry(db, lam.id, printEnd, null); } catch (e) { okMsg = 'THREW: ' + e.message; }
    console.log('    move to printEnd →', okMsg);
    h.cleanup(db); restore();
  }

  // ── S7: at_risk status when due date is in the past ──
  {
    const db = await h.makeDb();
    const restore = h.freezeNow(NOW);
    h.seedDefaultMachines(db);
    const j = h.addJob(db, { job_number:'S7', due_date:'2026-01-04', needs_printing:1, print_setup_min:0, print_run_min:120 });
    generateSchedule(db);
    const st = db.prepare('SELECT status FROM job_orders WHERE id=?').get(j).status;
    console.log('\n### S7 past-due job status →', JSON.stringify(st));
    h.cleanup(db); restore();
  }

  console.log('\ndone.');
})();
