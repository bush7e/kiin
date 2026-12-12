import type { NextConfig } from 'next';

const API_URL = process.env.API_URL ?? 'http://localhost:4000';

const nextConfig: NextConfig = {
  // Lets a phone on the office network open the dev server (see scripts/https-proxy.mjs for camera access).
  // Add this PC's current Wi-Fi IP here when it changes (DHCP), or pages opened by IP stop auto-reloading.
  // *.trycloudflare.com = the temporary public tunnel (scripts/public-tunnel.mjs).
  allowedDevOrigins: ['192.168.22.14', '192.168.22.24', '192.168.230.106', '192.168.22.42', '192.168.230.135', '192.168.0.121', '10.69.16.108', '192.168.0.124', '127.0.0.1', '172.16.1.119', '10.248.116.108', '*.trycloudflare.com'],
  // Browser talks only to Next; /api is proxied so the auth cookie stays same-origin.
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API_URL}/api/:path*` }];
  },
};

export default nextConfig;
