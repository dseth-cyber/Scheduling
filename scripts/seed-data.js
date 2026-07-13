// scripts/seed-data.js — seed 10 sample job orders via the API
// Usage: node scripts/seed-data.js
const BASE = process.env.SEED_URL || 'https://localhost';

async function req(method, path, data, token) {
  const r = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: data ? JSON.stringify(data) : undefined,
  });
  const body = await r.json();
  if (!r.ok) throw new Error(`${r.status}: ${JSON.stringify(body)}`);
  return body;
}

// ── Sample jobs ──────────────────────────────────────────────────────────
const SAMPLE_JOBS = [
  { job_number: 'JOB-001', product_code: 'PET12/AL9/PE80', product_series: 'PET-AL-PE', customer: 'บริษัท อาหารไทย จำกัด', quantity: 5000, due_date: '2026-08-15', priority: 1, needs_printing: 1, print_setup_min: 30, print_run_min: 120, needs_laminating: 1, lam_setup_min: 20, lam_run_min: 90, needs_aging: 1, aging_rolls: 40, aging_setup_min: 10, aging_run_min: 60, needs_rewinding: 1, rewind_setup_min: 15, rewind_run_min: 45, needs_bag_making: 1, bm_setup_min: 25, bm_run_min: 80 },
  { job_number: 'JOB-002', product_code: 'BOPP20/PE60', product_series: 'BOPP-PE', customer: 'บริษัท ขนมกรุบกรอบ จำกัด', quantity: 8000, due_date: '2026-08-20', priority: 2, needs_printing: 1, print_setup_min: 25, print_run_min: 150, needs_laminating: 1, lam_setup_min: 15, lam_run_min: 100, needs_aging: 0, aging_rolls: 0, needs_rewinding: 1, rewind_setup_min: 10, rewind_run_min: 60, needs_bag_making: 1, bm_setup_min: 20, bm_run_min: 120 },
  { job_number: 'JOB-003', product_code: 'NY15/PE70', product_series: 'NY-PE', customer: 'ห้างหุ้นส่วน พัฒนาอุตสาหกรรม', quantity: 3000, due_date: '2026-08-10', priority: 1, needs_printing: 1, print_setup_min: 40, print_run_min: 90, needs_laminating: 1, lam_setup_min: 25, lam_run_min: 70, needs_aging: 1, aging_rolls: 30, aging_setup_min: 10, aging_run_min: 50, needs_rewinding: 1, rewind_setup_min: 15, rewind_run_min: 35, needs_bag_making: 1, bm_setup_min: 30, bm_run_min: 60 },
  { job_number: 'JOB-004', product_code: 'METPET12/PE50', product_series: 'MET-PE', customer: 'บริษัท กาแฟสด จำกัด', quantity: 6000, due_date: '2026-08-25', priority: 3, needs_printing: 1, print_setup_min: 35, print_run_min: 130, needs_laminating: 1, lam_setup_min: 20, lam_run_min: 85, needs_aging: 0, aging_rolls: 0, needs_rewinding: 1, rewind_setup_min: 12, rewind_run_min: 50, needs_bag_making: 1, bm_setup_min: 22, bm_run_min: 95 },
  { job_number: 'JOB-005', product_code: 'OPP20/CPP40', product_series: 'OPP-CPP', customer: 'ร้าน เบเกอรี่บ้านนา', quantity: 2000, due_date: '2026-08-08', priority: 1, needs_printing: 1, print_setup_min: 20, print_run_min: 60, needs_laminating: 0, lam_setup_min: 0, lam_run_min: 0, needs_aging: 0, aging_rolls: 0, needs_rewinding: 1, rewind_setup_min: 10, rewind_run_min: 25, needs_bag_making: 1, bm_setup_min: 20, bm_run_min: 40 },
  { job_number: 'JOB-006', product_code: 'PET12/PE100', product_series: 'PET-PE', customer: 'บริษัท สัตว์เลี้ยงสุขใจ จำกัด', quantity: 10000, due_date: '2026-09-01', priority: 2, needs_printing: 1, print_setup_min: 30, print_run_min: 200, needs_laminating: 1, lam_setup_min: 20, lam_run_min: 140, needs_aging: 1, aging_rolls: 60, aging_setup_min: 15, aging_run_min: 80, needs_rewinding: 1, rewind_setup_min: 15, rewind_run_min: 70, needs_bag_making: 1, bm_setup_min: 25, bm_run_min: 150 },
  { job_number: 'JOB-007', product_code: 'AL7/PE50', product_series: 'AL-PE', customer: 'บริษัท ชาบูชาบู จำกัด', quantity: 4000, due_date: '2026-08-18', priority: 2, needs_printing: 0, print_setup_min: 0, print_run_min: 0, needs_laminating: 1, lam_setup_min: 15, lam_run_min: 75, needs_aging: 0, aging_rolls: 0, needs_rewinding: 1, rewind_setup_min: 10, rewind_run_min: 40, needs_bag_making: 1, bm_setup_min: 20, bm_run_min: 65 },
  { job_number: 'JOB-008', product_code: 'KP20/PE60', product_series: 'KP-PE', customer: 'ร้าน ขนมปังสังขยา', quantity: 1500, due_date: '2026-08-05', priority: 1, needs_printing: 1, print_setup_min: 25, print_run_min: 45, needs_laminating: 1, lam_setup_min: 15, lam_run_min: 35, needs_aging: 0, aging_rolls: 0, needs_rewinding: 1, rewind_setup_min: 10, rewind_run_min: 20, needs_bag_making: 1, bm_setup_min: 20, bm_run_min: 30 },
  { job_number: 'JOB-009', product_code: 'PET12/AL7/PE80', product_series: 'PET-AL-PE', customer: 'บริษัท เครื่องสำอางค์สวย จำกัด', quantity: 7000, due_date: '2026-08-28', priority: 3, needs_printing: 1, print_setup_min: 45, print_run_min: 160, needs_laminating: 1, lam_setup_min: 25, lam_run_min: 110, needs_aging: 1, aging_rolls: 50, aging_setup_min: 10, aging_run_min: 70, needs_rewinding: 1, rewind_setup_min: 15, rewind_run_min: 55, needs_bag_making: 1, bm_setup_min: 25, bm_run_min: 100 },
  { job_number: 'JOB-010', product_code: 'BOPP30/PE70', product_series: 'BOPP-PE', customer: 'ห้างหุ้นส่วน ข้าวเกรียบงาดำ', quantity: 9000, due_date: '2026-09-05', priority: 2, needs_printing: 1, print_setup_min: 30, print_run_min: 180, needs_laminating: 1, lam_setup_min: 20, lam_run_min: 120, needs_aging: 1, aging_rolls: 55, aging_setup_min: 15, aging_run_min: 75, needs_rewinding: 1, rewind_setup_min: 15, rewind_run_min: 65, needs_bag_making: 1, bm_setup_min: 25, bm_run_min: 130 },
  // ── Additional 10 jobs with mixed statuses ────────────────────────────────
  { job_number: 'JOB-011', product_code: 'PA30/PE80', product_series: 'PA-PE', customer: 'บริษัท ปลาแห้ง จำกัด', quantity: 3500, due_date: '2026-07-01', status:'completed', priority: 1, needs_printing: 1, print_setup_min: 25, print_run_min: 100, needs_laminating: 1, lam_setup_min: 20, lam_run_min: 70, needs_aging: 1, aging_rolls: 25, aging_setup_min: 10, aging_run_min: 40, needs_rewinding: 1, rewind_setup_min: 10, rewind_run_min: 35, needs_bag_making: 1, bm_setup_min: 20, bm_run_min: 60 },
  { job_number: 'JOB-012', product_code: 'CPP30/PE50', product_series: 'CPP-PE', customer: 'ร้าน ข้าวต้มกุ้ง', quantity: 2500, due_date: '2026-07-05', status:'completed', priority: 1, needs_printing: 1, print_setup_min: 20, print_run_min: 80, needs_laminating: 0, lam_setup_min: 0, lam_run_min: 0, needs_aging: 0, aging_rolls: 0, needs_rewinding: 1, rewind_setup_min: 10, rewind_run_min: 30, needs_bag_making: 1, bm_setup_min: 15, bm_run_min: 50 },
  { job_number: 'JOB-013', product_code: 'PET12/AL9/CPP40', product_series: 'PET-AL-CPP', customer: 'บริษัท ก๋วยเตี๋ยวเรือพระนคร จำกัด', quantity: 6000, due_date: '2026-07-20', status:'completed', priority: 2, needs_printing: 1, print_setup_min: 35, print_run_min: 140, needs_laminating: 1, lam_setup_min: 25, lam_run_min: 90, needs_aging: 1, aging_rolls: 35, aging_setup_min: 10, aging_run_min: 55, needs_rewinding: 1, rewind_setup_min: 15, rewind_run_min: 50, needs_bag_making: 1, bm_setup_min: 25, bm_run_min: 90 },
  { job_number: 'JOB-014', product_code: 'BOPP25/CPP30', product_series: 'BOPP-CPP', customer: 'ห้างหุ้นส่วน ขนมจีบซาลาเปา', quantity: 4000, due_date: '2026-08-07', status:'at_risk', priority: 1, needs_printing: 1, print_setup_min: 30, print_run_min: 110, needs_laminating: 0, lam_setup_min: 0, lam_run_min: 0, needs_aging: 0, aging_rolls: 0, needs_rewinding: 1, rewind_setup_min: 10, rewind_run_min: 40, needs_bag_making: 1, bm_setup_min: 20, bm_run_min: 75 },
  { job_number: 'JOB-015', product_code: 'NY15/AL7/PE70', product_series: 'NY-AL-PE', customer: 'ร้าน น้ำพริกแม่ศรี', quantity: 2000, due_date: '2026-08-03', status:'at_risk', priority: 1, needs_printing: 1, print_setup_min: 40, print_run_min: 70, needs_laminating: 1, lam_setup_min: 20, lam_run_min: 50, needs_aging: 1, aging_rolls: 20, aging_setup_min: 10, aging_run_min: 35, needs_rewinding: 1, rewind_setup_min: 10, rewind_run_min: 25, needs_bag_making: 1, bm_setup_min: 20, bm_run_min: 40 },
  { job_number: 'JOB-016', product_code: 'PET12/PE60', product_series: 'PET-PE', customer: 'บริษัท หมูหยองสวรรค์ จำกัด', quantity: 7500, due_date: '2026-08-12', status:'in_progress', priority: 2, needs_printing: 1, print_setup_min: 30, print_run_min: 160, needs_laminating: 1, lam_setup_min: 20, lam_run_min: 100, needs_aging: 1, aging_rolls: 45, aging_setup_min: 10, aging_run_min: 65, needs_rewinding: 1, rewind_setup_min: 15, rewind_run_min: 55, needs_bag_making: 1, bm_setup_min: 20, bm_run_min: 110 },
  { job_number: 'JOB-017', product_code: 'KP25/PE60', product_series: 'KP-PE', customer: 'ร้าน ผักผลไม้ดอง', quantity: 1800, due_date: '2026-08-14', status:'in_progress', priority: 1, needs_printing: 1, print_setup_min: 20, print_run_min: 55, needs_laminating: 1, lam_setup_min: 15, lam_run_min: 40, needs_aging: 0, aging_rolls: 0, needs_rewinding: 1, rewind_setup_min: 10, rewind_run_min: 25, needs_bag_making: 1, bm_setup_min: 15, bm_run_min: 35 },
  { job_number: 'JOB-018', product_code: 'METPET12/AL7/PE50', product_series: 'MET-AL-PE', customer: 'บริษัท ชาดั้งเดิม จำกัด', quantity: 8500, due_date: '2026-08-22', status:'in_progress', priority: 3, needs_printing: 1, print_setup_min: 40, print_run_min: 170, needs_laminating: 1, lam_setup_min: 25, lam_run_min: 110, needs_aging: 1, aging_rolls: 50, aging_setup_min: 15, aging_run_min: 75, needs_rewinding: 1, rewind_setup_min: 15, rewind_run_min: 60, needs_bag_making: 1, bm_setup_min: 25, bm_run_min: 120 },
  { job_number: 'JOB-019', product_code: 'BOPP20/CPP30', product_series: 'BOPP-CPP', customer: 'ห้างหุ้นส่วน ขนมครกบางกอก', quantity: 5000, due_date: '2026-09-10', status:'pending', priority: 2, needs_printing: 1, print_setup_min: 25, print_run_min: 130, needs_laminating: 0, lam_setup_min: 0, lam_run_min: 0, needs_aging: 0, aging_rolls: 0, needs_rewinding: 1, rewind_setup_min: 10, rewind_run_min: 45, needs_bag_making: 1, bm_setup_min: 20, bm_run_min: 85 },
  { job_number: 'JOB-020', product_code: 'PET12/AL9/PE100', product_series: 'PET-AL-PE', customer: 'บริษัท ไอศครีมโฮมเมด จำกัด', quantity: 12000, due_date: '2026-09-15', status:'pending', priority: 3, needs_printing: 1, print_setup_min: 45, print_run_min: 220, needs_laminating: 1, lam_setup_min: 30, lam_run_min: 150, needs_aging: 1, aging_rolls: 70, aging_setup_min: 15, aging_run_min: 90, needs_rewinding: 1, rewind_setup_min: 15, rewind_run_min: 75, needs_bag_making: 1, bm_setup_min: 30, bm_run_min: 160 },
];

async function main() {
  console.log('\n🔑 Logging in…');
  const login = await req('POST', '/api/auth/login', { username: 'Superadmin', password: 'changeme-admin' });
  const token = login.token;
  console.log(`  ✅ Logged in as ${login.user.username}\n`);

  console.log(`📦 Creating ${SAMPLE_JOBS.length} sample jobs…\n`);
  let created = 0;
  const createdIds = [];
  for (const job of SAMPLE_JOBS) {
    try {
      const { status, ...createPayload } = job;
      const result = await req('POST', '/api/jobs', createPayload, token);
      console.log(`  ✅ ${job.job_number} — ${job.product_code} (${job.customer})`);
      createdIds.push({ id: result.id, job_number: job.job_number, status: job.status || 'pending' });
      created++;
    } catch (err) {
      if (err.message.includes('409') || err.message.includes('unique') || err.message.includes('duplicate')) {
        console.log(`  ⏭️  ${job.job_number} — already exists, skipped`);
      } else {
        console.log(`  ❌ ${job.job_number} — ${err.message}`);
      }
    }
  }

  // Update status for non-pending jobs (create endpoint always sets status='pending')
  const toUpdate = createdIds.filter(j => j.status !== 'pending');
  if (toUpdate.length > 0) {
    console.log(`\n🔄 Updating status for ${toUpdate.length} jobs…`);
    for (const j of toUpdate) {
      const full = SAMPLE_JOBS.find(s => s.job_number === j.job_number);
      if (!full) continue;
      try {
        delete full._status;
        await req('PUT', `/api/jobs/${j.id}`, full, token);
        console.log(`  ✅ ${j.job_number} → ${j.status}`);
      } catch (err) {
        console.log(`  ❌ ${j.job_number} — status update failed: ${err.message}`);
      }
    }
  }

  console.log(`\n${'='.repeat(40)}`);
  console.log(`  Created: ${created} / ${SAMPLE_JOBS.length}`);
  console.log(`${'='.repeat(40)}\n`);
}

main().catch(err => { console.error(`\n❌ ${err.message}`); process.exit(1); });
