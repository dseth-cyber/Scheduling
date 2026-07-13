import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from './api';
import i18n from './i18n';

const AuthContext = createContext(null);

// ── Idle timer warning dialog ──────────────────────────────────────────────
const GRACE_SECONDS = 30;

function IdleWarning({ idleTimeoutMinutes, lastActiveAt, warningState, onExtend, onDismiss }) {
  const { t } = useTranslation();
  const [remaining, setRemaining] = useState(GRACE_SECONDS);

  useEffect(() => {
    if (warningState !== 'counting' || !idleTimeoutMinutes) return;
    const id = setInterval(() => {
      const elapsed = (Date.now() - lastActiveAt) / 1000;
      const left = Math.max(0, Math.round(idleTimeoutMinutes * 60 + GRACE_SECONDS - elapsed));
      setRemaining(left);
    }, 500);
    return () => clearInterval(id);
  }, [warningState, idleTimeoutMinutes, lastActiveAt]);

  if (warningState === 'expired') {
    return (
      <div className="overlay" style={{zIndex:2000}}>
        <div className="modal" style={{maxWidth:420}}>
          <div className="modal-bd" style={{textAlign:'center', padding:'32px 22px'}}>
            <div style={{fontSize:40,marginBottom:10}}>⏰</div>
            <h2 style={{fontSize:16,fontWeight:700,color:'#1a3a5c',marginBottom:8}}>
              ออกจากระบบอัตโนมัติ
            </h2>
            <p style={{fontSize:13.5,color:'#5b6b7c',lineHeight:1.6,marginBottom:18}}>
              เนื่องจากไม่มีการใช้งานนาน {idleTimeoutMinutes} นาที ตามที่ตั้งค่าระบบไว้
            </p>
            <button className="btn btn-primary" style={{padding:'8px 24px',fontSize:14}} onClick={onDismiss}>
              ปิด
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (warningState !== 'counting') return null;

  return (
    <div className="overlay" style={{zIndex:2000}}>
      <div className="modal" style={{maxWidth:420}}>
        <div className="modal-bd" style={{textAlign:'center', padding:'32px 22px'}}>
          <div style={{fontSize:40,marginBottom:10}}>⏰</div>
          <h2 style={{fontSize:16,fontWeight:700,color:'#1a3a5c',marginBottom:8}}>
            {t('idle.warningTitle')}
          </h2>
          <p style={{fontSize:13.5,color:'#5b6b7c',lineHeight:1.6,marginBottom:18}}>
            {t('idle.warningBody', { seconds: remaining })}
          </p>
          <button className="btn btn-primary" style={{padding:'8px 24px',fontSize:14}} onClick={onExtend}>
            {t('idle.stayLoggedIn')}
          </button>
        </div>
      </div>
    </div>
  );
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => {
    try { return JSON.parse(localStorage.getItem('user')) || null; }
    catch { return null; }
  });

  const [idleTimeoutMinutes, setIdleTimeoutMinutes] = useState(0);
  const [lastActiveAt, setLastActiveAt] = useState(Date.now());
  const [warningState, setWarningState] = useState('hidden'); // 'hidden' | 'counting' | 'expired'
  const idleTimerRef = useRef(null);
  const warningTimerRef = useRef(null);

  // Fetch config after login and on mount (if already logged in)
  useEffect(() => {
    if (!user) return;
    api.getConfig().then(cfg => {
      setIdleTimeoutMinutes(Number(cfg.idle_timeout_minutes) || 0);
    }).catch(() => {});
  }, [user]);

  // Listen for config updates from GeneralSettings
  useEffect(() => {
    const handler = e => setIdleTimeoutMinutes(Number(e.detail.idle_timeout_minutes) || 0);
    window.addEventListener('config:updated', handler);
    return () => window.removeEventListener('config:updated', handler);
  }, []);

  const resetIdle = useCallback(() => {
    setLastActiveAt(Date.now());
    setWarningState('hidden');
  }, []);

  // Idle timer
  useEffect(() => {
    if (!idleTimeoutMinutes || idleTimeoutMinutes <= 0) return;

    const ms = idleTimeoutMinutes * 60 * 1000;
    const graceMs = GRACE_SECONDS * 1000;

    const check = () => {
      const elapsed = Date.now() - lastActiveAt;
      if (elapsed >= ms && elapsed < ms + graceMs) {
        setWarningState('counting');
      } else if (elapsed >= ms + graceMs) {
        setWarningState('expired');
        api.logout().catch(() => {});
        localStorage.removeItem('token');
        localStorage.removeItem('user');
        setUser(null);
      }
    };

    const id = setInterval(check, 1000);
    return () => clearInterval(id);
  }, [idleTimeoutMinutes, lastActiveAt]);

  // Activity listeners
  useEffect(() => {
    if (!idleTimeoutMinutes || idleTimeoutMinutes <= 0) return;
    const events = ['mousedown', 'keydown', 'touchstart', 'scroll', 'mousemove'];
    const handler = () => resetIdle();
    events.forEach(ev => window.addEventListener(ev, handler, { passive: true }));
    return () => events.forEach(ev => window.removeEventListener(ev, handler));
  }, [idleTimeoutMinutes, resetIdle]);

  // api.js dispatches this when a request comes back 401 (expired/invalid token)
  useEffect(() => {
    const onLogout = () => { setUser(null); };
    window.addEventListener('auth:logout', onLogout);
    return () => window.removeEventListener('auth:logout', onLogout);
  }, []);

  // Apply the account's saved language
  useEffect(() => {
    if (user?.language) i18n.changeLanguage(user.language);
  }, [user?.language]);

  const login = useCallback(async (username, password) => {
    const { token, user: u } = await api.login(username, password);
    localStorage.setItem('token', token);
    localStorage.setItem('user', JSON.stringify(u));
    setUser(u);
    resetIdle();
  }, [resetIdle]);

  const logout = useCallback(() => {
    api.logout().catch(() => {});
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setUser(null);
    setWarningState('hidden');
  }, []);

  const role = user?.role;
  const value = {
    user,
    login,
    logout,
    isAuthenticated: !!user,
    isPlanner: role === 'planner' || role === 'admin' || role === 'superadmin',
    isAdmin: role === 'admin' || role === 'superadmin',
    isSuperadmin: role === 'superadmin',
    idleTimeoutMinutes,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
      {warningState !== 'hidden' && (
        <IdleWarning
          idleTimeoutMinutes={idleTimeoutMinutes}
          lastActiveAt={lastActiveAt}
          warningState={warningState}
          onExtend={resetIdle}
          onDismiss={() => setWarningState('hidden')}
        />
      )}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}