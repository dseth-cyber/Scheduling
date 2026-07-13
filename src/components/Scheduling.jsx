import React, { useState, useEffect, useCallback, useRef, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import * as api from '../api';
import { useAuth } from '../AuthContext';

// ── Constants ──────────────────────────────────────────────────────────────────
const PROC_ORDER   = ['printing','laminating','aging','rewinding','bag_making'];
const PROC_ICON     = { printing:'🖨', laminating:'🔗', aging:'⏳', rewinding:'🔄', bag_making:'👜' };
const PROC_I18N_KEY = { printing:'printing', laminating:'laminating', aging:'aging', rewinding:'rewinding', bag_making:'bagMaking' };
const PALETTE      = ['#1565c0','#6a1b9a','#00695c','#e65100','#558b2f','#4527a0','#ad1457','#00838f','#bf360c','#4e342e','#283593','#1b5e20'];
const jobColor     = id => PALETTE[((id||1)-1) % PALETTE.length];
const LABEL_W      = 168;   // px — left panel width
const ROW_H        = 33;    // px — data row
const HDR_H        = 18;    // px — process group header
const RULER_H      = 52;    // px — time ruler
const SNAP_MIN     = 60;    // snap to 60 min
const HOUR_LINE_THRESHOLD = 100; // show hourly lines only when hourPx >= this

function toMs(s)   { return new Date(s).getTime(); }
function fmtDur(a,b) {
  const h = (b-a)/3600000;
  return h<1 ? `${Math.round(h*60)}m` : h<24 ? `${h.toFixed(1)}h` : `${(h/24).toFixed(1)}d`;
}

// ── Gantt chart (inner component) ─────────────────────────────────────────────
function GanttChart({ entries, agingWarnings, machines, onMoved, onLock }) {
  const { t } = useTranslation();
  const { isPlanner } = useAuth();
  const PROC_LABEL = Object.fromEntries(PROC_ORDER.map(p => [p, `${PROC_ICON[p]} ${t(`process.${PROC_I18N_KEY[p]}`)}`]));
  const [hourPx,    setHourPx]    = useState(15);  // default: 8-week view
  const [tooltip,   setTooltip]   = useState(null);
  const [ctxMenu,   setCtxMenu]   = useState(null); // { x, y, entryId, is_locked }
  const [drag,      setDrag]      = useState(null);
  const [selectedJobId, setSelectedJobId] = useState(null);
  const chartRef  = useRef();
  const scrollRef = useRef();

  // ── Build row list ──────────────────────────────────────────────────────────
  const rows = useMemo(() => {
    const list = [];
    PROC_ORDER.forEach(proc => {
      if (proc === 'aging') {
        list.push({ type:'header', proc, label: PROC_LABEL[proc] });
        list.push({ type:'row', proc, id:'aging', machineId:null, label:`${t('process.aging')} ${t('scheduling.gantt.allJobsSuffix')}` });
      } else {
        const ms = machines.filter(m => m.process === proc && m.is_active);
        if (!ms.length) return;
        list.push({ type:'header', proc, label: PROC_LABEL[proc] });
        ms.forEach(m => list.push({ type:'row', proc, id:`m-${m.id}`, machineId:m.id, label:m.machine_name }));
      }
    });
    return list;
  }, [machines, PROC_LABEL, t]);

  const rowPos = useMemo(() => {
    let y = RULER_H;
    return rows.map(r => { const h = r.type==='header'?HDR_H:ROW_H; const p={...r,y,h}; y+=h; return p; });
  }, [rows]);

  const totalH = rowPos.reduce((s,r)=>s+r.h, 0);

  // ── Time range ──────────────────────────────────────────────────────────────
  const nowMs    = Date.now();
  const viewStart = useMemo(()=>{ const d=new Date(nowMs); d.setHours(0,0,0,0); return d.getTime(); },[]);
  const viewEnd   = viewStart + 28*24*3600000;
  const msToX     = useCallback(ms => ((ms-viewStart)/3600000)*hourPx, [viewStart,hourPx]);
  const xToMs     = useCallback(x  =>  viewStart+(x/hourPx)*3600000,   [viewStart,hourPx]);
  const totalW    = Math.max(msToX(viewEnd), 800);

  // Bucket entries by row
  const entryMap = useMemo(()=>{
    const m={};
    entries.forEach(e=>{
      const k = e.process==='aging' ? 'aging' : `m-${e.machine_id}`;
      if(!m[k])m[k]=[];
      m[k].push(e);
    });
    return m;
  },[entries]);

  // Aging warn set
  const warnJobIds = useMemo(()=>new Set(agingWarnings.map(w=>w.job_id)),[agingWarnings]);

  // ── Ruler: day + hour ticks ─────────────────────────────────────────────────
  const days = useMemo(()=>{
    const list=[]; let c=new Date(viewStart);
    while(c.getTime()<viewEnd){
      list.push({ms:c.getTime(),label:c.toLocaleDateString('en-GB',{weekday:'short',day:'2-digit',month:'short'})});
      c.setDate(c.getDate()+1);
    }
    return list;
  },[viewStart,viewEnd]);

  // ── Hit-test: which row is at clientY ───────────────────────────────────────
  const rowAtY = useCallback(clientY=>{
    if(!chartRef.current) return null;
    const top = chartRef.current.getBoundingClientRect().top;
    const relY = clientY-top;
    let found = rowPos.find(r=>r.type==='row'&&relY>=r.y&&relY<r.y+r.h);
    if(found) return found;
    const dr = rowPos.filter(r=>r.type==='row');
    if(!dr.length) return null;
    if(relY<dr[0].y) return dr[0];
    if(relY>=dr[dr.length-1].y+dr[dr.length-1].h) return dr[dr.length-1];
    return dr.reduce((b,r)=>{ const d=Math.abs(relY-(r.y+r.h/2)); return(!b||d<b._d)?{...r,_d:d}:b; },null);
  },[rowPos]);

  // ── Ghost overlay style ─────────────────────────────────────────────────────
  const ghost = useMemo(()=>{
    if(!drag||!chartRef.current) return null;
    const rect = chartRef.current.getBoundingClientRect();
    const sl   = scrollRef.current?.scrollLeft||0;
    const tr   = rowPos.find(r=>r.id===drag.targetRowId);
    if(!tr) return null;
    const snapMs = SNAP_MIN*60000;
    const newSMs = Math.round((drag.origStartMs+(drag.dx/hourPx)*3600000)/snapMs)*snapMs;
    const bx = msToX(newSMs);
    const bw = Math.max(msToX(drag.origEndMs)-msToX(drag.origStartMs), 8);
    return { left:rect.left+LABEL_W+bx-sl, top:rect.top+tr.y+2,
             width:bw, height:ROW_H-4, color:jobColor(drag.jobId),
             isSwitching:drag.targetRowId!==drag.origRowId };
  },[drag,rowPos,hourPx,msToX]);

  // ── Mouse down on block ─────────────────────────────────────────────────────
  const PROC_SEQ = ['printing','laminating','aging','rewinding','bag_making'];
  const onDown = useCallback((e,entry)=>{
    if(!isPlanner || entry.is_locked){ return; }
    e.preventDefault(); e.stopPropagation(); setTooltip(null);
    const origRow = entry.process==='aging'?'aging':`m-${entry.machine_id}`;
    // Earliest this block can start = end of the latest preceding activity for this job
    const procIdx = PROC_SEQ.indexOf(entry.process);
    const predecessors = entries.filter(x =>
      x.job_order_id===entry.job_order_id && PROC_SEQ.indexOf(x.process) < procIdx
    );
    const predecessorEndMs = predecessors.length
      ? Math.max(...predecessors.map(x=>toMs(x.end_time)))
      : null;
    setDrag({ entryId:entry.id, process:entry.process, jobId:entry.job_order_id,
      label:entry.job_number, origStartMs:toMs(entry.start_time), origEndMs:toMs(entry.end_time),
      origMachineId:entry.machine_id, origRowId:origRow, startX:e.clientX,
      dx:0, targetRowId:origRow, predecessorEndMs });
  },[entries, isPlanner]);

  useEffect(()=>{
    if(!drag) return;
    const onMove=e=>{
      const dx=e.clientX-drag.startX;
      const hr=rowAtY(e.clientY);
      const tr=(hr&&hr.proc===drag.process)?hr:null;
      setDrag(d=>({...d, dx, targetRowId:tr?tr.id:d.origRowId}));
    };
    const onUp=async e=>{
      const snapMs=SNAP_MIN*60000;
      let ns=Math.round((drag.origStartMs+(drag.dx/hourPx)*3600000)/snapMs)*snapMs;
      if(ns<nowMs) ns=Math.round(nowMs/snapMs)*snapMs;
      if(drag.predecessorEndMs && ns<drag.predecessorEndMs) ns=Math.round(drag.predecessorEndMs/snapMs)*snapMs;
      const tr=rowPos.find(r=>r.id===drag.targetRowId);
      const machId=tr?.machineId??null;
      const moved=Math.abs(drag.dx)>5||drag.targetRowId!==drag.origRowId;
      setDrag(null);
      if(moved) await onMoved(drag.entryId, new Date(ns).toISOString(), machId);
    };
    window.addEventListener('mousemove',onMove);
    window.addEventListener('mouseup',onUp);
    return()=>{ window.removeEventListener('mousemove',onMove); window.removeEventListener('mouseup',onUp); };
  },[drag,hourPx,nowMs,rowPos,rowAtY,onMoved]);

  // Close context menu on any click outside
  useEffect(()=>{
    if(!ctxMenu) return;
    const close = ()=>setCtxMenu(null);
    window.addEventListener('click', close);
    window.addEventListener('contextmenu', close);
    return()=>{ window.removeEventListener('click', close); window.removeEventListener('contextmenu', close); };
  },[ctxMenu]);

  const ZOOM = [{px:10,label:'12w'},{px:15,label:'8w'},{px:20,label:'6w'},{px:30,label:'4w'},{px:60,label:'2w'},{px:100,label:'1w'},{px:160,label:'3d'},{px:240,label:'1d'}];

  return (
    <div style={{position:'relative',userSelect:drag?'none':'auto'}}>

      {/* Controls */}
      <div style={{display:'flex',alignItems:'center',gap:8,marginBottom:10,flexWrap:'wrap'}}>
        <span style={{fontSize:12,fontWeight:600,color:'#4a5c70'}}>{t('scheduling.gantt.zoom')}</span>
        {ZOOM.map(z=>(
          <button key={z.px} className={`btn btn-sm ${hourPx===z.px?'btn-primary':'btn-secondary'}`}
            onClick={()=>setHourPx(z.px)}>{z.label}</button>
        ))}
        <button className="btn btn-ghost btn-sm" onClick={()=>{
          if(scrollRef.current) scrollRef.current.scrollLeft=Math.max(0,msToX(nowMs)-120);
        }}>⊙ {t('scheduling.gantt.today')}</button>
        <div style={{marginLeft:'auto',fontSize:12,color:'#8a9bb0'}}>
          ↔ {t('scheduling.gantt.dragHint')}
        </div>
      </div>

      {/* Drag banner */}
      {drag&&(
        <div style={{position:'fixed',top:64,left:'50%',transform:'translateX(-50%)',
          background:drag.targetRowId!==drag.origRowId?'#1565c0':'#37474f',
          color:'#fff',borderRadius:8,padding:'6px 16px',fontSize:13,fontWeight:600,
          zIndex:10001,pointerEvents:'none',boxShadow:'0 4px 16px rgba(0,0,0,.3)'}}>
          {drag.targetRowId!==drag.origRowId
            ?`→ ${rowPos.find(r=>r.id===drag.targetRowId)?.label||'…'}`
            :`⏱ ${drag.label}`}
        </div>
      )}

      {/* Ghost floating block */}
      {ghost&&(
        <div style={{position:'fixed',left:ghost.left,top:ghost.top,width:ghost.width,height:ghost.height,
          background:ghost.color,borderRadius:5,border:ghost.isSwitching?'2px dashed #fff':'2px solid rgba(255,255,255,.5)',
          zIndex:10000,pointerEvents:'none',display:'flex',alignItems:'center',padding:'0 6px',
          boxShadow:'0 6px 24px rgba(0,0,0,.35)',opacity:.92}}>
          <span style={{fontSize:10,fontWeight:700,color:'#fff',textShadow:'0 1px 2px rgba(0,0,0,.4)',
            whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}}>
            {drag?.label}{ghost.isSwitching?' ⇄':''}
          </span>
        </div>
      )}

      {/* Chart */}
      <div ref={chartRef} onClick={()=>setSelectedJobId(null)}
        style={{display:'flex',border:'1px solid #e0e8f2',borderRadius:8,overflow:'hidden',background:'#fff'}}>

        {/* Left labels */}
        <div style={{width:LABEL_W,flexShrink:0,borderRight:'2px solid #dde5f0',background:'#f4f7fb',zIndex:2}}>
          <div style={{height:RULER_H,borderBottom:'2px solid #dde5f0',display:'flex',alignItems:'center',
            paddingLeft:12,fontSize:11,fontWeight:700,color:'#4a5c70',textTransform:'uppercase',letterSpacing:'.5px'}}>
            {t('scheduling.gantt.resource')}
          </div>
          {rowPos.map((r,i)=>{
            const isTgt  = drag&&drag.targetRowId===r.id&&r.proc===drag.process;
            const isSwitch = isTgt&&drag.targetRowId!==drag.origRowId;
            return(
              <div key={i} style={{height:r.h,display:'flex',alignItems:'center',
                padding:r.type==='header'?'0 8px':'0 8px 0 18px',
                borderBottom:'1px solid #e8ecf2',
                background:isSwitch?'#dceeff':r.type==='header'?'#e8eef8':'#fff',
                fontSize:r.type==='header'?11:12,fontWeight:r.type==='header'?700:isSwitch?700:500,
                color:r.type==='header'?'#1a3a5c':'#2a3a4a',
                textTransform:r.type==='header'?'uppercase':'none',
                letterSpacing:r.type==='header'?'.4px':0,
                borderLeft:isSwitch?'3px solid #1565c0':'3px solid transparent',
                transition:'background .08s',boxSizing:'border-box'}}>
                {isSwitch?<strong>{r.label}</strong>:r.label}
              </div>
            );
          })}
        </div>

        {/* Timeline */}
        <div ref={scrollRef} style={{flex:1,overflowX:'auto',overflowY:'hidden'}}>
          <div style={{width:totalW,position:'relative'}}>

            {/* Ruler: days on top, hour marks below */}
            <div style={{height:RULER_H,borderBottom:'2px solid #dde5f0',position:'relative',background:'#f4f7fb'}}>
              {/* Day bands */}
              {days.map(d=>{
                const x=msToX(d.ms); const isSun=new Date(d.ms).getDay()===0;
                return(
                  <div key={d.ms} style={{position:'absolute',left:x,top:0,bottom:0,
                    borderLeft:`1px solid ${isSun?'#ffcdd2':'#dde5f0'}`,
                    paddingLeft:4,display:'flex',flexDirection:'column',justifyContent:'center',
                    fontSize:11,fontWeight:600,whiteSpace:'nowrap',
                    color:isSun?'#e53935':'#4a5c70',
                    background:isSun?'rgba(229,57,53,.04)':'transparent',
                    pointerEvents:'none'}}>
                    {isSun&&<span style={{fontSize:9}}>🚫</span>}
                    {d.label}
                  </div>
                );
              })}
              {/* Hour tick labels — only when zoomed to 1-week or closer */}
              {hourPx >= HOUR_LINE_THRESHOLD && Array.from(
                {length: Math.ceil((viewEnd - viewStart) / 3600000)}, (_, i) => {
                  const ms = viewStart + i * 3600000;
                  const h  = new Date(ms).getHours();
                  if (h === 0) return null; // midnight already covered by day label
                  if (hourPx < 160 && h % 6 !== 0) return null; // at 1w zoom show only 06/12/18
                  return (
                    <div key={ms} style={{position:'absolute',left:msToX(ms),bottom:3,
                      fontSize:9,color:'#9aadbe',paddingLeft:2,whiteSpace:'nowrap',pointerEvents:'none'}}>
                      {String(h).padStart(2,'0')}:00
                    </div>
                  );
                }
              )}
              {/* Now marker */}
              <div style={{position:'absolute',left:msToX(nowMs)+2,top:4,fontSize:9,
                color:'#1a6bbf',fontWeight:700,zIndex:2}}>{t('scheduling.legendNow').toUpperCase()}▼</div>
            </div>

            {/* Grid + blocks */}
            <div style={{position:'relative'}}>
              {/* Sunday shading */}
              {days.filter(d=>new Date(d.ms).getDay()===0).map(d=>(
                <div key={d.ms} style={{position:'absolute',left:msToX(d.ms),top:0,bottom:0,
                  width:hourPx*24,background:'rgba(229,57,53,.05)',
                  borderLeft:'1px dashed #ef9a9a',pointerEvents:'none',zIndex:0}}/>
              ))}
              {/* 6-hour gridlines (always visible) */}
              {Array.from({length:Math.ceil((viewEnd-viewStart)/3600000/6)},(_,i)=>{
                const ms=viewStart+i*6*3600000;
                return<div key={ms} style={{position:'absolute',left:msToX(ms),top:0,bottom:0,
                  borderLeft:i%4===0?'1px solid #dde5f0':'1px dashed #eef2f7',pointerEvents:'none'}}/>;
              })}
              {/* 1-hour gridlines — only when zoomed to 1-week or closer */}
              {hourPx >= HOUR_LINE_THRESHOLD && Array.from(
                {length: Math.ceil((viewEnd-viewStart)/3600000)}, (_,i) => {
                  const ms = viewStart + i*3600000;
                  if (new Date(ms).getHours() % 6 === 0) return null; // already drawn above
                  return <div key={`h${ms}`} style={{position:'absolute',left:msToX(ms),top:0,bottom:0,
                    borderLeft:'1px solid rgba(0,0,0,.05)',pointerEvents:'none'}}/>;
                }
              )}
              {/* Now line */}
              <div style={{position:'absolute',left:msToX(nowMs),top:0,bottom:0,
                borderLeft:'2px solid #1a6bbf',pointerEvents:'none',zIndex:5}}/>

              {/* Row backgrounds + blocks */}
              {rowPos.map((row,ri)=>{
                const isTgt   = drag&&drag.targetRowId===row.id&&row.proc===drag.process;
                const isSwitch= isTgt&&drag.targetRowId!==drag.origRowId;
                const rowEntries = entryMap[row.id]||[];
                return(
                  <div key={ri} style={{position:'absolute',top:row.y-RULER_H,left:0,right:0,height:row.h,
                    borderBottom:'1px solid #eef2f7',
                    background:isSwitch?'rgba(21,101,192,.07)':
                      row.type==='header'?'rgba(26,58,92,.03)':
                      ri%2===0?'#fff':'#fafbfd',
                    borderLeft:isSwitch?'2px dashed #1565c0':'none',
                    transition:'background .08s',boxSizing:'border-box'}}>

                    {row.type==='row'&&rowEntries.map(e=>{
                      const sMs=toMs(e.start_time), eMs=toMs(e.end_time);
                      const isDragging=drag?.entryId===e.id;
                      const x=msToX(sMs), w=Math.max(msToX(eMs)-x,6);
                      const atRisk=e.job_status==='at_risk';
                      const agingWarn=warnJobIds.has(e.job_order_id)&&e.process==='aging';
                      const STATUS_COLOR={pending:'#1565c0',at_risk:'#b71c1c',in_progress:'#1b5e20',completed:'#455a64'};
                      const color=STATUS_COLOR[e.job_status]||jobColor(e.job_order_id);
                      const startLabel=new Date(sMs).toLocaleString('en-GB',{weekday:'short',hour:'2-digit',minute:'2-digit'});
                      const durLabel=fmtDur(sMs,eMs);
                      const isSelected=selectedJobId===e.job_order_id;
                      const isDimmed=selectedJobId!==null&&!isSelected;
                      return(
                        <div key={e.id}
                          onMouseDown={ev=>onDown(ev,e)}
                          onClick={ev=>{ ev.stopPropagation(); setSelectedJobId(id=>id===e.job_order_id?null:e.job_order_id); }}
                          onDoubleClick={ev=>{ ev.preventDefault(); ev.stopPropagation(); if(isPlanner) onLock(e.id,!e.is_locked); }}
                          onContextMenu={ev=>{ ev.preventDefault(); ev.stopPropagation();
                            if(isPlanner) setCtxMenu({x:ev.clientX, y:ev.clientY, entryId:e.id, is_locked:e.is_locked}); }}
                          onMouseEnter={ev=>!drag&&setTooltip({e,cx:ev.clientX,cy:ev.clientY})}
                          onMouseLeave={()=>setTooltip(null)}
                          onMouseMove={ev=>!drag&&setTooltip(t=>t?{...t,cx:ev.clientX,cy:ev.clientY}:null)}
                          style={{position:'absolute',left:x,top:2,height:ROW_H-4,width:w,
                            borderRadius:3,background:color,
                            opacity:isDragging?.22:isDimmed?.25:1,
                            outline:isSelected?'2px solid #fff':'none',
                            outlineOffset:1,
                            border:isDragging?'1px dashed rgba(255,255,255,.5)':
                              atRisk?'2px solid #e53935':
                              agingWarn?'2px solid #fb8c00':
                              e.is_locked?'2px solid #ffd600':'1px solid rgba(0,0,0,.15)',
                            cursor:e.is_locked?'not-allowed':'grab',
                            overflow:'hidden',display:'flex',flexDirection:'column',
                            justifyContent:'center',padding:'0 5px',
                            zIndex:isDragging?1:e.is_locked?3:2,
                            boxShadow:isDragging?'none':'0 1px 2px rgba(0,0,0,.12)'}}>
                          {/* At-risk stripe */}
                          {atRisk&&<div style={{position:'absolute',inset:0,borderRadius:3,
                            background:'repeating-linear-gradient(45deg,transparent,transparent 4px,rgba(229,57,53,.22) 4px,rgba(229,57,53,.22) 7px)',
                            pointerEvents:'none',zIndex:0}}/>}
                          {w>28&&<>
                            <span style={{position:'relative',zIndex:1,fontSize:9,fontWeight:700,
                              color:'#fff',textShadow:'0 1px 2px rgba(0,0,0,.5)',
                              whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',lineHeight:1.2}}>
                              {e.job_number}{e.is_locked?' 🔒':''}{atRisk?' ⚠️':agingWarn?' 🟠':''}
                            </span>
                            {w>50&&<span style={{position:'relative',zIndex:1,fontSize:8,
                              color:'rgba(255,255,255,.85)',textShadow:'0 1px 2px rgba(0,0,0,.4)',
                              whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',lineHeight:1.2}}>
                              {startLabel} · {durLabel}
                            </span>}
                          </>}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
              <div style={{height:totalH}}/>
            </div>
          </div>
        </div>
      </div>

      {/* Right-click context menu */}
      {ctxMenu&&(
        <div onContextMenu={ev=>ev.preventDefault()}
          style={{position:'fixed',left:ctxMenu.x,top:ctxMenu.y,
            background:'#fff',border:'1px solid #dde5f0',borderRadius:7,
            boxShadow:'0 4px 20px rgba(0,0,0,.18)',zIndex:10002,overflow:'hidden',minWidth:150}}>
          <button
            onClick={ev=>{ ev.stopPropagation();
              onLock(ctxMenu.entryId, !ctxMenu.is_locked); setCtxMenu(null); }}
            style={{display:'flex',alignItems:'center',gap:8,width:'100%',padding:'10px 14px',
              background:'none',border:'none',cursor:'pointer',fontSize:13,fontWeight:600,
              color:'#1e2a3a',textAlign:'left'}}
            onMouseEnter={e=>e.currentTarget.style.background='#f0f4f8'}
            onMouseLeave={e=>e.currentTarget.style.background='none'}>
            {ctxMenu.is_locked ? `🔓 ${t('scheduling.gantt.unlockEntry')}` : `🔒 ${t('scheduling.gantt.lockEntry')}`}
          </button>
        </div>
      )}

      {/* Hover tooltip (info only, no lock button — use right-click instead) */}
      {tooltip&&!drag&&!ctxMenu&&(
        <div style={{position:'fixed',left:tooltip.cx+16,top:tooltip.cy-8,
          background:'#1e2a3a',color:'#fff',borderRadius:8,padding:'10px 14px',
          fontSize:12,zIndex:9999,boxShadow:'0 4px 20px rgba(0,0,0,.3)',
          pointerEvents:'none',minWidth:190,maxWidth:260}}>
          <div style={{fontWeight:700,marginBottom:3}}>{tooltip.e.job_number}</div>
          <div style={{opacity:.75,marginBottom:6}}>{tooltip.e.product_code}</div>
          <div style={{borderTop:'1px solid rgba(255,255,255,.15)',paddingTop:6}}>
            <div>📍 {PROC_LABEL[tooltip.e.process]}</div>
            <div>🕐 {new Date(tooltip.e.start_time).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}</div>
            <div>🏁 {new Date(tooltip.e.end_time).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'})}</div>
            <div>⏱ {fmtDur(toMs(tooltip.e.start_time),toMs(tooltip.e.end_time))}</div>
            {tooltip.e.machine_name&&<div>🏭 {tooltip.e.machine_name}</div>}
            {tooltip.e.due_date&&<div style={{color:tooltip.e.job_status==='at_risk'?'#ff8a80':'#a5d6a7'}}>
              📅 {t('scheduling.gantt.due')}: {tooltip.e.due_date}{tooltip.e.job_status==='at_risk'?' ⚠️':''}
            </div>}
            {tooltip.e.is_locked
              ? <div style={{color:'#ffd600',marginTop:4}}>🔒 {t('scheduling.gantt.lockedHint')}</div>
              : <div style={{opacity:.5,fontSize:11,marginTop:4}}>↔ {t('scheduling.gantt.moveHint')}</div>}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Scheduling page ────────────────────────────────────────────────────────────
export default function Scheduling() {
  const { t } = useTranslation();
  const { isPlanner } = useAuth();
  const PROC_LABEL = Object.fromEntries(PROC_ORDER.map(p => [p, `${PROC_ICON[p]} ${t(`process.${PROC_I18N_KEY[p]}`)}`]));
  const [entries,       setEntries]       = useState([]);
  const [agingWarnings, setAgingWarnings] = useState([]);
  const [machines,      setMachines]      = useState([]);
  const [jobs,          setJobs]          = useState([]);
  const [maxRolls,      setMaxRolls]      = useState(144);
  const [loading,       setLoading]       = useState(false);
  const [view,          setView]          = useState('gantt');
  const [listDrag,      setListDrag]      = useState(null); // { entryId, process }
  const [listDropTarget,setListDropTarget]= useState(null); // { machineKey, insertIdx }

  const [genMsg, setGenMsg] = useState(null);

  const load = useCallback(async()=>{
    setLoading(true);
    try{
      const [s,m,j,cfg]=await Promise.all([api.getSchedule(),api.getMachines(),api.getJobs(),api.getConfig()]);
      setEntries(s.entries||[]); setAgingWarnings(s.agingWarnings||[]);
      setMachines(m); setJobs(j); setMaxRolls(cfg.aging_max_rolls);
      return { entries: s.entries||[], jobs: j };
    } finally { setLoading(false); }
  },[]);

  useEffect(()=>{ load(); },[load]);

  const handleGenerate = async()=>{
    if(!confirm(t('scheduling.confirmRegenerate'))) return;
    setLoading(true); setGenMsg(null);
    try{
      await api.genSchedule();
      const result = await load();
      if ((result?.entries?.length||0) === 0) {
        setGenMsg((result?.jobs?.length||0) === 0 ? t('scheduling.genNoJobs') : t('scheduling.genNothingToDo'));
      }
    }
    finally{ setLoading(false); }
  };

  const handleMoved = useCallback(async(eid,newTime,machId)=>{
    try{ await api.moveEntry(eid,newTime,machId); await load(); }
    catch(e){ alert(t('scheduling.moveFailed', { msg: e.message })); }
  },[load, t]);

  const handleLock = useCallback(async(eid,val)=>{
    await api.lockEntry(eid,val?1:0); load();
  },[load]);

  const atRiskJobs  = [...new Set(entries.filter(e=>e.job_status==='at_risk').map(e=>e.job_number))];
  const lockedCount = entries.filter(e=>e.is_locked).length;

  // List view: group by job then by process
  const listGroups = useMemo(()=>{
    const g={};
    [...entries].sort((a,b)=>a.job_order_id-b.job_order_id||(PROC_ORDER.indexOf(a.process)-PROC_ORDER.indexOf(b.process)))
      .forEach(e=>{
        if(!g[e.job_order_id]) g[e.job_order_id]={ job_number:e.job_number, due_date:e.due_date,
          product_code:e.product_code, status:e.job_status, entries:[] };
        g[e.job_order_id].entries.push(e);
      });
    return Object.values(g);
  },[entries]);

  const fmtCell = s => new Date(s).toLocaleString('en-GB',{day:'2-digit',month:'short',hour:'2-digit',minute:'2-digit'});

  // By-process view: group by process → machine, rows sorted by start time
  const procGroups = useMemo(()=>
    PROC_ORDER.map(proc=>{
      const procEntries = [...entries].filter(e=>e.process===proc);
      if(!procEntries.length) return null;
      // collect distinct machines preserving order by first start time
      const machineMap = {};
      procEntries.sort((a,b)=>toMs(a.start_time)-toMs(b.start_time)).forEach(e=>{
        const key = e.machine_id ?? 'none';
        const label = e.machine_name || PROC_LABEL.aging;
        if(!machineMap[key]) machineMap[key]={ machineId:key, label, entries:[] };
        machineMap[key].entries.push(e);
      });
      return { proc, label:PROC_LABEL[proc], machines:Object.values(machineMap) };
    }).filter(Boolean)
  ,[entries, PROC_LABEL]);

  const statusBadge = e => {
    if (new Date(e.end_time)<new Date()) return <span className="badge badge-completed">{t('status.done')}</span>;
    if (new Date(e.start_time)<=new Date()) return <span className="badge badge-in_progress">{t('status.running')}</span>;
    return <span className="badge badge-pending">{t('status.pending')}</span>;
  };

  return(
    <div>
      {/* Header */}
      <div className="toolbar">
        <h2 style={{fontSize:19,fontWeight:700,color:'#1a3a5c'}}>{t('scheduling.title')}</h2>
        {atRiskJobs.length>0&&(
          <div className="warn-chip">⚠️ {t('scheduling.atRiskChip', { count: atRiskJobs.length, names: atRiskJobs.slice(0,3).join(', ') + (atRiskJobs.length>3?'…':'') })}</div>
        )}
        {agingWarnings.length>0&&(
          <div className="warn-chip" style={{background:'#fff3e0',color:'#e65100',borderColor:'#ffcc80'}}>
            🏠 {t('scheduling.agingChip', { max: maxRolls })}
          </div>
        )}
        <div className="toolbar-gap"/>
        <div style={{display:'flex',gap:3,background:'#e8ecf2',borderRadius:6,padding:3}}>
          <button className={`btn btn-sm ${view==='gantt'      ?'btn-primary':'btn-secondary'}`} onClick={()=>setView('gantt')}>📅 {t('scheduling.viewGantt')}</button>
          <button className={`btn btn-sm ${view==='list'       ?'btn-primary':'btn-secondary'}`} onClick={()=>setView('list')}>📋 {t('scheduling.viewList')}</button>
          <button className={`btn btn-sm ${view==='by-process' ?'btn-primary':'btn-secondary'}`} onClick={()=>setView('by-process')}>🏭 {t('scheduling.viewByProcess')}</button>
        </div>
        {isPlanner && (
          <button className="btn btn-success" onClick={handleGenerate} disabled={loading}>
            {loading?'⏳ …':`▶ ${t('scheduling.generate')}`}
          </button>
        )}
        <button className="btn btn-secondary btn-sm" onClick={load} disabled={loading}>🔄</button>
      </div>

      {/* Stats */}
      <div style={{display:'flex',gap:10,marginBottom:16,flexWrap:'wrap'}}>
        {[
          {label:t('scheduling.statScheduled'), val:new Set(entries.map(e=>e.job_order_id)).size, color:'#1565c0'},
          {label:t('scheduling.statEntries'),   val:entries.length,      color:'#2e7d32'},
          {label:t('scheduling.statAtRisk'),    val:atRiskJobs.length,   color:atRiskJobs.length?'#c62828':'#2e7d32'},
          {label:t('scheduling.statLocked'),    val:lockedCount,         color:'#f57f17'},
        ].map(s=>(
          <div key={s.label} className="card" style={{flex:'1 1 120px',padding:'12px 16px'}}>
            <div style={{fontSize:22,fontWeight:700,color:s.color}}>{s.val}</div>
            <div style={{fontSize:11,color:'#6b7c93'}}>{s.label}</div>
          </div>
        ))}
      </div>

      {/* Empty state */}
      {!loading&&entries.length===0&&(
        <div className="card"><div className="empty">
          <div style={{fontSize:48,marginBottom:8}}>📅</div>
          <p style={{marginBottom:12}}>{t('scheduling.emptyTitle')}</p>
          {genMsg && <p style={{marginBottom:12,color:'#e65100',fontWeight:600,fontSize:13}}>ℹ️ {genMsg}</p>}
          {isPlanner && <button className="btn btn-success" onClick={handleGenerate}>▶ {t('scheduling.generateSchedule')}</button>}
        </div></div>
      )}

      {/* Gantt */}
      {!loading&&entries.length>0&&view==='gantt'&&(
        <div className="card" style={{padding:16}}>
          <div style={{display:'flex',gap:12,marginBottom:10,fontSize:11,color:'#4a5c70',flexWrap:'wrap',alignItems:'center'}}>
            <strong style={{fontSize:11}}>{t('scheduling.legendStatus')}</strong>
            {[['#1565c0',t('status.pending')],['#1b5e20',t('status.in_progress')],['#b71c1c',t('status.at_risk')],['#455a64',t('status.completed')]].map(([c,l])=>(
              <span key={l} style={{display:'flex',alignItems:'center',gap:4}}>
                <span style={{display:'inline-block',width:12,height:12,borderRadius:2,background:c,flexShrink:0}}/>
                {l}
              </span>
            ))}
            <span style={{marginLeft:4,borderLeft:'1px solid #dde5f0',paddingLeft:12,display:'flex',gap:12,flexWrap:'wrap'}}>
              <span>⚠️ {t('scheduling.legendAtRisk')}</span>
              <span>🟠 {t('scheduling.legendAging')}</span>
              <span>🔒 {t('scheduling.legendLocked')}</span>
              <span style={{color:'#e53935'}}>🚫 {t('scheduling.legendSunday')}</span>
              <span style={{color:'#1a6bbf'}}>│ {t('scheduling.legendNow')}</span>
            </span>
          </div>
          <GanttChart entries={entries} agingWarnings={agingWarnings}
            machines={machines} onMoved={handleMoved} onLock={handleLock}/>
          <p style={{fontSize:11,color:'#aaa',marginTop:8}}>{t('scheduling.ganttCaption')}</p>
        </div>
      )}

      {/* List view */}
      {!loading&&entries.length>0&&view==='list'&&(
        <div>
          {listGroups.map(g=>(
            <div key={g.job_number} className="card" style={{marginBottom:10,
              borderLeft:`4px solid ${g.status==='at_risk'?'#c62828':'#1a6bbf'}`}}>
              <div className="card-header" style={{background:g.status==='at_risk'?'#fdecea':'#f4f8ff'}}>
                <span style={{fontWeight:700,fontSize:14}}>{g.job_number}</span>
                <span style={{marginLeft:12,color:'#4a5c70'}}>{g.product_code}</span>
                <div style={{flex:1}}/>
                <span style={{fontSize:12}}>{t('scheduling.due')}: <strong style={{color:g.status==='at_risk'?'#c62828':'inherit'}}>{g.due_date}</strong></span>
                {g.status==='at_risk'&&<span className="badge badge-at_risk" style={{marginLeft:8}}>⚠️ {t('status.at_risk')}</span>}
              </div>
              <div className="tbl-wrap">
                <table>
                  <thead><tr>
                    <th>{t('scheduling.colProcess')}</th><th>{t('scheduling.colMachine')}</th><th>{t('scheduling.colStart')}</th><th>{t('scheduling.colEnd')}</th><th>{t('scheduling.colDuration')}</th><th>{t('scheduling.colStatus')}</th><th>{t('scheduling.colLock')}</th>
                  </tr></thead>
                  <tbody>
                    {g.entries.map(e=>(
                      <tr key={e.id} style={{background:e.is_locked?'#fffde7':'inherit'}}>
                        <td style={{fontWeight:600}}>{PROC_LABEL[e.process]}</td>
                        <td>{e.machine_name||<span className="text-muted">—</span>}</td>
                        <td style={{fontSize:12,fontFamily:'monospace'}}>{fmtCell(e.start_time)}</td>
                        <td style={{fontSize:12,fontFamily:'monospace'}}>{fmtCell(e.end_time)}</td>
                        <td>{fmtDur(toMs(e.start_time),toMs(e.end_time))}</td>
                        <td>{statusBadge(e)}</td>
                        <td>
                          {isPlanner && (
                            <button className={`btn btn-sm ${e.is_locked?'btn-warning':'btn-ghost'}`}
                              onClick={()=>handleLock(e.id,!e.is_locked)}>
                              {e.is_locked?`🔒 ${t('scheduling.locked')}`:`🔓 ${t('scheduling.lock')}`}
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* By Process view */}
      {!loading&&entries.length>0&&view==='by-process'&&(
        <div>
          {procGroups.map(g=>{
            const totalEntries = g.machines.reduce((s,m)=>s+m.entries.length,0);
            return(
            <div key={g.proc} className="card" style={{marginBottom:10,borderLeft:'4px solid #1a6bbf'}}>
              <div className="card-header" style={{background:'#f4f8ff'}}>
                <span style={{fontWeight:700,fontSize:14}}>{g.label}</span>
                <span style={{marginLeft:10,fontSize:12,color:'#4a5c70'}}>
                  {t('scheduling.machineCount', { count: g.machines.length })} · {t('scheduling.activityCount', { count: totalEntries })}
                </span>
              </div>
              <div style={{padding:'8px 12px',display:'flex',flexDirection:'column',gap:10}}>
                {g.machines.map(m=>(
                  <div key={m.machineId} style={{border:'1px solid #e0e8f2',borderRadius:6,overflow:'hidden'}}>
                    <div style={{background:'#eef3fa',padding:'6px 12px',fontWeight:600,fontSize:12,color:'#2c4a6e',
                      display:'flex',alignItems:'center',gap:8}}>
                      🏭 {m.label}
                      <span style={{fontWeight:400,color:'#6a7f99'}}>{t('scheduling.jobCount', { count: m.entries.length })}</span>
                    </div>
                    <div className="tbl-wrap">
                      <table>
                        <thead><tr>
                          <th style={{width:24}}/>
                          <th>{t('jobOrders.colJobNumber')}</th><th>{t('scheduling.colStart')}</th><th>{t('scheduling.colEnd')}</th><th>{t('scheduling.colDuration')}</th><th>{t('scheduling.colStatus')}</th><th>{t('scheduling.colLock')}</th>
                        </tr></thead>
                        <tbody
                          onDragOver={ev=>{
                            ev.preventDefault();
                            // detect drop at end of this machine's list
                            const rect=ev.currentTarget.getBoundingClientRect();
                            if(ev.clientY>rect.bottom-10)
                              setListDropTarget({machineKey:m.machineId,insertIdx:m.entries.length});
                          }}
                          onDrop={async ev=>{
                            ev.preventDefault();
                            if(!listDrag||listDrag.process!==g.proc) return;
                            const tgt=listDropTarget;
                            setListDrag(null); setListDropTarget(null);
                            if(!tgt||tgt.machineKey!==m.machineId) return;
                            const machEntries=m.entries.filter(e=>e.id!==listDrag.entryId);
                            const prev=machEntries[tgt.insertIdx-1];
                            const newStartMs=prev?toMs(prev.end_time):Date.now();
                            const newMachId=m.machineId==='none'?null:Number(m.machineId);
                            await handleMoved(listDrag.entryId,new Date(newStartMs).toISOString(),newMachId);
                          }}>
                          {m.entries.map((e,ei)=>{
                            const isDraggingThis=listDrag?.entryId===e.id;
                            const showDropLine=listDropTarget?.machineKey===m.machineId&&listDropTarget?.insertIdx===ei;
                            return(
                              <React.Fragment key={e.id}>
                                {showDropLine&&<tr><td colSpan={7} style={{padding:0,height:3,background:'#1565c0'}}/></tr>}
                                <tr
                                  draggable={!e.is_locked && isPlanner}
                                  onDragStart={ev=>{
                                    ev.dataTransfer.effectAllowed='move';
                                    setListDrag({entryId:e.id,process:e.process});
                                  }}
                                  onDragEnd={()=>{ setListDrag(null); setListDropTarget(null); }}
                                  onDragOver={ev=>{
                                    ev.preventDefault(); ev.stopPropagation();
                                    const rect=ev.currentTarget.getBoundingClientRect();
                                    const insertIdx=ev.clientY<rect.top+rect.height/2?ei:ei+1;
                                    setListDropTarget({machineKey:m.machineId,insertIdx});
                                  }}
                                  onDrop={async ev=>{
                                    ev.preventDefault(); ev.stopPropagation();
                                    if(!listDrag||listDrag.process!==g.proc) return;
                                    const rect=ev.currentTarget.getBoundingClientRect();
                                    const insertIdx=ev.clientY<rect.top+rect.height/2?ei:ei+1;
                                    setListDrag(null); setListDropTarget(null);
                                    const machEntries=m.entries.filter(x=>x.id!==listDrag.entryId);
                                    const prev=machEntries[insertIdx-1];
                                    const newStartMs=prev?toMs(prev.end_time):Date.now();
                                    const newMachId=m.machineId==='none'?null:Number(m.machineId);
                                    await handleMoved(listDrag.entryId,new Date(newStartMs).toISOString(),newMachId);
                                  }}
                                  style={{
                                    background:isDraggingThis?'#e3f0fb':e.is_locked?'#fffde7':e.job_status==='at_risk'?'#fff5f5':'inherit',
                                    opacity:isDraggingThis?.4:1,
                                    cursor:e.is_locked?'not-allowed':'grab',
                                  }}>
                                  <td style={{color:'#aaa',fontSize:13,paddingRight:2}}>{e.is_locked?'🔒':'⠿'}</td>
                                  <td style={{fontWeight:600}}>
                                    {e.job_number}
                                    {e.job_status==='at_risk'&&<span className="badge badge-at_risk" style={{marginLeft:6}}>⚠️</span>}
                                  </td>
                                  <td style={{fontSize:12,fontFamily:'monospace'}}>{fmtCell(e.start_time)}</td>
                                  <td style={{fontSize:12,fontFamily:'monospace'}}>{fmtCell(e.end_time)}</td>
                                  <td>{fmtDur(toMs(e.start_time),toMs(e.end_time))}</td>
                                  <td>{statusBadge(e)}</td>
                                  <td>
                                    {isPlanner && (
                                      <button className={`btn btn-sm ${e.is_locked?'btn-warning':'btn-ghost'}`}
                                        onClick={()=>handleLock(e.id,!e.is_locked)}>
                                        {e.is_locked?`🔒 ${t('scheduling.locked')}`:`🔓 ${t('scheduling.lock')}`}
                                      </button>
                                    )}
                                  </td>
                                </tr>
                                {listDropTarget?.machineKey===m.machineId&&listDropTarget?.insertIdx===ei+1&&ei===m.entries.length-1&&
                                  <tr><td colSpan={7} style={{padding:0,height:3,background:'#1565c0'}}/></tr>}
                              </React.Fragment>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          );})}
        </div>
      )}
    </div>
  );
}
