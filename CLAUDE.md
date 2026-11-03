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

## Running (Windows)

PowerShell blocks `npm.ps1` on this machine — use `npm.cmd` or a Command Prompt / Git Bash terminal.
Three terminals: `npm.cmd run db` → wait for "PostgreSQL ready" → `npm.cmd run api` → `npm.cmd run web`.
Open http://localhost:3000 (LAN: http://192.168.230.66:3000 when this PC serves it).

Checks: `cd web && npx tsc --noEmit`, `cd api && npx tsc --noEmit -p .`. There is no automated test suite;
features were verified with ad-hoc API scripts and the in-app browser.

## Workflow (agreed with the customer)

1. พนักงาน (REQUESTER) fills the request and **must tick the host confirmation** — only employees may bring outsiders;
   the submitter is recorded as "พนักงานผู้พาเข้า". → `PENDING_SAFETY`
2. จป. (SAFETY) scores every active risk criterion (overall = highest), picks measures, result:
   PASS / CONDITIONAL (conditions required) / REJECT / RETURN; drafts allowed. → `PENDING_HR`
3. ผู้จัดการฝ่าย HR (HR) approves / rejects / returns. → `PENDING_APPROVAL`, routed to the manager of the ฝ่าย the
   **requester chose on the form** (`Request.approvalDepartmentId` = the ฝ่าย where the outsiders will work, e.g. ฝ่ายผลิต —
   NOT necessarily the requester's own ฝ่าย; a requester from accounting can bring a contractor to the factory)
4. ผู้จัดการฝ่ายที่รับผิดชอบพื้นที่ (APPROVER) approves → `APPROVED`, QR token issued per visitor.
5. รปภ. (SECURITY) scans QR / searches, records in/out per person → `IN_PROGRESS` → `COMPLETED` when all leave.
   Hourly job closes overdue requests (`EXPIRED` / `COMPLETED`).

The requester gets an in-app notification at every step. ADMIN passes every role check.
Approver routing (`pickApprovers`, keyed on `approvalDepartmentId`): everyone in the most specific tier of `approval_rules`
(dept+risk → dept → risk → any), else every APPROVER belonging to that ฝ่าย, else any APPROVER. The list is stored on the
request as `approverIds` when HR approves; **any one of them may approve** (first to act wins — `WorkflowService.lock`
row-locks the request so simultaneous clicks can't both succeed), all are notified, `approverId` records who acted.
The request detail API returns `pendingApprovers` and `canApprove` for the viewer. The form's ฝ่าย list comes from `GET /master/divisions`
(CyberHRM Cmb1 divisions, upserted as departments `HRM-<id>`, named with the "ฝ่าย" prefix) and shows which approver each ฝ่าย resolves to.

## HR integration (CyberHRM)

- Settings in `api/.env` (`HRM_SERVER`, `HRM_DATABASE`, `HRM_USER`, `HRM_PASSWORD`); never commit `.env` or print the password.
- Login: local accounts have `passwordHash` and are checked locally; everyone else is checked live against
  `V_Bank` (`PersonCode` = username, `Pws` = plaintext password, compared in JS). HR passwords are never stored.
- On each login the user is synced (`api/src/auth/employees.ts`): name, `PositionNameT`, ฝ่าย (`Cmb1ID/Cmb1NameT` →
  department code `HRM-<id>`), `CurrentTel`. New users get REQUESTER only. `ResignStatus = 1` → blocked + deactivated.
- **Never select `AccountNO` or `TaxID`** (bank account / tax ID) from `V_Bank`.
- Admin → ตั้งค่าระบบ → ผู้ใช้งานและสิทธิ์ → "เพิ่มพนักงานจาก HR" searches HR and grants roles before first login.
  When APPROVER is ticked (here or in the edit dialog) the admin must also tick **which ฝ่าย the person heads**
  (`HeadOfPicker`; saved as `approval_rules` rows with a department and no risk level via `AdminController.applyHeadOf`).
  A ฝ่าย may have several heads (customer decision: either may approve); removing APPROVER clears that person's ฝ่าย.
  Rules with a risk level are untouched.
  HR-sourced profiles are read-only there; only roles and active flag change.
- Org levels in HR: Cmb1 = ฝ่าย (17), Cmb2 = ส่วน, Cmb3 = แผนก, Cmb4 = หน่วย. Customer chose ฝ่าย for approval.

## Status (as of 30 ต.ค. 2569)

News (`/news`, home card, settings tab with delete): titles open a dialog with the full text. The 3 seeded news items are samples — delete before go-live.

Done and committed: full workflow, risk assessment page (mockup-style), editable risk criteria, QR passes,
gate page, reports + CSV export, printable FM form, notifications, attachments dropzone, HR login.
Request data was cleared at the customer's request (numbering restarts at `<ปีพ.ศ.>/0001`).

Verified: HR connection, HR search, wrong-password rejection. **Not yet verified: a successful login with a
real employee account** (the user must test with their own credentials — do not read anyone's `Pws` to log in).

## Open items / next steps

- Divisions with no APPROVER/rule yet fall back to "every approver (company-wide) can act" — consider restricting to admin only — grant the manager role per ฝ่าย (admin → เพิ่มพนักงานจาก HR).
- **Position → role mapping** (proposed, awaiting go-ahead): table in settings mapping exact `PositionNameT`
  values to roles, applied on every login. Relevant HR positions found: พนักงานรักษาความปลอดภัย (64),
  รองหัวหน้ากะรักษาความปลอดภัย (3) → รปภ.; หัวหน้าแผนกความปลอดภัยและอาชีวอนามัย (6) → จป.;
  ผู้จัดการฝ่ายบริหารทรัพยากรมนุษย์และธุรการ → HR; ผู้จัดการฝ่าย… exists for only 5 of 17 ฝ่าย.
  Do not match on keywords ("ความปลอดภัย" also matches guards).
- Before go-live: deploy to a company server (production build, real PostgreSQL + backups, run as service),
  HTTPS (phone camera QR scanning needs it), assign real roles + ฝ่าย heads, disable demo accounts and change
  `admin` password, strong `JWT_SECRET`, customer UAT.
- Tell customer IT: `CaneAccount` has database-wide SELECT on CyberHRM (1,157 tables, 73 views) — should be limited
  to a narrow view with only the columns we use; `Pws` is plaintext and 153 employees use their code as password;
  3 active `PersonCode`s are duplicated.
- Email / LINE Messaging API notifications (hook point: `NotificationsService.toUsers`). LINE Notify is discontinued.
- Visitor type: contractors use "อื่นๆ" + free text for now (customer's choice); a separate type needs customer approval
  because it changes the printed FM form.
- Seed (`api/prisma/seed.ts`) still creates sample requests if the DB is reset; strip them before production.

## Demo accounts (local, password `demo1234`)

`admin` (department "ผู้ดูแลระบบ (IT)", separate from HR), `hr`, `safety`, `approver` (head of ฝ่ายวิศวกรรมฯ), `requester`, `guard`.

## Gotchas

- Prisma `generate` fails with EPERM while the API is running (engine DLL locked). Types still regenerate and
  `nest start --watch` reloads fine; restart the API if runtime client errors appear.
- `prisma migrate reset` requires explicit user consent (`PRISMA_USER_CONSENT_FOR_DANGEROUS_AI_ACTION`); ask first,
  and remember the user may have real test data.
- Thai text in shell `curl -d` arguments gets mangled on this Windows bash — write JSON via Node scripts instead.
- New PostgreSQL clusters must be UTF-8 (`initdbFlags` in `scripts/dev-db.mjs`); Thai Windows defaults to WIN874.
- API endpoints that return nothing use `@HttpCode(204)`; `web/lib/api.ts` handles empty bodies.
- Git author is configured as `bush7e <levelgoup@gmail.com>`; the user's work email is papavarin.s@surinsugar.com.

## Gates (ป้อม รปภ.)

Two gates: `GateKind.ENTRANCE` = ป้อม 1 (โซนออฟฟิศ, everyone must pass first) and `FACTORY` = ป้อม 2 (โซนโรงงาน).
Admin assigns each guard a gate (`User.gate`, shown in the user edit dialog when SECURITY is ticked); a guard without one picks it on the gate page.
Rules (`GateService.checkIn/checkOut`): ป้อม 2 entry needs the visitor already INSIDE via ป้อม 1 (`RequestVisitor.inFactory` marks "in the factory zone");
ป้อม 2 exit only clears `inFactory`; the final exit is at ป้อม 1 (allowed even if the ป้อม 2 exit was forgotten, noted in the log).

## ID numbers and the group QR (customer decision, 3 พ.ย. 2569)

- Each visitor has `idCardNo` (Thai national ID, 13 digits with checksum, or a passport number for foreigners). The host enters it on the
  form (required when submitting; drafts may leave it empty). It is **not** printed on the FM-51110-60 PDF and **not** in the Excel export.
  Full number is shown to the host, SECURITY, HR and ADMIN; everyone else gets it masked (`maskIdCard` in `requests.service.get`).
- Guards see the number when they scan, can fill/correct it at the gate (`PUT /gate/visitors/:id/id-card`), and the ENTRANCE check-in refuses a
  visitor who has none.
- `Request.groupToken`: one QR for the whole party, made at approval (older approved requests get one when first opened). Scanning it returns
  `{ group: true }` and the gate dialog lets the guard tick who came and record them together (`POST /gate/requests/:id/in|out`);
  per-person rules still apply and per-person QR passes still work.
- Open question for the customer: how long ID numbers are kept / who may see them (PDPA).
