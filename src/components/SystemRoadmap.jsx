import React from 'react';

const PHASES = [
  {
    tag: 'P0', title: 'เก็บบ้านให้เรียบร้อย',
    status: 'done', statusLabel: 'เสร็จแล้ว',
    duration: '2–4 วัน',
    goal: 'ทำให้แอปที่ใช้อยู่ตอนนี้ถูกต้องและปลอดภัยพอที่จะใช้งานต่อเนื่อง ระหว่างที่พัฒนาเฟสถัดไป',
    tasks: [
      'แก้ปุ่มจัดลำดับที่บันทึกไม่ติด (บั๊กลำดับ route)',
      'แก้เงื่อนไขป้องกันที่ตายไป ทำให้เลื่อนงานเร็วเกินไปได้',
      'แก้วันที่นำเข้า Excel ที่คลาดเคลื่อนไป 1 วัน',
      'ตั้งเวลาของ container ให้ตรงเวลาไทย',
      'บันทึกข้อมูลให้ปลอดภัยเมื่อปิด/รีสตาร์ทแอป',
      'จำกัดขนาดไฟล์อัปโหลด และรัน container ด้วยสิทธิ์ผู้ใช้ทั่วไป',
    ],
  },
  {
    tag: 'P1', title: 'รากฐาน',
    status: 'done', statusLabel: 'เสร็จแล้ว',
    duration: '30–40 วัน',
    goal: 'เปลี่ยนฐานข้อมูลและภาษาที่ใช้เขียนให้ตรงมาตรฐาน ERP โดยมีชุดทดสอบอัตโนมัติยืนยันว่าไม่มีอะไรพังระหว่างทาง',
    tasks: [
      'เขียนชุดทดสอบอัตโนมัติตรึงพฤติกรรมการจัดตารางปัจจุบันไว้',
      'ย้ายฐานข้อมูลจากไฟล์เดี่ยวไปเป็น PostgreSQL',
      'เขียนฝั่ง backend ใหม่ด้วย TypeScript',
      'ทำให้รายการในตารางมี ID คงที่แม้จัดตารางใหม่',
      'ย้ายกฎที่ฝังไว้ในโค้ด (เพดานบ่ม, ปฏิทินทำงาน) ไปเป็นค่าตั้งค่า',
      'บังคับใช้เพดานการบ่มจริง ไม่ใช่แค่เตือน',
      'เพิ่มจุดตรวจสุขภาพระบบและ API ที่มีเลขเวอร์ชัน',
    ],
  },
  {
    tag: 'P2', title: 'เข้าเครือข่ายบริษัท',
    status: 'done', statusLabel: 'เสร็จแล้ว',
    duration: '10–16 วัน',
    goal: 'ให้เข้าใช้งานผ่านระบบล็อกอินของบริษัทและเกตเวย์เว็บกลาง พร้อมการ deploy อัตโนมัติ',
    tasks: [
      'บังคับล็อกอินของบริษัท (JWT) แยกสิทธิ์ผู้วางแผน/ผู้ดูอย่างเดียว',
      'ให้บริการผ่านเกตเวย์เว็บกลางที่ปลอดภัย (HTTPS)',
      'ทำ build และ deploy อัตโนมัติทุกครั้งที่แก้โค้ด',
      'ย้ายไปใช้โครงเซิร์ฟเวอร์จริงพร้อมระบบสำรองข้อมูล',
    ],
  },
  {
    tag: 'P3', title: 'เชื่อมต่อแบบ Event-driven',
    status: 'pending', statusLabel: 'ยังไม่เริ่ม',
    duration: '20–30 วัน',
    goal: 'รับคำสั่งผลิตจาก ERP อัตโนมัติ และแจ้งความเปลี่ยนแปลงตารางให้ระบบอื่นแบบเรียลไทม์',
    tasks: [
      'รับคำสั่งผลิตใหม่อัตโนมัติ แทนการอัปโหลด Excel',
      'แจ้งระบบอื่นอัตโนมัติเมื่อตารางเปลี่ยน',
      'รับสัญญาณเริ่ม/จบงานจริงจากเครื่องจักร มาปรับตารางอัตโนมัติ',
      'ซิงก์รายชื่อเครื่องจักรจากโมดูลซ่อมบำรุง (ถ้ามี)',
      'เลิกใช้การนำเข้า Excel ด้วยมือ เมื่อระบบอัตโนมัติเสถียรแล้ว',
    ],
  },
  {
    tag: 'P4', title: 'การมองเห็นระบบ',
    status: 'pending', statusLabel: 'ยังไม่เริ่ม',
    duration: '10–16 วัน',
    goal: 'ทำให้ทีมปฏิบัติการเห็นปัญหาก่อนที่ผู้ใช้จะต้องแจ้งเข้ามาเอง',
    tasks: [
      'เพิ่มการติดตามคำขอแบบ end-to-end',
      'เพิ่มตัวชี้วัดประสิทธิภาพและสุขภาพระบบ',
      'เพิ่มแดชบอร์ดตรวจสอบพร้อมระบบแจ้งเตือน',
    ],
  },
  {
    tag: 'P5', title: 'ปรับปรุงหน้าจอผู้ใช้',
    status: 'pending', statusLabel: 'ยังไม่เริ่ม',
    duration: '20–30 วัน · ทำคู่ขนานกับ P2–P4',
    goal: 'สร้างหน้าจอใหม่ด้วยเทคโนโลยีเดียวกับ ERP ส่วนอื่น โดยไม่เสียฟีเจอร์ที่มีอยู่',
    tasks: [
      'สร้างมุมมองตาราง (Gantt) ใหม่บนเฟรมเวิร์กหน้าจอตัวใหม่',
      'เปลี่ยนไปใช้วิธีโหลด/แคชข้อมูลแบบเดียวกับระบบอื่น',
      'รวมเข้ากับเมนูและหน้าตากลางของ ERP',
      'แสดงความคืบหน้าจริงเทียบกับแผนแบบเรียลไทม์บนตาราง',
    ],
  },
];

const DECISIONS = [
  'จะใช้ Kafka topic/schema ไหนรับคำสั่งผลิตเข้าระบบจัดตาราง?',
  'ใครเป็นเจ้าของข้อมูลเครื่องจักร — ระบบจัดตารางเองหรือโมดูลซ่อมบำรุง?',
  'รูปแบบสิทธิ์ 2 ระดับ (planner/viewer) พอไหม หรือต้องแยกตามโรงงาน?',
  'ยืนยันปฏิทินทำงานของโรงงาน (24 ชม. เว้นอาทิตย์) ว่ายังถูกต้องอยู่',
  'เวลาตั้งเครื่อง/เวลาผลิตจะมาจากไหนเมื่อคำสั่งผลิตมาจาก Kafka?',
];

const STATUS_COLOR = {
  done: { bg: '#e8f5e9', fg: '#2e7d32' },
  progress: { bg: '#e3f0fd', fg: '#1565c0' },
  pending: { bg: '#eef2f7', fg: '#6b7c93' },
};

const STATUS_BADGE = {
  done: 'badge-completed',
  progress: 'badge-in_progress',
  pending: 'badge-pending',
};

export default function SystemRoadmap() {
  return (
    <div>
      <div className="card" style={{maxWidth:720, marginBottom:16}}>
        <div className="card-header"><span className="card-title">แผนพัฒนาระบบ</span></div>
        <div className="card-body">
          <p style={{fontSize:13,color:'#5b6b7c',lineHeight:1.6}}>
            6 เฟส พาระบบนี้จากแอปเดี่ยวบน Node.js ไปเป็นบริการหนึ่งของ ERP บริษัท
          </p>
        </div>
      </div>

      {PHASES.map(p => {
        const sc = STATUS_COLOR[p.status] || STATUS_COLOR.pending;
        return (
          <div key={p.tag} className="card" style={{maxWidth:720, marginBottom:14}}>
            <div className="card-header" style={{display:'flex',alignItems:'center',gap:10,flexWrap:'wrap'}}>
              <span style={{
                fontSize:11, fontWeight:800, letterSpacing:.5,
                color:'#1a6bbf', background:'#e3f0fd',
                borderRadius:4, padding:'2px 7px',
              }}>{p.tag}</span>
              <span className="card-title" style={{flex:1}}>{p.title}</span>
              <span className={`badge ${STATUS_BADGE[p.status] || 'badge-pending'}`}>
                {p.statusLabel}
              </span>
            </div>
            <div className="card-body">
              <div style={{fontSize:12.5,color:'#6b7c93',marginBottom:8}}>
                <strong>ระยะเวลา:</strong> {p.duration}
              </div>
              <p style={{fontSize:13.5,color:'#3a4a5a',marginBottom:10,lineHeight:1.6}}>
                <strong>เป้าหมาย:</strong> {p.goal}
              </p>
              <div style={{
                fontSize:11, fontWeight:700, letterSpacing:.4,
                textTransform:'uppercase', color:'#8a9bb0', marginBottom:5,
              }}>งานหลัก</div>
              <ul style={{paddingLeft:20, fontSize:13, color:'#3a4a5a', lineHeight:1.8, margin:0}}>
                {p.tasks.map((t, i) => <li key={i} style={{marginBottom:2}}>{t}</li>)}
              </ul>
            </div>
          </div>
        );
      })}

      <div className="card" style={{maxWidth:720}}>
        <div className="card-header"><span className="card-title">สิ่งที่ต้องตัดสินใจร่วมกับทีม ERP</span></div>
        <div className="card-body">
          <ul style={{paddingLeft:20, fontSize:13.5, color:'#3a4a5a', lineHeight:1.9, margin:0}}>
            {DECISIONS.map((d, i) => <li key={i}>{d}</li>)}
          </ul>
        </div>
      </div>
    </div>
  );
}