import React, { useState, useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';
import { useAuth } from '../AuthContext';

// ── Helpers ───────────────────────────────────────────────────────────────────
const PROCESS_ICON = { printing:'🖨', laminating:'🔗', aging:'⏳', rewinding:'🔄', bag_making:'👜' };
const PROCESS_I18N_KEY = { printing:'printing', laminating:'laminating', aging:'aging', rewinding:'rewinding', bag_making:'bagMaking' };
const PROCESS_KEYS = ['printing', 'laminating', 'aging', 'rewinding', 'bag_making'];
const PROCESS_FIELDS = {
  printing:   { setup:'print_setup_min',  run:'print_run_min' },
  laminating: { setup:'lam_setup_min',    run:'lam_run_min' },
  aging:      { setup:'aging_setup_min',  run:'aging_run_min', rolls:'aging_rolls' },
  rewinding:  { setup:'rewind_setup_min', run:'rewind_run_min' },
  bag_making: { setup:'bm_setup_min',     run:'bm_run_min' },
};

function fmtMin(m) {
  if (!m) return '—';
  const h = Math.floor(m/60), mm = m%60;
  return h ? `${h}h ${mm}m` : `${mm}m`;
}

// Time picker: hours (number) + minutes (select 0,10…50)
function TimeInput({ value=0, onChange }) {
  const h = Math.floor(value/60), m = value%60;
  return (
    <div className="time-input">
      <input type="number" min="0" max="999" value={h}
        onChange={e => onChange((parseInt(e.target.value)||0)*60 + m)} />
      <span>h</span>
      <select value={m} onChange={e => onChange(h*60 + parseInt(e.target.value))}>
        {[0,10,20,30,40,50].map(v => <option key={v} value={v}>{String(v).padStart(2,'0')}</option>)}
      </select>
      <span>m</span>
    </div>
  );
}

const EMPTY = {
  job_number:'', product_code:'', customer:'', quantity:'', due_date:'', status:'pending', notes:'',
  needs_printing:1,   print_setup_min:0,  print_run_min:0,
  needs_laminating:1, lam_setup_min:0,    lam_run_min:0,
  needs_aging:1,      aging_rolls:0,      aging_setup_min:0, aging_run_min:0,
  needs_rewinding:1,  rewind_setup_min:0, rewind_run_min:0,
  needs_bag_making:1, bm_setup_min:0,     bm_run_min:0,
  machine_prefs:[],
};

// ── Component ─────────────────────────────────────────────────────────────────
export default function JobOrders() {
  const { t } = useTranslation();
  const { isPlanner } = useAuth();
  const STATUS_LABEL = { pending:t('status.pending'), at_risk:t('status.at_risk'), in_progress:t('status.in_progress'), completed:t('status.completed') };
  const PROCESSES = PROCESS_KEYS.map(key => ({
    key,
    label: `${PROCESS_ICON[key]} ${t(`process.${PROCESS_I18N_KEY[key]}`)}`,
    ...PROCESS_FIELDS[key],
  }));

  const [jobs,       setJobs]       = useState([]);
  const [machines,   setMachines]   = useState([]);
  const [modal,      setModal]      = useState(false);
  const [editId,     setEditId]     = useState(null);
  const [form,       setForm]       = useState(EMPTY);
  const [dragIdx,    setDragIdx]    = useState(null);
  const [overIdx,    setOverIdx]    = useState(null);
  const [schedMsg,   setSchedMsg]   = useState(null);
  const [scheduling, setScheduling] = useState(false);
  const [importing,  setImporting]  = useState(false);
  const [impResult,  setImpResult]  = useState(null);
  const [impModal,   setImpModal]   = useState(false);
  const [sortKey,    setSortKey]    = useState(null);
  const [sortDir,    setSortDir]    = useState('asc');
  const fileRef = useRef();

  const load = async () => {
    const [j, m] = await Promise.all([api.getJobs(), api.getMachines()]);
    setJobs(j); setMachines(m);
  };
  useEffect(() => { load(); }, []);

  // Auto-regenerate and show brief toast
  const regen = async () => {
    setScheduling(true); setSchedMsg(null);
    try { await api.genSchedule(); setSchedMsg(`✅ ${t('jobOrders.scheduleUpdated')}`); }
    catch { setSchedMsg(`⚠️ ${t('jobOrders.scheduleError')}`); }
    setScheduling(false);
    setTimeout(() => setSchedMsg(null), 3000);
    load();
  };

  // ── Sorting ────────────────────────────────────────────────────────────────
  const NUMERIC_SORT_KEYS = new Set(['quantity', 'aging_rolls']);
  const handleSort = key => {
    if (key===null) { setSortKey(null); return; } // restore priority/drag order
    if (sortKey===key) setSortDir(d=>d==='asc'?'desc':'asc');
    else { setSortKey(key); setSortDir('asc'); }
  };
  const displayJobs = sortKey===null ? jobs : [...jobs].sort((a,b)=>{
    let cmp;
    if (NUMERIC_SORT_KEYS.has(sortKey)) {
      // String comparison would put "9" after "10" — these columns are numbers.
      cmp = (Number(a[sortKey])||0) - (Number(b[sortKey])||0);
    } else {
      const av=(a[sortKey]||'').toString().toLowerCase(), bv=(b[sortKey]||'').toString().toLowerCase();
      cmp = av<bv?-1:av>bv?1:0;
    }
    return sortDir==='asc'?cmp:-cmp;
  });
  const sortIcon = key => sortKey!==key ? '' : (sortDir==='asc'?' ▲':' ▼');

  // ── Drag-to-reorder ────────────────────────────────────────────────────────
  const onDragStart = i => setDragIdx(i);
  const onDragOver  = (e,i) => { e.preventDefault(); setOverIdx(i); };
  const onDrop = async (e,i) => {
    e.preventDefault();
    if (dragIdx===null || dragIdx===i) { setDragIdx(null); setOverIdx(null); return; }
    const next = [...jobs];
    const [moved] = next.splice(dragIdx,1);
    next.splice(i,0,moved);
    setJobs(next);
    setDragIdx(null); setOverIdx(null);
    await api.reorderJobs(next.map(j=>j.id));
    regen();
  };

  // ── Form ───────────────────────────────────────────────────────────────────
  const setF   = (k,v) => setForm(f=>({...f,[k]:v}));
  const toggle = k     => setForm(f=>({...f,[k]:f[k]?0:1}));

  const openAdd  = () => { setForm(EMPTY); setEditId(null); setModal(true); };
  const openEdit = j => {
    setForm({ ...j, machine_prefs: j.machine_prefs || [] });
    setEditId(j.id); setModal(true);
  };

  const handleSave = async () => {
    if (!form.product_code || !form.due_date) {
      alert(t('jobOrders.validationRequired')); return;
    }
    const d = { ...form, quantity: parseInt(form.quantity)||0 };
    if (editId) await api.updateJob(editId, d);
    else await api.createJob(d);
    setModal(false);
    regen();
  };

  const handleDelete = async id => {
    if (!confirm(t('jobOrders.confirmDelete'))) return;
    await api.deleteJob(id);
    regen();
  };

  // ── Excel import ───────────────────────────────────────────────────────────
  const handleImport = async e => {
    const file = e.target.files[0]; if (!file) return;
    setImporting(true); setImpResult(null); setImpModal(true);
    const fd = new FormData(); fd.append('file', file);
    try {
      const token = localStorage.getItem('token');
      const r = await fetch('/api/jobs/import', { method:'POST', body:fd,
        headers: token ? { Authorization: `Bearer ${token}` } : {} });
      setImpResult(await r.json());
    } catch(err) { setImpResult({ error: err.message }); }
    setImporting(false); regen(); e.target.value='';
  };

  const handleDownloadTemplate = async () => {
    const blob = await api.downloadTemplate();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'job_template.xlsx';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const dueSoon = due => {
    const d = (new Date(due)-new Date())/86400000;
    return d>=0 && d<=7;
  };

  return (
    <div>
      <div className="toolbar">
        <h2 style={{fontSize:19,fontWeight:700,color:'#1a3a5c'}}>{t('jobOrders.title')}</h2>
        {scheduling && <span style={{fontSize:12,color:'#1a6bbf',fontWeight:600}}>⏳ {t('jobOrders.updatingSchedule')}</span>}
        {schedMsg && !scheduling && (
          <span style={{fontSize:12,fontWeight:600,color:schedMsg.startsWith('✅')?'#2e7d32':'#e65100'}}>{schedMsg}</span>
        )}
        <div className="toolbar-gap" />
        <button className="btn btn-ghost btn-sm" onClick={handleDownloadTemplate}>⬇ {t('jobOrders.template')}</button>
        {isPlanner && <>
          <button className="btn btn-ghost btn-sm" onClick={()=>fileRef.current.click()}>📂 {t('jobOrders.importExcel')}</button>
          <input ref={fileRef} type="file" accept=".xlsx,.xls" style={{display:'none'}} onChange={handleImport}/>
          <button className="btn btn-primary" onClick={openAdd}>+ {t('jobOrders.newJob')}</button>
        </>}
      </div>

      <div style={{fontSize:12,color:'#8a9bb0',marginBottom:10}}>
        {sortKey===null
          ? <>{t('jobOrders.sortedByPriorityHint', { handle: '⠿' })}</>
          : <>{t('jobOrders.sortedByColumnHint')}</>}
        {' · '}<span style={{color:'#c62828'}}>{t('jobOrders.atRiskHint')}</span>
      </div>

      <div className="card">
        <div className="tbl-wrap">
          <table>
            <thead><tr>
              <th style={{width:28}}></th>
              <th style={{cursor:'pointer'}} onClick={()=>handleSort(null)} title="Click to restore priority/drag order">{t('jobOrders.colNum')}</th>
              <th style={{cursor:'pointer'}} onClick={()=>handleSort('job_number')}>{t('jobOrders.colJobNumber')}{sortIcon('job_number')}</th>
              <th style={{cursor:'pointer'}} onClick={()=>handleSort('product_code')}>{t('jobOrders.colProductCode')}{sortIcon('product_code')}</th>
              <th style={{cursor:'pointer'}} onClick={()=>handleSort('customer')}>{t('jobOrders.colCustomer')}{sortIcon('customer')}</th>
              <th style={{cursor:'pointer'}} onClick={()=>handleSort('quantity')}>{t('jobOrders.colQty')}{sortIcon('quantity')}</th>
              <th style={{cursor:'pointer'}} onClick={()=>handleSort('aging_rolls')}>{t('jobOrders.colRolls')}{sortIcon('aging_rolls')}</th>
              <th style={{cursor:'pointer'}} onClick={()=>handleSort('due_date')}>{t('jobOrders.colDueDate')}{sortIcon('due_date')}</th>
              <th style={{cursor:'pointer'}} onClick={()=>handleSort('status')}>{t('jobOrders.colStatus')}{sortIcon('status')}</th>
              <th style={{cursor:'pointer'}} onClick={()=>handleSort('current_process')}>{t('jobOrders.colProgress')}{sortIcon('current_process')}</th>
              <th>{t('jobOrders.colProcesses')}</th>
              <th>{t('common.actionsCol')}</th>
            </tr></thead>
            <tbody>
              {jobs.length===0 && (
                <tr><td colSpan={12} className="empty"><p>{t('jobOrders.emptyJobs')}</p></td></tr>
              )}
              {displayJobs.map((j,i)=>{
                const atRisk = j.status==='at_risk';
                const soon   = dueSoon(j.due_date);
                return (
                  <tr key={j.id}
                    draggable={sortKey===null && isPlanner}
                    onDragStart={()=>sortKey===null&&isPlanner&&onDragStart(i)}
                    onDragOver={e=>sortKey===null&&isPlanner&&onDragOver(e,i)}
                    onDrop={e=>sortKey===null&&isPlanner&&onDrop(e,i)}
                    className={overIdx===i?'row-dragging':''}
                    style={{borderLeft:`4px solid ${atRisk?'#c62828':'transparent'}`}}>
                    <td>{sortKey===null && isPlanner && <span className="drag-handle">⠿</span>}</td>
                    <td style={{color:'#8a9bb0',fontWeight:600}}>{i+1}</td>
                    <td style={{fontWeight:600}}>{j.job_number}</td>
                    <td>
                      <div style={{fontWeight:500}}>{j.product_code}</div>
                      {j.product_series && <div style={{fontSize:11,color:'#8a9bb0'}}>{t('jobOrders.seriesLabel', { series: j.product_series })}</div>}
                    </td>
                    <td>{j.customer||<span className="text-muted">—</span>}</td>
                    <td>{Number(j.quantity||0).toLocaleString()}</td>
                    <td>{j.needs_aging ? (j.aging_rolls||0) : <span className="text-muted">—</span>}</td>
                    <td style={{color:atRisk?'#c62828':soon?'#e65100':'inherit',fontWeight:atRisk||soon?600:400}}>
                      {j.due_date}{atRisk&&' ⚠️'}
                    </td>
                    <td><span className={`badge badge-${j.status}`}>{STATUS_LABEL[j.status]||j.status}</span></td>
                    <td>{j.current_process
                      ? <span className="badge badge-in_progress">{PROCESSES.find(p=>p.key===j.current_process)?.label||j.current_process}</span>
                      : <span className="text-muted" style={{fontSize:12}}>{t('status.pending')}</span>}
                    </td>
                    <td>
                      <div style={{display:'flex',gap:3,flexWrap:'wrap'}}>
                        {PROCESSES.filter(p=>j[`needs_${p.key}`]).map(p=>(
                          <span key={p.key} title={`${fmtMin((j[p.setup]||0)+(j[p.run]||0))} total`}
                            style={{fontSize:10,background:'#e8ecf2',borderRadius:3,padding:'1px 5px',fontWeight:600,color:'#4a5c70'}}>
                            {PROCESS_ICON[p.key]}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      {isPlanner && (
                        <div style={{display:'flex',gap:4}}>
                          <button className="btn btn-ghost btn-sm" onClick={()=>openEdit(j)}>✏️ {t('jobOrders.editRow')}</button>
                          <button className="btn-icon" onClick={()=>handleDelete(j.id)}>🗑</button>
                        </div>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {/* ── Job form modal ── */}
      {modal && (
        <div className="overlay" onClick={e=>e.target===e.currentTarget&&setModal(false)}>
          <div className="modal">
            <div className="modal-hd">
              <h2>{editId?t('jobOrders.modalEditTitle'):t('jobOrders.modalNewTitle')}</h2>
              <button className="btn-icon" onClick={()=>setModal(false)}>✕</button>
            </div>
            <div className="modal-bd">

              {/* Basic info */}
              <div className="sec-title">{t('jobOrders.sectionJobDetails')}</div>
              <div className="form-row">
                <div className="form-group">
                  <label>{t('jobOrders.jobNumber')}</label>
                  <input className="form-control" placeholder={t('jobOrders.jobNumberPlaceholder')}
                    value={form.job_number} onChange={e=>setF('job_number',e.target.value)}/>
                </div>
                <div className="form-group">
                  <label>{t('jobOrders.productCode')}</label>
                  <input className="form-control" value={form.product_code}
                    onChange={e=>setF('product_code',e.target.value.toUpperCase())}/>
                  <small style={{color:'#8a9bb0',fontSize:11}}>{t('jobOrders.productCodeHint')}</small>
                </div>
                <div className="form-group">
                  <label>{t('jobOrders.customer')}</label>
                  <input className="form-control" value={form.customer} onChange={e=>setF('customer',e.target.value)}/>
                </div>
                <div className="form-group">
                  <label>{t('jobOrders.quantity')}</label>
                  <input className="form-control" type="number" min="0" value={form.quantity}
                    onChange={e=>setF('quantity',e.target.value)}/>
                </div>
                <div className="form-group">
                  <label>{t('jobOrders.dueDate')}</label>
                  <input className="form-control" type="date" value={form.due_date}
                    onChange={e=>setF('due_date',e.target.value)}/>
                </div>
                {editId && (
                  <div className="form-group">
                    <label>{t('jobOrders.status')}</label>
                    <select className="form-control" value={form.status} onChange={e=>setF('status',e.target.value)}>
                      <option value="pending">{t('jobOrders.statusScheduledOpt')}</option>
                      <option value="completed">{t('jobOrders.statusCompletedOpt')}</option>
                    </select>
                  </div>
                )}
              </div>

              {/* Process times */}
              <div className="sec-title" style={{marginTop:16}}>{t('jobOrders.sectionProcessTimes')}</div>
              <div style={{fontSize:12,color:'#8a9bb0',marginBottom:10}}>
                {t('jobOrders.processTimesHint')}
              </div>

              {PROCESSES.map(p=>(
                <div key={p.key} className="proc-section">
                  <div className="proc-header">
                    <input type="checkbox" id={`chk-${p.key}`}
                      checked={!!form[`needs_${p.key}`]}
                      onChange={()=>toggle(`needs_${p.key}`)}
                      style={{width:16,height:16,accentColor:'#1a6bbf',cursor:'pointer'}}/>
                    <label htmlFor={`chk-${p.key}`}>{p.label}</label>
                  </div>
                  {!!form[`needs_${p.key}`] && (
                    <div className="proc-times">
                      <div className="time-field">
                        <label>{t('jobOrders.setupTime')}</label>
                        <TimeInput value={form[p.setup]||0}
                          onChange={v=>setF(p.setup,v)}/>
                      </div>
                      <div className="time-field">
                        <label>{t('jobOrders.runTime')}</label>
                        <TimeInput value={form[p.run]||0}
                          onChange={v=>setF(p.run,v)}/>
                      </div>
                      {p.rolls && (
                        <div className="time-field">
                          <label>{t('jobOrders.numberOfRolls')}</label>
                          <input type="number" min="0" style={{width:70,padding:'6px 8px',border:'1px solid #d0dbe8',borderRadius:5,fontSize:13}}
                            value={form.aging_rolls||0}
                            onChange={e=>setF('aging_rolls',parseInt(e.target.value)||0)}/>
                        </div>
                      )}
                      <div className="time-field" style={{alignSelf:'flex-end',paddingBottom:2}}>
                        <span style={{fontSize:12,color:'#8a9bb0'}}>
                          {t('jobOrders.total', { value: fmtMin((form[p.setup]||0)+(form[p.run]||0)) })}
                        </span>
                      </div>
                    </div>
                  )}
                  {!!form[`needs_${p.key}`] && p.key !== 'aging' && (() => {
                    const procMachines = machines.filter(m => m.process === p.key && m.is_active !== 0);
                    if (!procMachines.length) return null;
                    const prefs = form.machine_prefs || [];
                    const toggleMachine = mid => setF('machine_prefs',
                      prefs.includes(mid) ? prefs.filter(x=>x!==mid) : [...prefs, mid]);
                    return (
                      <div style={{marginTop:6,paddingLeft:2}}>
                        <div style={{fontSize:11,color:'#8a9bb0',marginBottom:4}}>
                          {t('jobOrders.allowedMachines')} <span style={{fontWeight:400}}>{t('jobOrders.allowedMachinesHint')}</span>
                        </div>
                        <div style={{display:'flex',gap:6,flexWrap:'wrap'}}>
                          {procMachines.map(m => {
                            const on = prefs.includes(m.id);
                            return (
                              <button key={m.id} type="button" onClick={()=>toggleMachine(m.id)}
                                style={{padding:'3px 11px',borderRadius:12,fontSize:12,cursor:'pointer',
                                  border: on?'1.5px solid #1a6bbf':'1px solid #d0dbe8',
                                  background: on?'#e3f0fb':'#f5f7fa',
                                  color: on?'#1a6bbf':'#5a6a7a',
                                  fontWeight: on?600:400}}>
                                {m.machine_name}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })()}
                </div>
              ))}

              <div className="form-group" style={{marginTop:8}}>
                <label>{t('jobOrders.notes')}</label>
                <textarea className="form-control" rows={2} value={form.notes} onChange={e=>setF('notes',e.target.value)}/>
              </div>
            </div>
            <div className="modal-ft">
              <button className="btn btn-secondary" onClick={()=>setModal(false)}>{t('actions.cancel')}</button>
              <button className="btn btn-primary" onClick={handleSave}>{t('jobOrders.saveJob')}</button>
            </div>
          </div>
        </div>
      )}

      {/* Import result modal */}
      {impModal && (
        <div className="overlay" onClick={e=>e.target===e.currentTarget&&setImpModal(false)}>
          <div className="modal" style={{maxWidth:480}}>
            <div className="modal-hd"><h2>{t('jobOrders.importResultTitle')}</h2>
              <button className="btn-icon" onClick={()=>setImpModal(false)}>✕</button></div>
            <div className="modal-bd">
              {importing && <p>⏳ {t('jobOrders.importing')}</p>}
              {impResult && <>
                <p className="text-success" style={{marginBottom:8}}>
                  ✅ {t('jobOrders.importedCount', { count: impResult.imported })}
                </p>
                {impResult.errors?.length>0 && (
                  <div style={{background:'#fdecea',borderRadius:6,padding:10}}>
                    <p style={{fontWeight:600,color:'#c62828',marginBottom:4}}>{t('jobOrders.errorsLabel')}</p>
                    {impResult.errors.map((e,i)=><p key={i} style={{fontSize:12}}>• {e}</p>)}
                  </div>
                )}
              </>}
            </div>
            <div className="modal-ft">
              <button className="btn btn-secondary" onClick={()=>setImpModal(false)}>{t('actions.close')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
