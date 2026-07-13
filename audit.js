"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.logAudit = logAudit;
exports.diffFields = diffFields;
async function logAudit(db, entry) {
    try {
        await db.prepare(`INSERT INTO audit_logs
        (actor_user_id,actor_username,actor_role,action,target_type,target_id,details,ip_address,status)
       VALUES (?,?,?,?,?,?,?,?,?)`).run(entry.actorUserId, entry.actorUsername, entry.actorRole || null, entry.action, entry.targetType || null, entry.targetId != null ? String(entry.targetId) : null, entry.details || null, entry.ip, entry.status || 'success');
    }
    catch (e) {
        console.error('  audit log write failed:', e instanceof Error ? e.message : e);
    }
}
// Builds a "field: old -> new" summary for fields that actually changed —
// used for update_* actions so the log reads like a real diff (matches the
// reference UI's "role: ADMIN -> STAFF" style) instead of a vague "edited".
function diffFields(before, after, fields) {
    const parts = [];
    for (const f of fields) {
        if (!(f in after))
            continue;
        const a = before[f] instanceof Date ? before[f].toISOString() : before[f];
        const b = after[f] instanceof Date ? after[f].toISOString() : after[f];
        if (String(a ?? '') !== String(b ?? ''))
            parts.push(`${f}: ${a ?? '—'} -> ${b ?? '—'}`);
    }
    return parts.join(', ');
}
