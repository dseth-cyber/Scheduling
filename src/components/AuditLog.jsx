import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';

const ACTION_ICON = {
  login: '🔓', login_failed: '⛔', logout: '🔒', change_password: '🔑',
  create_user: '➕', update_user: '✏️', delete_user: '🗑️',
  create_job: '➕', update_job: '✏️', delete_job: '🗑️', reorder_jobs: '↕️', import_jobs: '📥',
  create_machine: '➕', update_machine: '✏️', delete_machine: '🗑️',
  create_downtime: '➕', delete_downtime: '🗑️',
  generate_schedule: '📅', move_schedule_entry: '↔️', lock_schedule_entry: '🔒', unlock_schedule_entry: '🔓',
};

const ROLE_BADGE = { superadmin: 'badge-at_risk', admin: 'badge-completed', planner: 'badge-in_progress', viewer: 'badge-pending' };
const ROLE_LABEL_KEY = { superadmin: 'auth.roleSuperadmin', admin: 'auth.roleAdmin', planner: 'auth.rolePlanner', viewer: 'auth.roleViewer' };
const roleLabelKey = role => ROLE_LABEL_KEY[role] || 'auth.roleViewer';

const actionLabel = (t, action) => t(`auditLog.action.${action}`, { defaultValue: action });
const targetLabel = (t, tt) => tt ? t(`auditLog.target.${tt}`, { defaultValue: tt }) : '—';
const fieldLabel = (t, key) => t(`auditLog.field.${key}`, { defaultValue: key });

// `details` strings are built server-side (server.ts logAudit() call sites)
// as comma-separated "key=value" or "key: old -> new" segments — translate
// just the field names (structure), never the values (actual data), so
// e.g. "role: viewer -> planner" becomes "บทบาท: viewer -> planner" instead
// of trying to translate the role value itself.
function translateDetails(t, details) {
  if (!details) return details;
  return details.split(/,\s*(?=[a-zA-Z_]+\s*[:=])/).map(seg => {
    let m = seg.match(/^([a-zA-Z_]+):\s*(.+?)\s*->\s*(.+)$/);
    if (m) return `${fieldLabel(t, m[1])}: ${m[2]} → ${m[3]}`;
    m = seg.match(/^([a-zA-Z_]+)=(.*)$/);
    if (m) return `${fieldLabel(t, m[1])}: ${m[2]}`;
    return seg;
  }).join(', ');
}

const fmtDateTime = s => new Date(s).toLocaleString('en-GB', {
  timeZone: 'Asia/Bangkok', day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit',
});
function fmtDuration(ms) {
  if (!ms || ms < 1000) return '0m';
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `${mins}m`;
  const h = Math.floor(mins / 60), m = mins % 60;
  if (h < 24) return m ? `${h}h ${m}m` : `${h}h`;
  const d = Math.floor(h / 24), rh = h % 24;
  return rh ? `${d}d ${rh}h` : `${d}d`;
}
const todayStr = () => new Date().toISOString().slice(0, 10);
const daysAgoStr = n => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);

// ── Stats view ───────────────────────────────────────────────────────────────
function StatCard({ icon, label, value }) {
  return (
    <div className="card" style={{ padding: '16px 18px', flex: '1 1 180px' }}>
      <div style={{ fontSize: 22, marginBottom: 6 }}>{icon}</div>
      <div style={{ fontSize: 24, fontWeight: 700, color: '#1a3a5c' }}>{value}</div>
      <div style={{ fontSize: 12, color: '#6b7c93', marginTop: 2 }}>{label}</div>
    </div>
  );
}

function HourlyChart({ hourly }) {
  const { t } = useTranslation();
  const max = Math.max(1, ...hourly);
  return (
    <div>
      <div className="sec-title">{t('auditLog.hourlyActivity')}</div>
      <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 120, padding: '0 4px' }}>
        {hourly.map((c, h) => (
          <div key={h} title={`${h}:00 — ${c}`} style={{ flex: 1, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 3 }}>
            <div style={{
              width: '100%', minHeight: 2, height: `${(c / max) * 100}px`,
              background: c ? 'linear-gradient(180deg,#1a6bbf,#5aa0e0)' : '#e8ecf2', borderRadius: '3px 3px 0 0',
            }} />
            {h % 3 === 0 && <div style={{ fontSize: 9, color: '#8a9bb0' }}>{h}</div>}
          </div>
        ))}
      </div>
    </div>
  );
}

function StatsView() {
  const { t } = useTranslation();
  const [dateFrom, setDateFrom] = useState(daysAgoStr(7));
  const [dateTo, setDateTo] = useState(todayStr());
  const [actor, setActor] = useState('');
  const [actors, setActors] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => { api.getAuditLogsMeta().then(m => setActors(m.actors)); }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try { setStats(await api.getAuditStats({ dateFrom, dateTo, actor })); }
    finally { setLoading(false); }
  }, [dateFrom, dateTo, actor]);
  useEffect(() => { load(); }, [load]);

  if (loading && !stats) return <p className="text-muted">{t('auditLog.loading')}</p>;
  if (!stats) return null;

  return (
    <div>
      <div className="toolbar" style={{ marginBottom: 16 }}>
        <div className="form-group" style={{ margin: 0 }}>
          <label>{t('auditLog.filterActor')}</label>
          <select className="form-control" value={actor} onChange={e => setActor(e.target.value)}>
            <option value="">{t('auditLog.allActors')}</option>
            {actors.map(a => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <div className="form-group" style={{ margin: 0 }}>
          <label>{t('auditLog.dateFrom')}</label>
          <input type="date" className="form-control" value={dateFrom} max={dateTo} onChange={e => setDateFrom(e.target.value)} />
        </div>
        <div className="form-group" style={{ margin: 0 }}>
          <label>{t('auditLog.dateTo')}</label>
          <input type="date" className="form-control" value={dateTo} min={dateFrom} max={todayStr()} onChange={e => setDateTo(e.target.value)} />
        </div>
      </div>

      <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', marginBottom: 18 }}>
        <StatCard icon="🟢" label={t('auditLog.onlineNow')} value={stats.onlineCount} />
        <StatCard icon="📈" label={t('auditLog.peakConcurrent')} value={stats.peakConcurrent} />
        <StatCard icon="⏱️" label={t('auditLog.avgSession')} value={fmtDuration(stats.avgSessionMs)} />
        <StatCard icon="🏆" label={t('auditLog.longestSession')} value={fmtDuration(stats.longestSessionMs)} />
      </div>

      <div className="card" style={{ padding: 18, marginBottom: 18 }}>
        <HourlyChart hourly={stats.hourly} />
      </div>

      <div className="card">
        <div className="card-header"><span className="card-title">{t('auditLog.topUsers')}</span></div>
        <div className="tbl-wrap">
          <table>
            <thead><tr>
              <th>{t('auth.username')}</th><th>{t('users.colRole')}</th>
              <th>{t('auditLog.totalTime')}</th><th>{t('auditLog.sessionCount')}</th>
            </tr></thead>
            <tbody>
              {stats.topUsers.length === 0 && <tr><td colSpan={4} className="empty"><p>{t('auditLog.noData')}</p></td></tr>}
              {stats.topUsers.map(u => (
                <tr key={u.userId}>
                  <td style={{ fontWeight: 600 }}>{u.username}</td>
                  <td><span className={`badge ${ROLE_BADGE[u.role] || ''}`}>{t(roleLabelKey(u.role))}</span></td>
                  <td>{fmtDuration(u.totalMs)}</td>
                  <td>{u.count}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

// ── Online users view ────────────────────────────────────────────────────────
function OnlineView() {
  const { t } = useTranslation();
  const [stats, setStats] = useState(null);

  useEffect(() => {
    const load = () => api.getAuditStats({}).then(setStats);
    load();
    // Cheap self-refresh so the "who's online" list stays reasonably live
    // without needing a websocket/push mechanism.
    const iv = setInterval(load, 30000);
    return () => clearInterval(iv);
  }, []);

  if (!stats) return <p className="text-muted">{t('auditLog.loading')}</p>;

  return (
    <div className="card">
      <div className="card-header"><span className="card-title">👥 {t('auditLog.onlineNow')} ({stats.onlineCount})</span></div>
      <div className="tbl-wrap">
        <table>
          <thead><tr><th>{t('auth.username')}</th><th>{t('users.colRole')}</th><th>{t('auditLog.lastSeen')}</th></tr></thead>
          <tbody>
            {stats.onlineNow.length === 0 && <tr><td colSpan={3} className="empty"><p>{t('auditLog.noOneOnline')}</p></td></tr>}
            {stats.onlineNow.map(u => (
              <tr key={u.id}>
                <td style={{ fontWeight: 600 }}>
                  <span style={{ display: 'inline-block', width: 8, height: 8, borderRadius: '50%', background: '#2e7d32', marginRight: 8 }} />
                  {u.username}
                </td>
                <td><span className={`badge ${ROLE_BADGE[u.role] || ''}`}>{t(roleLabelKey(u.role))}</span></td>
                <td style={{ fontSize: 12, color: '#6b7c93' }}>{fmtDateTime(u.lastSeenAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// ── Activity history view ────────────────────────────────────────────────────
const PAGE_SIZE = 25;
const EMPTY_FILTERS = { actor: '', action: '', targetType: '', dateFrom: '', dateTo: '', q: '' };

function HistoryView() {
  const { t } = useTranslation();
  const [meta, setMeta] = useState({ actors: [], actions: [], targetTypes: [] });
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  useEffect(() => { api.getAuditLogsMeta().then(setMeta); }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api.getAuditLogs({ ...filters, page, pageSize: PAGE_SIZE });
      setRows(r.rows); setTotal(r.total);
    } finally { setLoading(false); }
  }, [filters, page]);
  useEffect(() => { load(); }, [load]);

  const setF = (k, v) => { setPage(1); setFilters(f => ({ ...f, [k]: v })); };
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const handleExport = async () => {
    setExporting(true);
    try {
      const blob = await api.exportAuditLogs(filters);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `audit_log_${todayStr()}.xlsx`;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } finally { setExporting(false); }
  };

  return (
    <div>
      <div className="card" style={{ padding: 14, marginBottom: 14 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10 }}>
          <div className="form-group" style={{ margin: 0, minWidth: 130 }}>
            <label>{t('auditLog.filterActor')}</label>
            <select className="form-control" value={filters.actor} onChange={e => setF('actor', e.target.value)}>
              <option value="">{t('auditLog.allActors')}</option>
              {meta.actors.map(a => <option key={a} value={a}>{a}</option>)}
            </select>
          </div>
          <div className="form-group" style={{ margin: 0, minWidth: 150 }}>
            <label>{t('auditLog.filterAction')}</label>
            <select className="form-control" value={filters.action} onChange={e => setF('action', e.target.value)}>
              <option value="">{t('auditLog.allActions')}</option>
              {meta.actions.map(a => <option key={a} value={a}>{actionLabel(t, a)}</option>)}
            </select>
          </div>
          <div className="form-group" style={{ margin: 0, minWidth: 150 }}>
            <label>{t('auditLog.filterTarget')}</label>
            <select className="form-control" value={filters.targetType} onChange={e => setF('targetType', e.target.value)}>
              <option value="">{t('auditLog.allTargets')}</option>
              {meta.targetTypes.map(tt => <option key={tt} value={tt}>{targetLabel(t, tt)}</option>)}
            </select>
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label>{t('auditLog.dateFrom')}</label>
            <input type="date" className="form-control" value={filters.dateFrom} onChange={e => setF('dateFrom', e.target.value)} />
          </div>
          <div className="form-group" style={{ margin: 0 }}>
            <label>{t('auditLog.dateTo')}</label>
            <input type="date" className="form-control" value={filters.dateTo} onChange={e => setF('dateTo', e.target.value)} />
          </div>
          <div className="form-group" style={{ margin: 0, flex: '1 1 200px', minWidth: 180 }}>
            <label style={{ visibility: 'hidden' }}>{t('auditLog.searchPlaceholder')}</label>
            <input className="form-control" placeholder={t('auditLog.searchPlaceholder')}
              value={filters.q} onChange={e => setF('q', e.target.value)} />
          </div>
          {(filters.actor || filters.action || filters.targetType || filters.dateFrom || filters.dateTo || filters.q) && (
            <button className="btn btn-ghost btn-sm" onClick={() => { setFilters(EMPTY_FILTERS); setPage(1); }}>✕ {t('auditLog.clearFilters')}</button>
          )}
          <span className="text-muted" style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{t('auditLog.resultCount', { count: total })}</span>
          <button className="btn btn-success btn-sm" onClick={handleExport} disabled={exporting || total === 0} style={{ whiteSpace: 'nowrap' }}>
            📥 {exporting ? t('auditLog.exporting') : t('auditLog.exportExcel')}
          </button>
        </div>
      </div>

      <div className="card">
        <div className="tbl-wrap">
          <table>
            <thead><tr>
              <th>#</th><th>{t('auditLog.colTime')}</th><th>{t('auditLog.colUser')}</th>
              <th>{t('auditLog.colAction')}</th><th>{t('auditLog.colTarget')}</th>
              <th>{t('auditLog.colDetails')}</th><th>{t('auditLog.colIp')}</th><th>{t('auditLog.colStatus')}</th>
            </tr></thead>
            <tbody>
              {!loading && rows.length === 0 && (
                <tr><td colSpan={8} className="empty"><p>{t('auditLog.noData')}</p></td></tr>
              )}
              {rows.map((r, i) => (
                <tr key={r.id}>
                  <td style={{ color: '#8a9bb0' }}>{(page - 1) * PAGE_SIZE + i + 1}</td>
                  <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>{fmtDateTime(r.created_at)}</td>
                  <td style={{ fontWeight: 600 }}>{r.actor_username}</td>
                  <td style={{ whiteSpace: 'nowrap' }}>{ACTION_ICON[r.action] || '•'} {actionLabel(t, r.action)}</td>
                  <td style={{ fontSize: 12, color: '#6b7c93', whiteSpace: 'nowrap' }}>
                    {targetLabel(t, r.target_type)}{r.target_id ? ` #${r.target_id}` : ''}
                  </td>
                  <td style={{ fontSize: 12, color: '#3a4a5a', maxWidth: 360 }}>{translateDetails(t, r.details) || '—'}</td>
                  <td style={{ fontSize: 12, fontFamily: 'monospace' }}>{r.ip_address}</td>
                  <td>
                    <span className={`badge ${r.status === 'success' ? 'badge-in_progress' : 'badge-at_risk'}`}>
                      {r.status === 'success' ? t('auditLog.statusSuccess') : t('auditLog.statusFailure')}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="toolbar" style={{ padding: '10px 18px', marginBottom: 0 }}>
          <button className="btn btn-secondary btn-sm" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>‹ {t('auditLog.prevPage')}</button>
          <span style={{ fontSize: 12, color: '#6b7c93' }}>{t('auditLog.pageOf', { page, totalPages })}</span>
          <button className="btn btn-secondary btn-sm" disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}>{t('auditLog.nextPage')} ›</button>
        </div>
      </div>
    </div>
  );
}

// ── Root ─────────────────────────────────────────────────────────────────────
export default function AuditLog() {
  const { t } = useTranslation();
  const [view, setView] = useState('stats'); // stats | online | history

  return (
    <div>
      <div className="toolbar">
        <h2 style={{ fontSize: 19, fontWeight: 700, color: '#1a3a5c' }}>{t('auditLog.title')}</h2>
        <div className="toolbar-gap" />
        <button className={`btn btn-sm ${view === 'stats' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setView('stats')}>📊 {t('auditLog.viewStats')}</button>
        <button className={`btn btn-sm ${view === 'online' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setView('online')}>👥 {t('auditLog.viewOnline')}</button>
        <button className={`btn btn-sm ${view === 'history' ? 'btn-primary' : 'btn-secondary'}`} onClick={() => setView('history')}>📜 {t('auditLog.viewHistory')}</button>
      </div>
      {view === 'stats' && <StatsView />}
      {view === 'online' && <OnlineView />}
      {view === 'history' && <HistoryView />}
    </div>
  );
}
