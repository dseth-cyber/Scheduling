import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../AuthContext';
import Users from './Users';
import AuditLog from './AuditLog';
import SystemRoadmap from './SystemRoadmap';
import GeneralSettings from './GeneralSettings';
import NotificationsPage from './NotificationsPage';

export default function Settings({ initialSub }) {
  const { t } = useTranslation();
  const { isSuperadmin } = useAuth();
  const [sub, setSub] = useState(initialSub || 'general');

  useEffect(() => { if (initialSub) setSub(initialSub); }, [initialSub]);

  const tabs = [
    { key: 'general',   label: t('settings.general') },
    { key: 'users',     label: t('settings.users') },
    ...(isSuperadmin ? [{ key: 'auditLog', label: t('settings.auditLog') }] : []),
    { key: 'notifications', label: '🔔 แจ้งเตือน' },
    { key: 'roadmap',   label: 'แผนพัฒนาระบบ' },
  ];

  return (
    <div>
      <div className="toolbar">
        <h2 style={{fontSize:19,fontWeight:700,color:'#1a3a5c'}}>{t('settings.title')}</h2>
      </div>
      <div style={{display:'flex', gap:20}}>
        <div style={{width:170, display:'flex', flexDirection:'column', gap:2, flexShrink:0}}>
          {tabs.map(t => (
            <button key={t.key}
              onClick={() => setSub(t.key)}
              style={{
                width:'100%', padding:'8px 14px', border:'none', borderRadius:6,
                cursor:'pointer', fontSize:13, fontWeight:600, textAlign:'left',
                whiteSpace:'nowrap',
                background: sub===t.key ? '#e3f0fd' : 'transparent',
                color: sub===t.key ? '#1565c0' : '#1e2a3a',
              }}>
              {t.label}
            </button>
          ))}
        </div>
        <div style={{flex:1, minWidth:0, overflowX:'hidden'}}>
          {sub === 'general'  && <GeneralSettings />}
          {sub === 'users'    && <Users />}
          {sub === 'auditLog' && isSuperadmin && <AuditLog />}
          {sub === 'notifications' && <NotificationsPage />}
          {sub === 'roadmap'  && <SystemRoadmap />}
        </div>
      </div>
    </div>
  );
}