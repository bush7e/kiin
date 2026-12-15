# Stack and layout

[← index](index.md)

- `api/` — NestJS 11 + Prisma 6 + PostgreSQL, port 4000, global prefix `/api`. JWT in httpOnly cookie `svp_token`.
- `web/` — Next.js 15 (App Router, client components) + React 19 + Tailwind 4, port 3000.
  `/api/*` is proxied to the API by `next.config.ts` rewrites, so the cookie is same-origin.
- Dev DB: `npm run db` (in `api/`) starts `embedded-postgres` on port 5433, data in `api/.pgdata` (forced UTF-8). User, password, port and database name come from `DATABASE_URL` in `api/.env` (15 ธ.ค. 2569, user) — nothing is hard-coded in `dev-db.mjs`. The password is stored in the cluster when it is first created, so editing `.env` alone does not change it (the script then stops with a clear message).
- Employee login: CyberHRM on SQL Server `192.168.20.9`, view `V_Bank` (see "HR integration").

Key files: `api/prisma/schema.prisma`, `api/src/requests/workflow.service.ts` (all approval steps),
`api/src/common/hrm.service.ts`, `api/src/auth/auth.controller.ts`, `web/components/RequestForm.tsx`,
`web/app/(main)/requests/[id]/assess/page.tsx`, `web/app/(main)/gate/page.tsx`, `web/app/(main)/admin/page.tsx`.

Theme colours are the `@theme` tokens (`brand-*`, `navy-*`, `leaf-*`) in `web/app/globals.css`.
**Switch themes with one command (run in `web/`): `node themes/apply-theme.mjs navy-classic` (original navy blue) or `... sky-bright`.**
It edits only the tokens + `body` background (globals.css), `themeColor` (layout.tsx) and the two main report-chart colours; the round trip
sky → navy was verified byte-identical to the original files. Add a theme by adding an entry to `THEMES` in that script.
**Current trial theme (13 พ.ย. 2569): `sky-bright`.** To go back to the customer's original look: `node themes/apply-theme.mjs navy-classic`.
(`web/themes/navy-classic.css` is a readable copy of the original values; it is not imported.)
A light/dark mode toggle was built (13 พ.ย. 2569) and removed again at the user's request — there is no dark mode in the app.
An earlier emerald-green trial was reverted; it had also edited brand-role classes by hand — that is why the switcher touches tokens only.
The desktop side menu can be collapsed to icons with the "ย่อเมนู" button at its bottom (`AppShell.tsx`, remembered per browser in
`localStorage` key `svp_nav_collapsed`); the phone drawer is never collapsed.
Semantic colours stay the same in every theme: blue for "info / inside", green for success, amber/orange for waiting, red for rejected.
Note: `brand-200/300/400` exist only in `sky-bright`; in the navy theme classes using them render nothing.
