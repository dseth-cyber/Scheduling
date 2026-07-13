import React, { useState, useEffect, useRef, useCallback } from 'react';
import * as api from '../api';

const TYPE_ICON = { due_soon:'🟡', due_today:'🔴', overdue:'⛔', at_risk:'⚠️', schedule_generated:'✅' };
const ACK_KEY = 'notif_ack';

function getAcked() {
  try { return new Set(JSON.parse(localStorage.getItem(ACK_KEY) || '[]')); }
  catch { return new Set(); }
}
function saveAcked(set) {
  localStorage.setItem(ACK_KEY, JSON.stringify([...set]));
}

export default function NotificationBell({ onViewAll }) {
  const [notifs, setNotifs] = useState([]);
  const [open, setOpen] = useState(false);
  const ref = useRef();

  const load = useCallback(async () => {
    try {
      const all = await api.getNotifications();
      const acked = getAcked();
      setNotifs(all.filter(n => !acked.has(n.id)));
    } catch {}
  }, []);

  useEffect(() => { load(); const id = setInterval(load, 30000); return () => clearInterval(id); }, [load]);

  useEffect(() => {
    if (!open) return;
    const close = e => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [open]);

  const handleAckAll = () => {
    const acked = getAcked();
    notifs.forEach(n => acked.add(n.id));
    saveAcked(acked);
    setNotifs([]);
    api.readAllNotifications().catch(() => {});
  };

  const handleAck = id => {
    const acked = getAcked();
    acked.add(id);
    saveAcked(acked);
    setNotifs(prev => prev.filter(n => n.id !== id));
  };

  const count = notifs.length;

  return (
    <div style={{position:'relative'}} ref={ref}>
      <button className="btn btn-ghost btn-sm" onClick={() => setOpen(o => !o)}
        style={{color:'#fff', borderColor:'rgba(255,255,255,.35)', position:'relative'}}>
        🔔{count > 0 && (
          <span style={{position:'absolute',top:-4,right:-4,background:'#c62828',color:'#fff',
            fontSize:10,fontWeight:700,minWidth:16,height:16,borderRadius:8,display:'flex',
            alignItems:'center',justifyContent:'center',padding:'0 3px'}}>{count > 9 ? '9+' : count}</span>
        )}
      </button>
      {open && (
        <div style={{position:'absolute',top:'calc(100% + 6px)',right:0,background:'#fff',
          borderRadius:8,boxShadow:'0 4px 20px rgba(0,0,0,.18)',minWidth:300,maxWidth:400,
          zIndex:1000,border:'1px solid #e0e8f2',display:'flex',flexDirection:'column'}}>
          <div style={{padding:'10px 14px',borderBottom:'1px solid #eef2f7',
            display:'flex',justifyContent:'space-between',alignItems:'center'}}>
            <span style={{fontWeight:700,fontSize:13.5,color:'#1e2a3a'}}>📬 แจ้งเตือน ({count})</span>
            {count > 0 && (
              <button onClick={handleAckAll}
                style={{background:'none',border:'1px solid #d0dbe8',borderRadius:5,
                  padding:'4px 10px',fontSize:11.5,fontWeight:600,color:'#1a6bbf',cursor:'pointer'}}>
                รับทราบทั้งหมด
              </button>
            )}
          </div>
          <div style={{maxHeight:300,overflow:'auto'}}>
            {count === 0 ? (
              <div style={{padding:'30px 14px',textAlign:'center',color:'#8a9bb0',fontSize:13}}>
                ไม่มีการแจ้งเตือน
              </div>
            ) : (
              notifs.map(n => (
                <div key={n.id} style={{padding:'10px 14px',borderBottom:'1px solid #f0f4f8',
                  display:'flex',alignItems:'flex-start',gap:8}}>
                  <span style={{fontSize:16}}>{TYPE_ICON[n.type] || '🔔'}</span>
                  <div style={{flex:1}}>
                    <div style={{fontSize:13,color:'#1e2a3a',lineHeight:1.4}}>
                      {n.jobNumber && <span style={{fontWeight:600}}>{n.jobNumber}</span>}
                      {n.jobNumber && n.productCode && ' — '}
                      {n.productCode}
                      {n.jobNumber && ' '}
                      {n.message}
                    </div>
                    {n.createdAt && <div style={{fontSize:11,color:'#8a9bb0',marginTop:2}}>{n.createdAt}</div>}
                  </div>
                  <button onClick={() => handleAck(n.id)}
                    style={{background:'none',border:'none',cursor:'pointer',fontSize:12,
                      color:'#8a9bb0',fontWeight:600,whiteSpace:'nowrap',padding:'2px 4px'}}>
                    ✕
                  </button>
                </div>
              ))
            )}
          </div>
          <button onClick={() => { setOpen(false); onViewAll && onViewAll(); }}
            style={{display:'flex',width:'100%',padding:'10px 14px',background:'none',border:'none',
              borderTop:'1px solid #eef2f7',cursor:'pointer',fontSize:12.5,fontWeight:600,
              color:'#1a6bbf',justifyContent:'center'}}>
            📋 ดูทั้งหมด
          </button>
        </div>
      )}
    </div>
  );
}
