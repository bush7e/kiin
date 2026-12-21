import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { NextConfig } from 'next';
import { PHASE_PRODUCTION_SERVER } from 'next/constants';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';

/** Path part of PUBLIC_URL in api/.env, e.g. '/enter' for https://app.surinsugar.com/enter — '' for its own domain. */
function basePathFromPublicUrl(): string {
  try {
    const line = readFileSync(path.join(__dirname, '..', 'api', '.env'), 'utf8').match(/^\s*PUBLIC_URL\s*=\s*["']?([^"'\r\n#]+)/m);
    return line ? new URL(line[1].trim()).pathname : '';
  } catch {
    return '';
  }
}

/** basePath the current .next build was made with (undefined = no build yet). */
function builtBasePath(): string | undefined {
  try {
    const files = JSON.parse(readFileSync(path.join(__dirname, '.next', 'required-server-files.json'), 'utf8'));
    return String(files.config?.basePath ?? '');
  } catch {
    return undefined;
  }
}

// Served under a sub-path (e.g. https://app.surinsugar.com/enter → /enter). BASE_PATH in the environment wins,
// else it comes from PUBLIC_URL in api/.env, so every build (build.ps1, install/setup.mjs, npm run build) agrees.
// The production server (next start / iis/start.cjs) re-reads this file: it keeps the path of the build it serves,
// because pages, /_next assets and the /api rewrite were baked with it.
// Empty = own domain. See lib/base-path.ts for the paths Next does not prefix by itself.
export default function config(phase: string): NextConfig {
  const configured = () => (process.env.BASE_PATH ?? basePathFromPublicUrl()).replace(/\/+$/, '');
  const BASE_PATH = phase === PHASE_PRODUCTION_SERVER ? (builtBasePath() ?? configured()) : configured();
  if (BASE_PATH && !/^(\/[A-Za-z0-9._~-]+)+$/.test(BASE_PATH)) throw new Error(`BASE_PATH must look like /enter (got "${BASE_PATH}")`);

  return {
    basePath: BASE_PATH || undefined,
    env: { NEXT_PUBLIC_BASE_PATH: BASE_PATH },
    // Lets a phone on the office network open the dev server (see scripts/https-proxy.mjs for camera access).
    // Add this PC's current Wi-Fi IP here when it changes (DHCP), or pages opened by IP stop auto-reloading.
    // *.trycloudflare.com = the temporary public tunnel (scripts/public-tunnel.mjs).
    allowedDevOrigins: ['192.168.22.14', '192.168.22.24', '192.168.230.106', '192.168.22.42', '192.168.230.135', '192.168.230.141', '192.168.0.121', '10.69.16.108', '192.168.0.124', '127.0.0.1', '172.16.1.119', '10.248.116.108', '*.trycloudflare.com'],
    // Browser talks only to Next; /api is proxied so the auth cookie stays same-origin.
    async rewrites() {
      return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
    },
  };
}
