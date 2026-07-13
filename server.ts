// server.ts — Manufacturing Scheduler (Postgres-backed, TypeScript port — P1 closing item)
import express, { Request, Response, NextFunction, RequestHandler } from 'express';
import path from 'path';
import multer from 'multer';
import XLSX from 'xlsx';
import { connect, PgDb } from './db-pg';
import { generateSchedule, moveEntry } from './scheduler-pg';
import { getConfigNumber } from './config';
import { issueToken, requireAuth, requireRole, hashPassword, verifyPassword, UserRow, ROLES, Role } from './auth';
import { logAudit, diffFields } from './audit';

const app  = express();
const PORT = process.env.PORT || 3002;
// Trust the X-Forwarded-For header Nginx sets (nginx/nginx.conf) so req.ip
// reflects the real client IP instead of Nginx's own container IP — needed
// for accurate audit-log IP addresses.
app.set('trust proxy', true);
app.use(express.json());
app.use(express.static(path.join(__dirname, 'dist')));

let db: PgDb;

// Public — no auth, used by Docker/Nginx health checks (P2.3)
app.get('/healthz', (_req, res) => res.json({ ok: true }));

// Wrap async route handlers so a rejected promise reaches Express's error
// handler instead of hanging the request (Express 4 doesn't do this itself).
function ah(fn: (req: Request, res: Response) => Promise<void>): RequestHandler {
  return (req, res, next) => { fn(req, res).catch(next); };
}

function errMsg(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// req.ip already honors 'trust proxy' + X-Forwarded-For above; strip the
// IPv4-mapped-IPv6 prefix Node adds for loopback/local traffic so the log
// shows plain "127.0.0.1" instead of "::ffff:127.0.0.1".
function clientIp(req: Request): string {
  return (req.ip || req.socket.remoteAddress || 'unknown').replace(/^::ffff:/, '');
}

// Formats a timestamp for audit-log `details` text as plain "YYYY-MM-DD
// HH:mm" using local (container TZ = Asia/Bangkok) getters — without this,
// a TIMESTAMPTZ column fetched back from pg as a JS Date and dropped into a
// template literal renders via Date.toString() (e.g. "Sat Aug 01 2026
// 00:00:00 GMT+0700 (Indochina Time)"), which is neither readable nor
// consistent with the plain strings the client sends on create.
function fmtDT(v: string | Date | null | undefined): string {
  if (v == null) return '';
  const d = v instanceof Date ? v : new Date(v);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

// pg's DATE-column parser builds the JS Date from LOCAL year/month/day
// components (i.e. local midnight, not UTC midnight) — sqlite returned a
// plain 'YYYY-MM-DD' string instead. Reading it back with toISOString()
// (always UTC) shifts the date backward by the server's UTC offset, so this
// MUST use local getters, matching how pg constructed the Date in the first
// place. (Confirmed empirically: TZ=Asia/Bangkok, due_date='2026-03-15' comes
// back as a Date whose toISOString() is '2026-03-14T17:00:00.000Z' — the UTC
// view is a day behind; local getters give back the correct '2026-03-15'.)
function toDateStr(v: string | Date | null | undefined): string | null | undefined {
  return v instanceof Date
    ? `${v.getFullYear()}-${String(v.getMonth()+1).padStart(2,'0')}-${String(v.getDate()).padStart(2,'0')}`
    : v;
}

// ── Helpers ───────────────────────────────────────────────────────────────────
async function saveMachinePrefs(jobId: number | string, prefs: unknown): Promise<void> {
  await db.prepare('DELETE FROM job_machine_prefs WHERE job_order_id=?').run(jobId);
  if (Array.isArray(prefs) && prefs.length) {
    const ins = db.prepare('INSERT INTO job_machine_prefs (job_order_id,machine_id) VALUES (?,?) ON CONFLICT DO NOTHING');
    for (const mid of prefs) await ins.run(jobId, mid);
  }
}

// ── Auth ──────────────────────────────────────────────────────────────────────
// Registered before the auth gate below, so login itself doesn't require a token.
app.post('/api/auth/login', ah(async (req, res) => {
  const { username, password } = req.body || {};
  const ip = clientIp(req);
  const user = await db.prepare<UserRow>('SELECT * FROM users WHERE username=?').get(username || '');
  if (!user || !(await verifyPassword(password || '', user.password_hash))) {
    await logAudit(db, {
      actorUserId: user?.id ?? null, actorUsername: String(username || '(unknown)'),
      actorRole: user?.role ?? null, action: 'login_failed', targetType: 'auth', ip, status: 'failure',
    });
    res.status(401).json({ error: 'Invalid username or password' });
    return;
  }
  await logAudit(db, { actorUserId: user.id, actorUsername: user.username, actorRole: user.role, action: 'login', targetType: 'auth', ip });
  res.json({ token: issueToken(user), user: { username: user.username, role: user.role, language: user.language } });
}));

// Everything under /api registered from here on requires a valid token.
// trackPresence best-effort-updates last_seen_at on every authenticated call
// (fire-and-forget — must never slow down or fail the actual request) so the
// audit dashboard's "online now" count reflects real traffic without needing
// a dedicated heartbeat endpoint. See GET /api/audit-logs/stats.
function trackPresence(req: Request, _res: Response, next: NextFunction): void {
  if (req.user) db.prepare('UPDATE users SET last_seen_at=now() WHERE id=?').run(req.user.sub).catch(() => {});
  next();
}
app.use('/api', requireAuth, trackPresence);

app.post('/api/auth/logout', ah(async (req, res) => {
  // JWTs are stateless — this doesn't invalidate the token, it only records
  // a session-end signal so session-duration/peak-concurrent stats have a
  // real endpoint to pair against the 'login' event (see stats endpoint).
  await logAudit(db, { actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role, action: 'logout', targetType: 'auth', ip: clientIp(req) });
  res.json({ ok: true });
}));

app.get('/api/auth/me', ah(async (req, res) => {
  // req.user is always set here — every route registered after the
  // app.use('/api', requireAuth) gate above has already passed it.
  const row = await db.prepare<UserRow>('SELECT * FROM users WHERE id=?').get(req.user!.sub);
  res.json({ username: req.user!.username, role: req.user!.role, language: row?.language ?? null });
}));

// Any authenticated user can save their own UI language preference — tied
// to the account (not the browser) so it follows them to any device they
// log in from. See src/i18n.js / AuthContext.jsx for how the frontend
// applies this on login.
const SUPPORTED_LANGS = ['th', 'en', 'zh', 'ja', 'my'];
app.put('/api/auth/language', ah(async (req, res) => {
  const { language } = req.body || {};
  if (!SUPPORTED_LANGS.includes(language)) {
    res.status(400).json({ error: `Language must be one of: ${SUPPORTED_LANGS.join(', ')}` }); return;
  }
  await db.prepare('UPDATE users SET language=? WHERE id=?').run(language, req.user!.sub);
  res.json({ ok: true });
}));

// Not audit-logged — a per-account UI preference, not a security- or
// operations-relevant activity; logging it on every language switch would
// just be noise in the activity history.

// Any authenticated user (planner or viewer) can change their own password —
// no requireRole('planner') here on purpose.
app.post('/api/auth/change-password', ah(async (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 6) {
    res.status(400).json({ error: 'New password must be at least 6 characters' });
    return;
  }
  const user = await db.prepare<UserRow>('SELECT * FROM users WHERE id=?').get(req.user!.sub);
  if (!user || !(await verifyPassword(currentPassword || '', user.password_hash))) {
    // 400, not 401 — the frontend's axios interceptor treats any 401 as an
    // expired/invalid session and force-logs-out; a wrong CURRENT password
    // here is a validation failure, not an auth failure, and must not nuke
    // the user's already-valid session.
    res.status(400).json({ error: 'Current password is incorrect' });
    return;
  }
  await db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(await hashPassword(newPassword), user.id);
  await logAudit(db, { actorUserId: user.id, actorUsername: user.username, actorRole: user.role, action: 'change_password', targetType: 'user', targetId: user.id, ip: clientIp(req) });
  res.json({ ok: true });
}));

// ── Users (P2.1 follow-up) — basic admin UI so nobody's stuck running SQL by
// hand to onboard a third account. Still a stopgap: this whole table + these
// routes go away once the real ERP Identity Service is wired in.
// Both 'superadmin' and 'admin' can reach these routes, but 'admin' is
// restricted inside each handler to planner/viewer targets only — it cannot
// create, edit, or delete an admin/superadmin account (canManageTarget()/
// canAssignRole() below), so a compromised or careless admin account can't
// elevate itself or anyone else past its own tier.
interface UserListRow { id: number; username: string; role: Role; created_at: string }

const ELEVATED_ROLES: Role[] = ['superadmin', 'admin'];

// Can `actorRole` write (create/edit/delete) a user whose CURRENT role is `targetRole`?
function canManageTarget(actorRole: Role, targetRole: Role): boolean {
  if (actorRole === 'superadmin') return true;
  if (actorRole === 'admin') return !ELEVATED_ROLES.includes(targetRole);
  return false;
}

// Can `actorRole` assign `newRole` to someone (on create, or role change)?
function canAssignRole(actorRole: Role, newRole: Role): boolean {
  if (actorRole === 'superadmin') return true;
  if (actorRole === 'admin') return !ELEVATED_ROLES.includes(newRole);
  return false;
}

async function countSuperadmins(): Promise<number> {
  const row = await db.prepare<{ c: number }>("SELECT COUNT(*) as c FROM users WHERE role='superadmin'").get();
  return row ? Number(row.c) : 0;
}

app.get('/api/users', requireRole('superadmin', 'admin'), ah(async (req, res) => {
  // An admin can't manage superadmin accounts (canManageTarget() below) —
  // hide them from the list entirely rather than showing an unmanageable
  // row, so an admin can't even see who holds the top role.
  const rows = await db.prepare<UserListRow>(
    req.user!.role === 'superadmin'
      ? 'SELECT id, username, role, created_at FROM users ORDER BY username'
      : "SELECT id, username, role, created_at FROM users WHERE role != 'superadmin' ORDER BY username"
  ).all();
  res.json(rows);
}));

app.post('/api/users', requireRole('superadmin', 'admin'), ah(async (req, res) => {
  const { username, password, role } = req.body || {};
  if (!username || String(username).trim().length < 2) {
    res.status(400).json({ error: 'Username must be at least 2 characters' }); return;
  }
  if (!password || String(password).length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' }); return;
  }
  if (!ROLES.includes(role)) {
    res.status(400).json({ error: `Role must be one of: ${ROLES.join(', ')}` }); return;
  }
  if (!canAssignRole(req.user!.role, role)) {
    res.status(403).json({ error: 'Admins can only create planner or viewer accounts' }); return;
  }
  try {
    const r = await db.prepare<{ id: number }>(
      'INSERT INTO users (username,password_hash,role) VALUES (?,?,?) RETURNING id'
    ).get(String(username).trim(), await hashPassword(password), role);
    await logAudit(db, {
      actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
      action: 'create_user', targetType: 'user', targetId: r!.id,
      details: `username=${String(username).trim()}, role=${role}`, ip: clientIp(req),
    });
    res.json({ id: r!.id });
  } catch (e) {
    res.status(400).json({ error: errMsg(e).includes('duplicate') ? 'Username already exists' : errMsg(e) });
  }
}));

app.put('/api/users/:id', requireRole('superadmin', 'admin'), ah(async (req, res) => {
  const { role, password } = req.body || {};
  const targetId = Number(req.params.id);
  const target = await db.prepare<UserRow>('SELECT * FROM users WHERE id=?').get(targetId);
  if (!target) { res.status(404).json({ error: 'User not found' }); return; }
  if (!canManageTarget(req.user!.role, target.role)) {
    res.status(403).json({ error: 'Admins cannot modify admin or superadmin accounts' }); return;
  }

  const changes: string[] = [];
  if (role !== undefined) {
    if (!ROLES.includes(role)) { res.status(400).json({ error: `Role must be one of: ${ROLES.join(', ')}` }); return; }
    if (!canAssignRole(req.user!.role, role)) {
      res.status(403).json({ error: 'Admins can only assign the planner or viewer role' }); return;
    }
    // Refuse to demote the last remaining superadmin — would lock everyone
    // out of this page (and user management entirely) with no way back
    // short of editing the database by hand.
    if (target.role === 'superadmin' && role !== 'superadmin' && (await countSuperadmins()) <= 1) {
      res.status(400).json({ error: 'Cannot demote the last superadmin account' }); return;
    }
    if (role !== target.role) changes.push(`role: ${target.role} -> ${role}`);
    await db.prepare('UPDATE users SET role=? WHERE id=?').run(role, targetId);
  }
  if (password) {
    if (String(password).length < 6) { res.status(400).json({ error: 'Password must be at least 6 characters' }); return; }
    await db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(await hashPassword(password), targetId);
    changes.push('password: reset');
  }
  await logAudit(db, {
    actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
    action: 'update_user', targetType: 'user', targetId,
    details: changes.length ? `username=${target.username}, ${changes.join(', ')}` : undefined, ip: clientIp(req),
  });
  res.json({ ok: true });
}));

app.delete('/api/users/:id', requireRole('superadmin', 'admin'), ah(async (req, res) => {
  const targetId = Number(req.params.id);
  if (targetId === req.user!.sub) {
    res.status(400).json({ error: 'Cannot delete your own account while signed in' }); return;
  }
  const target = await db.prepare<UserRow>('SELECT * FROM users WHERE id=?').get(targetId);
  if (!target) { res.status(404).json({ error: 'User not found' }); return; }
  if (!canManageTarget(req.user!.role, target.role)) {
    res.status(403).json({ error: 'Admins cannot delete admin or superadmin accounts' }); return;
  }
  if (target.role === 'superadmin' && (await countSuperadmins()) <= 1) {
    res.status(400).json({ error: 'Cannot delete the last superadmin account' }); return;
  }
  await db.prepare('DELETE FROM users WHERE id=?').run(targetId);
  await logAudit(db, {
    actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
    action: 'delete_user', targetType: 'user', targetId,
    details: `username=${target.username}, role=${target.role}`, ip: clientIp(req),
  });
  res.json({ ok: true });
}));

// ── Job Orders ────────────────────────────────────────────────────────────────
app.get('/api/jobs', ah(async (_req, res) => {
  const rows = await db.prepare<Record<string, unknown>>(`SELECT * FROM job_orders ORDER BY priority ASC, due_date ASC`).all();
  const prefs = await db.prepare<{ job_order_id: number; machine_id: number }>('SELECT * FROM job_machine_prefs').all();
  const prefMap: Record<number, number[]> = {};
  prefs.forEach(p => { (prefMap[p.job_order_id] = prefMap[p.job_order_id] || []).push(p.machine_id); });

  const now = new Date().toISOString();
  // Current process = entry whose window contains now; fall back to most recently started
  const activeEntries = await db.prepare<{ job_order_id: number; process: string }>(`
    SELECT job_order_id, process FROM schedule_entries
    WHERE start_time <= ? AND end_time > ?
    ORDER BY start_time DESC
  `).all(now, now);
  const activeMap: Record<number, string> = {};
  activeEntries.forEach(e => { if (!activeMap[e.job_order_id]) activeMap[e.job_order_id] = e.process; });

  res.json(rows.map(r => ({ ...r, due_date: toDateStr(r.due_date as string | Date),
    machine_prefs: prefMap[r.id as number] || [], current_process: activeMap[r.id as number] || null })));
}));

app.post('/api/jobs', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  const d = req.body;
  const series = (d.product_code || '').substring(0, 3).toUpperCase();
  const maxPRow = await db.prepare<{ m: number }>('SELECT COALESCE(MAX(priority),0) as m FROM job_orders').get();
  const maxP = maxPRow!.m; // COALESCE(MAX(...),0) always returns exactly one row
  const jn = d.job_number || `JO-${new Date().getFullYear()}-${String(Date.now()).slice(-5)}`;
  try {
    const r = await db.prepare<{ id: number }>(`INSERT INTO job_orders
      (job_number,product_code,product_series,customer,quantity,due_date,priority,status,notes,
       needs_printing,print_setup_min,print_run_min,
       needs_laminating,lam_setup_min,lam_run_min,
       needs_aging,aging_rolls,aging_setup_min,aging_run_min,
       needs_rewinding,rewind_setup_min,rewind_run_min,
       needs_bag_making,bm_setup_min,bm_run_min)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`)
      .get(jn, d.product_code||'', series, d.customer||'', d.quantity||0,
           d.due_date, maxP+1, 'pending', d.notes||'',
           d.needs_printing?1:0, d.print_setup_min||0, d.print_run_min||0,
           d.needs_laminating?1:0, d.lam_setup_min||0, d.lam_run_min||0,
           d.needs_aging?1:0, d.aging_rolls||0, d.aging_setup_min||0, d.aging_run_min||0,
           d.needs_rewinding?1:0, d.rewind_setup_min||0, d.rewind_run_min||0,
           d.needs_bag_making?1:0, d.bm_setup_min||0, d.bm_run_min||0);
    await saveMachinePrefs(r!.id, d.machine_prefs);
    await logAudit(db, {
      actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
      action: 'create_job', targetType: 'job_order', targetId: r!.id,
      details: `job_number=${jn}, product_code=${d.product_code||''}, quantity=${d.quantity||0}`, ip: clientIp(req),
    });
    res.json({ id: r!.id, job_number: jn });
  } catch(e) { res.status(400).json({ error: errMsg(e) }); }
}));

// NOTE: must be registered before '/api/jobs/:id' or Express matches id='reorder'
app.put('/api/jobs/reorder', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  const { order } = req.body as { order: (number | string)[] };
  const upd = db.prepare('UPDATE job_orders SET priority=? WHERE id=?');
  await db.exec('BEGIN');
  try {
    for (let i = 0; i < order.length; i++) await upd.run(i+1, order[i]);
    await db.exec('COMMIT');
  } catch(e) { await db.exec('ROLLBACK'); res.status(500).json({ error: errMsg(e) }); return; }
  await logAudit(db, {
    actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
    action: 'reorder_jobs', targetType: 'job_order', details: `reordered ${order.length} jobs`, ip: clientIp(req),
  });
  res.json({ ok: true });
}));

app.put('/api/jobs/:id', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  const d = req.body;
  const series = (d.product_code || '').substring(0, 3).toUpperCase();
  const before = await db.prepare<Record<string, unknown>>('SELECT * FROM job_orders WHERE id=?').get(req.params.id);
  try {
    await db.prepare(`UPDATE job_orders SET
      job_number=?,product_code=?,product_series=?,customer=?,quantity=?,due_date=?,status=?,notes=?,
      needs_printing=?,print_setup_min=?,print_run_min=?,
      needs_laminating=?,lam_setup_min=?,lam_run_min=?,
      needs_aging=?,aging_rolls=?,aging_setup_min=?,aging_run_min=?,
      needs_rewinding=?,rewind_setup_min=?,rewind_run_min=?,
      needs_bag_making=?,bm_setup_min=?,bm_run_min=?
      WHERE id=?`)
      .run(d.job_number, d.product_code||'', series, d.customer||'', d.quantity||0,
           d.due_date, d.status||'pending', d.notes||'',
           d.needs_printing?1:0, d.print_setup_min||0, d.print_run_min||0,
           d.needs_laminating?1:0, d.lam_setup_min||0, d.lam_run_min||0,
           d.needs_aging?1:0, d.aging_rolls||0, d.aging_setup_min||0, d.aging_run_min||0,
           d.needs_rewinding?1:0, d.rewind_setup_min||0, d.rewind_run_min||0,
           d.needs_bag_making?1:0, d.bm_setup_min||0, d.bm_run_min||0,
           req.params.id);
    await saveMachinePrefs(req.params.id, d.machine_prefs);
    const changes = before
      ? diffFields(
          { ...before, due_date: toDateStr(before.due_date as string | Date) },
          { job_number: d.job_number, customer: d.customer||'', quantity: d.quantity||0, due_date: d.due_date, status: d.status||'pending' },
          ['job_number', 'customer', 'quantity', 'due_date', 'status'])
      : '';
    await logAudit(db, {
      actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
      action: 'update_job', targetType: 'job_order', targetId: req.params.id,
      details: `job_number=${d.job_number}${changes ? ', ' + changes : ''}`, ip: clientIp(req),
    });
    res.json({ ok: true });
  } catch(e) { res.status(400).json({ error: errMsg(e) }); }
}));

app.delete('/api/jobs/:id', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  const target = await db.prepare<{ job_number: string }>('SELECT job_number FROM job_orders WHERE id=?').get(req.params.id);
  await db.prepare('DELETE FROM schedule_entries WHERE job_order_id=?').run(req.params.id);
  await db.prepare('DELETE FROM job_machine_prefs WHERE job_order_id=?').run(req.params.id);
  await db.prepare('DELETE FROM job_orders WHERE id=?').run(req.params.id);
  await logAudit(db, {
    actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
    action: 'delete_job', targetType: 'job_order', targetId: req.params.id,
    details: target ? `job_number=${target.job_number}` : undefined, ip: clientIp(req),
  });
  res.json({ ok: true });
}));

// Excel import
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 }, // 10 MB — plenty for a job list
});

app.get('/api/jobs/template', (_req, res) => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet([
    ['Job Number','Product Code','Customer','Quantity','Due Date (YYYY-MM-DD)',
     'Print Setup (min)','Print Run (min)',
     'Lam Setup (min)','Lam Run (min)',
     'Aging Rolls','Aging Setup (min)','Aging Run (min)',
     'Rewind Setup (min)','Rewind Run (min)',
     'BM Setup (min)','BM Run (min)',
     'Notes'],
    ['JO-2024-001','ABC001','Customer A',50000,'2024-12-31',30,240,20,180,20,30,1440,15,120,30,360,''],
  ]);
  ws['!cols'] = [14,12,14,10,20,14,12,14,12,12,14,12,14,12,12,12,20].map(w=>({wch:w}));
  XLSX.utils.book_append_sheet(wb, ws, 'Jobs');
  const buf = XLSX.write(wb, { type:'buffer', bookType:'xlsx' });
  res.setHeader('Content-Disposition','attachment; filename=job_template.xlsx');
  res.setHeader('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
});

app.post('/api/jobs/import', requireRole('superadmin', 'admin', 'planner'), upload.single('file'), ah(async (req, res) => {
  try {
    const file = req.file;
    if (!file) { res.status(400).json({ error: 'No file uploaded' }); return; }
    const wb = XLSX.read(file.buffer, { type:'buffer', cellDates:true });
    const rows: Record<string, unknown>[] = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval:'' });
    const maxPRow = await db.prepare<{ m: number }>('SELECT COALESCE(MAX(priority),0) as m FROM job_orders').get();
    const maxP = maxPRow!.m;
    let imported = 0;
    const errors: string[] = [];
    const n = (v: unknown, d = 0): number => parseInt(String(v).replace(/,/g,'')) || d;
    const ins = db.prepare<{ id: number }>(`INSERT INTO job_orders
      (job_number,product_code,product_series,customer,quantity,due_date,priority,status,notes,
       needs_printing,print_setup_min,print_run_min,
       needs_laminating,lam_setup_min,lam_run_min,
       needs_aging,aging_rolls,aging_setup_min,aging_run_min,
       needs_rewinding,rewind_setup_min,rewind_run_min,
       needs_bag_making,bm_setup_min,bm_run_min)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT DO NOTHING RETURNING id`);
    await db.exec('BEGIN');
    try {
      for (let i = 0; i < rows.length; i++) {
        const row = rows[i];
        const jn = String(row['Job Number']||`IMP-${Date.now()}-${i}`).trim();
        const pc = String(row['Product Code']||'').trim();
        const qty = n(row['Quantity']);
        let due: string | Date = (row['Due Date (YYYY-MM-DD)'] as string | Date) || (row['Due Date'] as string | Date) || '';
        // Use local date parts — toISOString() shifts to UTC and loses a day in TZ ahead of UTC
        if (due instanceof Date) {
          due = `${due.getFullYear()}-${String(due.getMonth()+1).padStart(2,'0')}-${String(due.getDate()).padStart(2,'0')}`;
        } else due = String(due).trim();
        if (!due) { errors.push(`Row ${i+2}: missing due date`); continue; }
        const ps = n(row['Print Setup (min)']); const pr = n(row['Print Run (min)']);
        const ls = n(row['Lam Setup (min)']);   const lr = n(row['Lam Run (min)']);
        const ar = n(row['Aging Rolls']);        const as_ = n(row['Aging Setup (min)']); const arm = n(row['Aging Run (min)'],1440);
        const rs = n(row['Rewind Setup (min)']); const rr = n(row['Rewind Run (min)']);
        const bs = n(row['BM Setup (min)']);     const br = n(row['BM Run (min)']);
        // Isolate each row in a savepoint — unlike sqlite, a plain error inside a
        // Postgres transaction poisons the whole transaction until rolled back,
        // so a bad row would otherwise abort every row after it silently.
        await db.exec('SAVEPOINT row_import');
        try {
          const r = await ins.get(jn, pc, pc.substring(0,3).toUpperCase(),
            String(row['Customer']||'').trim(), qty, due, maxP+imported+1, 'pending',
            String(row['Notes']||'').trim(),
            ps||pr?1:0, ps, pr, ls||lr?1:0, ls, lr,
            ar||as_||arm?1:0, ar, as_, arm, rs||rr?1:0, rs, rr, bs||br?1:0, bs, br);
          if (r) imported++;
          await db.exec('RELEASE SAVEPOINT row_import');
        } catch(e) {
          await db.exec('ROLLBACK TO SAVEPOINT row_import');
          errors.push(`Row ${i+2}: ${errMsg(e)}`);
        }
      }
      await db.exec('COMMIT');
    } catch(e) { await db.exec('ROLLBACK'); throw e; }
    await logAudit(db, {
      actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
      action: 'import_jobs', targetType: 'job_order', details: `imported=${imported}, errors=${errors.length}`,
      ip: clientIp(req), status: errors.length && !imported ? 'failure' : 'success',
    });
    res.json({ imported, errors });
  } catch(e) { res.status(400).json({ error: errMsg(e) }); }
}));

// ── Machines ──────────────────────────────────────────────────────────────────
app.get('/api/machines', ah(async (_req, res) => {
  const rows = await db.prepare<Record<string, unknown>>('SELECT * FROM machines ORDER BY process, machine_name').all();
  res.json(rows.map(m => ({ ...m, available_from: toDateStr(m.available_from as string | Date | null) })));
}));

app.post('/api/machines', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  const d = req.body;
  const r = await db.prepare<{ id: number }>('INSERT INTO machines (process,machine_name,is_active,available_from) VALUES (?,?,?,?) RETURNING id')
    .get(d.process, d.machine_name, d.is_active?1:0, d.available_from||null);
  await logAudit(db, {
    actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
    action: 'create_machine', targetType: 'machine', targetId: r!.id,
    details: `machine_name=${d.machine_name}, process=${d.process}`, ip: clientIp(req),
  });
  res.json({ id: r!.id });
}));

app.put('/api/machines/:id', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  const d = req.body;
  const before = await db.prepare<Record<string, unknown>>('SELECT * FROM machines WHERE id=?').get(req.params.id);
  await db.prepare('UPDATE machines SET process=?,machine_name=?,is_active=?,available_from=? WHERE id=?')
    .run(d.process, d.machine_name, d.is_active?1:0, d.available_from||null, req.params.id);
  const changes = before
    ? diffFields(
        { ...before, available_from: toDateStr(before.available_from as string | Date | null) },
        { process: d.process, machine_name: d.machine_name, is_active: d.is_active?1:0, available_from: d.available_from||null },
        ['process', 'machine_name', 'is_active', 'available_from'])
    : '';
  await logAudit(db, {
    actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
    action: 'update_machine', targetType: 'machine', targetId: req.params.id,
    details: `machine_name=${d.machine_name}${changes ? ', ' + changes : ''}`, ip: clientIp(req),
  });
  res.json({ ok: true });
}));

app.delete('/api/machines/:id', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  const target = await db.prepare<{ machine_name: string }>('SELECT machine_name FROM machines WHERE id=?').get(req.params.id);
  await db.prepare('DELETE FROM machines WHERE id=?').run(req.params.id);
  await logAudit(db, {
    actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
    action: 'delete_machine', targetType: 'machine', targetId: req.params.id,
    details: target ? `machine_name=${target.machine_name}` : undefined, ip: clientIp(req),
  });
  res.json({ ok: true });
}));

// ── Downtime ──────────────────────────────────────────────────────────────────
app.get('/api/downtime', ah(async (_req, res) => {
  const rows = await db.prepare(`SELECT d.*,m.machine_name FROM planned_downtime d
    LEFT JOIN machines m ON d.machine_id=m.id ORDER BY d.start_time`).all();
  res.json(rows);
}));

app.post('/api/downtime', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  const d = req.body;
  const r = await db.prepare<{ id: number }>('INSERT INTO planned_downtime (machine_id,start_time,end_time,reason) VALUES (?,?,?,?) RETURNING id')
    .get(d.machine_id||null, d.start_time, d.end_time, d.reason||'');
  await logAudit(db, {
    actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
    action: 'create_downtime', targetType: 'downtime', targetId: r!.id,
    details: `start=${fmtDT(d.start_time)}, end=${fmtDT(d.end_time)}, reason=${d.reason||''}`, ip: clientIp(req),
  });
  res.json({ id: r!.id });
}));

app.delete('/api/downtime/:id', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  const target = await db.prepare<{ start_time: string; end_time: string; reason: string }>('SELECT start_time, end_time, reason FROM planned_downtime WHERE id=?').get(req.params.id);
  await db.prepare('DELETE FROM planned_downtime WHERE id=?').run(req.params.id);
  await logAudit(db, {
    actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
    action: 'delete_downtime', targetType: 'downtime', targetId: req.params.id,
    details: target ? `start=${fmtDT(target.start_time)}, end=${fmtDT(target.end_time)}, reason=${target.reason||''}` : undefined, ip: clientIp(req),
  });
  res.json({ ok: true });
}));

// ── Config ────────────────────────────────────────────────────────────────────
app.get('/api/config', ah(async (_req, res) => {
  res.json({
    aging_max_rolls: await getConfigNumber(db, 'aging_max_rolls'),
    idle_timeout_minutes: await getConfigNumber(db, 'idle_timeout_minutes'),
  });
}));

// Superadmin or admin: update config values stored in scheduler_config.
app.put('/api/config', requireRole('superadmin', 'admin'), ah(async (req, res) => {
  const allowedKeys = ['aging_max_rolls', 'idle_timeout_minutes'];
  const upsert = db.prepare(
    `INSERT INTO scheduler_config (key, value) VALUES (?, ?)
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value`
  );
  for (const key of allowedKeys) {
    if (req.body[key] !== undefined) {
      const val = Number(req.body[key]);
      if (!Number.isFinite(val) || val < 0) {
        res.status(400).json({ error: `Invalid value for ${key}` }); return;
      }
      await upsert.run(key, String(val));
    }
  }
  await logAudit(db, {
    actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
    action: 'update_config', targetType: 'config',
    details: Object.keys(req.body).filter(k => allowedKeys.includes(k)).map(k => `${k}=${req.body[k]}`).join(', '),
    ip: clientIp(req),
  });
  res.json({ ok: true });
}));

// ── Schedule ──────────────────────────────────────────────────────────────────
interface ScheduleEntryView {
  id: number; job_order_id: number; process: string; machine_id: number | null;
  start_time: string; end_time: string; is_locked: number;
  job_number: string; due_date: string | Date | null; product_code: string; product_series: string;
  job_status: string; priority: number; aging_rolls: number;
  machine_name: string | null; machine_process: string | null;
}

app.get('/api/schedule', ah(async (_req, res) => {
  const rawEntries = await db.prepare<ScheduleEntryView>(`
    SELECT se.*, jo.job_number, jo.due_date, jo.product_code, jo.product_series,
           jo.status as job_status, jo.priority, jo.aging_rolls,
           m.machine_name, m.process as machine_process
    FROM schedule_entries se
    JOIN job_orders jo ON se.job_order_id=jo.id
    LEFT JOIN machines m ON se.machine_id=m.id
    ORDER BY se.start_time
  `).all();
  const entries = rawEntries.map(e => ({ ...e, due_date: toDateStr(e.due_date) }));

  // Aging roll warning: find windows where concurrent rolls > cap.
  // generateSchedule() now enforces this cap when placing new aging windows
  // (scheduler-pg.ts), so this warning should only ever fire for entries
  // locked before the cap was lowered, or a cap change after the fact.
  const agingEntries = entries.filter(e => e.process === 'aging');
  const MAX_ROLLS = await getConfigNumber(db, 'aging_max_rolls');
  const warnings: { job_id: number; total: number }[] = [];
  agingEntries.forEach(e => {
    const s = new Date(e.start_time).getTime();
    const concurrent = agingEntries.filter(o =>
      new Date(o.start_time).getTime() < new Date(e.end_time).getTime() &&
      new Date(o.end_time).getTime() > s
    );
    const total = concurrent.reduce((sum, o) => sum + (o.aging_rolls || 0), 0);
    if (total > MAX_ROLLS) warnings.push({ job_id: e.job_order_id, total });
  });

  res.json({ entries, agingWarnings: warnings });
}));

app.post('/api/schedule/generate', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  try {
    await generateSchedule(db);
    const countRow = await db.prepare<{ c: number }>('SELECT COUNT(*) as c FROM schedule_entries').get();
    await logAudit(db, {
      actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
      action: 'generate_schedule', targetType: 'schedule_entry',
      details: `entries=${countRow ? Number(countRow.c) : 0}`, ip: clientIp(req),
    });
    res.json({ ok: true });
  }
  catch(e) {
    console.error(e);
    await logAudit(db, {
      actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
      action: 'generate_schedule', targetType: 'schedule_entry', details: errMsg(e), ip: clientIp(req), status: 'failure',
    });
    res.status(500).json({ error: errMsg(e) });
  }
}));

app.put('/api/schedule/move', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  try {
    const { entry_id, new_start_time, machine_id } = req.body;
    await moveEntry(db, entry_id, new Date(new_start_time).getTime(), machine_id||null);
    await logAudit(db, {
      actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
      action: 'move_schedule_entry', targetType: 'schedule_entry', targetId: entry_id,
      details: `new_start_time=${fmtDT(new_start_time)}${machine_id ? `, machine_id=${machine_id}` : ''}`, ip: clientIp(req),
    });
    res.json({ ok: true });
  } catch(e) { res.status(400).json({ error: errMsg(e) }); }
}));

app.put('/api/schedule/lock/:id', requireRole('superadmin', 'admin', 'planner'), ah(async (req, res) => {
  const locked = !!req.body.is_locked;
  await db.prepare('UPDATE schedule_entries SET is_locked=? WHERE id=?')
    .run(locked?1:0, req.params.id);
  await logAudit(db, {
    actorUserId: req.user!.sub, actorUsername: req.user!.username, actorRole: req.user!.role,
    action: locked ? 'lock_schedule_entry' : 'unlock_schedule_entry', targetType: 'schedule_entry', targetId: req.params.id,
    ip: clientIp(req),
  });
  res.json({ ok: true });
}));

// ── Audit Log (Superadmin only) ──────────────────────────────────────────────
interface AuditLogRow {
  id: number; actor_user_id: number | null; actor_username: string; actor_role: string | null;
  action: string; target_type: string | null; target_id: string | null; details: string | null;
  ip_address: string; status: string; created_at: string;
}

// Shared by the list endpoint and the Excel export so filtering logic can't
// drift between the two.
function buildAuditFilter(q: Record<string, unknown>): { whereSql: string; params: unknown[] } {
  const where: string[] = [];
  const params: unknown[] = [];
  const s = (v: unknown) => (typeof v === 'string' && v.trim()) ? v.trim() : '';
  const actor = s(q.actor), action = s(q.action), targetType = s(q.targetType);
  const dateFrom = s(q.dateFrom), dateTo = s(q.dateTo), search = s(q.q);
  if (actor)      { where.push('actor_username = ?'); params.push(actor); }
  if (action)     { where.push('action = ?'); params.push(action); }
  if (targetType) { where.push('target_type = ?'); params.push(targetType); }
  if (dateFrom)   { where.push('created_at >= ?'); params.push(new Date(`${dateFrom}T00:00:00`)); }
  if (dateTo)     { where.push('created_at <= ?'); params.push(new Date(`${dateTo}T23:59:59.999`)); }
  if (search) {
    where.push('(actor_username ILIKE ? OR action ILIKE ? OR details ILIKE ? OR ip_address ILIKE ? OR target_type ILIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like, like, like);
  }
  return { whereSql: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

async function queryAuditLogs(q: Record<string, unknown>, limit: number, offset: number): Promise<{ rows: AuditLogRow[]; total: number }> {
  const { whereSql, params } = buildAuditFilter(q);
  const totalRow = await db.prepare<{ c: number }>(`SELECT COUNT(*) as c FROM audit_logs ${whereSql}`).get(...params);
  const rows = await db.prepare<AuditLogRow>(
    `SELECT * FROM audit_logs ${whereSql} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`
  ).all(...params, limit, offset);
  return { rows, total: totalRow ? Number(totalRow.c) : 0 };
}

app.get('/api/audit-logs', requireRole('superadmin'), ah(async (req, res) => {
  const page = Math.max(1, parseInt(String(req.query.page)) || 1);
  const pageSize = Math.min(200, Math.max(1, parseInt(String(req.query.pageSize)) || 50));
  const { rows, total } = await queryAuditLogs(req.query as Record<string, unknown>, pageSize, (page - 1) * pageSize);
  res.json({ rows, total, page, pageSize });
}));

// Distinct values for the filter dropdowns — cheap enough to run per page-load.
app.get('/api/audit-logs/meta', requireRole('superadmin'), ah(async (_req, res) => {
  const actors  = await db.prepare<{ actor_username: string }>('SELECT DISTINCT actor_username FROM audit_logs ORDER BY actor_username').all();
  const actions = await db.prepare<{ action: string }>('SELECT DISTINCT action FROM audit_logs ORDER BY action').all();
  const targets = await db.prepare<{ target_type: string }>("SELECT DISTINCT target_type FROM audit_logs WHERE target_type IS NOT NULL ORDER BY target_type").all();
  res.json({
    actors: actors.map(a => a.actor_username),
    actions: actions.map(a => a.action),
    targetTypes: targets.map(t => t.target_type),
  });
}));

app.get('/api/audit-logs/export', requireRole('superadmin'), ah(async (req, res) => {
  const { rows } = await queryAuditLogs(req.query as Record<string, unknown>, 20000, 0);
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(rows.map(r => ({
    'Time (Asia/Bangkok)': new Date(r.created_at).toLocaleString('sv-SE', { timeZone: 'Asia/Bangkok' }),
    'User': r.actor_username,
    'Role': r.actor_role || '',
    'Action': r.action,
    'Target Type': r.target_type || '',
    'Target ID': r.target_id || '',
    'Details': r.details || '',
    'IP Address': r.ip_address,
    'Status': r.status,
  })));
  ws['!cols'] = [20, 16, 12, 22, 14, 10, 55, 16, 10].map(w => ({ wch: w }));
  XLSX.utils.book_append_sheet(wb, ws, 'Audit Log');
  const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
  res.setHeader('Content-Disposition', `attachment; filename=audit_log_${Date.now()}.xlsx`);
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.send(buf);
}));

// Usage statistics dashboard. "Online now" comes from users.last_seen_at
// (updated by trackPresence on every authenticated request — see above).
// Session duration / peak concurrent are approximated by pairing each
// 'login' audit event with the next 'logout' event for that user (falling
// back to their last_seen_at if they never logged out, e.g. closed the tab)
// — there's no server-side session store to read exact session boundaries
// from since auth is stateless JWTs.
app.get('/api/audit-logs/stats', requireRole('superadmin'), ah(async (req, res) => {
  const s = (v: unknown) => (typeof v === 'string' && v.trim()) ? v.trim() : '';
  const dateFrom = s(req.query.dateFrom);
  const dateTo   = s(req.query.dateTo);
  const actor    = s(req.query.actor); // optional — scope the whole dashboard to one user
  const from = dateFrom ? new Date(`${dateFrom}T00:00:00`) : new Date(Date.now() - 7 * 24 * 3600 * 1000);
  const to   = dateTo   ? new Date(`${dateTo}T23:59:59.999`) : new Date();
  const actorClause = actor ? 'AND actor_username=?' : '';
  const actorParams: unknown[] = actor ? [actor] : [];

  const ONLINE_WINDOW_MS = 5 * 60 * 1000;
  const onlineRows = await db.prepare<{ id: number; username: string; role: string; last_seen_at: string }>(
    `SELECT id, username, role, last_seen_at FROM users WHERE last_seen_at >= ? ${actor ? 'AND username=?' : ''} ORDER BY last_seen_at DESC`
  ).all(new Date(Date.now() - ONLINE_WINDOW_MS), ...actorParams);

  const loginEvents = await db.prepare<{ actor_user_id: number | null; actor_username: string; actor_role: string | null; created_at: string }>(
    `SELECT actor_user_id, actor_username, actor_role, created_at FROM audit_logs
     WHERE action='login' AND status='success' AND actor_user_id IS NOT NULL AND created_at BETWEEN ? AND ? ${actorClause}
     ORDER BY actor_user_id, created_at`
  ).all(from, to, ...actorParams);
  const logoutEvents = await db.prepare<{ actor_user_id: number | null; created_at: string }>(
    `SELECT actor_user_id, created_at FROM audit_logs
     WHERE action='logout' AND actor_user_id IS NOT NULL AND created_at BETWEEN ? AND ? ${actorClause} ORDER BY actor_user_id, created_at`
  ).all(from, to, ...actorParams);
  const lastSeenRows = await db.prepare<{ id: number; last_seen_at: string }>(
    `SELECT id, last_seen_at FROM users WHERE last_seen_at IS NOT NULL ${actor ? 'AND username=?' : ''}`
  ).all(...actorParams);
  const lastSeenMap = new Map<number, number>(lastSeenRows.map(u => [u.id, new Date(u.last_seen_at).getTime()]));

  const logoutsByUser = new Map<number, number[]>();
  logoutEvents.forEach(e => {
    const uid = e.actor_user_id as number;
    const arr = logoutsByUser.get(uid) || [];
    arr.push(new Date(e.created_at).getTime());
    logoutsByUser.set(uid, arr);
  });

  interface Session { userId: number; username: string; role: string | null; start: number; end: number }
  const sessions: Session[] = [];
  const cursor = new Map<number, number>();
  loginEvents.forEach(ev => {
    const uid = ev.actor_user_id as number;
    const startMs = new Date(ev.created_at).getTime();
    const logouts = logoutsByUser.get(uid) || [];
    let idx = cursor.get(uid) || 0;
    while (idx < logouts.length && logouts[idx] < startMs) idx++;
    let endMs: number;
    if (idx < logouts.length) { endMs = logouts[idx]; idx++; }
    else { const ls = lastSeenMap.get(uid); endMs = (ls && ls > startMs) ? ls : startMs; }
    cursor.set(uid, idx);
    sessions.push({ userId: uid, username: ev.actor_username, role: ev.actor_role, start: startMs, end: Math.max(endMs, startMs) });
  });

  const durations = sessions.map(sn => sn.end - sn.start);
  const avgSessionMs = durations.length ? durations.reduce((a, b) => a + b, 0) / durations.length : 0;
  const longestSessionMs = durations.length ? Math.max(...durations) : 0;

  // Sweep-line max-overlap over session intervals for "peak concurrent".
  const sweep: [number, 1 | -1][] = [];
  sessions.forEach(sn => { sweep.push([sn.start, 1]); sweep.push([sn.end, -1]); });
  sweep.sort((a, b) => a[0] - b[0]);
  let cur = 0, peakConcurrent = 0;
  sweep.forEach(([, d]) => { cur += d; if (cur > peakConcurrent) peakConcurrent = cur; });

  const allEvents = await db.prepare<{ created_at: string }>(
    `SELECT created_at FROM audit_logs WHERE created_at BETWEEN ? AND ? ${actorClause}`
  ).all(from, to, ...actorParams);
  const hourly = new Array(24).fill(0);
  allEvents.forEach(e => { hourly[new Date(e.created_at).getHours()]++; });

  const byUser = new Map<number, { username: string; role: string | null; totalMs: number; count: number }>();
  sessions.forEach(sn => {
    const e = byUser.get(sn.userId) || { username: sn.username, role: sn.role, totalMs: 0, count: 0 };
    e.totalMs += sn.end - sn.start;
    e.count += 1;
    byUser.set(sn.userId, e);
  });
  const topUsers = [...byUser.entries()]
    .map(([userId, v]) => ({ userId, ...v }))
    .sort((a, b) => b.totalMs - a.totalMs)
    .slice(0, 10);

  res.json({
    onlineNow: onlineRows.map(u => ({ id: u.id, username: u.username, role: u.role, lastSeenAt: u.last_seen_at })),
    onlineCount: onlineRows.length,
    peakConcurrent,
    avgSessionMs,
    longestSessionMs,
    hourly,
    topUsers,
  });
}));

// ── Notifications ──────────────────────────────────────────────────────────────
interface NotifItem {
  id: string; type: string; message: string; createdAt: string;
  jobId?: number; jobNumber?: string; productCode?: string;
}
app.get('/api/notifications', requireAuth, ah(async (req, res) => {
  const items: NotifItem[] = [];

  // 1. Due-date warnings
  const dueJobs = await db.prepare<{ id: number; job_number: string; product_code: string; due_date: string; status: string }>(
    `SELECT id,job_number,product_code,due_date,status FROM job_orders
     WHERE status NOT IN ('completed','at_risk') ORDER BY due_date`
  ).all();
  const today = new Date(); today.setHours(0,0,0,0);
  const todayMs = today.getTime();
  for (const j of dueJobs) {
    const dueDate = new Date(j.due_date);
    dueDate.setHours(0, 0, 0, 0);
    const dueMs  = dueDate.getTime();
    const diff   = Math.round((dueMs - todayMs) / 86400000);
    const dueStr = j.due_date ? String(j.due_date).slice(0, 10) : '';
    if (diff < 0) {
      items.push({ id: `overdue:${j.id}`, type: 'overdue', message: `ถึงกำหนดส่งแล้ว (${dueStr})`, jobId: j.id, jobNumber: j.job_number, productCode: j.product_code, createdAt: dueStr });
    } else if (diff === 0) {
      items.push({ id: `due_today:${j.id}`, type: 'due_today', message: `ครบกำหนดส่งวันนี้`, jobId: j.id, jobNumber: j.job_number, productCode: j.product_code, createdAt: dueStr });
    } else if (diff <= 3) {
      items.push({ id: `due_soon:${j.id}`, type: 'due_soon', message: `เหลืออีก ${diff} วันถึงกำหนดส่ง`, jobId: j.id, jobNumber: j.job_number, productCode: j.product_code, createdAt: dueStr });
    }
  }

  // 2. At-risk jobs
  const atRiskJobs = await db.prepare<{ id: number; job_number: string; product_code: string }>(
    `SELECT id,job_number,product_code FROM job_orders WHERE status='at_risk'`
  ).all();
  for (const j of atRiskJobs) {
    items.push({ id: `at_risk:${j.id}`, type: 'at_risk', message: `มีความเสี่ยงไม่ทันกำหนดส่ง`, jobId: j.id, jobNumber: j.job_number, productCode: j.product_code, createdAt: '' });
  }

  // 3. Recent schedule generation
  const lastSched = await db.prepare<{ actor_username: string; created_at: string; details: string | null }>(
    `SELECT actor_username,created_at,details FROM audit_logs
     WHERE action='generate_schedule' AND status='success'
     ORDER BY created_at DESC LIMIT 1`
  ).get();
  if (lastSched) {
    items.push({
      id: `sched_gen:${lastSched.created_at}`, type: 'schedule_generated',
      message: `สร้างตารางผลิตใหม่แล้ว (${lastSched.details || ''})`,
      createdAt: lastSched.created_at,
    });
  }

  res.json(items);
}));

app.post('/api/notifications/read-all', requireAuth, ah(async (_req, res) => {
  res.json({ ok: true });
}));

// ── SPA fallback ──────────────────────────────────────────────────────────────
app.get('*', (_req, res) => res.sendFile(path.join(__dirname, 'dist', 'index.html')));

// ── Error handler (catches anything ah() forwarded via next()) ────────────────
app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error(err);
  res.status(500).json({ error: errMsg(err) });
});

// Create one default account per role on first boot (empty users table), so
// every tier of the hierarchy has a ready-to-use reference login. Passwords
// come from env so they can be overridden per-deployment; the console
// warning is intentional — these are meant to be changed before anyone but
// the deployer sees them. Removed entirely once P2's real Identity Service
// is wired in.
async function seedDefaultUsers(): Promise<void> {
  const row = await db.prepare<{ c: number }>('SELECT COUNT(*) as c FROM users').get();
  if (row && Number(row.c) > 0) return;
  const superadmin = process.env.SUPERADMIN_PASSWORD || 'changeme-admin';
  const admin      = process.env.ADMIN_PASSWORD      || 'changeme-manager';
  const planner    = process.env.PLANNER_PASSWORD    || 'changeme-planner';
  const viewer     = process.env.VIEWER_PASSWORD     || 'changeme-viewer';
  const ins = db.prepare('INSERT INTO users (username,password_hash,role) VALUES (?,?,?)');
  await ins.run('Superadmin', await hashPassword(superadmin), 'superadmin');
  await ins.run('Admin',      await hashPassword(admin),      'admin');
  await ins.run('Planner',    await hashPassword(planner),    'planner');
  await ins.run('viewer',     await hashPassword(viewer),     'viewer');
  console.warn('  Created default accounts: "Superadmin", "Admin", "Planner", and "viewer" (one per role).');
  console.warn('  WARNING: using default passwords — set SUPERADMIN_PASSWORD/ADMIN_PASSWORD/PLANNER_PASSWORD/VIEWER_PASSWORD and change them.');
}

// ── Start ─────────────────────────────────────────────────────────────────────
(async () => {
  console.log('  Connecting to Postgres…');
  db = await connect(process.env.DATABASE_URL);
  await seedDefaultUsers();
  app.listen(PORT, () => console.log(`\n  Manufacturing Scheduler → http://localhost:${PORT}\n`));

  // Graceful shutdown — close the DB connection cleanly before exiting
  const shutdown = async (sig: string) => {
    console.log(`  ${sig} received — closing database connection and shutting down…`);
    try { await db.close(); } catch (e) { console.error('  DB close error:', errMsg(e)); }
    process.exit(0);
  };
  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT',  () => shutdown('SIGINT'));
})();
