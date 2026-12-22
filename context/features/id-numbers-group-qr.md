# ID numbers and the group QR (customer decision, 3 พ.ย. 2569)

[← index](../index.md)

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

**หน้า ข้อมูลบัตรผู้เข้าพื้นที่ บนคอม (user, 18 ธ.ค. 2569):** ตาราง 1 แถว/คน — ทุกค่ามีปุ่มคัดลอก, ปุ่ม "กดเมื่อบันทึกแล้ว"/"ยกเลิก" อยู่คอลัมน์ท้าย, แถวพื้นขาวทุกแถว (19 ธ.ค. 2569 เลิกใช้สีเหลือง), หัวตารางติดใต้แถบบน. มือถือยังเป็นการ์ด.

**ปุ่มตาเปิด-ปิดเลขบัตร (user, 22 ธ.ค. 2569):** ทุกจุดที่โชว์เลขบัตรเต็ม ใช้ `IdNumber` (`web/components/id-number.tsx`) — เริ่มแบบซ่อน `1-XXXX-XXXXX-12-3` (พาสปอร์ต: 2 ตัวแรก + 2 ตัวท้าย) กดตาเพื่อดู กดอีกครั้งซ่อน (ต่อเลข ไม่จำค่าข้ามหน้า). เลขที่ API ปิดมาแล้ว (มี x) โชว์ตามเดิมไม่มีตา. ปุ่มคัดลอกยังคัดลอกเลขเต็ม. ใช้ที่: ข้อมูลบัตรผู้เข้าพื้นที่ (ตาราง + มือถือ), ค้นหาบุคคล (รายการ + โปรไฟล์), หน้าคำขอ (ตารางผู้เข้าพื้นที่), ประเมินความเสี่ยง, ปัญหาขาออก, ชุดอบรม (ผลอบรม), กล่องเลขบัตรที่ป้อม. ช่องกรอก (ฟอร์ม/แก้เลขที่ป้อม) ไม่ซ่อน.
