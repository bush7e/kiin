// ตรวจความพร้อมก่อนเปิดใช้งาน: ใช้ install\3-check.bat  (หรือ  node install/check.mjs)
import { createRequire } from 'node:module';
import { accessSync, constants, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = path.join(root, 'api');
const req = createRequire(path.join(api, 'package.json'));

let bad = 0, warn = 0;
const ok = (m) => console.log(`  ✔ ${m}`);
const no = (m) => { bad++; console.log(`  ✖ ${m}`); };
const wa = (m) => { warn++; console.log(`  ⚠ ${m}`); };
const head = (m) => console.log(`\n${m}`);

if (!existsSync(path.join(api, '.env'))) {
  console.log('✖ ไม่พบ api/.env — รัน install\\1-setup.bat ก่อน');
  process.exit(1);
}
req('dotenv').config({ path: path.join(api, '.env'), quiet: true });
const env = process.env;

head('การตั้งค่า (api/.env)');
Number(process.versions.node.split('.')[0]) >= 22 ? ok(`Node.js ${process.version}`) : no(`Node.js ${process.version} ต่ำกว่า 22`);
env.NODE_ENV === 'production' ? ok('NODE_ENV=production') : no('NODE_ENV ต้องเป็น production');
env.HOST === '127.0.0.1' ? ok('HOST=127.0.0.1') : wa('HOST ไม่ใช่ 127.0.0.1 — API เปิดรับจากเครือข่ายโดยตรง');
!env.JWT_SECRET || env.JWT_SECRET === 'change-this-in-production' || env.JWT_SECRET.length < 32 ? no('JWT_SECRET ยังเป็นค่าตัวอย่างหรือสั้นไป — ต้องสุ่มใหม่ยาวๆ') : ok('JWT_SECRET ตั้งแล้ว');
/^https:\/\/[^/\s]+(\/[\w.~-]+)*$/i.test(env.PUBLIC_URL ?? '') ? ok(`PUBLIC_URL=${env.PUBLIC_URL}`) : no('PUBLIC_URL ต้องเป็น https://โดเมน หรือ https://โดเมน/path (ไม่มี / ท้าย)');
let basePath = '';
try { basePath = new URL(env.PUBLIC_URL).pathname.replace(/\/+$/, ''); } catch {}
env.HRM_SERVER && env.HRM_USER && env.HRM_PASSWORD ? ok('HRM_* ตั้งแล้ว') : no('HRM_SERVER / HRM_USER / HRM_PASSWORD ยังไม่ครบ — พนักงานจะ login ไม่ได้');
try {
  const up = path.resolve(api, env.UPLOAD_DIR ?? './uploads');
  accessSync(up, constants.W_OK);
  ok(`โฟลเดอร์ไฟล์แนบเขียนได้ (${up})`);
} catch { wa('โฟลเดอร์ UPLOAD_DIR ยังไม่มี/เขียนไม่ได้ (จะถูกสร้างตอน api เริ่มทำงาน)'); }

head('ฐานข้อมูล PostgreSQL');
let prisma;
try {
  const { PrismaClient } = req('@prisma/client');
  prisma = new PrismaClient();
  await prisma.$queryRaw`SELECT 1`;
  ok('เชื่อมต่อได้');
  const enc = (await prisma.$queryRawUnsafe('SHOW server_encoding'))[0].server_encoding;
  enc === 'UTF8' ? ok('ฐานข้อมูลเป็น UTF-8') : no(`ฐานข้อมูลเป็น ${enc} — ต้องเป็น UTF-8 (ตัวอักษรไทยจะเพี้ยน)`);
  const m = Number((await prisma.$queryRawUnsafe(`SELECT count(*) AS n FROM _prisma_migrations WHERE finished_at IS NOT NULL`))[0].n);
  m >= 20 ? ok(`migration สำเร็จ ${m} รายการ`) : no(`migration สำเร็จเพียง ${m} รายการ — รัน install\\1-setup.bat ซ้ำ`);
  const users = await prisma.user.count();
  users > 0 ? ok(`มีผู้ใช้ ${users} บัญชี`) : no('ยังไม่มีผู้ใช้ — ยังไม่ได้ seed');
  (await prisma.document.count()) >= 2 ? ok('มีแบบฟอร์ม FM-51110-60 / SD-50000-100 แล้ว') : wa('ยังไม่มีเอกสารแบบฟอร์ม — รัน npm run handover-data ในโฟลเดอร์ api');
  // บัญชีทดลองที่ยังใช้รหัส 0000
  const bcrypt = req('bcryptjs');
  const demo = await prisma.user.findMany({ where: { username: { in: ['ad', 'h', 's', 'ap', 'r', 'g1', 'g2', 'c'] }, passwordHash: { not: null }, isActive: true }, select: { username: true, passwordHash: true } });
  const weak = demo.filter((u) => bcrypt.compareSync('0000', u.passwordHash)).map((u) => u.username);
  weak.length ? wa(`บัญชีทดลองยังใช้รหัสเริ่มต้น 0000: ${weak.join(', ')} — เปลี่ยนรหัสหรือปิดก่อนเปิดใช้งาน`) : ok('ไม่มีบัญชีทดลองที่ใช้รหัสเริ่มต้น');
} catch (e) {
  no(`ฐานข้อมูล: ${String(e.message).split('\n').filter(Boolean).pop()}`);
}
await prisma?.$disconnect();

head('CyberHRM (login พนักงาน)');
try {
  const sql = req('mssql');
  const pool = await sql.connect({ server: env.HRM_SERVER, port: Number(env.HRM_PORT || 1433), database: env.HRM_DATABASE, user: env.HRM_USER, password: env.HRM_PASSWORD, options: { encrypt: false, trustServerCertificate: true }, connectionTimeout: 15000 });
  const n = (await pool.request().query('SELECT COUNT(*) AS n FROM V_Bank WHERE ResignStatus = 1 AND (EndDate IS NULL OR EndDate > GETDATE())')).recordset[0].n;
  await pool.close();
  n > 0 ? ok(`เชื่อมต่อได้ พนักงานที่ทำงานอยู่ ${n} คน`) : no('เชื่อมต่อได้แต่ไม่พบพนักงานที่ทำงานอยู่');
} catch (e) {
  no(`ต่อ CyberHRM ไม่ได้: ${e.message} — ตรวจไฟร์วอลล์ไปที่ ${env.HRM_SERVER}:${env.HRM_PORT || 1433} และ HRM_USER/HRM_PASSWORD`);
}

head('บริการที่กำลังรัน');
const probe = async (url, label, accept = (s) => s < 500) => {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000), redirect: 'manual' });
    accept(r.status) ? ok(`${label} ตอบกลับ (${r.status})`) : no(`${label} ตอบกลับผิดปกติ (${r.status})`);
    return true;
  } catch (e) {
    no(`${label} เข้าไม่ได้: ${e.cause?.code ?? e.message}`);
    return false;
  }
};
await probe(`http://127.0.0.1:${env.PORT || 4000}/api/auth/me`, 'API (พอร์ต ' + (env.PORT || 4000) + ')');
// under IIS the web listens on a port IIS picks, so a closed 3000 is only a warning when HTTPS answers below
const webUp = await fetch(`http://127.0.0.1:3000${basePath}/login`, { signal: AbortSignal.timeout(8000), redirect: 'manual' })
  .then((r) => (r.status < 500 ? ok(`เว็บ (พอร์ต 3000) ตอบกลับ (${r.status})`) : no(`เว็บ (พอร์ต 3000) ตอบกลับผิดปกติ (${r.status})`), true))
  .catch(() => false);
if (!webUp) wa('เว็บไม่ได้ฟังที่พอร์ต 3000 — ปกติถ้ารันผ่าน IIS (ดูผลตรวจ HTTPS ด้านล่าง)');
if (/^https:/i.test(env.PUBLIC_URL ?? '')) {
  const r = await probe(env.PUBLIC_URL + '/login', `HTTPS ${env.PUBLIC_URL}`, (s) => s < 400);
  if (!r) wa('ถ้าขึ้น CERT/ENOTFOUND แปลว่าใบรับรองยังไม่ถูกต้องหรือโดเมนยังไม่ชี้มา — กล้องมือถือจะไม่ทำงานจนกว่าจะแก้');
}

console.log(`\n${bad ? `✖ มี ${bad} รายการที่ต้องแก้` : '✔ ผ่านทุกรายการสำคัญ'}${warn ? ` · ⚠ ${warn} คำเตือน` : ''}`);
console.log('ยังต้องทดสอบด้วยตนเอง: มือถือ รปภ. เปิด /gate แล้วกล้องเปิดได้ (HANDOVER-IT.md ข้อ 4)');
process.exitCode = bad ? 1 : 0; // ไม่เรียก process.exit() เพื่อเลี่ยง assertion ของ Node บน Windows
