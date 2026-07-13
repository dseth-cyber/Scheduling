import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';

export default function GeneralSettings() {
  const { t } = useTranslation();
  const [idleVal, setIdleVal] = useState(30);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    api.getConfig().then(cfg => {
      if (cfg.idle_timeout_minutes !== undefined) setIdleVal(Number(cfg.idle_timeout_minutes));
    }).catch(() => {});
  }, []);

  const handleSave = async () => {
    setBusy(true); setError(null); setSaved(false);
    try {
      await api.updateConfig({ idle_timeout_minutes: idleVal });
      // Dispatch a custom event so AuthContext picks up the new value
      window.dispatchEvent(new CustomEvent('config:updated', { detail: { idle_timeout_minutes: idleVal } }));
      setSaved(true);
      setTimeout(() => setSaved(false), 2500);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <div className="card" style={{maxWidth:560}}>
        <div className="card-header"><span className="card-title">{t('settings.idleTimeout')}</span></div>
        <div className="card-body">
          <p style={{fontSize:13,color:'#5b6b7c',marginBottom:12,lineHeight:1.6}}>
            {t('settings.idleTimeoutDesc')}
          </p>
          <div style={{display:'flex',alignItems:'center',gap:10}}>
            <input className="form-control" type="number" min={0} max={999}
              value={idleVal} onChange={e => setIdleVal(Math.max(0, parseInt(e.target.value) || 0))}
              style={{width:100}} />
            <span style={{fontSize:13,color:'#6b7c93',fontWeight:500}}>{t('settings.minutes')}</span>
            {idleVal === 0 && (
              <span className="badge badge-pending">{t('settings.disabled')}</span>
            )}
          </div>
          {error && <p style={{color:'#c62828',fontSize:12.5,marginTop:8}}>{error}</p>}
          {saved && <p style={{color:'#2e7d32',fontSize:12.5,marginTop:8}}>{t('settings.saved')}</p>}
          <button className="btn btn-primary" style={{marginTop:14}} onClick={handleSave} disabled={busy}>
            {busy ? '…' : t('actions.save')}
          </button>
        </div>
      </div>
    </div>
  );
}