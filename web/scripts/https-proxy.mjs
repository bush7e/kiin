// Local HTTPS in front of the dev web server, so a phone on the same Wi-Fi can open the camera (browsers only allow
// camera access on https or localhost).  Usage:  node scripts/https-proxy.mjs   → https://<this PC's IP>:3443
// Needs web/.certs/dev.key + dev.crt (self-signed; the phone shows a one-time warning).  Test use only.
import { readFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

const TARGET = { host: '127.0.0.1', port: 3000 };
const PORT = Number(process.env.HTTPS_PORT ?? 3443);
const opts = { key: readFileSync('.certs/dev.key'), cert: readFileSync('.certs/dev.crt') };

const server = https.createServer(opts, (req, res) => {
  const up = http.request({ ...TARGET, method: req.method, path: req.url, headers: { ...req.headers, 'x-forwarded-proto': 'https' } }, (r) => {
    res.writeHead(r.statusCode ?? 502, r.headers);
    r.pipe(res);
  });
  // the dev server may restart mid-answer (e.g. its memory restart): never crash the proxy for that
  up.on('error', () => {
    if (res.headersSent) res.destroy();
    else { res.writeHead(502); res.end('web server is not running on port 3000'); }
  });
  req.on('error', () => up.destroy());
  res.on('error', () => up.destroy());
  req.pipe(up);
});

// hot-reload websocket of the dev server
server.on('upgrade', (req, socket, head) => {
  const up = net.connect(TARGET.port, TARGET.host, () => {
    up.write(`${req.method} ${req.url} HTTP/1.1\r\n` + Object.entries(req.headers).map(([k, v]) => `${k}: ${v}`).join('\r\n') + '\r\n\r\n');
    up.write(head);
    socket.pipe(up).pipe(socket);
  });
  up.on('error', () => socket.destroy());
  socket.on('error', () => up.destroy());
});

server.listen(PORT, '0.0.0.0', () => console.log(`HTTPS proxy ready on port ${PORT} → http://${TARGET.host}:${TARGET.port}`));
