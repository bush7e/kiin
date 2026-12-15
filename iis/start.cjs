// IIS เปิดไฟล์นี้ (ผ่าน ASP.NET Core Module V2 หรือ HttpPlatformHandler — ดู iis\site\web.config ที่ build.ps1 สร้าง)
//   web (Next.js)  ฟังที่ 127.0.0.1:<พอร์ตที่ IIS สุ่มให้>  — IIS ส่งทุกคำขอของเว็บมาที่นี่
//   api (NestJS)   เป็น process ลูก ฟังที่ 127.0.0.1:<PORT ใน api\.env, ปกติ 4000> — web ส่ง /api/* ต่อไปที่นั่น (API_URL ตอน build)
// IIS เปิดให้เองเมื่อมีคำขอแรก และเปิดใหม่ถ้าหลุด; api ล้มเอง → เปิดใหม่ให้ (รอ 1 วินาที เพิ่มขึ้นถึง 30 วินาทีถ้าล้มซ้ำ)
// log: logs\iis\web_*.log (IIS เขียนให้) และ logs\iis\api.log
'use strict';
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const apiDir = path.join(root, 'api');
const webDir = path.join(root, 'web');
const logDir = path.join(root, 'logs', 'iis');
const webPort = Number(process.env.ASPNETCORE_PORT || process.env.HTTP_PLATFORM_PORT || process.env.PORT || 3000);

const now = () => new Date().toISOString();
const log = (msg) => console.log(`[${now()}] ${msg}`);
fs.mkdirSync(logDir, { recursive: true });

function apiPort() {
  try {
    const m = fs.readFileSync(path.join(apiDir, '.env'), 'utf8').match(/^\s*PORT\s*=\s*"?(\d+)/m);
    if (m) return Number(m[1]);
  } catch {}
  return 4000;
}

// ---------------------------------------------------------------- api (process ลูก)
// pid ของ api เก็บไว้ที่ logs\iis\api.pid — ถ้า web ถูกปิดแบบกระทันหันแล้ว api ตัวเก่ายังค้าง (ถือพอร์ต + ไฟล์ Prisma) ปิดให้ก่อนเริ่มใหม่
const pidFile = path.join(logDir, 'api.pid');
function stopStaleApi() {
  let pid;
  try { pid = Number(fs.readFileSync(pidFile, 'utf8').trim()); } catch { return; }
  if (!pid || pid === process.pid) return;
  // ตรวจว่ายังเป็น node.exe อยู่จริง (pid อาจถูกโปรแกรมอื่นใช้ซ้ำแล้ว)
  const r = require('node:child_process').spawnSync('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH'], { encoding: 'utf8', windowsHide: true });
  if (!/"node\.exe"/i.test(r.stdout || '')) return;
  try {
    process.kill(pid);
    log(`stopped stale api (pid ${pid})`);
  } catch {}
}

let api = null;
let stopping = false;
let delay = 1000;

function startApi() {
  const port = apiPort();
  const file = path.join(logDir, 'api.log');
  try {
    if (fs.statSync(file).size > 10 * 1024 * 1024) fs.renameSync(file, `${file}.1`);
  } catch {}
  const out = fs.openSync(file, 'a');
  fs.writeSync(out, `\n[${now()}] start api on 127.0.0.1:${port}\n`);
  const started = Date.now();
  // HOST/PORT ที่ตั้งตรงนี้ชนะค่าใน api\.env (dotenv ไม่ทับตัวแปรที่มีอยู่แล้ว)
  const env = { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT: String(port) };
  delete env.ASPNETCORE_PORT;
  delete env.HTTP_PLATFORM_PORT;
  api = spawn(process.execPath, ['dist/main.js'], { cwd: apiDir, env, stdio: ['ignore', out, out], windowsHide: true });
  fs.closeSync(out);
  fs.writeFileSync(pidFile, String(api.pid));
  log(`api started (pid ${api.pid}, port ${port}) — log: ${file}`);
  api.on('exit', (code, signal) => {
    api = null;
    if (stopping) return;
    delay = Date.now() - started > 60_000 ? 1000 : Math.min(delay * 2, 30_000);
    log(`api exited (${code ?? signal}) — restart in ${delay / 1000}s, see ${file}`);
    setTimeout(startApi, delay);
  });
}

// ---------------------------------------------------------------- web (Next.js ใน process นี้)
let server = null;

async function startWeb() {
  process.chdir(webDir);
  process.env.NODE_ENV = 'production';
  const mod = require(require.resolve('next', { paths: [webDir] }));
  const next = mod.default || mod;
  const app = next({ dir: webDir, dev: false, hostname: '127.0.0.1', port: webPort });
  await app.prepare();
  const handle = app.getRequestHandler();
  server = http.createServer((req, res) => handle(req, res));
  // ต้องเป็น 127.0.0.1: IIS ตรวจว่ามี process ฟังพอร์ตนี้ทาง IPv4 แล้วส่งคำขอมาที่ 127.0.0.1
  server.listen(webPort, '127.0.0.1', () => log(`web listening on 127.0.0.1:${webPort}`));
}

function shutdown() {
  if (stopping) return;
  stopping = true;
  log('stopping');
  if (api) api.kill();
  if (server) server.close();
  setTimeout(() => process.exit(0), 3000);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGBREAK', shutdown);
process.on('exit', () => {
  if (api) {
    try { api.kill(); } catch {}
  }
});

stopStaleApi();
startApi();
startWeb().catch((e) => {
  console.error(e);
  stopping = true;
  if (api) api.kill();
  process.exit(1);
});
