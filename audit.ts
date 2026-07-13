/**
 * audit.ts — write-side helper for the audit/activity log (Superadmin-only
 * feature). Read-side querying (filters/search/pagination/stats) lives in
 * server.ts next to the routes that expose it, since it needs `db` wiring
 * that's already set up there.
 *
 * logAudit() never throws into the caller — a failure to write an audit row
 * must not break the real request it's observing (e.g. a job still gets
 * created even if the audit insert somehow fails).
 */
import { PgDb } from './db-pg';

export type AuditStatus = 'success' | 'failure';

export interface AuditEntry {
  actorUserId: number | null;
  actorUsername: string;
  actorRole?: string | null;
  action: string;
  targetType?: string;
  targetId?: string | number | null;
  details?: string;
  ip: string;
  status?: AuditStatus;
}

export async function logAudit(db: PgDb, entry: AuditEntry): Promise<void> {
  try {
    await db.prepare(
      `INSERT INTO audit_logs
        (actor_user_id,actor_username,actor_role,action,target_type,target_id,details,ip_address,status)
       VALUES (?,?,?,?,?,?,?,?,?)`
    ).run(
      entry.actorUserId,
      entry.actorUsername,
      entry.actorRole || null,
      entry.action,
      entry.targetType || null,
      entry.targetId != null ? String(entry.targetId) : null,
      entry.details || null,
      entry.ip,
      entry.status || 'success'
    );
  } catch (e) {
    console.error('  audit log write failed:', e instanceof Error ? e.message : e);
  }
}

// Builds a "field: old -> new" summary for fields that actually changed —
// used for update_* actions so the log reads like a real diff (matches the
// reference UI's "role: ADMIN -> STAFF" style) instead of a vague "edited".
export function diffFields(
  before: Record<string, unknown>,
  after: Record<string, unknown>,
  fields: string[]
): string {
  const parts: string[] = [];
  for (const f of fields) {
    if (!(f in after)) continue;
    const a = before[f] instanceof Date ? (before[f] as Date).toISOString() : before[f];
    const b = after[f]  instanceof Date ? (after[f]  as Date).toISOString() : after[f];
    if (String(a ?? '') !== String(b ?? '')) parts.push(`${f}: ${a ?? '—'} -> ${b ?? '—'}`);
  }
  return parts.join(', ');
}
