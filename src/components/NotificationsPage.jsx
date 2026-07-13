import React, { useState, useEffect, useCallback } from 'react';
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

export default function NotificationsPage() {
  const [allNotifs, setAllNotifs] = useState([]);
  const [acked, setAcked] = useState(() => getAcked());

  const load = useCallback(async () => {
    try { setAllNotifs(await api.getNotifications()); } catch {}
  }, []);

  useEffect(() => { load(); }, [load]);

  const handleAck = id => {
    const next = new Set(acked);
    next.add(id);
    saveAcked(next);
    setAcked(next);
  };

  const handleAckAll = () => {
    const next = new Set(acked);
    allNotifs.forEach(n => next.add(n.id));
    saveAcked(next);
    setAcked(next);
  };

  const unacked = allNotifs.filter(n => !acked.has(n.id));

  return (
    <div>
      <div className="toolbar">
        <h2 style={{fontSize:19,fontWeight:700,color:'#1a3a5c'}}>📬 การแจ้งเตือนทั้งหมด</h2>
        <div className="toolbar-gap" />
        {unacked.length > 0 && (
          <button className="btn btn-primary btn-sm" onClick={handleAckAll}>
            รับทราบทั้งหมด ({unacked.length})
          </button>
        )}
      </div>

      <div style={{fontSize:12,color:'#8a9bb0',marginBottom:10}}>
        {allNotifs.length === 0 ? 'ไม่มีการแจ้งเตือน' : `มี ${allNotifs.length} รายการ (รับทราบแล้ว ${allNotifs.length - unacked.length})`}
      </div>

      <div className="card">
        <div className="tbl-wrap">
          <table>
            <thead><tr>
              <th style={{width:30}}></th>
              <th>รายละเอียด</th>
              <th style={{width:160}}>วันที่</th>
              <th style={{width:100,textAlign:'center'}}>สถานะ</th>
            </tr></thead>
            <tbody>
              {allNotifs.length === 0 && (
                <tr><td colSpan={4} className="empty"><p>ไม่มีการแจ้งเตือน</p></td></tr>
              )}
              {allNotifs.map(n => {
                const isAcked = acked.has(n.id);
                return (
                  <tr key={n.id} style={{opacity:isAcked?0.5:1}}>
                    <td style={{fontSize:18,textAlign:'center'}}>{TYPE_ICON[n.type] || '🔔'}</td>
                    <td>
                      <div style={{fontWeight:isAcked?400:600,fontSize:13.5,color:'#1e2a3a'}}>
                        {n.jobNumber && <span style={{color:'#1a6bbf'}}>{n.jobNumber}</span>}
                        {n.jobNumber && n.productCode && ' — '}
                        {n.productCode}
                        {n.jobNumber && ' '}
                        {n.message}
                      </div>
                    </td>
                    <td style={{color:'#8a9bb0',fontSize:12}}>
                      {n.createdAt || '—'}
                    </td>
                    <td style={{textAlign:'center'}}>
                      {isAcked ? (
                        <span style={{fontSize:11,fontWeight:600,color:'#2e7d32',background:'#e8f5e9',borderRadius:4,padding:'2px 8px'}}>รับทราบแล้ว</span>
                      ) : (
                        <button className="btn btn-ghost btn-sm" onClick={() => handleAck(n.id)}>รับทราบ</button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
