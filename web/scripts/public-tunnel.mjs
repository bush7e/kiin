// Temporary public access for the self-service training link (door 2) while IT has not put the site online yet.
//
//   node scripts/public-tunnel.mjs        (run in web/, with db + api + web already running)
//
// 1. A small filter on http://localhost:3100 forwards ONLY what the training page needs to the web server (port 3000).
//    Everything else — the login page, requests, settings, the rest of the API — answers 404 from outside.
// 2. Cloudflare "quick tunnel" (free, no account) gives that filter a public https://<random>.trycloudflare.com address.
// 3. The address is written to api/.public-url, so the link dialog and QR use it at once (no API restart).
//    Stop with Ctrl+C: the file is removed and links go back to the address the employee's browser uses.
// The address changes every time this starts — links sent earlier stop working; send them again.
// Employees inside the factory keep using http://localhost:3000 / http://<this PC's IP>:3000 as before.
// cloudflared.exe: set CLOUDFLARED=<path> or keep it at C:\Users\ASUS\cloudflared\cloudflared.exe (or on PATH).

import { spawn } from 'node:child_process';
import { existsSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PORT = Number(process.env.TUNNEL_PORT ?? 3100);
const TARGET = { host: '127.0.0.1', port: Number(process.env.WEB_PORT ?? 3000) };
const here = path.dirname(fileURLToPath(import.meta.url));
const URL_FILE = path.resolve(here, '../../api/.public-url');
const EXE = process.env.CLOUDFLARED ?? (existsSync('C:/Users/ASUS/cloudflared/cloudflared.exe') ? 'C:/Users/ASUS/cloudflared/cloudflared.exe' : 'cloudflared');

/** The only paths reachable from outside: the training page, its API, quiz pictures and the page's own files. */
const ALLOWED = [/^\/t\/[\w-]+\/?$/, /^\/p\/[\w-]+\/?$/, /^\/train\/?$/, /^\/api\/training\/(base|pass\/[\w-]+)$/, /^\/api\/training\/link\/[\w-]+(\/(identify|views|attempts)|\/views\/\d+)?$/, /^\/api\/training\/images\/[\w.-]+$/, /^\/_next\//, /^\/logo\.png$/, /^\/favicon\.ico$/];

function allowed(rawUrl) {
  const raw = rawUrl.split('?')[0];
  // Encoded dots/slashes or backslashes could sneak past the patterns after decoding — refuse them outright.
  if (/%2e|%2f|%5c|\\/i.test(raw)) return false;
  const p = new URL(rawUrl, 'http://x').pathname;
  return ALLOWED.some((re) => re.test(p));
}

const BLOCKED_PAGE = `<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ไม่พบหน้านี้</title><body style="font-family:sans-serif;text-align:center;padding:3rem 1rem;color:#334155">
<h1 style="font-size:1.25rem">ไม่พบหน้านี้</h1><p>ลิงก์นี้ใช้ได้เฉพาะหน้าอบรมความปลอดภัยที่พนักงานส่งให้<br>กรุณาเปิดจากลิงก์ที่ได้รับอีกครั้ง</p></body></html>`;

const server = http.createServer((req, res) => {
  if (!allowed(req.url ?? '/')) {
    res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(BLOCKED_PAGE);
  }
  const up = http.request({ ...TARGET, method: req.method, path: req.url, headers: req.headers }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  up.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('เว็บในโรงงานยังไม่ได้เปิด (port 3000)');
  });
  req.pipe(up);
});

// Next.js dev server's live-reload socket (/_next/webpack-hmr) — pass the raw connection through.
server.on('upgrade', (req, socket, head) => {
  if (!allowed(req.url ?? '/')) return socket.destroy();
  const up = net.connect(TARGET.port, TARGET.host, () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n${Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n')}\r\n\r\n`);
    if (head?.length) up.write(head);
    socket.pipe(up).pipe(socket);
  });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
});

server.listen(PORT, '127.0.0.1', () => console.log(`ตัวกรอง: http://localhost:${PORT} → เว็บ :${TARGET.port} (เปิดเฉพาะหน้าอบรม)`));

const cf = spawn(EXE, ['tunnel', '--no-autoupdate', '--url', `http://localhost:${PORT}`], { stdio: ['ignore', 'pipe', 'pipe'] });
let announced = false;
const watch = (chunk) => {
  const text = chunk.toString();
  const m = text.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (m && !announced) {
    announced = true;
    writeFileSync(URL_FILE, m[0]);
    console.log(`\n==============================================\n  ลิงก์สาธารณะ: ${m[0]}\n  (ลิงก์อบรมและ QR จะใช้ที่อยู่นี้ — ปิดด้วย Ctrl+C)\n==============================================\n`);
  }
  if (/ERR|error/i.test(text) && !/Thank you for trying/i.test(text)) process.stderr.write(text);
};
cf.stdout.on('data', watch);
cf.stderr.on('data', watch);
cf.on('error', (e) => {
  console.error(`เปิด cloudflared ไม่ได้ (${EXE}): ${e.message}`);
  shutdown(1);
});
cf.on('exit', (code) => {
  console.log(`cloudflared หยุดทำงาน (code ${code})`);
  shutdown(code ?? 0);
});

function shutdown(code) {
  try {
    rmSync(URL_FILE, { force: true });
  } catch {}
  try {
    cf.kill();
  } catch {}
  server.close();
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));
