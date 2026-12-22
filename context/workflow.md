# Workflow (agreed with the customer)

[← index](index.md)

## Current rule (user, 16 ธ.ค. 2569) — replaces every older note below about จป. issuing the QR

พนักงาน → ผู้จัดการฝ่าย → HR → **QR issued at HR's approval, for every request** (`hrReview` → `APPROVED` + `issuePasses`).
- **ป้อม 1** asks for neither training nor จป. (also people added at the site).
- **โซนออฟฟิศล้วน (บัตรเขียว)**: finished after HR; never goes to จป.
- **Anyone going into the factory zone (บัตรเหลือง)**: `Request.safetyState` = `WAIT`; จป. assesses while the request is already APPROVED / IN_PROGRESS.
  **ป้อม 2** lets a person in only when `safetyState` is not WAIT/REJECT **and** that person has passed their own training set (`GateService.safetyBlock`, `untrainedReasons`;
  no set / set switched off = no check; จป.'s tick "เคยมาแล้ว" counts as trained). The same QR is used; nothing is reissued.
- จป.'s result never changes the request status: PASS / CONDITIONAL → `PASS`; ไม่อนุญาต → `REJECT` (ป้อม 1 keeps working, จป. may assess again);
  ส่งกลับแก้ไข → only while nobody has come through a gate: RETURNED, all QR tokens cleared, the whole chain runs again (our choice, not asked).
- **ขยายวัน/เวลา (user, 22 ธ.ค. 2569):** host/HR extends an approved or closed request with no approval; see [extend-visit](features/extend-visit.md).
- **ผู้มาเยือนกรอกเองผ่านลิงก์ (user, 21 ธ.ค. 2569):** optional step before the request; the employee accepts and completes it, then the chain is the same. See [visitor-invites](features/visitor-invites.md).
- **ยื่นเองที่ป้อม (user, 18 ธ.ค. 2569):** ส่งของ / น้ำตาล-โมลาส-ไม้สับ / น้ำมัน-สารเคมี skip host, manager and HR — APPROVED + QR at submit, WAIT for จป.; no RETURN. See [features/self-submit.md](features/self-submit.md).
- Switch `workflow.safetyStep` off: `safetyState` stays null, so ป้อม 2 needs training only.
- `PENDING_SAFETY` is no longer set. Requests left in it are released at API start (`releasePendingSafety`): QR + WAIT, or just QR when office-only.
  Migration `20261216150000_safety_state` marks requests จป. had already allowed as PASS — **their untrained visitors are now stopped at ป้อม 2 too**.
- จป. queue / badge: `GET /requests?safety=wait|done`, `SAFETY_QUEUE` in `common/settings.ts`. Chip "ป้อม 2: รอ จป. / อนุญาต / ไม่อนุญาต": `web/components/safety-state.tsx`.

## History and details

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

**Who sees which requests (user, 17 ธ.ค. 2569)** — one rule in `api/src/common/visibility.ts`, used by the list, request page / PDF / attachments, training state, home page and reports:
จป. / HR / ธุรการ / ADMIN = all. **ผู้จัดการฝ่าย = own unit only**: routed to them (`approverIds`/`approverId`), sent to a unit they manage (approval rules, else own department), their own requests,
plus followed units if also TRACKER. A `PENDING_APPROVAL` request with no named approver stays visible to every manager. Report and gate head-counts follow the same limit. Manager + HR/จป./ธุรการ still sees all.

**Approval units = the customer's list (12 ธ.ค. 2569):** the form's "หน่วยงานต้นสังกัดของผู้ขออนุญาต" (label changed by the user 16 ธ.ค. 2569, was "ฝ่าย / ส่วนที่บุคคลภายนอกจะไปทำงาน"; options and routing unchanged) and the settings tab "หัวหน้าฝ่าย" show exactly 10 units — departments with code `APV-01`…`APV-10` (migration `20261212200000_approval_units`, customer order), a mix of ฝ่าย and ส่วน: ฝ่ายบริหารทรัพยากรมนุษย์ (วิยดา 111155), ส่วนวิศวกรรม (ศักดา SR2059), ส่วนกระบวนการผลิต (ภุชงค์ 210353), ส่วนบริหารเครื่องจักรกลการเกษตร (อดิเรก SR3001), ฝ่ายบัญชี (วิไลพร **SR4221** — the customer sheet says SR2421, which in HR is a resigned engineer), ส่วนจัดซื้อ (อัญชลี SR4001), ฝ่ายธุรการ (ณัฐฐาณิต 111259), ฝ่ายบริหารคลังสินค้า (บุตรี SR4032), ฝ่ายรัฐกิจสัมพันธ์และหลักทรัพย์ (เมธี SR1097), ฝ่ายการเงิน (ศิเรมอร SR4002). `/master/divisions` returns the APV-* departments whenever any exist (else the old HR Cmb1 list). The 10 heads were added in the dev DB via "เพิ่มพนักงานจาก HR" (roles REQUESTER + APPROVER) — **on the production server the admin must add them again** (users/rules are not in a migration). Demo `ap` is head of **all 10 units** in the dev DB (user, 14 ธ.ค. 2569, for presentations) alongside the real heads — rules added by script, not a migration.

**ADMIN and HR manage the units and their heads (user, 14 ธ.ค. 2569)** in the tab "หัวหน้าฝ่าย (สายอนุมัติ)":
"+ เพิ่มฝ่าย / ส่วน" → `POST /admin/units` (next `APV-NN` code; the same name as a closed unit reopens it), pencil = `PUT /admin/units/:id` (rename),
bin = `DELETE /admin/units/:id` (sets `isActive=false`: hidden from the form, old requests keep it; at least one unit must stay).
"เพิ่มคน" per row → dialog: users already in the system (approvers first) or "ค้นใน HR" (`GET /admin/hrm/employees`, now HR too) →
`POST /admin/units/:id/heads {userId | employeeCode}` — adds the person from CyberHRM if new (roles REQUESTER + APPROVER), grants APPROVER if missing, creates the
plain approval rule. Removing a head (×) deletes the rule only (the APPROVER role stays). All audited (entity `department` / `approvalRule`). Tested 13/13 by API.

**Wording (user, 14 ธ.ค. 2569): the APPROVER role is shown as "ผู้จัดการฝ่าย" everywhere on screen** (was หัวหน้าฝ่าย: menu, role chip, settings tab "ผู้จัดการฝ่าย (สายอนุมัติ)", status "รอผู้จัดการฝ่ายอนุมัติ", notifications). Code names (APPROVER, headOf, HeadsTab) are unchanged. The FM-51110-60 PDF signature label (form-pdf.ts) still says หัวหน้าฝ่าย — the printed form was left as it is.
