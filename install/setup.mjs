// ติดตั้งระบบบนเซิร์ฟเวอร์ (Windows/Linux): สร้าง api/.env → ติดตั้งแพ็กเกจ → สร้างตาราง → ข้อมูลตั้งต้น → build
// ใช้: ดับเบิลคลิก install\1-setup.bat  (หรือ  node install/setup.mjs)  ทำซ้ำได้ ไม่ทับข้อมูลเดิม
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import readline from 'node:readline';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const api = path.join(root, 'api');
const web = path.join(root, 'web');
const envFile = path.join(api, '.env');
const win = process.platform === 'win32';

const say = (m) => console.log(m);
const fail = (m) => {
  console.error(`\n✖ ${m}\n`);
  process.exit(1);
};

if (Number(process.versions.node.split('.')[0]) < 22) fail(`ต้องใช้ Node.js 22 ขึ้นไป (เครื่องนี้ ${process.version}) — ดาวน์โหลดที่ https://nodejs.org`);

const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
const ask = (q, def = '') => new Promise((res) => rl.question(def ? `${q} [${def}]: ` : `${q}: `, (a) => res(a.trim() || def)));
const askSecret = (q) =>
  new Promise((res) => {
    // ไม่แสดงตัวอักษรที่พิมพ์ (รหัสผ่าน)
    const out = rl.output;
    rl._writeToOutput = (s) => { if (s.includes(q)) out.write(s); };
    rl.question(`${q}: `, (a) => { rl._writeToOutput = (s) => out.write(s); out.write('\n'); res(a); });
  });

function run(label, cmd, args, cwd, env = {}) {
  say(`\n▶ ${label}`);
  const r = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: win, env: { ...process.env, ...env } });
  return r.status === 0;
}
const must = (label, cmd, args, cwd, env) => run(label, cmd, args, cwd, env) || fail(`ขั้นตอน "${label}" ไม่สำเร็จ — ดูข้อความด้านบน แล้วรันไฟล์นี้ซ้ำได้`);

say('=== ติดตั้งระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ ===');
say(`โฟลเดอร์: ${root}\n`);

// 1) api/.env — ชุด zip READY มีเฉพาะค่า CyberHRM: ใช้ค่านั้นต่อ แล้วถามเฉพาะฐานข้อมูลกับโดเมน
const given = existsSync(envFile)
  ? Object.fromEntries(readFileSync(envFile, 'utf8').split(/\r?\n/).map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*?)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^"(.*)"$/, '$1')]))
  : {};
const complete = given.NODE_ENV === 'production' && given.DATABASE_URL && given.PUBLIC_URL && (given.JWT_SECRET ?? '').length >= 32;
if (complete) {
  const keep = (await ask('พบ api/.env อยู่แล้ว ใช้ค่าเดิมต่อ? (y/n)', 'y')).toLowerCase();
  if (keep !== 'y') await writeEnv();
  else say('ใช้ api/.env เดิม');
} else {
  await writeEnv();
}

async function writeEnv() {
  // ใส่เครื่องหมายคำพูดเฉพาะค่าที่มีอักขระพิเศษ (# หรือช่องว่าง)
  const q = (v) => (/[#\s]/.test(v) ? `"${v}"` : v);
  say('ตอบคำถามเพื่อสร้าง api/.env (กด Enter = ใช้ค่าในวงเล็บ)\n');
  say('ต้องสร้างฐานข้อมูล PostgreSQL (UTF-8) ไว้ก่อนแล้ว — ดู DEPLOY.md ข้อ 3\n');
  const host = await ask('PostgreSQL host', 'localhost');
  const port = await ask('PostgreSQL port', '5432');
  const db = await ask('ชื่อฐานข้อมูล', 'visitor_permit');
  const user = await ask('ผู้ใช้ฐานข้อมูล', 'visitor');
  const pass = await askSecret('รหัสผ่านฐานข้อมูล');
  let url = '';
  while (!/^https:\/\/[^/\s]+(\/[\w.~-]+)*$/i.test(url)) url = (await ask('ที่อยู่เว็บ (ต้องขึ้นต้น https:// เช่น https://visitor.surinsugar.com หรือ https://app.surinsugar.com/enter)')).replace(/\/+$/, '');
  let hrmServer = given.HRM_SERVER, hrmPort = given.HRM_PORT || '1433', hrmDb = given.HRM_DATABASE, hrmUser = given.HRM_USER, hrmPass = given.HRM_PASSWORD;
  if (hrmServer && hrmDb && hrmUser && hrmPass) say('✔ ใช้ค่าเชื่อมต่อ CyberHRM ที่มากับชุดติดตั้ง');
  else {
    hrmServer = await ask('CyberHRM server', '192.168.20.9');
    hrmPort = await ask('CyberHRM port', '1433');
    hrmDb = await ask('CyberHRM database', 'CyberHRM');
    hrmUser = await ask('CyberHRM user (ได้จากหัวหน้า)');
    hrmPass = await askSecret('CyberHRM password (ได้จากหัวหน้า)');
  }
  const text = `# สร้างโดย install/setup.mjs — ห้ามส่งต่อ/ห้ามใส่ใน git (มีรหัสผ่าน)
NODE_ENV=production
HOST=127.0.0.1
PORT=4000
DATABASE_URL="postgresql://${encodeURIComponent(user)}:${encodeURIComponent(pass)}@${host}:${port}/${db}?schema=public"
JWT_SECRET="${randomBytes(48).toString('hex')}"
UPLOAD_DIR="./uploads"
PUBLIC_URL=${url}

HRM_SERVER=${hrmServer}
HRM_PORT=${hrmPort}
HRM_DATABASE=${hrmDb}
HRM_USER=${q(hrmUser)}
HRM_PASSWORD=${q(hrmPass)}

# ไม่บังคับ: ถ้าใส่ รูปบัตรจะถูกส่งไปให้ Anthropic อ่าน (ต้องได้รับอนุมัติด้าน PDPA)
# ANTHROPIC_API_KEY=
`;
  writeFileSync(envFile, text);
  say('\n✔ สร้าง api/.env แล้ว');
}
rl.close();

// 2) ติดตั้ง + สร้างตาราง + ข้อมูลตั้งต้น
must('ติดตั้งแพ็กเกจ api', 'npm', ['ci'], api);
must('สร้าง Prisma client (prisma generate)', 'npx', ['prisma', 'generate'], api);
must('สร้างตารางฐานข้อมูล (migrate deploy)', 'npx', ['prisma', 'migrate', 'deploy'], api);
must('ข้อมูลตั้งต้น + บัญชีทดลอง (seed)', 'npm', ['run', 'seed'], api);
must('นำเข้าแบบฟอร์ม PDF + ชุดอบรม (handover-data)', 'npm', ['run', 'handover-data'], api);
must('build api', 'npm', ['run', 'build'], api);

// 3) web
must('ติดตั้งแพ็กเกจ web', 'npm', ['ci'], web);
if (!run('build web', 'npm', ['run', 'build'], web)) {
  say('build ไม่สำเร็จ — ลองอีกครั้ง (บางครั้งโหลดฟอนต์ Google ไม่ทัน)');
  must('build web (ครั้งที่ 2)', 'npm', ['run', 'build'], web);
}

say(`
✔ ติดตั้งเสร็จ
ขั้นต่อไป:
  1) รัน install\\2-services.bat (ลงทะเบียน service ด้วย NSSM) หรือเริ่ม api/web ด้วยวิธีของ IT
  2) ตั้ง HTTPS ที่ IIS/nginx ตาม DEPLOY.md ข้อ 7
  3) รัน install\\3-check.bat เพื่อตรวจว่าพร้อมใช้งาน
`);
