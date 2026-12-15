# ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ — บริษัท น้ำตาลสุรินทร์ จำกัด

Web app for employees to bring outside visitors (contractors, auditors, media…) into the sugar factory,
following form **FM-51110-60** and procedure **SD-50000-100**. UI text is Thai; talk to the user in Thai.
See `README.md` for setup and the user-facing feature list.

## Stack and layout

- `api/` — NestJS 11 + Prisma 6 + PostgreSQL, port 4000, global prefix `/api`. JWT in httpOnly cookie `svp_token`.
- `web/` — Next.js 15 (App Router, client components) + React 19 + Tailwind 4, port 3000.
  `/api/*` is proxied to the API by `next.config.ts` rewrites, so the cookie is same-origin.
- Dev DB: `npm run db` (in `api/`) starts `embedded-postgres` on port 5433, data in `api/.pgdata` (forced UTF-8).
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

## Running (Windows)

PowerShell blocks `npm.ps1` on this machine — use `npm.cmd` or a Command Prompt / Git Bash terminal.
Three terminals: `npm.cmd run db` (in `api/`) → wait for "PostgreSQL ready" → `npm.cmd run dev` in `api/` → `npm.cmd run dev` in `web/` (there are no `api` / `web` scripts).
Open http://localhost:3000 (LAN: http://<this PC's Wi-Fi IP>:3000 — it is DHCP, was 192.168.230.106 on 2 ธ.ค. 2569, 192.168.230.135 on 7 ธ.ค. 2569, 192.168.0.121 later on 7 ธ.ค. 2569, 10.69.16.108 on 8 ธ.ค. 2569 — new network, back to 192.168.230.135 on 9 ธ.ค. 2569, 192.168.0.124 later on 9 ธ.ค. 2569, 172.16.1.119 on 10 ธ.ค. 2569, 10.248.116.108 later on 10 ธ.ค. 2569, 192.168.22.14 on 11 ธ.ค. 2569).
The IP must be listed in `allowedDevOrigins` (127.0.0.1 is listed too, for testing in the in-app browser) (`web/next.config.ts`, restart `web` after editing) or pages opened by IP keep running stale JS.
Phone camera scanning needs HTTPS: `node scripts/https-proxy.mjs` in `web/` → https://<IP>:3443 (or preview_start "https"; self-signed cert in `web/.certs`, regenerated 11 ธ.ค. 2569 for 192.168.22.14, .22.24, .22.42, 10.248.116.108, 172.16.1.119, 192.168.0.124, 192.168.230.135, 10.69.16.108, .230.106, 192.168.0.121 + localhost, valid to Dec 2029 — regenerate with openssl when the IP changes, or the phone shows a name mismatch).

Checks: `cd web && npx tsc --noEmit`, `cd api && npx tsc --noEmit -p .`. There is no automated test suite;
features were verified with ad-hoc API scripts and the in-app browser.

## Workflow (agreed with the customer)

**Order changed 7 ธ.ค. 2569 (user's request): พนักงาน → หัวหน้าฝ่าย → HR → จป. → รปภ.** (was พนักงาน → จป. → HR → หัวหน้าฝ่าย → รปภ.).
Status names are unchanged, only the transitions moved; requests already mid-flow on that day simply continue from their status under the new order.
**จป. is back ON (user, 12 ธ.ค. 2569)** — order พนักงาน → หัวหน้าฝ่าย → HR → จป. → รปภ.; the switch `workflow.safetyStep` is now **on**
(was off 7–11 ธ.ค.); all 5 training sets are on. Answer keys are still drafts until จป. confirms them.
**12 ธ.ค. 2569 changes (user's list):** training no longer blocks submit — visitors may train via the link from the draft until the visit ends
(`LINK_OPEN_STATUSES` in training.ts: DRAFT…IN_PROGRESS); the request page's training card has "ส่งลิงก์อบรม" for the host, a big
passed/not-passed banner, auto-refresh 15 s; จป. (SAFETY/ADMIN) sees attempts count, score per attempt and **every answer** ("ดูคำตอบทุกข้อ").
**จป. may allow entry even when nobody passed or no set was chosen** (user, 12 ธ.ค. 2569 — a block was built and removed the same day at the user's request): the assess page only shows an amber note listing who has not passed / "ไม่ได้เลือกชุดอบรม", re-checked every 15 s. `TrainingService.untrained` remains as a helper (unused).
The จป. queue (/tasks/assess) and /requests for SAFETY/ADMIN show a "แบบทดสอบ / อบรม" column (`training` in the list API: set name + passed/total,
ID numbers never sent). **ป้อม 2 handbook:** first entry into the factory zone needs the guard to hand over the safety handbook —
`HandbookDialog` (gate-shared.tsx) → `handbook: true`; stored once per request on `RequestVisitor.handbookAt/handbookById`, `GateLog.handbookGiven`
(migration `20261212090000_factory_handbook`); chips "รับคู่มือแล้ว / ยังไม่รับคู่มือ" in the gate dialog and on the request detail.
The earlier hold notes below (จป. OFF) are history.
**Agreed process (presented to and accepted by the customer, confirmed by the user 9 ธ.ค. 2569): ผู้ขออนุญาต → หัวหน้าฝ่าย → HR → รปภ.**
จป. is not an approval step; จป. takes the visitors to safety training themselves, outside the system's approval chain.
**The จป. step can be switched off** (was off 7–11 ธ.ค. 2569; **ON again since 12 ธ.ค. 2569**): ตั้งค่าระบบ → หัวหน้าฝ่าย (สายอนุมัติ) →
"ข้ามขั้นตอน จป. / เปิดขั้นตอน จป." (ADMIN only; `PUT /admin/workflow`, read by everyone via `GET /master/workflow`; stored in `system_settings`
key `workflow.safetyStep`, helper `api/src/common/settings.ts`; each change audited, entity `setting`). While off, HR approval is final
(`hrReview` → `APPROVED` + QR); requests already in `PENDING_SAFETY` still wait for จป. The home steps and the request's ขั้นตอน card drop the จป. row.

1. พนักงาน (REQUESTER) fills the request and **must tick the host confirmation** — only employees may bring outsiders;
   the submitter is recorded as "พนักงานผู้พาเข้า". → `PENDING_APPROVAL`, routed (`WorkflowService.routeToApprovers`, called from
   `RequestsService.submit`) to the manager of the ฝ่าย the **requester chose on the form** (`Request.approvalDepartmentId` = the ฝ่าย where
   the outsiders will work, e.g. ฝ่ายผลิต — NOT necessarily the requester's own ฝ่าย; a requester from accounting can bring a contractor to the factory)
2. ผู้จัดการฝ่ายที่รับผิดชอบพื้นที่ (APPROVER) approves / rejects / returns. → `PENDING_HR`
3. ผู้จัดการฝ่าย HR (HR) approves / rejects / returns. → `PENDING_SAFETY`
4. จป. (SAFETY) scores every active risk criterion (overall = highest), picks measures, result:
   PASS / CONDITIONAL (conditions required) / REJECT / RETURN; drafts allowed. PASS/CONDITIONAL → `APPROVED`, QR token issued per visitor
   + group token + `approvedAt` (`issuePasses`).
5. รปภ. (SECURITY) scans QR / searches, records in/out per person → `IN_PROGRESS` → `COMPLETED` when all leave.
   Hourly job closes overdue requests (`EXPIRED` / `COMPLETED`).

The requester gets an in-app notification at every step. ADMIN passes every role check.
Approver routing (`pickApprovers`, keyed on `approvalDepartmentId`): everyone in the most specific tier of `approval_rules`
(dept+risk → dept → risk → any), else every APPROVER belonging to that ฝ่าย, else any APPROVER. The list is stored on the
request as `approverIds` at submit (risk-level rules can no longer match, since จป. now assesses last); **any one of them may approve** (first to act wins — `WorkflowService.lock`
row-locks the request so simultaneous clicks can't both succeed), all are notified, `approverId` records who acted.
The request detail API returns `pendingApprovers` and `canApprove` for the viewer. The form's ฝ่าย list comes from `GET /master/divisions`
(CyberHRM Cmb1 divisions, upserted as departments `HRM-<id>`, named with the "ฝ่าย" prefix) and shows which approver each ฝ่าย resolves to.

**Approval units = the customer's list (12 ธ.ค. 2569):** the form's "ฝ่าย / ส่วนที่บุคคลภายนอกจะไปทำงาน" and the settings tab "หัวหน้าฝ่าย" show exactly 10 units — departments with code `APV-01`…`APV-10` (migration `20261212200000_approval_units`, customer order), a mix of ฝ่าย and ส่วน: ฝ่ายบริหารทรัพยากรมนุษย์ (วิยดา 111155), ส่วนวิศวกรรม (ศักดา SR2059), ส่วนกระบวนการผลิต (ภุชงค์ 210353), ส่วนบริหารเครื่องจักรกลการเกษตร (อดิเรก SR3001), ฝ่ายบัญชี (วิไลพร **SR4221** — the customer sheet says SR2421, which in HR is a resigned engineer), ส่วนจัดซื้อ (อัญชลี SR4001), ฝ่ายธุรการ (ณัฐฐาณิต 111259), ฝ่ายบริหารคลังสินค้า (บุตรี SR4032), ฝ่ายรัฐกิจสัมพันธ์และหลักทรัพย์ (เมธี SR1097), ฝ่ายการเงิน (ศิเรมอร SR4002). `/master/divisions` returns the APV-* departments whenever any exist (else the old HR Cmb1 list). The 10 heads were added in the dev DB via "เพิ่มพนักงานจาก HR" (roles REQUESTER + APPROVER) — **on the production server the admin must add them again** (users/rules are not in a migration). Demo `ap` is head of **all 10 units** in the dev DB (user, 14 ธ.ค. 2569, for presentations) alongside the real heads — rules added by script, not a migration.

**ADMIN and HR manage the units and their heads (user, 14 ธ.ค. 2569)** in the tab "หัวหน้าฝ่าย (สายอนุมัติ)":
"+ เพิ่มฝ่าย / ส่วน" → `POST /admin/units` (next `APV-NN` code; the same name as a closed unit reopens it), pencil = `PUT /admin/units/:id` (rename),
bin = `DELETE /admin/units/:id` (sets `isActive=false`: hidden from the form, old requests keep it; at least one unit must stay).
"เพิ่มคน" per row → dialog: users already in the system (approvers first) or "ค้นใน HR" (`GET /admin/hrm/employees`, now HR too) →
`POST /admin/units/:id/heads {userId | employeeCode}` — adds the person from CyberHRM if new (roles REQUESTER + APPROVER), grants APPROVER if missing, creates the
plain approval rule. Removing a head (×) deletes the rule only (the APPROVER role stays). All audited (entity `department` / `approvalRule`). Tested 13/13 by API.

**Wording (user, 14 ธ.ค. 2569): the APPROVER role is shown as "ผู้จัดการฝ่าย" everywhere on screen** (was หัวหน้าฝ่าย: menu, role chip, settings tab "ผู้จัดการฝ่าย (สายอนุมัติ)", status "รอผู้จัดการฝ่ายอนุมัติ", notifications). Code names (APPROVER, headOf, HeadsTab) are unchanged. The FM-51110-60 PDF signature label (form-pdf.ts) still says หัวหน้าฝ่าย — the printed form was left as it is.

## HR integration (CyberHRM)

- Settings in `api/.env` (`HRM_SERVER`, `HRM_DATABASE`, `HRM_USER`, `HRM_PASSWORD`); never commit `.env` or print the password.
- Login: local accounts have `passwordHash` and are checked locally; everyone else is checked live against
  `V_Bank` (`PersonCode` = username, `Pws` = plaintext password, compared in JS). HR passwords are never stored.
- On each login the user is synced (`api/src/auth/employees.ts`): name, `PositionNameT`, ฝ่าย (`Cmb1ID/Cmb1NameT` →
  department code `HRM-<id>`), `CurrentTel`. New users get REQUESTER only.
- **`V_Bank.ResignStatus` is inverted vs its name** (verified on the real data, 16 พ.ย. 2569): `ResignStatus = 0` rows (3,615) all have a past `EndDate` =
  people who LEFT; `ResignStatus = 1` rows (1,330) have no `EndDate` (1,329) = people who work here now. An employee may log in / be listed only when
  `ResignStatus = 1 AND (EndDate IS NULL OR EndDate > now)` (`WORKING_SQL` / `isWorking` in `hrm.service.ts`); a password match on anyone else → blocked + deactivated.
  The first version had this backwards, so no real employee could log in — never reuse `ResignStatus = 0` as "active".
- **Never select `AccountNO` or `TaxID`** (bank account / tax ID) from `V_Bank`.
- Settings page (`/admin`, redesigned 7 ธ.ค. 2569 for ease of use): grouped tabs remembered in the URL hash (`/admin#areas`), whole-row click to edit,
  search + role filter chips + "ต้องตั้งค่าเพิ่ม" (approver without ฝ่าย) on users, role cards with descriptions in the user dialog.
  Tab "หัวหน้าฝ่าย" is one row per ฝ่าย (from `/master/divisions`): add/remove heads there writes the same `approval_rules` rows (dept, no risk);
  "(ตามสังกัด)" = no rule, falling back to approvers in that ฝ่าย; old risk-level / any-ฝ่าย rules sit in a collapsed section.
- Admin → ตั้งค่าระบบ → ผู้ใช้งานและสิทธิ์ → "เพิ่มพนักงานจาก HR" searches HR and grants roles before first login.
  When APPROVER is ticked (here or in the edit dialog) the admin must also tick **which ฝ่าย the person heads**
  (`HeadOfPicker`; saved as `approval_rules` rows with a department and no risk level via `AdminController.applyHeadOf`).
  A ฝ่าย may have several heads (customer decision: either may approve); removing APPROVER clears that person's ฝ่าย.
  Rules with a risk level are untouched.
  HR-sourced profiles are read-only there; only roles and active flag change.
- Org levels in HR: Cmb1 = ฝ่าย (10 ฝ่ายที่มีพนักงานทำงานอยู่ ตรวจสดจาก HR 10 ธ.ค. 2569; "17" ที่เคยบันทึกไว้นับรวมฝ่ายที่ไม่มีคนแล้ว), Cmb2 = ส่วน, Cmb3 = แผนก, Cmb4 = หน่วย. Customer chose ฝ่าย for approval.

## Status (as of 30 ต.ค. 2569)

News (`/news`, home card, settings tab with delete): titles open a dialog with the full text. On the home page the latest 5 rotate in a card inside the banner (slogan shown when there is none). As of 5 ธ.ค. 2569 the news table is empty (all items deleted from settings).

Done and committed: full workflow, risk assessment page (mockup-style), editable risk criteria, QR passes,
gate page, reports + CSV export, printable FM form, notifications, attachments dropzone, HR login.
Request data was cleared at the customer's request (numbering restarts at `<ปีพ.ศ.>/0001`). **Demo data wiped again 9 ธ.ค. 2569 (user request):** all requests, visitors, gate logs/issues, notifications, training sittings, ID card copies, person records and audit logs; users, roles, ฝ่าย heads, master data, settings, training sets/quizzes and documents kept; upload files kept only for documents + quiz pictures. Backup (JSON of every table + uploads) in `handover/backup-before-demo-wipe-20261209/` (gitignored, contains personal test data — do not hand over).

Verified: HR connection, HR search, wrong-password rejection, and **a successful login with a real employee account**
(tested by the user with their own credentials, 5 ธ.ค. 2569). Never read anyone's `Pws` to log in.

## Open items / next steps

- **Deployment guide for IT: `DEPLOY.md`** (Thai, 9 ธ.ค. 2569): domain + HTTPS via nginx/IIS, services (systemd/NSSM), `NODE_ENV=production`, `HOST=127.0.0.1`
  (API listen host, added to `main.ts`), backups, post-install checklist. Production builds of api + web verified in a scratch copy (web build once failed
  fetching Google Fonts, passed on retry). Source zips go to `handover/` (gitignored), made with `git archive`.
- **User's decisions 9 ธ.ค. 2569:** keep the demo users in the seed for now (IT changes their passwords after install — DEPLOY.md §9);
  **login lockout after repeated wrong passwords is deferred** ("ค่อยทำทีหลัง") — DEPLOY.md tells IT to rate-limit `POST /api/auth/login` at the proxy meanwhile.

- Divisions with no APPROVER/rule yet fall back to "every approver (company-wide) can act" — consider restricting to admin only — grant the manager role per ฝ่าย (admin → เพิ่มพนักงานจาก HR).
- **Position → role mapping** (proposed, awaiting go-ahead): table in settings mapping exact `PositionNameT`
  values to roles, applied on every login. Relevant HR positions found: พนักงานรักษาความปลอดภัย (64),
  รองหัวหน้ากะรักษาความปลอดภัย (3) → รปภ.; หัวหน้าแผนกความปลอดภัยและอาชีวอนามัย (6) → จป.;
  ผู้จัดการฝ่ายบริหารทรัพยากรมนุษย์และธุรการ → HR; ผู้จัดการฝ่าย… exists for only some ฝ่าย (counted earlier out of the older "17").
  Do not match on keywords ("ความปลอดภัย" also matches guards).
- Before go-live: deploy to a company server (production build, real PostgreSQL + backups, run as service),
  HTTPS (phone camera QR scanning needs it), assign real roles + ฝ่าย heads, disable demo accounts and change
  `admin` password, strong `JWT_SECRET`, customer UAT.
- Tell customer IT: `CaneAccount` has database-wide SELECT on CyberHRM (1,157 tables, 73 views) — should be limited
  to a narrow view with only the columns we use; `Pws` is plaintext and 27 of the 1,329 working employees use their own code as password
  (recounted 16 พ.ย. 2569 on the correct "working" group; the earlier 153 / 3 duplicates were counted on the wrong group); 1 working `PersonCode` is duplicated.
  The position → role counts below were also taken before this fix and should be recounted on working staff before use.
- Email / LINE Messaging API notifications (hook point: `NotificationsService.toUsers`). LINE Notify is discontinued.
- Visitor type: "ผู้รับเหมา" is its own type since 14 ธ.ค. 2569 (user; created by `npm run handover-data`) — check the printed FM form shows it as the customer expects.
- Seed (`api/prisma/seed.ts`) creates master data + the 8 demo users only; the sample requests/news code was removed 15 ธ.ค. 2569 (user: no demo data in the zip). `.gitattributes` `export-ignore` keeps CLAUDE.md, `.claude`, `presentation/`, the mockups and qr-lan.html out of the IT zip.

## Demo accounts (local, password `0000` since 7 ธ.ค. 2569, user request; was `demo1234`)

Short usernames since 7 ธ.ค. 2569 (user request): `ad` = admin (department "ผู้ดูแลระบบ (IT)", separate from HR), `h` = HR, `s` = จป., `ap` = approver (head of ฝ่ายวิศวกรรมฯ), `r` = requester, `g1` = guard at ป้อม 1 (`User.gate` ENTRANCE), `g2` = guard at ป้อม 2 (FACTORY, employee code E0007, added 7 ธ.ค. 2569).
The password is shorter than the 8 characters change-password requires — fine for demo logins, but change them (or disable these accounts) before go-live.

## Gotchas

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

## Request list: month filter + admin delete (11 ธ.ค. 2569, user request)

`/requests` has a month picker ("ทุกเดือน", then this month → December of next year, Thai BE names; `GET /requests?month=YYYY-MM` filters on `visitDateFrom`) and chips showing
the number of requests and people (`visitors` in the list response = visitor rows of the matching requests).
ADMIN sees a red trash button per row (desktop + phone) → confirm dialog → `DELETE /requests/:id` (`@Roles('ADMIN')` + check in
`RequestsService.remove`): hard delete, cascades to visitors/gate logs/issues/notifications, removes attachment/gate-photo files and
ID card copies no other request uses; the request number is not reused; audited (entity `request`, action `DELETE`, `oldData`).

## People search (ค้นหาบุคคล) — จป. / HR / ADMIN

Menu item above "ตั้งค่าระบบ" (`/people`, `/people/[ref]`; API `api/src/people/people.ts`, controller `people`, `@Roles('HR','SAFETY')`).
**จป. (SAFETY) is who trains the visitors and records training/certificates** (add/edit/delete = `@Roles('SAFETY')`, ADMIN passes); HR can search and view only.
In the risk assessment page (`/requests/[id]/assess`) a panel "ตรวจประวัติผู้เข้าพื้นที่" (`GET /people/by-request/:id`) lists each visitor with earlier
visits, training/certificate standing and a tick **"เคยมาแล้ว ทำงานประเภทเดิม — ไม่ต้องอบรมซ้ำ"** (`RequestVisitor.priorVisitChecked`,
`PUT /people/visitors/:id/prior-visit`, only while the request is PENDING_SAFETY; shown as a chip on the request detail). It is informational — it does not block submit.
Editing a returned request recreates its visitor rows, so the tick must be redone.
Search by name or part of the ID number over `request_visitors` (drafts excluded), grouped by `idCardNo`. The profile shows visit count
(requests that were approved/in progress/completed/expired), days actually passed through ป้อม 1, the visit history, and the person's
**training / certificate records** (`PersonRecord`, table `person_records`: kind TRAINING|CERTIFICATE, title, issuedAt, expiresAt, note,
optional file). Records are keyed by the normalized ID number, not by request, so they carry over to every future visit. HR/ADMIN add,
edit and delete them on the profile page (SAFETY/ADMIN only). Standing per kind: NONE / VALID / EXPIRING (≤ 30 days) / EXPIRED (`standing()` in people.ts).
Button "ดาวน์โหลด Excel" in the page header (8 ธ.ค. 2569, user request): `GET /people/export?q=` → everyone (or the search matches, not only the 60 shown): name, position, ID number, company (latest), every car plate, visit count, last visit; audited as entity `person`, action `EXPORT` (it contains ID numbers). Search and export share `PeopleController.collect`.
The profile has a "ดูสำเนาบัตร (ล่าสุด)" button (newest copy) and a "สำเนาบัตร" column per visit (9 ธ.ค. 2569); copies open in the in-page viewer
(`IdCardCopyViewer` / `IdCardCopyLink` in `web/components/idcard-copy.tsx`, big ปิด button — never a new tab) and every view is audited.
URLs carry a visitor row id (`ref`), never the ID number. Every profile view and record change is written to `audit_logs` (entity `person`).
Records are not yet shown to the approvers/จป./guards and do not block approval — informational only (a possible next step).

## Request form layout (user, 14 ธ.ค. 2569: "เป็นสัดส่วน ดูง่าย ชัดเจน")

`RequestForm.tsx` is split into numbered parts, each a `Section` with an id, a "ครบแล้ว / ยังไม่ครบ / ไม่บังคับ" pill and a green tick when done:
1 วัน-เวลา และผู้ขออนุญาต (two `Group` boxes) · 2 รถที่นำเข้ามา / โซน · 3 รายชื่อผู้เข้าพื้นที่ (one card per person with a header bar) · 4 วัตถุประสงค์และพื้นที่ ·
5 ประเภทบุคคลภายนอก และชุดอบรม · 6 เอกสารประกอบ (optional) · 7 อบรมความปลอดภัย (only when a set is chosen). A sticky `StepBar` under the app header shows
"กรอกแล้ว N/M ส่วน" + one chip per part (click = scroll). The completion rules (`state` in the component) mirror the submit checks — keep them in step.
Error messages and hints refer to these part numbers ("ส่วนที่ 5" etc.). Older notes below that say "section 1/2/3/4" of the form mean the earlier layout
(old 1 = now 1–3 + 6, old 2 = 4, old 3 = 5, old 4 = 7). The printed FM-51110-60 PDF keeps its own numbering.

## ประวัติพฤติกรรม (HR behaviour notes, user 14 ธ.ค. 2569)

HR writes what a person did ("ขโมยของ", "ทะเลาะวิวาท", … or own text; date, request no., detail) on the person's profile in ค้นหาบุคคล — card
"บันทึกประวัติพฤติกรรม", one row = one incident (table `person_behaviors`, migration `20261214180000_person_behaviors`; key = ID number or
`P:name|birth` like person_records). API in people.ts: `POST /people/:ref/behaviors`, `PUT|DELETE /people/behaviors/:id` (**HR only**, ADMIN passes; จป. reads), audited
(entity `person`, ADD/UPDATE/DELETE_BEHAVIOR). Lookup helper `behaviorFor()` in `api/src/people/behavior.ts` (follows earlier rows that tie ID ↔ name + birth date).
**It never blocks** (user chose: only warn). Warnings: people list chip "มีประวัติพฤติกรรม N ครั้ง"; on submit every HR user gets `PERSON_HISTORY`
(name + kinds); request page red box for HR/จป./ผู้จัดการฝ่าย/รปภ. (`behavior` in the detail API; not for the host); จป.'s history panel; gate dialog
red line per person (`behavior` on gate visitors); the host's form shows "มีประวัติ … N ครั้ง" per person with **count only** (`POST /requests/history-check`).
Tested 14/14 by API + profile, dialog, request page and form in the browser. Exit-check problems (`gate_issues`) are separate and still warn at the gate by ID number.

## Cars on the request form

The visitor section of `RequestForm.tsx` has a "รถที่นำเข้ามา" panel: type each plate once, then every visitor picks which car they ride in
("นั่งรถคัน") or "ไม่ได้นำรถเข้ามา". This is only the entry UI — the database, API, the printed FM-51110-60 PDF, QR passes and the gate still use
one `vehiclePlate` per visitor (the form copies the car's plate to each rider on save; opening a draft regroups people with the same plate,
ignoring spacing/case). The PDF layout was deliberately left unchanged (customer). The people search (`/people`) and profile show the cars a
person has come with (`vehicles` in `api/src/people/people.ts`: distinct plates, newest first; the profile also has a plate column in the visit history).

## ไอคอนบนมือถือ (PWA, 10 ธ.ค. 2569)

`web/app/manifest.ts` + `public/icons/icon-192|512.png` + `appleWebApp` in layout.tsx (added by another session) make the site installable; `components/InstallApp.tsx` is the "ติดตั้งแอปบนมือถือ" button in the phone drawer (AppShell): Android Chrome = one tap via `beforeinstallprompt`, iPhone Safari = 3-step help dialog; hidden once running standalone. No service worker (not needed for install, avoids stale caches). Real install needs HTTPS the phone trusts — the self-signed dev cert only gives a plain shortcut.

## Gates (ป้อม รปภ.)

Two gates: `GateKind.ENTRANCE` = ป้อม 1 (โซนออฟฟิศ, everyone must pass first) and `FACTORY` = ป้อม 2 (โซนโรงงาน).
Admin may give a guard a home gate (`User.gate`, optional, shown in the user edit dialog when SECURITY is ticked); a guard without one picks it on the gate page.
It only matters while the geofence is OFF — once ON the gate comes from the phone's position, so no per-guard gate is needed (user, 14 ธ.ค. 2569;
the "ต้องตั้งค่าเพิ่ม" filter no longer flags guards without a gate).
Rules (`GateService.checkIn/checkOut`): ป้อม 2 entry needs the visitor already INSIDE via ป้อม 1 (`RequestVisitor.inFactory` marks "in the factory zone");
ป้อม 2 exit only clears `inFactory`; the final exit is at ป้อม 1 (allowed even if the ป้อม 2 exit was forgotten, noted in the log).

**ตรวจก่อนออก (exit check, user's request 7 ธ.ค. 2569 — anti-theft; built simple because guards are not tech-savvy):** **checked once, at ป้อม 1 only**
(user's decision 7 ธ.ค. 2569: ป้อม 2 exit just marks "left the factory zone", one tap, no dialog, no `exitCheck` needed, holds are not released there).
Every ป้อม 1 "บันทึกออก" (single, group, guard console + general view) opens `ExitCheckDialog` (`web/components/gate-shared.tsx`): name + car plate in big text, two huge
buttons **"ปกติ — ให้ออก"** / **"พบปัญหา"**. The API refuses an exit without `exitCheck: 'PASS'` (`GateActionDto`/`GroupActionDto`); the log gets
`GateLog.exitChecked`. "พบปัญหา" → tap a reason (พบของบริษัทในรถ / พบของในกระเป๋า-สัมภาระ / ไม่ยอมให้ตรวจ / อื่นๆ = note required), optional note
and phone-camera photo → `POST /gate/visitors/:id/issue` (multipart, SECURITY) creates a `GateIssue` (table `gate_issues`) and notifies the HR role
+ the host employee (type `GATE_ISSUE`). The person is **not** checked out: stays INSIDE, red "รอ HR ตรวจสอบ" tag in the lists (`hold`), button turns
red "รอ HR · ตรวจอีกครั้ง". A later PASS exits them and releases the issue (`releasedAt/releasedById`, log note "ปล่อยออกหลังแจ้งปัญหาขาออก").
HR has no separate "release" button — HR/the host go to the gate and the guard presses ปกติ.
**HR page "ปัญหาขาออก"** (`/gate-issues`, menu for HR with badge `tasks.gateIssues` = open count, red banner on the home page; API `GET /gate/issues?tab=open|all&q=&from=&to=`,
`@Roles('HR')`): tab รอตรวจสอบ (held now) / ประวัติทั้งหมด (search + date range), host employee + phone, photo, and **"บันทึกผลการตรวจสอบ"**
(`PUT /gate/issues/:id/hr`: `hrResult` NO_PROBLEM / RECOVERED / POLICE / OTHER — note required except NO_PROBLEM; `hrNote/hrAt/hrById`; audit entity `gate_issue`).
Recording a result does NOT release the person. The request detail shows a red card of all issues (with HR's result);
the photo (`GET /gate/issues/:id/photo`) is for HR/SECURITY/ADMIN only. Gate detail warns "มาครั้งก่อนเคยตรวจขาออกไม่ผ่าน N ครั้ง" by ID number (`pastIssues`).
(The test issues on 2569/0041–0042 were removed with the demo-data wipe of 9 ธ.ค. 2569.)

**อยู่เกินเวลา (overstay, user's request 7 ธ.ค. 2569)** — logic in `api/src/gate/overtime.ts`. Deadline of a stay = `timeTo` on the day of the
last ป้อม 1 entry, capped at `visitDateTo` (multi-day visits have a daily window). Entering outside the time is still only a warning (not blocked).
`GET /gate/inside` returns `deadline` + `overdueMin`; guard console has an orange "อยู่เกินเวลา" KPI (click → inside tab), overdue people sorted first
with an orange `OverdueTag`. `GateService.notifyOverdue` runs every 5 min: ≥15 min → notify the host employee, ≥60 min → notify the HR role
(type `OVERDUE`, one notification per request, once per stay via `RequestVisitor.overdueNotifiedAt/overdueHrNotifiedAt`, cleared on each ป้อม 1 entry).
Exit is always allowed; a late exit at ป้อม 1 stores `GateLog.overtimeMin` and the note "ออกเกินเวลา …". Request detail returns `overtime`
(still inside + late exits) shown as an orange card. Thresholds are constants `OVERDUE_HOST_MIN` / `OVERDUE_HR_MIN`.

**พื้นที่ป้อม (geofence, user's request 9 ธ.ค. 2569)** — logic `api/src/gate/geofence.ts`, web `lib/geo.ts`, `components/gate-geo.tsx` (guard banner),
`components/geofence-admin.tsx` + `gate-map.tsx` (Leaflet + OpenStreetMap tiles; tab "ป้อม รปภ. (พื้นที่ป้อม)" in /admin, **ADMIN only**, `GET/PUT /admin/geofence`).
Each gate = centre + radius (20–2000 m), stored as JSON in `system_settings` key `gate.geofence` with an on/off switch (can't switch on until both gates are pinned; changes audited, entity `setting`).
Pins are set by "ใช้ตำแหน่งที่ฉันยืนอยู่ตอนนี้" (best of 10 s GPS), clicking/dragging on the map (edge handle = radius) or pasting Google Maps coordinates.
**While on:** any guard may work either gate (shift swaps) — the gate of every in/out/group/issue action is decided **on the server** from the phone's
lat/lng/accuracy sent with it (`GeoDto`), nearest circle containing it; no position / outside every circle / accuracy > 150 m → refused. **10 ธ.ค. 2569 (user): the same rule now also covers scanning a pass and typing a request number — `GET /gate/qr/:token` takes lat/lng/accuracy for guards (not ADMIN/HR), the guard UI disables scan, typed-number and plate boxes when outside (`locked` in GuardConsole); the desktop echo of a phone scan passes `echo=1` and is allowed only for a token scanned in the last minute. Lists (today/inside/logs) stay viewable.** `User.gate` and the
on-screen gate picker are ignored (used again when off). ADMIN is not checked. `GateLog.geoChecked/geoLat/geoLng/geoAccuracyM/geoDistanceM`; the request
detail now has a "บันทึกเข้า-ออกที่ป้อม" card (gate, guard, distance). GPS needs HTTPS and a phone; a desktop PC in a booth can't be located (not handled — user said phones).
GPS can be faked — deters use from elsewhere, not a determined cheat. Tested 9 ธ.ค. 2569 with simulated positions (API + UI); **ON with both gates pinned (radius 50 m) as of 12 ธ.ค. 2569** — so demo guard accounts on a PC are refused; use `ad` (not checked) or send the pin coordinates in API tests. End-to-end flow test 12 ธ.ค. 2569: 34/34 (form → หัวหน้าฝ่าย return/approve → HR → จป. → ป้อม 1 → ป้อม 2 handbook → exit check → COMPLETED).

Pass colour by zone (customer, 2 ธ.ค. 2569): โซนนอก (`factoryAccess = false`) = **บัตรเขียว**, โซนใน (`true`) = **บัตรเหลือง**. Colours, names and
wording live only in `web/components/zone-card.tsx` (`zoneCard`, `ZoneCardChip`, `ZoneCardInfo`, `ZoneCardBanner`), used by the QR pass
(header band + print colour), the gate dialog and waiting list, the request detail, the assess page and the form's zone choice.
Only the on-screen QR pass is coloured — the FM-51110-60 PDF is unchanged; no physical-card tracking.

## Birth date + training code instead of the ID number (user, 12 ธ.ค. 2569)

**หัวหน้าคณะ = visitor row 1 (user, 12 ธ.ค. 2569):** the head is typed once, at ชื่อผู้ขออนุญาต in section 1 (title dropdown + name) — that edits visitor row 1, whose name is read-only with a violet "★ หัวหน้าคณะ" chip (row 1 cannot be deleted); the form sends row 1 as `applicantName`. So the head takes the quiz, gets a QR and is row 1 on the FM-51110-60 list. Opening a saved request moves the row matching `applicantName` (`nameKey`) to the top, or adds it if missing. `assertComplete` still checks the head is in the list (`nameKey` in both person-key.ts files). A violet "หัวหน้าคณะ" chip marks that visitor on the request page and in the gate dialog.
**คำนำหน้า (user, 12 ธ.ค. 2569):** the name field is a title dropdown (นาย/นาง/นางสาว/Mr./Mrs./Ms./อื่นๆ + free text) + name; the form composes `fullName` (Thai no space, English with a space; `composeName`/`splitTitle` in RequestForm.tsx) so the same person is written the same way every time — the API still stores one `fullName`. A title is required to submit. The form asks per visitor only **ชื่อ-สกุล, ตำแหน่ง, วันเดือนปีเกิด (3 dropdowns วัน/เดือน/ปี พ.ศ., `components/BirthDateInput.tsx`), นั่งรถคัน** — no ID number, no age box
(age is computed from the birth date). Submit needs a birth date for everyone. **The ID number is recorded by the guard at ป้อม 1** (existing
"กรอกเลขบัตร" box in the gate dialog; ป้อม 1 entry still refuses a visitor without one; the gate dialog shows the birth date to check against the card).
Columns `RequestVisitor.birthDate` (@db.Date) + `trainingCode` (migration `20261212120000_visitor_birthdate_training_code`).
**Training code:** every visitor gets a random 6-digit code on save (unique within the request, kept across edits by matching name + birth date;
requests saved before this get codes when the link is opened). The host sees the codes on the form under each person, on the request detail
("รหัสอบรม" column) and in the link dialog ("ส่งให้ทีละคน — ลิงก์ + รหัสของคนนั้น", copy/share per person). Only the host and ADMIN get codes from the API.
The link page `/t/[token]` asks for the 6-digit code (wrong codes count towards the same lock as before).
**Person key for training passes** (`api/src/common/person-key.ts` = `web/lib/person-key.ts`, keep identical): `P:<name lower-cased, spaces collapsed>|<YYYY-MM-DD>`,
stored in the training tables' `idCardNo` column; visitors without a birth date (older requests) still use the ID number. A pass still lasts
`validDays` across requests when name + birth date match exactly. จป.'s manual pass (/training) takes name + birth date.
**People search (/people) identifies a person by ID number OR name + birth date** (`keysOf` in people.ts; rows sharing any key are one person, so the ID the guard adds at ป้อม 1 links to the earlier name + birth-date history). People without an ID yet are listed ("ยังไม่มีเลขบัตร"), training passes show in the list, profile and the assess page's history panel; manual records go under the ID when known, else name + birth date (`keysForRef().primary`). Fixed 12 ธ.ค. 2569 after the user saw a passed visitor shown as "ยังไม่มีข้อมูล".
**Card at ป้อม 1 (user, 12 ธ.ค. 2569):** in the gate dialog the guard types the ID number or presses **"สแกนบัตร"** → phone camera photo →
`POST /gate/visitors/:id/id-card-scan` (SECURITY; stored as an `id_card_copies` row uploaded by the guard, read by `readIdCard`) → `IdCardScanDialog`
shows ชื่อตามบัตร / เลขบัตร / วันเกิด / วันบัตรหมดอายุ for the guard to check (red notes when the name or birth date differs from the request, or the card
has expired — warnings only) → `PUT /gate/visitors/:id/id-card` saves `idCardNo, idCardName, idCardExpiry, idCardCopyId, idCardCheckedAt/ById`
(birth date only if the visitor had none; migration `20261212150000_gate_id_card_scan`). The reader now also returns `expiryDate` (Thai card: the date
whose nearest label on the same line is "วันบัตรหมดอายุ/Date of Expiry", else the latest of 3+ dates; passport: MRZ; Claude engine: `expiry_date`).
Tested on a generated fake card: number, name, birth date, expiry all read. **HR receives it through ค้นหาบุคคล**: list shows age + card expiry,
profile shows ชื่อตามบัตร / วันเกิด / บัตรหมดอายุ, the Excel export has those columns.
**Driving licence instead of a forgotten ID card (user, 15 ธ.ค. 2569):** the same "สแกนบัตร" button reads a Thai driving licence (`LICENCE_RE`, `licenceDates` in idcard-ocr.ts: full month names, labels before the dates, lifelong = no expiry) and takes the **13-digit national ID number** on it, so the person key is unchanged; the 8-digit licence number is refused (web + API). The guard can switch the document type; stored in `RequestVisitor.idCardDocType` (thai_id | driving_licence | passport, null = typed; migration `20261215100000_card_doc_type`) and shown to HR (id-cards chip, profile, Excel "เอกสารที่ใช้"); expiry labels name the document. An expired licence only warns. Tested on 6 generated licences, 6/6; never on a real one.
**HR page "ข้อมูลบัตรผู้เข้าพื้นที่" + pop-up (user, 12 ธ.ค. 2569):** HR must copy each card into their own records. `/id-cards` (menu for HR, badge `tasks.idCards`;
API `api/src/people/id-cards.ts`, `@Roles('HR')`): tabs รอบันทึก / บันทึกแล้ว / ทั้งหมด, search + date range, every field with a copy button, "ดูรูปบัตร",
**"บันทึกแล้ว"** (`PUT /id-cards/:visitorId {done}` → `RequestVisitor.hrRecordedAt/hrRecordedById`, migration `20261212180000_visitor_hr_recorded`, audited entity `id_card`).
When a guard saves a new or changed number (`setIdCard`) every HR user gets a notification (type `ID_CARD`, no ID number in it) and the row goes back to รอบันทึก.
`components/IdCardAlert.tsx` (in AppShell, HR/ADMIN) polls `GET /id-cards/latest` every 15 s (names only) and pops up "รปภ. บันทึกบัตรผู้เข้าพื้นที่"
with "ไปหน้ากรอกข้อมูล" / "ไว้ทีหลัง"; what was shown is remembered per browser (`localStorage` `svp_idcard_seen`). Tested 16/16 with a fake card.


## Cars: zone + pass per car, ป้อม 2 60-minute timer, role ธุรการ (user, 14 ธ.ค. 2569)

Decisions (AskUserQuestion, all the recommended options): **one pass per car**, people without a car pick their own zone (and keep a personal pass),
the 60-minute clock is **per car**, repeat offences are matched by **plate + company**.
- **Cars are rows now**: `RequestVehicle` (table `request_vehicles`: plate, `factoryAccess` true = บัตรเหลือง / false = บัตรเขียว / null = not chosen (draft),
  `passToken`, `addedLateAt`, `factoryInAt`, `factoryOverNotifiedAt`); `RequestVisitor.vehicleId` + `factoryAccess` (zone per person = the car's, or own when walking).
  Migration `20261214150000_vehicles_clerk` also backfilled older requests (one car per distinct plate, zone = the request's). `vehiclePlate` per visitor is kept.
  Form: each car in "รถที่นำเข้ามา" has a `ZonePicker` (zone-card.tsx); "ไม่ได้นำรถเข้ามา" shows one per person; section 2's zone radio became a note.
  The API (`RequestsService.saveCarsAndVisitors`) saves `dto.vehicles` then links visitors by plate; `Request.factoryAccess` = "someone goes into the factory" (null while any zone missing; submit asks for every zone).
- **Passes** (`/print/[id]/passes`): one card per car (plate in a dark box, colour by the car's zone, riders listed) + a personal card for each person without a car.
  `issuePasses` gives every car a `passToken`. Scanning a car's pass at the gate opens the party with that car's riders ticked (`vehicleId` in the `/gate/qr` reply).
  The group QR / typed request number still open the whole party.
- **Gate**: ป้อม 2 entry checks the **person's** zone. The dialog shows a cars box (zone, riders, clock, "เคยเกินเวลา N ครั้ง"); per-person zone chips; the guard console has a
  "รถในโซนโรงงาน (ป้อม 2)" panel (`components/factory-cars.tsx`, `GET /gate/factory-cars`, SECURITY + CLERK) with a countdown per car.
- **Timer** (`api/src/gate/factory-timer.ts`, `FACTORY_LIMIT_MIN = 60`): the first rider's ป้อม 2 entry sets `factoryInAt`; when no rider of that car is left in the zone
  (ป้อม 2 exit, or a ป้อม 1 exit with the ป้อม 2 exit forgotten) the stay ends. `GateService.notifyFactoryOver` runs every minute: past 60 min → notify the SECURITY + CLERK roles
  (type `FACTORY_OVERTIME`, once per stay) and create a `FactoryOverstay` row (table `factory_overstays`, copies of plate / company / request number, kept if the request is deleted);
  the exit fills `exitedAt` + final minutes. People without a car have no timer.
- **Live countdown (user, 15 ธ.ค. 2569):** `CarClock` (gate-shared.tsx) ticks every second as mm:ss from `factoryInAt`, orange for the last 10 min, then red counting up; `big` = the large digits in the "รถในโซนโรงงาน" cards. `web/lib/clock.ts` corrects a wrong device clock from the API replies' `Date` header.
- **Contact numbers (user, 15 ธ.ค. 2569):** `CarContacts` (gate-shared.tsx) shows call buttons for the visiting party (`applicantPhone`) and the host employee from the last 10 minutes on and while over, in the "รถในโซนโรงงาน" cards and the gate dialog; the FACTORY_OVERTIME alert has both numbers too. Demo user `r` got a made-up phone 0890000000.
- **Who sees the 60-minute clock (user, 15 ธ.ค. 2569): only a guard at ป้อม 2 and ธุรการ** (+ ADMIN, when ป้อม 2 is picked on /gate). ป้อม 1 gets no panel, no clock / numbers / "เคยเกินเวลา" in the gate dialog, and no FACTORY_OVERTIME alert. `GET /gate/factory-cars` checks the gate (position, or home / picked gate when the geofence is off) and returns `[]` otherwise; alerts go to `GateService.factoryGateGuards()` (latest gate record in 12 h, else home gate) + CLERK.
- **Repeat offences** (counting fixed 15 ธ.ค. 2569: "before" = overstays on *other* requests, filtered in JS because `NOT {requestId}` in SQL also dropped rows of deleted requests; lists use `past.plate()/past.org()` per request): `pastOverstays` (by `plateKeyOf` = plate without spaces/dashes, and `orgKeyOf` = company name without บริษัท/จำกัด/spaces). On submit a match → CLERK notified
  (type `FACTORY_REPEAT`); the request page (staff roles) shows an amber warning (`factoryRepeat` in the detail API); gate dialog + factory-cars list show counts.
- **Role ธุรการ = `CLERK`** (RoleCode, migration above). Menu "รถเข้าพื้นที่ (ธุรการ)" → `/vehicles` (API `api/src/vehicles/vehicles.ts`, `@Roles('CLERK')`):
  day view (date picker; KPIs: cars / green / yellow / over 60; filter chips; each car → company, request, type, purpose, areas, host, riders, ป้อม 1 / ป้อม 2 times, overstays)
  and tab "ประวัติเกิน 60 นาที" (search plate/company/request, date range, counts per plate and company). CLERK may read request details (`canViewAll`, ID numbers masked)
  but has **no approval step**. Demo account `c` (password 0000, added to the seed and the dev DB).
- Tested 27/27 by API (form → approval → car pass scan → ป้อม 2 deny/allow → clock moved back 61 min → alerts → exit → ธุรการ pages → repeat warning → late-added car)
  and in the browser (form pickers, 3 passes in the right colours, ธุรการ page, guard panel + gate dialog).

**Clerk demo data (15 ธ.ค. 2569, for the presentation, made-up companies):** requests 2569/0053–0056 (ids 58–61: ทรัคขนส่งอีสาน 2 cars, one over 60 min; สุรินทร์การไฟฟ้า in the factory zone; สถานีโทรทัศน์ท้องถิ่นสุรินทร์ office zone; ตรวจสอบมาตรฐานสากล not arrived) + an overstay history row 2569/0052 (3 days earlier, its request deleted). Delete after the presentation (admin bin on /requests, and `factory_overstays` row 2569/0052).

**ป้อม 2 demo data (15 ธ.ค. 2569, made-up):** 2569/0059 (id 64, ขก 3456) and 2569/0060 (id 65, 82-5678), yellow passes, inside ป้อม 1. Delete after the presentation.

**Problem-person demo data (15 ธ.ค. 2569, made-up):** นายเดชา มือไว — past visit 2569/0057 (id 62, dated 10 days back, exit problem + HR result) with 2 `person_behaviors` rows, and new request 2569/0058 (id 63). Delete both requests after the presentation; the behaviour notes must be deleted separately (bin on the profile, before deleting the requests).

## Visitors added at the site (มาเพิ่มหน้างาน, user 14 ธ.ค. 2569)

When more people turn up than were approved, the host, **HR** (user, 15 ธ.ค. 2569 — e.g. the host is away; HR then also sees the training codes and gets "ส่งลิงก์อบรม", and the host is notified "<HR name> เพิ่มผู้เข้าพื้นที่…") or ADMIN presses "เพิ่มผู้เข้าพื้นที่ (มาเพิ่มหน้างาน)" in the visitor list on the request page
(`components/add-visitor.tsx`; `POST /requests/:id/visitors` → `RequestsService.addVisitor`): title + name, birth date (required), position, car.
Only APPROVED / IN_PROGRESS requests up to `visitDateTo`, and **only when the request has a training set that is on** (user: else "เพิ่มไม่ได้" — file a new request).
No new approval: the row gets the next seq, a training code, its own QR token and `RequestVisitor.addedLateAt/addedLateById` (migration `20261214120000_visitor_added_late`);
`visitorCount` +1; every HR user gets a notification (type `VISITOR_ADDED`: name, age, position, car — no ID number); audited (entity `request`, action `ADD_VISITOR`).
**ป้อม 1 refuses the person until they hold a valid pass for the request's set** (`GateService.assertLateTrained`, single + group entry; an earlier unexpired pass
matched by name + birth date or ID counts; a set switched off = no check). They train through the request's existing link with their own code.
A red "NEW · เพิ่มหน้างาน" tag (`components/new-tag.tsx`) shows on the request page, the gate dialog (+ "ต้องผ่านแบบทดสอบก่อนบันทึกเข้าป้อม 1") and the guard/general gate lists.
Tested 19/19 by API + in the browser.

## ID card copy + age on the form (user's request 8 ธ.ค. 2569)

**12 ธ.ค. 2569 (user): the copy upload box was removed from the form — the employee types name / ID number / age by hand; a copy is no longer required to submit.** Age stays required. The upload/OCR code (`IdCardCopyField`, `applyRead`, API endpoints) is kept unused so it can come back; copies on older requests still show on the request detail / gate. The text below describes the old behaviour.

Each visitor on the form has a **"สำเนาบัตรประชาชน / พาสปอร์ต"** box (`web/components/idcard-copy.tsx`) and an **อายุ (ปี)** field. Both are **required to submit**
(user's decision; drafts may leave them empty). Uploading a photo/scan (JPG/PNG/WEBP ≤ 10 MB, no PDF) → `POST /requests/id-card-copies` stores it
(table `id_card_copies`, file `uploads/idcard-<uuid>`) and reads the card (`api/src/common/idcard-ocr.ts`); the form fills only **empty** name / ID number / age
fields, highlights them amber until edited, and warns when a typed value differs from the card. `RequestVisitor.age` + `idCardCopyId` (copies live in their own
table because visitor rows are recreated on every edit; a form may only reference copies its author uploaded or ones already on that request).
Viewing a copy (`GET /requests/id-card-copies/:id`) = same people who see the full ID number (uploader/host, SECURITY, HR, SAFETY, APPROVER, ADMIN), audited
(entity `id_card_copy`, VIEW). Shown on the request detail (อายุ + "ดูสำเนา") and in the guard's gate dialog. Not on the FM PDF.
**Card reading engines:** default = Tesseract on the server (npm `tesseract.js` + `@tesseract.js-data/tha|eng`, copied to `api/.tessdata` on first use; no internet,
nothing leaves the server). Tested on fake cards (8 ธ.ค. 2569): ID number + birth date read on all 3 (clean, tilted photo, grey copy); the Thai name was
1 letter off on the tilted photo — the employee checks it.
**Passports (foreigners, added 8 ธ.ค. 2569):** when no Thai ID number is found, the reader looks for the passport MRZ (2 lines × 44 chars at the bottom
of the photo page; parser `api/src/common/mrz.ts`, English-only Tesseract worker limited to A-Z0-9<). Line 2 must pass the birth-date AND expiry
check digits; the name words are confirmed against the printed part of the page (OCR often reads the `<` filler as K/L/C); the passport number is fixed
with its check digit / the printed number, else returned with `numberUncertain` and the form warns "อาจอ่านผิด (เช่น O กับ 0)". Tested on 6 fake
specimen passports (country UTO): name, birth date, age all correct on 6/6; number correct on 4/6, the 2 others (a number mixing 0 and O) flagged.
The Thai ID number must appear as one 13-digit group on a line — digits glued from across the page are not accepted (that used to "find" fake ID
numbers in passports). Field label is "เลขบัตรประชาชน / พาสปอร์ต". Fake test images live only in the scratchpad, never in the repo. **Optional, IT's choice:** set `ANTHROPIC_API_KEY` in `api/.env` → Claude (`claude-opus-5-5`) reads the card
instead (more accurate, esp. Thai names) and falls back to Tesseract on any error; `IDCARD_OCR=local` forces local. With the key, card images are sent to
Anthropic's API — a PDPA decision for the customer. Never test with a real person's card.

## ID numbers and the group QR (customer decision, 3 พ.ย. 2569)

- Each visitor has `idCardNo` (Thai national ID, 13 digits with checksum, or a passport number for foreigners). The host enters it on the
  form (required when submitting; drafts may leave it empty). It is **not** printed on the FM-51110-60 PDF and **not** in the Excel export.
  **Since 12 ธ.ค. 2569 (user): only HR (and ADMIN, who passes every role check) sees full ID numbers and ID card copies** — the host, จป., หัวหน้าฝ่าย and guards get them masked
  (`maskIdCard`: request detail, gate responses via `maskForViewer` in gate.ts, people search/profile/assess panel/Excel; only HR may search people by ID number).
  The request page hides the ID column for non-HR. Guards still type/scan the number at ป้อม 1 (they see it while entering it); after saving it shows masked and the edit pencil starts empty.
  Copies (`idCardCopyFile`): HR + the uploader only. (Before: host, SECURITY, HR, SAFETY, APPROVER all saw it.)
- Guards see the number when they scan, can fill/correct it at the gate (`PUT /gate/visitors/:id/id-card`), and the ENTRANCE check-in refuses a
  visitor who has none.
- `Request.groupToken`: one QR for the whole party, made at approval (older approved requests get one when first opened). Scanning it returns
  `{ group: true }` and the gate dialog lets the guard tick who came and record them together (`POST /gate/requests/:id/in|out`);
  per-person rules still apply and per-person QR passes still work.
- The gate's "พิมพ์เลขที่บนบัตร" box (when the camera can't scan) takes the request number printed on the pass — `44`, `0044`, `2569/0044`,
  `2569-44` (no year = this BE year) — and opens the party like the group QR (`GateService.typedRequestNo`); only approved requests. Long QR tokens still work there.
- Open question for the customer: how long ID numbers are kept / who may see them (PDPA).

## Safety training (อบรมความปลอดภัย) — step 1 built 5 ธ.ค. 2569, not yet committed

Plan and the customer's 5 Google Forms: see memory `safety-training-plan.md`. One core keyed by **normalized ID number + set**, 3 doors:
(1) request form section 4 "อบรมความปลอดภัย" on the employee's device (full-screen `TrainingRunner`: rules → clip → pick person → quiz → result),
(2) self-service link (built 7 ธ.ค. 2569, see below), (3) จป. records a pass by hand (`/training` page → "บันทึกผลอบรมด้วยมือ", method MANUAL).
- **Door 2 — "ส่งลิงก์ให้ผู้เข้าพื้นที่ทำเอง"** (section 4 of the form): saves the form first (a new request moves to `/requests/:id/edit?link=1`, which opens
  the dialog), then `POST /training/request/:id/link` (owner/ADMIN; `{renew:true}` replaces the token = cancels the old link) → dialog with link, QR,
  copy/share. One link per request for the whole party (`Request.trainingLinkToken`). Public page `web/app/t/[token]/page.tsx` (no login, outside `(main)`):
  ID number → rules → clip → quiz → "อบรมผ่าน". API `TrainingLinkController` (`/training/link/:token[/identify|/views|/views/:id|/attempts]`, all `@Public`).
  The ID number must be one on that request; the page never lists names/IDs. Each person has their own sitting (`TrainingView.idCardNo`, `viaLink`) and
  must read the rules / watch the clip themselves. Wrong ID numbers lock for 15 min: 5 per address (last X-Forwarded-For hop) or 10 per link (in memory).
  The link works only while the request is DRAFT/RETURNED, its set is on, and until `visitDateTo`. Grading is shared (`TrainingService.grade`);
  link attempts are stored as QUIZ with `viaLink = true` and `userId` = the requester. **Customer decision (7 ธ.ค. 2569): screens show only "ผ่าน" —
  never which channel (link / employee's device)**; the request page hides "บนเครื่องของ…" for link sittings. Section 4 re-checks every 10 s while a link is out.
  **Go-live: IT publishes the site with HTTPS and sets `PUBLIC_URL` in `api/.env`** (the link/QR use it; otherwise the browser's own address, which on the LAN
  only works on the factory Wi-Fi — the dialog says so). Minimum to expose: `/t/*`, `/api/training/link/*`, `/api/training/images/*` and the Next.js assets (`/_next/*`, `/logo.png`).
  **Stop-gap until IT does that (user's go-ahead 7 ธ.ค. 2569): Cloudflare quick tunnel** — free, no account. Run `node scripts/public-tunnel.mjs` in `web/`
  (or preview_start "tunnel"; db + api + web must be running). It starts a filter on 127.0.0.1:3100 that forwards ONLY the paths above to :3000
  (everything else — login, requests, settings, rest of the API — answers a Thai 404; encoded `%2e/%2f/%5c` and backslashes are refused), then
  `cloudflared tunnel --url http://localhost:3100` (exe at `C:\Users\ASUS\cloudflared\cloudflared.exe`, or `CLOUDFLARED=<path>`). The
  `https://<random>.trycloudflare.com` address is written to `api/.public-url` (gitignored), which `publicUrl()` in training.ts reads on every call
  when `PUBLIC_URL` is not set — so links/QR switch to it without an API restart; Ctrl+C deletes the file. **The address changes on every start →
  links sent earlier die; employees must reopen the dialog and resend.** This PC must stay on. Staff keep using :3000 as before. `allowedDevOrigins`
  includes `*.trycloudflare.com`. Behind the tunnel the client IP for the wrong-ID lock is the right-most non-loopback `X-Forwarded-For` hop (`ip()`).
  When IT goes live: set `PUBLIC_URL` and stop using the tunnel (the script is not needed in production).
- **Visitor type → training set + pass validity (user, 14 ธ.ค. 2569):** `VisitorType.trainingSetId` (migration `20261214090000_visitor_type_training_set`):
  the 4 groups (รัฐ / สื่อ / เยี่ยมชม / ผู้ตรวจประเมิน) → VISITOR, ผู้รับเหมา → contractor set; picking a type on the form selects its set and **shows only that set** (user, 14 ธ.ค. 2569; `autoTrainingSetId` in RequestForm.tsx — the full list
  appears only for "อื่นๆ (ระบุเอง)" or a type with no set; drafts saved with another set switch to the type's set when opened).
  "อื่นๆ" shows the sets no type points to (ส่งของ / น้ำตาล-โมลาส-ไม้สับ / น้ำมัน-สารเคมี) + "อื่นๆ (ระบุเอง)"; the chosen name goes into `visitorTypeOther`
  (printed on the FM form). Validity: `TrainingSet.validUntilVisitEnd` (VISITOR) = pass ends on the request's `visitDateTo` (`TrainingService.passExpiry`;
  re-set on submit in `assertTrained` so date edits are followed; manual/unsaved fallback = `validDays` 1); contractor 365 days; the other three 30 days.
  The mapping + validity are applied by `npm run handover-data` (`applyTypesAndValidity`, runs every time, also creates the ผู้รับเหมา type) — not by the migration.
  จป. can change validity per set on /training ("ผลผ่านใช้ได้ถึงวันสุดท้ายที่ขอเข้า"). Tested 6/6 by API + the form in the browser.
- API `api/src/training/training.ts` (controller `training`); UI `web/components/training.tsx`, จป. page `web/app/(main)/training/page.tsx` (menu for SAFETY).
- Tables: `training_quizzes/questions` (quizzes are shared between sets), `training_sets` (`isActive`, `validDays` 365), `training_views` (rules read /
  clip ended, valid 12 h, required before an attempt), `training_attempts` (`expiresAt`; a pass also writes a `PersonRecord` TRAINING → shows in ค้นหาบุคคล).
- The server grades; the answer key never goes to the browser. Limit 20 attempts per person per day.
- Questions may have pictures (5 ธ.ค. 2569): `TrainingQuestion.image` (shown above the choices) and `choiceImages` (one per choice, "" = none; any picture
  turns the choices into a 2-column card grid like the Google Form). จป. uploads them in the quiz editor (`POST /training/admin/images`, PNG/JPG/WEBP/GIF ≤ 5 MB,
  stored as `<uuid>.<ext>` in `uploads/`); served by `GET /training/images/:file` **without login** (quiz pictures are not personal data; door 2 will need them).
  The pictures are the customer's originals, downloaded from their Google Forms (5 ธ.ค. 2569): the colour-sign question (4 choice pictures, same in
  all 5 forms) and contractor Q9 (class A fire). No other form question has a picture.
  **Quiz pictures and the quizzes below live only in the dev DB + `api/uploads`** (loaded by script, not a migration) — carry them over when deploying.
- `Request.trainingSetId` is chosen in section 3 (or "ไม่มีชุดอบรม"); `RequestsService.submit` → `TrainingService.assertTrained` refuses submit until every
  visitor has a valid pass. **Turning a set off (`isActive = false`) removes the requirement** — the emergency switch.
  **7 ธ.ค. 2569: the user asked to skip training for now → all 5 sets are OFF** (the contractor set was the only one on); switch a set back on in /training.
- Shown on: assess page (`TrainingPanel` assess — warns when no set was chosen; จป. sees wrong answers), request detail, gate dialog (`TrainingGateInfo`).
- Seed data (migration `20261205090100_safety_training_data`): only the contractor set (41 rules + clip + 10 questions, pass 8) is active; VISITOR / พัสดุ /
  น้ำตาล-ไม้สับ / น้ำมัน are loaded but off. **Answer keys are drafts** (`answersConfirmed = false`, flagged "รอ จป. ยืนยัน") until จป. checks them
  (the user will get the keys from จป. and enter them on `/training`).
  Quizzes (re-checked against the forms 5 ธ.ค. 2569, typos fixed): "พัสดุ / น้ำมัน-สารเคมี (6 ข้อ)" → sets พัสดุ + น้ำมัน; "น้ำตาล / โมลาส / ไม้สับ (6 ข้อ)"
  → its set (same as the first except Q6 "เหตุการณ์ไฟไหม้" vs "เหตุการณ์ผิดปกติ"); "VISITOR (3 ข้อ)", pass 2. The form's Q3 is free text
  ("เมื่อมีสัญญาณแจ้งเหตุฉุกเฉินฯ"); the runner has no free-text type, so on 5 ธ.ค. 2569 it was turned into multiple choice with 4 choices **we drafted**
  (key = stop and walk to the nearest assembly point) — จป. must confirm it with the other keys. All 5 forms were re-compared item by item
  (5 ธ.ค. 2569): every question, choice and clip is in; the 41 contractor rules are all there (wording lightly tidied, same meaning).
  The VISITOR set is switched on (it was off in the seed). พัสดุ clip: youtube uAQsn181oDo.
- Delete before go-live: the mockups in `web/public/mockups/` (training.html and the 3 home-page samples home.html, home-classic.html, home-news.html).
