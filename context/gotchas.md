# Gotchas

[← index](index.md)

- Rows inserted straight into the DB (demo data) must also bump `request_no_sequences.lastNo`, or the next real request collides on `requestNo` (unique) and saving fails.
- Training link dialog: when the form is opened on localhost the link uses this PC's LAN address (`lanUrl` from the API, dev only); `PUBLIC_URL` wins when set. Dev servers are slow on first open of a page (compile) — do not click twice, each save creates a draft.
- QR pass (`web/app/print/[id]/passes/page.tsx`) is compact (~790 px tall, fits a phone) and shows the request number in a big box under the QR — the number guards type when the camera fails.
- Never put `overflow-x` on `<html>` (globals.css): it makes `<body>` a scroll box and breaks the sticky side menu.

- Prisma `generate` fails with EPERM while the API is running (engine DLL locked). Types still regenerate and
  `nest start --watch` reloads fine; restart the API if runtime client errors appear.
- `prisma migrate reset` requires explicit user consent (`PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION`); ask first,
  and remember the user may have real test data.
- Port 3000 may already be taken by another project (e.g. `ki-expense` in Downloads) after a reboot — check which process owns it
  (`Get-CimInstance Win32_Process`) before assuming the page you see is this app.
- The scan feed (`GateService.scanSeq`) starts from `Date.now()` so open guard pages keep working after an API restart.
  Scans are tagged with the scanning screen's gate (`?gate=` on `/gate/qr`): a screen set to ป้อม 1 only pops up ป้อม 1 scans, ป้อม 2 only ป้อม 2 (user, 7 ธ.ค. 2569); a screen with no gate sees all.
- Admin gets the guard console (`GuardConsole`) on `/gate`; HR gets the general view.
- Thai text in shell `curl -d` arguments gets mangled on this Windows bash — write JSON via Node scripts instead.
- New PostgreSQL clusters must be UTF-8 (`initdbFlags` in `scripts/dev-db.mjs`); Thai Windows defaults to WIN874.
- Never use the browser's `prompt()` (it crashes in in-app browsers): the ป้อม 1 plate check is `PlateCheckDialog` in gate-shared.tsx (12 ธ.ค. 2569); ป้อม 2 entry asks no plate.
- API endpoints that return nothing use `@HttpCode(204)`; `web/lib/api.ts` handles empty bodies.
- Git author is configured as `bush7e <levelgoup@gmail.com>`; the user's work email is papavarin.s@surinsugar.com.
- The web can run under a sub-path (`PUBLIC_URL=https://app.surinsugar.com/enter` → basePath `/enter`, 15 ธ.ค. 2569). Next prefixes `<Link>`, `router.push`, `redirect()`, `/_next` and the `/api` rewrite by itself; raw `<a href="/api/…">`, `<img src="/…">`, `fetch()`, `window.open` and `location.href` do **not** — wrap them in `withBase()` from `web/lib/base-path.ts` (`stripBase()` for `location.pathname` passed back to the router). The production server re-reads `next.config.ts` and keeps the basePath recorded in `.next/required-server-files.json`; changing `PUBLIC_URL` needs a web rebuild. In Git Bash, `BASE_PATH=/enter` gets turned into `C:/Program Files/Git/enter` — set it from PowerShell.
