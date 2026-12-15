# ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ — บริษัท น้ำตาลสุรินทร์ จำกัด

Web app for employees to bring outside visitors (contractors, auditors, media…) into the sugar factory,
following form **FM-51110-60** and procedure **SD-50000-100**. UI text is Thai; talk to the user in Thai.
See `README.md` for setup and the user-facing feature list, `DEPLOY.md` for the IT install guide.

## Project knowledge lives in `context/`

**Start every session by reading [`context/index.md`](context/index.md)**, then the topic file for the area you are about to touch
(workflow, gates, cars, training, HR integration, …). Those files hold the customer's and the user's decisions — do not undo them.
When you finish a piece of work: update the topic file so it matches the code, and add a dated line (Thai BE date, e.g. 15 ธ.ค. 2569)
at the top of [`context/worklog.md`](context/worklog.md). A new topic gets a new file (features go in `context/features/`) and a row in `index.md`.
`context/` is internal (export-ignored, like this file) — never write passwords, `.env` values, real ID numbers or personal data there.

## Essentials

- `api/` — NestJS 11 + Prisma 6 + PostgreSQL, port 4000, prefix `/api`, JWT in httpOnly cookie `svp_token`.
  `web/` — Next.js 15 (App Router) + React 19 + Tailwind 4, port 3000, proxies `/api/*` to the API.
- Dev (3 terminals, from the repo root): `npm run db` (wait for "PostgreSQL ready") → `npm run api` → `npm run web`.
  Production: `npm run build` once, then `npm run db` → `npm run start:api` → `npm run start:web`. Stop `next dev` before `build:web` (shared `web/.next`).
  Details, LAN IPs, HTTPS for phone scanning: [`context/running.md`](context/running.md).
- Checks: `cd web && npx tsc --noEmit`, `cd api && npx tsc --noEmit -p .`. No automated test suite — verify with API scripts and the browser.

## Never

- Never commit `api/.env` or print the CyberHRM password; never read anyone's `Pws` to log in; never select `AccountNO` or `TaxID` from `V_Bank`.
- Never treat `V_Bank.ResignStatus = 0` as "working" — it is inverted (see [`context/hr-integration.md`](context/hr-integration.md)).
- Never run `prisma migrate reset` or wipe data without asking the user first.
- Never test card reading with a real person's ID card; fake test images stay in the scratchpad, never in the repo.
- Never show full ID numbers to anyone but HR (and ADMIN) — see [`context/features/id-numbers-group-qr.md`](context/features/id-numbers-group-qr.md).
- More traps (Prisma EPERM, Thai text in curl, `prompt()`, `overflow-x` on `<html>`, port 3000 taken…): [`context/gotchas.md`](context/gotchas.md).
