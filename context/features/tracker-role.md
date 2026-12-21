# ผู้ติดตามคำขอ (role TRACKER) — 17 ธ.ค. 2569, customer request via user

[← index](../index.md)

Customer: ธุรการฝ่ายผลิต must follow the requests of ส่วนกระบวนการผลิต + ส่วนวิศวกรรม to tell the engineers. At that time ADMIN / ผู้จัดการฝ่าย / ธุรการ (CLERK) all saw
every request (managers: own unit only since the same day, see [workflow.md](../workflow.md)), so the user and customer agreed on a new **read-only** role limited to chosen units. The customer assigns people themselves.

- **Settings:** ตั้งค่าระบบ → ผู้ใช้งานและสิทธิ์ (user dialog and "เพิ่มพนักงานจาก HR"): role "ผู้ติดตามคำขอ" + tick units (at least 1). ADMIN only, like every role. HR can only look.
- **Data:** `RoleCode.TRACKER`, `User.trackedUnitIds Int[]` = departments matched to `Request.approvalDepartmentId` (the unit picked in the form). Migration `20261217090000_tracker_role`.
  A request sent to the wrong unit is not seen by that unit's tracker.
- **The unit list is the gate** (`api/src/common/tracker.ts`), read from the DB on every call, emptied when the role is removed → changes work without a new login (the menu / labels still need one).
- **Sees:** list, home numbers, request page, training state, attachments and form PDF of those units; never drafts. "คำขอของฉัน" in the list = their own requests.
- **Does not get:** approve / HR / จป. / cancel / edit / delete on others' requests, QR tokens (people, cars, group), full ID numbers, birth dates, training codes, behaviour notes, reports, other units (403).
- With จป. / HR / ธุรการ / admin as well, the person still sees everything (the settings picker warns). With ผู้จัดการฝ่าย: their own unit in full + the followed units read-only.
- **Bell notifications (user, 17 ธ.ค. 2569):** new / re-sent request, manager / HR / จป. result, returned, cancelled, expired or closed by the system — `NotificationsService.toTrackers`, called through `WorkflowService.track`.
  A new status change needs its own `track` call. Not sent: drafts, gate scans, deletion, requests of another unit; the requester gets only their own message.
- Manual: `tracker.pdf` (21 ธ.ค. 2569).
