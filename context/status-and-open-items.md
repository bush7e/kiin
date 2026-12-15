# Status (as of 30 ต.ค. 2569)

[← index](index.md)

News (`/news`, home card, settings tab with delete): titles open a dialog with the full text. On the home page the latest 5 rotate in a card inside the banner (slogan shown when there is none). As of 5 ธ.ค. 2569 the news table is empty (all items deleted from settings).

Done and committed: full workflow, risk assessment page (mockup-style), editable risk criteria, QR passes,
gate page, reports + CSV export, printable FM form, notifications, attachments dropzone, HR login.
Request data was cleared at the customer's request (numbering restarts at `<ปีพ.ศ.>/0001`). **Demo data wiped again 9 ธ.ค. 2569 (user request):** all requests, visitors, gate logs/issues, notifications, training sittings, ID card copies, person records and audit logs; users, roles, ฝ่าย heads, master data, settings, training sets/quizzes and documents kept; upload files kept only for documents + quiz pictures. Backup (JSON of every table + uploads) in `handover/backup-before-demo-wipe-20261209/` (gitignored, contains personal test data — do not hand over).

Verified: HR connection, HR search, wrong-password rejection, and **a successful login with a real employee account**
(tested by the user with their own credentials, 5 ธ.ค. 2569). Never read anyone's `Pws` to log in.

# Open items / next steps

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
- Seed (`api/prisma/seed.ts`) creates master data + the 8 demo users only; the sample requests/news code was removed 15 ธ.ค. 2569 (user: no demo data in the zip). `.gitattributes` `export-ignore` keeps CLAUDE.md, `context/`, `.claude`, `presentation/`, the mockups and qr-lan.html out of the IT zip.
