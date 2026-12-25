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
Button "ดาวน์โหลด Excel" in the page header (8 ธ.ค. 2569, user request): `GET /people/export?q=` → everyone (or the search matches, not only the page shown): name, position, ID number, company (latest), every car plate, visit count, last visit; audited as entity `person`, action `EXPORT` (it contains ID numbers). Search and export share `PeopleController.collect`.
Since 17 ธ.ค. 2569 (user) the export also has 5 training columns: ชุดอบรม / ข้อสอบที่ทำ, คะแนน, ผล, วันที่ทำ, ใช้ได้ถึง — one line per set in the same cell (the pass still in date, else the latest attempt);
"ยังไม่ได้อบรม" when there is none (`trainingOf` in people.ts). จป.'s own records show "จป. บันทึก" instead of a score. Passes stored under a name only (`N:`) count only for the same request or with no request.
People with neither an ID number nor a birth date (VISITOR groups before ป้อม 1 records the card) are not in this list at all.
The profile has a "ดูสำเนาบัตร (ล่าสุด)" button (newest copy) and a "สำเนาบัตร" column per visit (9 ธ.ค. 2569); copies open in the in-page viewer
(`IdCardCopyViewer` / `IdCardCopyLink` in `web/components/idcard-copy.tsx`, big ปิด button — never a new tab) and every view is audited.
URLs carry a visitor row id (`ref`), never the ID number. Every profile view and record change is written to `audit_logs` (entity `person`).
Records are not yet shown to the approvers/จป./guards and do not block approval — informational only (a possible next step).

- รายชื่อบนคอมเป็นตารางแบบ Excel (กดแถว = เปิดประวัติ), มือถือเป็นการ์ด (user, 18 ธ.ค. 2569).

## ตัวกรอง (user, 18 ธ.ค. 2569)

แถวเดียวกับช่องค้นหา (dropdown กว้างเท่าข้อความ ชื่อตัวกรองอยู่ในตัวเลือก เช่น "อบรม: หมดอายุ"; ตัวที่เลือกเป็นสีฟ้า — user: กล่องเดิมใช้พื้นที่เยอะ) ใช้ทั้งรายชื่อและ Excel (`/people?…` และ `/people/export?…`, `PeopleFilter` ใน `api/src/people/people.ts`):
- **ที่มา**: มีพนักงานพาเข้า / ยื่นเองที่ป้อม = "เคยมาแบบนี้อย่างน้อย 1 ครั้ง" (คนเดียวกันอาจอยู่ทั้งสองกลุ่ม); ตารางมีป้ายส้ม "ยื่นเองที่ป้อม (+ มีคนพาเข้า)".
- **ชุดอบรม** (`set=<TrainingSet.id>`, user 18 ธ.ค. 2569 — แทนตัวกรองใบเซอร์): คนที่เคยทำแบบทดสอบชุดนั้น (ผ่านหรือไม่ผ่านก็ได้) ตามรายการเดียวกับ Excel (`trainingOf`). รายการชุดส่งมากับ `GET /people` (`sets`, รวมชุดที่ปิดใช้). แต่ละคนมี `sets[]` → ป้ายชื่อชุดใต้สถานะอบรม (เขียว ผ่าน · เทาขีดฆ่า หมดอายุ · แดง ยังไม่ผ่าน; บันทึกมือของ จป. ไม่แสดงเป็นป้าย).
- **อบรม**: ผ่าน · ใกล้หมดอายุ (≤30 วัน; ถ้าอายุทั้งหมดไม่เกิน 60 วัน เช่น อบรมคนขับ 30 วัน เตือนเมื่อเหลือ ≤7 วัน — 21 ธ.ค. 2569) · หมดอายุ · ไม่มีข้อมูล (สถานะเดียวกับป้ายในตาราง).
- **มาล่าสุด**: วันนี้ · 7 วัน · 30 วัน · เลือกเดือน.
- **อื่นๆ** (กดได้หลายอัน = ต้องตรงทุกอัน): มีประวัติพฤติกรรม · ยังไม่มีเลขบัตร · บัตรหมดอายุ.
- ค้นจากทุกแถวเสมอ (เลิกจำกัด 800 แถว / 60 คน — 18 ธ.ค. 2569): แสดง "พบ N คน" แบ่งหน้าละ 50 คน (`Pager`, จำหน้า/ตัวกรองเมื่อกดย้อนกลับ — ดู stack-and-theme.md); ไม่มีตัวกรอง → คำนวณอบรม/ชุดอบรมเฉพาะ 50 คนของหน้านั้น. ปุ่ม Excel บอกจำนวนและได้ครบทุกคน หัวไฟล์บอกตัวกรองที่ใช้; ปุ่ม "ล้าง".
- `GET /people` ตอบ `{ items, total }` (เดิมเป็น array).

## ใบเซอร์ซ่อนแล้ว (user, 18 ธ.ค. 2569)

ใบรับรอง/ใบเซอร์ (`PersonRecord` kind CERTIFICATE) ทับกับ "อบรม" และไม่มีใครกรอก → ซ่อนจากหน้าจอทั้งหมด: คอลัมน์/ตัวกรอง/ป้ายในหน้าค้นหาบุคคล, การ์ดและข้อความสรุปในหน้าประวัติ (ตารางบันทึกแสดงเฉพาะอบรม, เพิ่มรายการได้แค่อบรม), หน้าประเมินความเสี่ยงของ จป.
ข้อมูลเดิมและ API ยังอยู่ (`certificate` ยังส่งมาใน response, `certificate=` ยังกรองได้) — เปิดกลับได้โดยแก้หน้าเว็บอย่างเดียว. Excel ไม่เคยมีช่องใบเซอร์.

## เพิ่มบันทึกอบรม: เลือกจากชุดอบรม (user, 25 ธ.ค. 2569)

คนที่มาอบรมกับ จป. โดยตรง → ช่อง "ชื่อรายการ" ในหน้าต่างเพิ่ม/แก้ไขบันทึกอบรม (`RecordModal` ใน `web/app/(main)/people/[ref]/page.tsx`) เป็น dropdown:
กลุ่ม "ชุดอบรม" (จาก `GET /training/sets` = ชุดที่เปิดใช้และมีข้อสอบ) + กลุ่ม "อื่น ๆ" (2 ชื่อเดิม + "พิมพ์ชื่อเอง…" → ช่องพิมพ์). ชื่อเดิมที่ไม่อยู่ในรายการ → แสดงช่องพิมพ์พร้อมชื่อนั้น.
วันที่อบรมตั้งต้นเป็นวันนี้ (เฉพาะเพิ่มใหม่). เลือกชุดอบรม → วันหมดอายุ **ระบบกำหนดเอง แก้ไม่ได้** (user: ไม่ต้องแก้วันได้) = วันที่อบรม + `validDays` ของชุด (ทุกชุด รวม VISITOR ซึ่ง validDays มีไว้สำหรับ จป. บันทึกเอง) แสดงเป็นกล่องเทา "ระบบกำหนดตามชุดอบรม (ใช้ได้ 1 ปี)" และวันที่อบรมกลายเป็นช่องบังคับ; ชื่ออื่น/พิมพ์เอง ยังเลือกวันหมดอายุเองได้. ชื่อชุด → server (`setOf` ใน people.ts) เก็บ title เป็น "อบรมความปลอดภัย: ชื่อชุด" (แบบเดียวกับผลจากข้อสอบ) และคำนวณวันหมดอายุเองอีกชั้น.
**เพิ่มใหม่ด้วยชุดอบรม = นับเป็นผลผ่าน** (user 25 ธ.ค. 2569): `addRecord` สร้าง `TrainingAttempt` method MANUAL (note "จป. บันทึกจากหน้าประวัติบุคคล") เหมือนการ์ด "บันทึกผลอบรมหน้างาน (จป.)" + `syncSelfCards` → ป้อม 2 / แบบคำขอเห็นทันที. key: ชุดที่ใช้ชื่ออย่างเดียว (VISITOR) = `N:ชื่อ`, อื่นๆ = key วันเกิด (`P:`) ถ้ามี ไม่งั้นเลขบัตร. แก้ไขโดยไม่เปลี่ยนชื่อชุดและวันที่อบรม → คงวันหมดอายุเดิม (ผลสอบ VISITOR หมดตามวันสุดท้ายของคำขอ ไม่ใช่ validDays — แก้ 25 ธ.ค. 2569 หลัง push แรก); แก้ไข/ลบบันทึกทีหลัง **ไม่** แก้/ลบผลผ่านนั้น (เหมือนบันทึกจากการ์ดหน้างาน).
