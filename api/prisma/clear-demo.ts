/**
 * ล้างข้อมูลรายการ demo ออกจาก PostgreSQL (user, 15 ธ.ค. 2569):   npm run db:clear-demo   (จากโฟลเดอร์หลัก)
 *
 * ลบ: คำขอทั้งหมด + ทุกอย่างที่ผูกกับคำขอ (ผู้เข้าพื้นที่, รถ, พื้นที่, ไฟล์แนบ, ผลประเมิน จป., ประวัติการอนุมัติ,
 *     บันทึกเข้า-ออกป้อม, ปัญหาขาออก), แจ้งเตือน, สำเนาบัตร, ผลอบรม (views/attempts), ประวัติอบรม/ใบรับรอง,
 *     ประวัติพฤติกรรม, ประวัติรถเกิน 60 นาที, audit log และตัวนับเลขที่คำขอ (คำขอถัดไปเริ่ม <ปี>/0001)
 *     + ไฟล์ใน uploads/ ของรายการเหล่านี้ (ไฟล์แนบ, รูปปัญหาขาออก, สำเนาบัตร, ไฟล์ใบรับรอง)
 * เก็บ: ผู้ใช้ + สิทธิ์, ฝ่าย/ส่วน + ผู้จัดการฝ่าย, ข้อมูลหลัก, ตั้งค่าระบบ (จป., พื้นที่ป้อม), ชุดอบรม/แบบทดสอบ/รูป,
 *     เอกสาร, ข่าว
 *
 * ไม่ระบุ --yes จะแสดงจำนวนแถวแล้วถามให้พิมพ์ YES ก่อนลบ; ลบใน transaction เดียว (พลาด = ไม่ลบอะไรเลย).
 * สำรองข้อมูลก่อนถ้าไม่แน่ใจ (pg_dump).
 */
import { PrismaClient } from '@prisma/client';
import { unlink } from 'node:fs/promises';
import path from 'node:path';
import { createInterface } from 'node:readline/promises';

const prisma = new PrismaClient();
const uploads = path.resolve(process.env.UPLOAD_DIR ?? './uploads');

/** Every table listed together in one TRUNCATE: PostgreSQL refuses (and nothing is deleted) if a kept table still points at one of them. */
const TABLES: [string, string][] = [
  ['requests', 'คำขอ'],
  ['request_visitors', 'ผู้เข้าพื้นที่'],
  ['request_vehicles', 'รถ'],
  ['request_areas', 'พื้นที่ของคำขอ'],
  ['request_attachments', 'ไฟล์แนบ'],
  ['risk_assessments', 'ผลประเมิน จป.'],
  ['risk_assessment_measures', 'มาตรการของผลประเมิน'],
  ['request_actions', 'ประวัติการอนุมัติ'],
  ['gate_logs', 'บันทึกเข้า-ออกป้อม'],
  ['gate_issues', 'ปัญหาขาออก'],
  ['notifications', 'แจ้งเตือน'],
  ['id_card_copies', 'สำเนาบัตร'],
  ['training_views', 'การเปิดดูกฎ/คลิปอบรม'],
  ['training_attempts', 'การทำแบบทดสอบ'],
  ['person_records', 'ประวัติอบรม/ใบรับรอง'],
  ['person_behaviors', 'ประวัติพฤติกรรม'],
  ['factory_overstays', 'ประวัติรถเกิน 60 นาที'],
  ['audit_logs', 'audit log'],
  ['request_no_sequences', 'ตัวนับเลขที่คำขอ'],
];

function dbLabel() {
  try {
    const u = new URL(process.env.DATABASE_URL ?? '');
    return `${u.hostname}:${u.port || '5432'}${u.pathname}`; // never the password
  } catch {
    return '(DATABASE_URL อ่านไม่ได้)';
  }
}

async function files(): Promise<string[]> {
  const q = (sql: string) => prisma.$queryRawUnsafe<{ f: string | null }[]>(sql);
  const rows = [
    ...(await q('SELECT "filePath" AS f FROM request_attachments')),
    ...(await q('SELECT photo AS f FROM gate_issues')),
    ...(await q('SELECT "filePath" AS f FROM id_card_copies')),
    ...(await q('SELECT "filePath" AS f FROM person_records')),
  ];
  // Never touch a file that documents / quizzes (kept) also use.
  const keep = new Set(
    (await q(`SELECT "filePath" AS f FROM documents
              UNION SELECT image FROM training_questions
              UNION SELECT unnest("choiceImages") FROM training_questions`)).map((r) => r.f && path.basename(r.f)),
  );
  return [...new Set(rows.map((r) => r.f && path.basename(r.f)).filter((f): f is string => !!f && !keep.has(f)))];
}

async function main() {
  console.log(`ฐานข้อมูล: ${dbLabel()}\n`);
  let total = 0;
  for (const [t, label] of TABLES) {
    const [{ n }] = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${t}"`);
    total += Number(n);
    console.log(`  ${label.padEnd(28)} ${String(n).padStart(6)}  (${t})`);
  }
  const toDelete = await files();
  console.log(`  ${'ไฟล์ใน uploads/'.padEnd(28)} ${String(toDelete.length).padStart(6)}\n`);
  if (!total && !toDelete.length) return console.log('ไม่มีข้อมูลรายการให้ลบ — ฐานข้อมูลสะอาดแล้ว');

  if (!process.argv.includes('--yes')) {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    const ans = await rl.question('ลบข้อมูลทั้งหมดข้างบนถาวร (ผู้ใช้/ตั้งค่า/ชุดอบรมยังอยู่)? พิมพ์ YES เพื่อยืนยัน: ');
    rl.close();
    if (ans.trim() !== 'YES') return console.log('ยกเลิก — ไม่ได้ลบอะไร');
  }

  await prisma.$executeRawUnsafe(`TRUNCATE ${TABLES.map(([t]) => `"${t}"`).join(', ')} RESTART IDENTITY`);
  let gone = 0;
  for (const f of toDelete) await unlink(path.join(uploads, f)).then(() => gone++, () => undefined);
  console.log(`ลบแล้ว: ${total} แถว, ${gone} ไฟล์ — คำขอถัดไปจะเริ่มเลขที่ <ปี>/0001`);
  console.log('ถ้า API กำลังรันอยู่ ไม่ต้องรีสตาร์ท; หน้าที่เปิดค้างไว้ให้กดรีเฟรช');
}

main()
  .catch((e) => {
    console.error('ล้มเหลว — ไม่ได้ลบอะไร:', e instanceof Error ? e.message : e);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
