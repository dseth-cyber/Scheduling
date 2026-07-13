import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';
import { useAuth } from '../AuthContext';

const EMPTY = { username:'', password:'', role:'viewer' };
const ROLE_BADGE = { superadmin:'badge-at_risk', admin:'badge-completed', planner:'badge-in_progress', viewer:'badge-pending' };
const ROLE_LABEL_KEY = { superadmin:'auth.roleSuperadmin', admin:'auth.roleAdmin', planner:'auth.rolePlanner', viewer:'auth.roleViewer' };
const roleLabelKey = role => ROLE_LABEL_KEY[role] || 'auth.roleViewer';
const ELEVATED = ['superadmin', 'admin'];

export default function Users() {
  const { t } = useTranslation();
  const { user: me, isSuperadmin } = useAuth();
  const [users,   setUsers]   = useState([]);
  const [modal,   setModal]   = useState(false);
  const [editId,  setEditId]  = useState(null);
  const [form,    setForm]    = useState(EMPTY);
  const [error,   setError]   = useState(null);

  // Mirrors server.ts's canManageTarget() — only used to decide what to show;
  // the API is the real gate. An admin (not superadmin) can't touch
  // admin/superadmin accounts, so hide the actions rather than let them hit a 403.
  const canManage = u => isSuperadmin || !ELEVATED.includes(u.role);
  const assignableRoles = isSuperadmin
    ? ['viewer', 'planner', 'admin', 'superadmin']
    : ['viewer', 'planner'];

  const load = async () => setUsers(await api.getUsers());
  useEffect(() => { load(); }, []);

  const setF = (k,v) => setForm(f=>({...f,[k]:v}));

  const openAdd = () => { setForm(EMPTY); setEditId(null); setError(null); setModal(true); };
  const openEdit = u => { setForm({ username:u.username, password:'', role:u.role }); setEditId(u.id); setError(null); setModal(true); };

  const handleSave = async () => {
    setError(null);
    try {
      if (editId) {
        const d = { role: form.role };
        if (form.password) d.password = form.password;
        await api.updateUser(editId, d);
      } else {
        if (!form.username.trim()) { setError(t('users.usernameRequired')); return; }
        if (form.password.length < 6) { setError(t('auth.pwTooShort')); return; }
        await api.createUser(form);
      }
      setModal(false);
      load();
    } catch (err) { setError(err.message); }
  };

  const handleDelete = async u => {
    if (!confirm(t('users.confirmDelete', { username: u.username }))) return;
    try { await api.deleteUser(u.id); load(); }
    catch (err) { alert(err.message); }
  };

  const fmtDate = s => new Date(s).toLocaleDateString('en-GB', { day:'2-digit', month:'short', year:'numeric' });

  return (
    <div>
      <div className="toolbar">
        <h2 style={{fontSize:19,fontWeight:700,color:'#1a3a5c'}}>{t('users.title')}</h2>
        <div className="toolbar-gap" />
        <button className="btn btn-primary" onClick={openAdd}>+ {t('users.newUser')}</button>
      </div>
      {!isSuperadmin && (
        <p style={{fontSize:12,color:'#8a9bb0',marginBottom:10}}>{t('users.adminScopeNote')}</p>
      )}

      <div className="card">
        <div className="tbl-wrap">
          <table>
            <thead><tr>
              <th>{t('users.colUsername')}</th><th>{t('users.colRole')}</th><th>{t('users.colCreated')}</th><th>{t('common.actionsCol')}</th>
            </tr></thead>
            <tbody>
              {users.length===0 && (
                <tr><td colSpan={4} className="empty"><p>{t('users.noUsers')}</p></td></tr>
              )}
              {users.map(u => (
                <tr key={u.id}>
                  <td style={{fontWeight:600}}>
                    {u.username}
                    {u.username===me.username && <span className="text-muted" style={{fontSize:11,marginLeft:6}}>({t('users.you')})</span>}
                  </td>
                  <td><span className={`badge ${ROLE_BADGE[u.role]}`}>
                    {t(roleLabelKey(u.role))}
                  </span></td>
                  <td style={{fontSize:12,color:'#6b7c93'}}>{fmtDate(u.created_at)}</td>
                  <td>
                    {canManage(u) ? (
                      <div style={{display:'flex',gap:4}}>
                        <button className="btn btn-ghost btn-sm" onClick={()=>openEdit(u)}>✏️ {t('jobOrders.editRow')}</button>
                        {u.username!==me.username && (
                          <button className="btn-icon" onClick={()=>handleDelete(u)}>🗑</button>
                        )}
                      </div>
                    ) : (
                      <span className="text-muted" style={{fontSize:11}}>{t('users.superadminOnly')}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {modal && (
        <div className="overlay" onClick={e=>e.target===e.currentTarget&&setModal(false)}>
          <div className="modal" style={{maxWidth:420}}>
            <div className="modal-hd">
              <h2>{editId?t('users.editUserTitle'):t('users.addUserTitle')}</h2>
              <button className="btn-icon" onClick={()=>setModal(false)}>✕</button>
            </div>
            <div className="modal-bd">
              <div className="form-group">
                <label>{t('auth.username')}</label>
                <input className="form-control" value={form.username} disabled={!!editId}
                  onChange={e=>setF('username',e.target.value)} />
                {editId && <small style={{color:'#8a9bb0',fontSize:11}}>{t('users.usernameLocked')}</small>}
              </div>
              <div className="form-group">
                <label>{editId ? t('users.newPasswordOptional') : t('auth.password')}</label>
                <input className="form-control" type="password" value={form.password}
                  onChange={e=>setF('password',e.target.value)} autoComplete="new-password" />
              </div>
              <div className="form-group">
                <label>{t('users.colRole')}</label>
                <select className="form-control" value={form.role} onChange={e=>setF('role',e.target.value)}>
                  {assignableRoles.map(r => <option key={r} value={r}>{t(roleLabelKey(r))}</option>)}
                </select>
              </div>
              {error && <p style={{color:'#c62828',fontSize:12.5}}>{error}</p>}
            </div>
            <div className="modal-ft">
              <button className="btn btn-secondary" onClick={()=>setModal(false)}>{t('actions.cancel')}</button>
              <button className="btn btn-primary" onClick={handleSave}>{t('actions.save')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
