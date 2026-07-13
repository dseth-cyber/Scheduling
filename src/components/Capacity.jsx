import React, { useState, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';
import { useAuth } from '../AuthContext';

const PROCESS_ICON = { printing:'🖨', laminating:'🔗', rewinding:'🔄', bag_making:'👜' };
const PROCESS_KEYS = ['printing', 'laminating', 'rewinding', 'bag_making'];
const PROCESS_I18N_KEY = { printing:'printing', laminating:'laminating', rewinding:'rewinding', bag_making:'bagMaking' };

const MACH_EMPTY = { process:'printing', machine_name:'', is_active:1, available_from:'' };
const DT_EMPTY   = { machine_id:'', start_time:'', end_time:'', reason:'' };

export default function Capacity() {
  const { t } = useTranslation();
  const { isPlanner } = useAuth();
  const [machines, setMachines] = useState([]);
  const [downtime, setDowntime] = useState([]);
  const [maxRolls, setMaxRolls] = useState(144);
  const [machModal, setMachModal] = useState(false);
  const [editMId,   setEditMId]   = useState(null);
  const [mForm,     setMForm]     = useState(MACH_EMPTY);
  const [dtModal,   setDtModal]   = useState(false);
  const [dtForm,    setDtForm]    = useState(DT_EMPTY);

  const PROCESSES = PROCESS_KEYS.map(value => ({ value, label: `${PROCESS_ICON[value]} ${t(`process.${PROCESS_I18N_KEY[value]}`)}` }));

  const load = async () => {
    const [m,d,cfg] = await Promise.all([api.getMachines(), api.getDowntime(), api.getConfig()]);
    setMachines(m); setDowntime(d); setMaxRolls(cfg.aging_max_rolls);
  };
  useEffect(()=>{ load(); },[]);

  const setMF = (k,v) => setMForm(f=>({...f,[k]:v}));
  const setDF = (k,v) => setDtForm(f=>({...f,[k]:v}));

  const openAddMach = () => { setMForm(MACH_EMPTY); setEditMId(null); setMachModal(true); };
  const openEditMach = m => { setMForm({...m, available_from:m.available_from||''}); setEditMId(m.id); setMachModal(true); };

  const saveMach = async () => {
    if (!mForm.machine_name) { alert(t('capacity.machineNameRequired')); return; }
    const d = {...mForm, is_active:mForm.is_active?1:0, available_from:mForm.available_from||null};
    if (editMId) await api.updateMachine(editMId, d);
    else await api.createMachine(d);
    setMachModal(false); load();
  };
  const deleteMach = async id => {
    if (!confirm(t('capacity.confirmDeleteMachine'))) return;
    await api.deleteMachine(id); load();
  };

  const saveDt = async () => {
    if (!dtForm.start_time||!dtForm.end_time) { alert(t('capacity.startEndRequired')); return; }
    if (new Date(dtForm.start_time)>=new Date(dtForm.end_time)) { alert(t('capacity.endAfterStart')); return; }
    await api.createDowntime({...dtForm, machine_id:dtForm.machine_id||null});
    setDtModal(false); setDtForm(DT_EMPTY); load();
  };

  const grouped = PROCESSES.reduce((acc,p)=>{
    acc[p.value] = machines.filter(m=>m.process===p.value);
    return acc;
  },{});

  const fmt = dt => new Date(dt).toLocaleString('en-GB',{day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});

  return (
    <div>
      <h2 style={{fontSize:19,fontWeight:700,color:'#1a3a5c',marginBottom:20}}>{t('capacity.title')}</h2>

      {/* Machines */}
      <div style={{display:'flex',alignItems:'center',marginBottom:10}}>
        <div className="sec-title" style={{margin:0,flex:1}}>🏭 {t('capacity.machinesHeading')}</div>
        {isPlanner && <button className="btn btn-primary btn-sm" onClick={openAddMach}>{t('capacity.addMachine')}</button>}
      </div>
      <p style={{fontSize:12,color:'#8a9bb0',marginBottom:14}}>{t('capacity.workHoursNote')}</p>

      {PROCESSES.map(proc=>(
        <div key={proc.value} style={{marginBottom:16}}>
          <div style={{fontSize:12,fontWeight:700,color:'#1a6bbf',marginBottom:6,textTransform:'uppercase',letterSpacing:'.4px'}}>
            {proc.label} — {t('capacity.machineCount', { count: grouped[proc.value].length })}
          </div>
          <div className="card">
            <div className="tbl-wrap">
              <table>
                <thead><tr>
                  <th>{t('capacity.machineName')}</th><th>{t('capacity.status')}</th><th>{t('capacity.availableFrom')}</th><th>{t('common.actionsCol')}</th>
                </tr></thead>
                <tbody>
                  {grouped[proc.value].length===0 && (
                    <tr><td colSpan={4} className="text-muted" style={{padding:10}}>{t('capacity.noMachines')}</td></tr>
                  )}
                  {grouped[proc.value].map(m=>(
                    <tr key={m.id}>
                      <td style={{fontWeight:600}}>{m.machine_name}</td>
                      <td>
                        <span style={{color:m.is_active?'#2e7d32':'#c62828',fontWeight:600}}>
                          {m.is_active?`● ${t('capacity.active')}`:`○ ${t('capacity.inactive')}`}
                        </span>
                      </td>
                      <td>{m.available_from||<span className="text-muted">{t('capacity.now')}</span>}</td>
                      <td>
                        {isPlanner && (
                          <div style={{display:'flex',gap:4}}>
                            <button className="btn btn-ghost btn-sm" onClick={()=>openEditMach(m)}>✏️</button>
                            <button className="btn-icon" onClick={()=>deleteMach(m.id)}>🗑</button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ))}

      {/* Aging note */}
      <div className="card" style={{padding:'12px 16px',marginBottom:20,borderLeft:'3px solid #fb8c00'}}>
        <strong>⏳ {t('process.aging')}</strong> — {t('capacity.agingNote', { max: maxRolls })}
      </div>

      {/* Downtime */}
      <div style={{display:'flex',alignItems:'center',marginBottom:10,marginTop:24}}>
        <div className="sec-title" style={{margin:0,flex:1}}>🔧 {t('capacity.downtimeHeading')}</div>
        {isPlanner && <button className="btn btn-warning btn-sm" onClick={()=>{setDtForm(DT_EMPTY);setDtModal(true);}}>{t('capacity.addDowntime')}</button>}
      </div>
      <div className="card">
        <div className="tbl-wrap">
          <table>
            <thead><tr>
              <th>{t('capacity.machineCol')}</th><th>{t('capacity.start')}</th><th>{t('capacity.end')}</th><th>{t('capacity.duration')}</th><th>{t('capacity.reason')}</th><th>{t('common.actionsCol')}</th>
            </tr></thead>
            <tbody>
              {downtime.length===0 && (
                <tr><td colSpan={6} className="text-muted" style={{padding:10}}>{t('capacity.noDowntime')}</td></tr>
              )}
              {downtime.map(d=>{
                const h = ((new Date(d.end_time)-new Date(d.start_time))/3600000).toFixed(1);
                return (
                  <tr key={d.id}>
                    <td style={{fontWeight:600}}>{d.machine_name||<span style={{color:'#e65100'}}>{t('capacity.allMachines')}</span>}</td>
                    <td style={{fontSize:12}}>{fmt(d.start_time)}</td>
                    <td style={{fontSize:12}}>{fmt(d.end_time)}</td>
                    <td>{t('capacity.durationHours', { h })}</td>
                    <td>{d.reason||<span className="text-muted">—</span>}</td>
                    <td>{isPlanner && <button className="btn-icon" onClick={async()=>{await api.deleteDowntime(d.id);load();}}>🗑</button>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* Machine modal */}
      {machModal && (
        <div className="overlay" onClick={e=>e.target===e.currentTarget&&setMachModal(false)}>
          <div className="modal" style={{maxWidth:480}}>
            <div className="modal-hd">
              <h2>{editMId?t('capacity.editMachineTitle'):t('capacity.addMachineTitle')}</h2>
              <button className="btn-icon" onClick={()=>setMachModal(false)}>✕</button>
            </div>
            <div className="modal-bd">
              <div className="form-row">
                <div className="form-group">
                  <label>{t('capacity.processLabel')}</label>
                  <select className="form-control" value={mForm.process} onChange={e=>setMF('process',e.target.value)}>
                    {PROCESSES.map(p=><option key={p.value} value={p.value}>{p.label}</option>)}
                  </select>
                </div>
                <div className="form-group">
                  <label>{t('capacity.machineNameLabel')}</label>
                  <input className="form-control" value={mForm.machine_name}
                    onChange={e=>setMF('machine_name',e.target.value)} placeholder={t('capacity.machineNamePlaceholder')}/>
                </div>
              </div>
              <div className="form-row">
                <div className="form-group" style={{display:'flex',alignItems:'flex-end',gap:8}}>
                  <input type="checkbox" id="mach-active" checked={!!mForm.is_active}
                    onChange={e=>setMF('is_active',e.target.checked?1:0)}
                    style={{width:16,height:16,accentColor:'#1a6bbf'}}/>
                  <label htmlFor="mach-active" style={{textTransform:'none',fontSize:13,fontWeight:500,marginBottom:0}}>{t('capacity.activeLabel')}</label>
                </div>
                <div className="form-group">
                  <label>{t('capacity.availableFromLabel')}</label>
                  <input className="form-control" type="date" value={mForm.available_from||''}
                    onChange={e=>setMF('available_from',e.target.value)}/>
                </div>
              </div>
            </div>
            <div className="modal-ft">
              <button className="btn btn-secondary" onClick={()=>setMachModal(false)}>{t('actions.cancel')}</button>
              <button className="btn btn-primary" onClick={saveMach}>{t('actions.save')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Downtime modal */}
      {dtModal && (
        <div className="overlay" onClick={e=>e.target===e.currentTarget&&setDtModal(false)}>
          <div className="modal" style={{maxWidth:480}}>
            <div className="modal-hd">
              <h2>{t('capacity.addDowntimeTitle')}</h2>
              <button className="btn-icon" onClick={()=>setDtModal(false)}>✕</button>
            </div>
            <div className="modal-bd">
              <div className="form-group">
                <label>{t('capacity.machineBlankHint')}</label>
                <select className="form-control" value={dtForm.machine_id} onChange={e=>setDF('machine_id',e.target.value)}>
                  <option value="">{t('capacity.allMachinesOption')}</option>
                  {machines.filter(m=>m.is_active).map(m=>(
                    <option key={m.id} value={m.id}>{m.machine_name}</option>
                  ))}
                </select>
              </div>
              <div className="form-row-2">
                <div className="form-group">
                  <label>{t('capacity.startRequired')}</label>
                  <input className="form-control" type="datetime-local" value={dtForm.start_time}
                    onChange={e=>setDF('start_time',e.target.value)}/>
                </div>
                <div className="form-group">
                  <label>{t('capacity.endRequired')}</label>
                  <input className="form-control" type="datetime-local" value={dtForm.end_time}
                    onChange={e=>setDF('end_time',e.target.value)}/>
                </div>
              </div>
              <div className="form-group">
                <label>{t('capacity.reason')}</label>
                <input className="form-control" value={dtForm.reason}
                  onChange={e=>setDF('reason',e.target.value)} placeholder={t('capacity.reasonPlaceholder')}/>
              </div>
            </div>
            <div className="modal-ft">
              <button className="btn btn-secondary" onClick={()=>setDtModal(false)}>{t('actions.cancel')}</button>
              <button className="btn btn-warning" onClick={saveDt}>{t('capacity.addDowntimeBtn')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
