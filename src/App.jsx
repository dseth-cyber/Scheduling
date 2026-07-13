import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import JobOrders     from './components/JobOrders';
import Capacity      from './components/Capacity';
import Scheduling    from './components/Scheduling';
import Settings      from './components/Settings';
import Login         from './components/Login';
import LanguageSwitcher from './components/LanguageSwitcher';
import NotificationBell from './components/NotificationBell';
import { useAuth } from './AuthContext';
import * as api from './api';

const TAB_ICONS = { jobs: '📋', capacity: '⚙️', schedule: '📅', notifications: '🔔', settings: '⚙️' };

const ROLE_LABEL_KEY = {
  superadmin: 'auth.roleSuperadmin',
  admin: 'auth.roleAdmin',
  planner: 'auth.rolePlanner',
  viewer: 'auth.roleViewer',
};
const roleLabelKey = role => ROLE_LABEL_KEY[role] || 'auth.roleViewer';

const PW_EMPTY = { current:'', next:'', confirm:'' };

function ChangePasswordModal({ onClose }) {
  const { t } = useTranslation();
  const [form,    setForm]    = useState(PW_EMPTY);
  const [error,   setError]   = useState(null);
  const [busy,    setBusy]    = useState(false);
  const [success, setSuccess] = useState(false);

  const setF = (k,v) => setForm(f=>({...f,[k]:v}));

  const handleSubmit = async e => {
    e.preventDefault();
    setError(null);
    if (form.next.length < 6) { setError(t('auth.pwTooShort')); return; }
    if (form.next !== form.confirm) { setError(t('auth.pwMismatch')); return; }
    setBusy(true);
    try {
      await api.changePassword(form.current, form.next);
      setSuccess(true);
      setTimeout(onClose, 1500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="overlay" onClick={e=>e.target===e.currentTarget && !busy && onClose()}>
      <div className="modal" style={{maxWidth:400}}>
        <div className="modal-hd">
          <h2>{t('auth.changePassword')}</h2>
          <button className="btn-icon" onClick={onClose}>✕</button>
        </div>
        <form onSubmit={handleSubmit}>
          <div className="modal-bd">
            {success ? (
              <p className="text-success">✅ {t('auth.pwChanged')}</p>
            ) : (
              <>
                <div className="form-group">
                  <label>{t('auth.currentPassword')}</label>
                  <input className="form-control" type="password" value={form.current}
                    onChange={e=>setF('current',e.target.value)} autoFocus autoComplete="current-password"/>
                </div>
                <div className="form-group">
                  <label>{t('auth.newPassword')}</label>
                  <input className="form-control" type="password" value={form.next}
                    onChange={e=>setF('next',e.target.value)} autoComplete="new-password"/>
                </div>
                <div className="form-group">
                  <label>{t('auth.confirmPassword')}</label>
                  <input className="form-control" type="password" value={form.confirm}
                    onChange={e=>setF('confirm',e.target.value)} autoComplete="new-password"/>
                </div>
                {error && <p style={{color:'#c62828', fontSize:12.5}}>{error}</p>}
              </>
            )}
          </div>
          {!success && (
            <div className="modal-ft">
              <button type="button" className="btn btn-secondary" onClick={onClose}>{t('actions.cancel')}</button>
              <button type="submit" className="btn btn-primary" disabled={busy}>
                {busy ? t('auth.changing') : t('auth.changePassword')}
              </button>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}

function ProfileMenu() {
  const { t } = useTranslation();
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const [pwModal, setPwModal] = useState(false);
  const ref = useRef();

  useEffect(() => {
    if (!open) return;
    const close = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const handleLogout = () => {
    setOpen(false);
    if (confirm(t('auth.confirmLogout'))) logout();
  };

  return (
    <div style={{position:'relative'}} ref={ref}>
      <button className="btn btn-ghost btn-sm" onClick={()=>setOpen(o=>!o)}
        style={{color:'#fff', borderColor:'rgba(255,255,255,.35)'}}>
        👤 {user.username}
      </button>
      {open && (
        <div style={{position:'absolute', top:'calc(100% + 6px)', right:0,
          background:'#fff', borderRadius:8, boxShadow:'0 4px 20px rgba(0,0,0,.18)',
          minWidth:190, zIndex:1000, overflow:'hidden', border:'1px solid #e0e8f2'}}>
          <div style={{padding:'12px 14px', borderBottom:'1px solid #eef2f7'}}>
            <div style={{fontWeight:700, fontSize:13.5, color:'#1e2a3a'}}>{user.username}</div>
            <div style={{fontSize:12, color:'#8a9bb0', marginTop:2}}>
              {t(roleLabelKey(user.role))}
            </div>
          </div>
          <button onClick={()=>{ setOpen(false); setPwModal(true); }}
            style={{display:'flex', alignItems:'center', gap:8, width:'100%', padding:'10px 14px',
              background:'none', border:'none', cursor:'pointer', fontSize:13, fontWeight:600,
              color:'#1e2a3a', textAlign:'left'}}
            onMouseEnter={e=>e.currentTarget.style.background='#f0f4f8'}
            onMouseLeave={e=>e.currentTarget.style.background='none'}>
            🔑 {t('auth.changePassword')}
          </button>
          <button onClick={handleLogout}
            style={{display:'flex', alignItems:'center', gap:8, width:'100%', padding:'10px 14px',
              background:'none', border:'none', cursor:'pointer', fontSize:13, fontWeight:600,
              color:'#c62828', textAlign:'left'}}
            onMouseEnter={e=>e.currentTarget.style.background='#fdecea'}
            onMouseLeave={e=>e.currentTarget.style.background='none'}>
            🚪 {t('auth.logout')}
          </button>
        </div>
      )}
      {pwModal && <ChangePasswordModal onClose={()=>setPwModal(false)} />}
    </div>
  );
}

export default function App() {
  const { t } = useTranslation();
  const { isAuthenticated, isAdmin, isSuperadmin } = useAuth();
  const [tab, setTab] = useState('jobs');
  const [settingsTab, setSettingsTab] = useState('general');

  if (!isAuthenticated) return <Login />;

  const handleViewAllNotifs = () => {
    setSettingsTab('notifications');
    setTab('settings');
  };

  const TABS = ['jobs', 'capacity', 'schedule', 'settings'];

  return (
    <div>
      <header className="app-header">
        <div>
          <h1>{t('app.title')}</h1>
          <div className="sub">{t('app.subtitle')}</div>
        </div>
        <nav className="nav-tabs">
          {TABS.map(id => (
            <button key={id} className={`nav-tab${tab===id?' active':''}`}
              onClick={() => setTab(id)}>{TAB_ICONS[id]} {t(`nav.${id}`)}</button>
          ))}
        </nav>
        <div style={{display:'flex', alignItems:'center', gap:10}}>
          <LanguageSwitcher variant="dark" />
          <NotificationBell onViewAll={handleViewAllNotifs} />
          <ProfileMenu />
        </div>
      </header>
      <main className="page">
        {tab==='jobs'     && <JobOrders />}
        {tab==='capacity' && <Capacity />}
        {tab==='schedule' && <Scheduling />}
        {tab==='settings' && <Settings initialSub={settingsTab} />}
      </main>
    </div>
  );
}
