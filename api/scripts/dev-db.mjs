// Starts a local PostgreSQL for development only (no install needed).
// User, password, port and database name come from DATABASE_URL in api/.env — the same value the API connects with.
// Production should point DATABASE_URL at a real PostgreSQL server instead.
import dotenv from 'dotenv';
import EmbeddedPostgres from 'embedded-postgres';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.dirname(fileURLToPath(import.meta.url));
const databaseDir = path.join(root, '..', '.pgdata');
dotenv.config({ path: path.join(root, '..', '.env'), quiet: true });

const fail = (message) => {
  console.error(`✖ ${message}`);
  process.exit(1);
};

function readDatabaseUrl() {
  const raw = process.env.DATABASE_URL;
  if (!raw) fail('ไม่พบ DATABASE_URL ใน api/.env — คัดลอก api/.env.example เป็น api/.env ก่อน');
  try {
    const u = new URL(raw);
    return {
      host: u.hostname,
      port: Number(u.port || 5432),
      user: decodeURIComponent(u.username),
      password: decodeURIComponent(u.password),
      name: decodeURIComponent(u.pathname.slice(1)),
    };
  } catch {
    return fail('DATABASE_URL ใน api/.env อ่านไม่ได้ — ถ้ารหัสผ่านมีอักขระพิเศษ (@ : / # %) ต้องเข้ารหัสแบบ URL เช่น @ เป็น %40');
  }
}

const db = readDatabaseUrl();
if (!['localhost', '127.0.0.1', '[::1]'].includes(db.host)) fail(`DATABASE_URL ชี้ไปที่ ${db.host} ไม่ใช่เครื่องนี้ — ไม่ต้องใช้ npm run db`);
if (!db.user || !db.password || !db.name) fail('DATABASE_URL ใน api/.env ต้องมีผู้ใช้ รหัสผ่าน และชื่อฐานข้อมูลครบ');

const pg = new EmbeddedPostgres({
  databaseDir,
  user: db.user,
  password: db.password,
  port: db.port,
  persistent: true,
  // Without this, initdb on Thai Windows picks WIN874 and rejects many UTF-8 characters.
  initdbFlags: ['--encoding=UTF8', '--locale=C'],
});

const isNew = !existsSync(path.join(databaseDir, 'PG_VERSION'));
if (isNew) await pg.initialise();
await pg.start();
if (isNew) await pg.createDatabase(db.name);

// The password is stored inside the database when it is first created: editing .env alone does not change it.
const client = pg.getPgClient(db.name);
try {
  await client.connect();
  await client.end();
} catch (e) {
  console.error(`✖ ฐานข้อมูลเปิดแล้ว แต่ค่าใน DATABASE_URL (api/.env) ใช้เชื่อมต่อไม่ได้: ${e.message}`);
  console.error('  ค่าใน .env ต้องตรงกับที่ตั้งไว้ตอนสร้างฐานข้อมูลครั้งแรก — การแก้ .env อย่างเดียวไม่เปลี่ยนรหัสในฐานข้อมูล');
  await pg.stop();
  process.exit(1);
}

console.log(`PostgreSQL ready: ${db.host}:${db.port}/${db.name} (user ${db.user}, settings from api/.env)`);
console.log('Press Ctrl+C to stop.');

const shutdown = async () => {
  await pg.stop();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
setInterval(() => {}, 1 << 30);
