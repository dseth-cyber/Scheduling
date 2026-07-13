import React, { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../AuthContext';
import LanguageSwitcher from './LanguageSwitcher';

export default function Login() {
  const { t } = useTranslation();
  const { login } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error,    setError]    = useState(null);
  const [busy,     setBusy]     = useState(false);



  const handleSubmit = async e => {
    e.preventDefault();
    setError(null); setBusy(true);
    try { await login(username, password); }
    catch (err) { setError(err.message || t('auth.invalidCredentials')); }
    finally { setBusy(false); }
  };

  return (
    <div style={{minHeight:'100vh', display:'flex', flexDirection:'column', background:'#f0f4f8'}}>
      <div style={{display:'flex', justifyContent:'flex-end', padding:16}}>
        <LanguageSwitcher />
      </div>
      <div style={{flex:1, display:'flex', alignItems:'center', justifyContent:'center', padding:20}}>
        <form onSubmit={handleSubmit} className="card" style={{width:'100%', maxWidth:360, padding:28}}>
          <h1 style={{fontSize:19, fontWeight:700, color:'#1a3a5c', marginBottom:2}}>{t('auth.title')}</h1>
          <p style={{fontSize:12.5, color:'#8a9bb0', marginBottom:20}}>{t('auth.subtitle')}</p>

          <div className="form-group">
            <label>{t('auth.username')}</label>
            <input className="form-control" autoFocus value={username}
              onChange={e=>setUsername(e.target.value)} autoComplete="username" />
          </div>
          <div className="form-group">
            <label>{t('auth.password')}</label>
            <input className="form-control" type="password" value={password}
              onChange={e=>setPassword(e.target.value)} autoComplete="current-password" />
          </div>

          {error && <p style={{color:'#c62828', fontSize:12.5, marginBottom:10}}>{error}</p>}

          <button className="btn btn-primary" type="submit" disabled={busy} style={{width:'100%', justifyContent:'center', marginTop:6}}>
            {busy ? t('auth.signingIn') : t('auth.signIn')}
          </button>
        </form>
      </div>
    </div>
  );
}
