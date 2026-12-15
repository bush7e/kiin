# People search (ค้นหาบุคคล) — จป. / HR / ADMIN

[← index](../index.md)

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
