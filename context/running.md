# Running (Windows)

[← index](index.md)

PowerShell execution policy was set to `RemoteSigned` for the CurrentUser on 15 ธ.ค. 2569 (user request), so plain `npm` works in new PowerShell windows (before that `npm.ps1` was blocked and `npm.cmd` was needed).
Three terminals, from the repo root: `npm run db` → wait for "PostgreSQL ready" → `npm run api` → `npm run web` (root scripts call `dev` in `api/` and `web/`; inside those folders the script is `npm run dev`).
**Production (15 ธ.ค. 2569):** `npm run build` (= `build:api` + `build:web`), then `npm run db` → `npm run start:api` → `npm run start:web` (or `prod:web` = build + start). `next start` refuses to run without a build; stop `next dev` before `build:web` (both use `web/.next`) and rebuild after using dev again. A `next/font` error ("reading '1'") = Google Fonts download failed — run the build again.
Open http://localhost:3000 (LAN: http://<this PC's Wi-Fi IP>:3000 — it is DHCP, was 192.168.230.106 on 2 ธ.ค. 2569, 192.168.230.135 on 7 ธ.ค. 2569, 192.168.0.121 later on 7 ธ.ค. 2569, 10.69.16.108 on 8 ธ.ค. 2569 — new network, back to 192.168.230.135 on 9 ธ.ค. 2569, 192.168.0.124 later on 9 ธ.ค. 2569, 172.16.1.119 on 10 ธ.ค. 2569, 10.248.116.108 later on 10 ธ.ค. 2569, 192.168.22.14 on 11 ธ.ค. 2569).
The IP must be listed in `allowedDevOrigins` (127.0.0.1 is listed too, for testing in the in-app browser) (`web/next.config.ts`, restart `web` after editing) or pages opened by IP keep running stale JS.
Phone camera scanning needs HTTPS: `node scripts/https-proxy.mjs` in `web/` → https://<IP>:3443 (or preview_start "https"; self-signed cert in `web/.certs`, regenerated 11 ธ.ค. 2569 for 192.168.22.14, .22.24, .22.42, 10.248.116.108, 172.16.1.119, 192.168.0.124, 192.168.230.135, 10.69.16.108, .230.106, 192.168.0.121 + localhost, valid to Dec 2029 — regenerate with openssl when the IP changes, or the phone shows a name mismatch).

Checks: `cd web && npx tsc --noEmit`, `cd api && npx tsc --noEmit -p .`. There is no automated test suite;
features were verified with ad-hoc API scripts and the in-app browser.
