# HR integration (CyberHRM)

[← index](index.md)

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
