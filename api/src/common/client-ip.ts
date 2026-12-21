import type { Request as ExpressRequest } from 'express';

/** The visitor's address: requests come through the web server's proxy, which appends the real one last to X-Forwarded-For. */
export function clientIp(r: ExpressRequest) {
  // From outside the chain is Cloudflare → local filter → web proxy, each appending to X-Forwarded-For:
  // the right-most entry that is not this machine is the visitor's real address (they cannot fake what is appended after them).
  // IIS may add an entry with its port ("1.2.3.4:5678" or "[::1]:5678") — keep the address only.
  const hops = String(r.headers['x-forwarded-for'] ?? '')
    .split(',')
    .map((x) => x.trim().replace(/^\[(.*)\](:\d+)?$/, '$1').replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, '$1').replace(/^::ffff:/, ''))
    .filter(Boolean);
  const outside = [...hops].reverse().find((h) => !/^(127\.|::1$)/.test(h));
  return outside ?? (r.ip ?? r.socket.remoteAddress ?? '').replace(/^::ffff:/, '');
}
