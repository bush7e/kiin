# Birth date + training code instead of the ID number (user, 12 ธ.ค. 2569)

[← index](../index.md)

**หัวหน้าคณะ = visitor row 1 (user, 12 ธ.ค. 2569):** the head is typed once, at ชื่อผู้ขออนุญาต in section 1 (title dropdown + name) — that edits visitor row 1, whose name is read-only with a violet "★ หัวหน้าคณะ" chip (row 1 cannot be deleted); the form sends row 1 as `applicantName`. So the head takes the quiz, gets a QR and is row 1 on the FM-51110-60 list. Opening a saved request moves the row matching `applicantName` (`nameKey`) to the top, or adds it if missing. `assertComplete` still checks the head is in the list (`nameKey` in both person-key.ts files). A violet "หัวหน้าคณะ" chip marks that visitor on the request page and in the gate dialog.
**คำนำหน้า (user, 12 ธ.ค. 2569):** the name field is a title dropdown (นาย/นาง/นางสาว/Mr./Mrs./Ms./อื่นๆ + free text) + name; the form composes `fullName` (Thai no space, English with a space; `composeName`/`splitTitle` in RequestForm.tsx) so the same person is written the same way every time — the API still stores one `fullName`. A title is required to submit. The form asks per visitor only **ชื่อ-สกุล, ตำแหน่ง, วันเดือนปีเกิด (3 dropdowns วัน/เดือน/ปี พ.ศ., `components/BirthDateInput.tsx`), นั่งรถคัน** — no ID number, no age box
(age is computed from the birth date). Submit needs a birth date for everyone whose visitor type asks for it (since 16 ธ.ค. 2569 not the 4 visitor groups — [request-form.md](request-form.md)). **The ID number is recorded by the guard at ป้อม 1** (existing
"กรอกเลขบัตร" box in the gate dialog; ป้อม 1 entry still refuses a visitor without one; the gate dialog shows the birth date to check against the card).
Columns `RequestVisitor.birthDate` (@db.Date) + `trainingCode` (migration `20261212120000_visitor_birthdate_training_code`).
**No birth date → person key `N:<name>`** (16 ธ.ค. 2569, `nameOnlyKey`; `passKeys` = every key a person's pass may be under). Allowed only for sets used by a type without
a birth date (VISITOR, whose pass ends with the visit). Such a person has no ID ↔ name + birth link, so HR's history for them only shows once ป้อม 1 records the card;
their TRAINING PersonRecord is moved to the ID number at that moment.
**Training code:** every visitor gets a random 6-digit code on save (unique within the request, kept across edits by matching name + birth date;
requests saved before this get codes when the link is opened). The host sees the codes on the form under each person, on the request detail
("รหัสอบรม" column) and in the link dialog ("ส่งให้ทีละคน — ลิงก์ + รหัสของคนนั้น", copy/share per person). Only the host and ADMIN get codes from the API.
The link page `/t/[token]` asks for the 6-digit code (wrong codes count towards the same lock as before).
**Person key for training passes** (`api/src/common/person-key.ts` = `web/lib/person-key.ts`, keep identical): `P:<name lower-cased, spaces collapsed>|<YYYY-MM-DD>`,
stored in the training tables' `idCardNo` column; visitors without a birth date (older requests) still use the ID number. A pass still lasts
`validDays` across requests when name + birth date match exactly. จป.'s manual pass (/training) takes name + birth date.
**People search (/people) identifies a person by ID number OR name + birth date** (`keysOf` in people.ts; rows sharing any key are one person, so the ID the guard adds at ป้อม 1 links to the earlier name + birth-date history). People without an ID yet are listed ("ยังไม่มีเลขบัตร"), training passes show in the list, profile and the assess page's history panel; manual records go under the ID when known, else name + birth date (`keysForRef().primary`). Fixed 12 ธ.ค. 2569 after the user saw a passed visitor shown as "ยังไม่มีข้อมูล".
**Card at ป้อม 1 (user, 12 ธ.ค. 2569):** in the gate dialog the guard types the ID number or presses **"ถ่ายรูปบัตร"** → phone camera photo →
`POST /gate/visitors/:id/id-card-scan` (SECURITY; stored as an `id_card_copies` row uploaded by the guard, read by `readIdCard`) → `IdCardScanDialog`
shows ชื่อตามบัตร / เลขบัตร / วันเกิด / วันบัตรหมดอายุ for the guard to check (red notes when the name or birth date differs from the request, or the card
has expired — warnings only) → `PUT /gate/visitors/:id/id-card` saves `idCardNo, idCardName, idCardExpiry, idCardCopyId, idCardCheckedAt/ById`
(birth date only if the visitor had none; migration `20261212150000_gate_id_card_scan`). The reader now also returns `expiryDate` (Thai card: the date
whose nearest label on the same line is "วันบัตรหมดอายุ/Date of Expiry", else the latest of 3+ dates; passport: MRZ; Claude engine: `expiry_date`).
Tested on a generated fake card: number, name, birth date, expiry all read. **HR receives it through ค้นหาบุคคล**: list shows age + card expiry,
profile shows ชื่อตามบัตร / วันเกิด / บัตรหมดอายุ, the Excel export has those columns.
**Driving licence instead of a forgotten ID card (user, 15 ธ.ค. 2569):** the same "ถ่ายรูปบัตร" button reads a Thai driving licence (`LICENCE_RE`, `licenceDates` in idcard-ocr.ts: full month names, labels before the dates, lifelong = no expiry) and takes the **13-digit national ID number** on it, so the person key is unchanged; the 8-digit licence number is refused (web + API). The guard can switch the document type; stored in `RequestVisitor.idCardDocType` (thai_id | driving_licence | passport, null = typed; migration `20261215100000_card_doc_type`) and shown to HR (id-cards chip, profile, Excel "เอกสารที่ใช้"); expiry labels name the document. An expired licence only warns. Tested on 6 generated licences, 6/6; never on a real one.
**Card photos are temporary (user, 19 ธ.ค. 2569):** the photo is stored at scan time and **deleted for good when HR presses "กดเมื่อบันทึกแล้ว"** (web asks first when there is a photo; "ยกเลิก" does not bring it back); name, number and dates stay. A photo shared with another visitor still pending stays until that one is recorded. The guard cancelling or re-taking deletes the unsaved photo at once (`DELETE /gate/id-card-scans/:copyId`, own and unattached only); `sweepIdCardCopies` (hourly, `api/src/common/idcard-copies.ts`) removes unsaved ones older than 1 hour. Backups of `uploads` still hold photos until they expire (30 days in DEPLOY.md).
**HR page "ข้อมูลบัตรผู้เข้าพื้นที่" + pop-up (user, 12 ธ.ค. 2569):** HR must copy each card into their own records. `/id-cards` (menu for HR, badge `tasks.idCards`;
API `api/src/people/id-cards.ts`, `@Roles('HR')`): tabs รอบันทึก / บันทึกแล้ว / ทั้งหมด, search + date range, every field with a copy button, "ดูรูปบัตร",
**"กดเมื่อบันทึกแล้ว"** (`PUT /id-cards/:visitorId {done}` → `RequestVisitor.hrRecordedAt/hrRecordedById`, migration `20261212180000_visitor_hr_recorded`, audited entity `id_card`).
When a guard saves a new or changed number (`setIdCard`) every HR user gets a notification (type `ID_CARD`, no ID number in it) and the row goes back to รอบันทึก.
`components/IdCardAlert.tsx` (in AppShell, HR/ADMIN) polls `GET /id-cards/latest` every 15 s (names only) and pops up "รปภ. บันทึกบัตรผู้เข้าพื้นที่"
with "ไปหน้ากรอกข้อมูล" / "ไว้ทีหลัง"; what was shown is remembered per browser (`localStorage` `svp_idcard_seen`). Tested 16/16 with a fake card.

## ข้อมูลบัตรผู้เข้าพื้นที่: บันทึกอัตโนมัติเมื่อค้างเกิน 3 วัน (user, 26 ธ.ค. 2569)

User: "ทุกๆ 3 วัน จะมีการบันทึกเองทั้งหมด" → ทำแบบนับรายใบ: `IdCardsController.autoRecord` (`api/src/people/id-cards.ts`) รันตอน API เริ่ม และทุก 5 นาที —
ใบที่ "รอบันทึก" ครบ `AUTO_RECORD_DAYS` = 3 วัน นับจาก `idCardCheckedAt` (ไม่มี → `request.createdAt`) ถูกตั้ง `hrRecordedAt` = ตอนนี้, `hrRecordedById` = null และลบรูปบัตร (`dropCopyIfUnused`) เหมือน HR กดเอง; audit `AUTO_RECORDED` {count, days}.
หน้าเว็บแสดงผู้บันทึกเป็น "ระบบบันทึกอัตโนมัติ" (`hrBy` เมื่อ hrRecordedById null); หัวหน้าเพจบอก "ค้างเกิน 3 วัน ระบบบันทึกให้อัตโนมัติ". HR ยังกด "ยกเลิก" ย้ายกลับไปรอบันทึกได้ (แต่รูปบัตรไม่กลับมา) — แล้วรอบถัดไปจะถูกบันทึกอีกเพราะเกิน 3 วันแล้ว.
ไม่ได้ทำแบบ "ทุก 3 วันบันทึกทั้งหมดพร้อมกัน" เพราะใบที่เพิ่งบันทึกที่ป้อมจะหายจากรายการก่อน HR เห็น.
นับถอยหลัง (user, 26 ธ.ค. 2569: บอกด้วยว่าเหลือเวลาเท่าไร): API ส่ง `autoAt` ของใบที่ยังรอ; หน้าเว็บ `AutoLeft` ใต้ปุ่ม "กดเมื่อบันทึกแล้ว" (ตารางและการ์ดมือถือ) "ระบบบันทึกให้ในอีก 2 วัน 23 ชม." / "อีก 5 ชม. 10 นาที" / "อีก 16 นาที" → "เร็วๆ นี้"; hover เห็นวันเวลาเต็ม.

## วันบัตรหมดอายุที่ป้อม: 3 ช่องแบบวันเกิด (user, 26 ธ.ค. 2569)
หน้าต่าง "บัตรของ …" (`IdCardScanDialog` ใน `gate-shared.tsx`) ช่องวันหมดอายุใช้ `BirthDateInput expiry` (วัน / เดือน / ปี พ.ศ.) แทนปฏิทิน — ปีให้เลือกตั้งแต่ 10 ปีก่อนถึง 15 ปีข้างหน้า (บัตรหมดอายุแล้วยังกรอกได้ ระบบขึ้นแดง "หมดอายุแล้ว"); ปีที่อ่านจากบัตรอยู่นอกช่วงก็เพิ่มเข้า list ให้เห็น. อ่านบัตรยังกรอก 3 ช่องให้เอง (ทดสอบด้วยผลอ่านจำลอง) — รปภ. แก้แค่ช่องที่อ่านผิด.
