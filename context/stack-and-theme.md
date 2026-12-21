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
**Current theme (19 ธ.ค. 2569): `neon`** — electric violet, deep indigo, a cyan → violet → pink line and glow on dark bands (`.accent-line`, `.accent-text`, `.accent-bar`, `.hero-decor` in globals.css; tokens `accent-a/b/c/icon`, which the other themes do not have). The user wants vivid and Gen Z: muted colours ("สีดูหม่นๆ") and gold ("ดูแก่") were both rejected. Pass colours (yellow/green) and status colours never follow the theme. Previous: `node themes/apply-theme.mjs sky-bright`. To go back to the customer's original look: `node themes/apply-theme.mjs navy-classic`.
(`web/themes/navy-classic.css` is a readable copy of the original values; it is not imported.)
A light/dark mode toggle was built (13 พ.ย. 2569) and removed again at the user's request — there is no dark mode in the app.
An earlier emerald-green trial was reverted; it had also edited brand-role classes by hand — that is why the switcher touches tokens only.
The desktop side menu can be collapsed to icons with the "ย่อเมนู" button at its bottom (`AppShell.tsx`, remembered per browser in
`localStorage` key `svp_nav_collapsed`); the phone drawer is never collapsed.
Semantic colours stay the same in every theme: blue for "info / inside", green for success, amber/orange for waiting, red for rejected.
Note: `brand-200/300/400` exist only in `sky-bright`; in the navy theme classes using them render nothing.

## ปุ่ม หน้าต่าง กล่องยืนยัน (user, 19 ธ.ค. 2569 — "ให้ดูทันสมัย")

- `Modal` (`web/components/ui.tsx`): title bar is outside the scrolling part (the scroll bar must not cut the rounded corners), blurred backdrop on its own layer, slides up on phones / pops on desktop, Esc closes the top one only.
- **Never use the browser's `confirm()` / `alert()`**: `if (!(await askConfirm('ลบ…?'))) return;` and `showMessage(text)` from `web/components/confirm.tsx` (`ConfirmHost` is in the root layout). Text up to the first "? " or newline = heading, rest = details; ลบ/ปิด/เอา/ข้าม → red and focus starts on ยกเลิก.
- Tailwind 4 draws a bare `border` / `border-b` in black; `globals.css` sets light grey as the default.
- Borders (user, 19 ธ.ค. 2569): boxes get `slate-200`, or `brand` when chosen / ticked / needing a choice. No amber, red or green outlines of 300 and up around boxes — a warning shows in its badge, icon or fill. Exceptions: pass colours (`zone-card.tsx`) and the จป. risk / result buttons.
- Dates: never `<input type="date">` / `"month"` — use `DateInput` (`components/date-input.tsx`): same value (`YYYY-MM-DD` ค.ศ., `YYYY-MM` with `month`) and `onChange={(e) => e.target.value}`, shown and picked in พ.ศ. on computers and phones; `name` + `defaultValue` for FormData forms. `min`/`max` block the form like the native field. Birth dates keep `BirthDateInput`.
- Times: never `<input type="time">` — use `TimeInput` (`components/time-input.tsx`), value `HH:mm`, always 24-hour.
- Drop-down lists: keep writing plain `<select><option>`; `SelectHost` (root layout, `components/select-host.tsx`) draws the app's own list with a mouse/keyboard and sends a normal `change` event. Touch devices keep the system picker.
- Drop-down fields: `select.input` gets the soft arrow by itself; a select without `.input` needs the class `pick`. `Alert` adds its own icon — do not put another one in it.

- Every page heading: `<PageHeader icon={…}>`; the page file must be `'use client'` (a lucide icon cannot cross from a server component — tsc does not catch it, the page crashes). Custom dark bands use `<HeroDecor />` behind `relative` content.
- Tabs / filter buttons with one choice: `Tabs` in `ui.tsx` (`count`, `alert: 'red' | 'amber'` for waiting work). Row buttons: `VIEW_BTN` / `ACTION_BTN` in `RequestTable.tsx`.
- Data tables (user, 19 ธ.ค. 2569): use `Table` from `ui.tsx`, or `className="tbl"` inside a `tbl-box` (`tbl-tight` for wide ones). No vertical lines, zebra rows or own hover colours; an opened detail row gets `tbl-detail`. Missing values are plain grey text; coloured chips only for what needs attention. People get `Avatar` (hidden below 2xl on ข้อมูลบัตร to fit 1280 px).
- Wide tables (ข้อมูลบัตร, ค้นหาบุคคล, รถ) must fit at 1280 px: `body` hides sideways overflow, so a column past the edge cannot be reached. Below `xl` they scroll inside their own box and the head is not sticky.

## รายการยาว: แบ่งหน้า + จำค่า (user, 18 ธ.ค. 2569)

- `Pager` ใน `web/components/ui.tsx`: "แสดง 51–100 จาก 230 รายการ" + ‹ 1 … 4 5 6 … 9 › (ไม่แสดงถ้ามีหน้าเดียว, กดแล้วเลื่อนขึ้นบนสุด).
- `useRemembered(key, initial)` ใน `web/lib/remember.ts`: เก็บหน้า/คำค้น/ตัวกรองใน sessionStorage (`svp:list:*`) → เปิดรายการแล้วกดย้อนกลับมาหน้าเดิม; ล้างตอน logout (`forgetLists`). ห้ามเก็บข้อมูลส่วนบุคคลในนี้.
- ใช้แล้ว: รายการคำขอ (20/หน้า, key แยกตาม user id), ค้นหาบุคคล (50/หน้า — ไม่มีตัวกรองคำนวณอบรมเฉพาะหน้าที่แสดง, มีตัวกรองต้องคำนวณทุกคนก่อน), ข้อมูลบัตรผู้เข้าพื้นที่ (50/หน้า), รถเข้าพื้นที่รายวัน (50/หน้า ตัดฝั่งเว็บ — ข้อมูลทั้งวันโหลดมาครั้งเดียว, วันที่ไม่จำ), ประวัติเกิน 60 นาที (50/หน้า). เปลี่ยนตัวกรอง/คำค้น → กลับหน้า 1; หน้าที่จำไว้เกินจำนวนจริง → ไปหน้าสุดท้าย.
- API: `GET /people?page=` → {total,page,pageSize,items}; `/id-cards?page=` → +total,page,pageSize; `/vehicles/overstays?page=` → {items,total,page,pageSize} (เดิมเป็น array). ปัญหาขาออกยังโหลด 300 รายการล่าสุด (มีน้อย).
