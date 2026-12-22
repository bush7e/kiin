# Context — ข้อมูลการทำงานของโปรเจกต์

ระบบขออนุญาตให้บุคคลภายนอกเข้าพื้นที่ในเขตโรงงาน — บริษัท น้ำตาลสุรินทร์ จำกัด (FM-51110-60, SD-50000-100)

โฟลเดอร์นี้เก็บความรู้ของโปรเจกต์: การตัดสินใจของลูกค้า/ผู้ใช้, การทำงานของแต่ละฟีเจอร์, ข้อควรระวัง และบันทึกการทำงาน
เป็นบันทึกภายใน (ไม่อยู่ใน zip ที่ส่ง IT — ดู `.gitattributes`). คู่มือติดตั้งสำหรับ IT อยู่ที่ [`../DEPLOY.md`](../DEPLOY.md),
ภาพรวมสำหรับผู้ใช้อยู่ที่ [`../README.md`](../README.md).

## เริ่มที่นี่

| ไฟล์ | เนื้อหา |
|---|---|
| [worklog.md](worklog.md) | บันทึกการทำงานรายวัน (ใหม่สุดอยู่บน) |
| [status-and-open-items.md](status-and-open-items.md) | สถานะปัจจุบัน, งานค้าง, สิ่งที่ต้องทำก่อน go-live |
| [running.md](running.md) | วิธีรันบน Windows (db / api / web, IP ของเครื่อง, HTTPS สำหรับมือถือ) |
| [gotchas.md](gotchas.md) | ข้อควรระวัง / กับดักที่เคยเจอ |
| [demo-accounts-and-data.md](demo-accounts-and-data.md) | บัญชีทดลอง + ข้อมูลตัวอย่างที่ต้องลบหลังนำเสนอ |

## ระบบและการตั้งค่า

| ไฟล์ | เนื้อหา |
|---|---|
| [stack-and-theme.md](stack-and-theme.md) | Stack (NestJS + Prisma + Next.js), ไฟล์หลัก, ธีมสี, เมนูย่อ |
| [workflow.md](workflow.md) | ขั้นตอนอนุมัติ พนักงาน → ผู้จัดการฝ่าย → HR (ออก QR, ป้อม 1) → จป. + อบรม (เฉพาะป้อม 2) → รปภ., สวิตช์ขั้น จป., หน่วยอนุมัติ APV-01…10 |
| [hr-integration.md](hr-integration.md) | เชื่อม CyberHRM (login, `V_Bank`, ResignStatus กลับด้าน, หน้าตั้งค่า) |

## ฟีเจอร์ (`features/`)

| ไฟล์ | เนื้อหา |
|---|---|
| [features/request-form.md](features/request-form.md) | แบบฟอร์มคำขอ 7 ส่วน + แผงรถที่นำเข้ามา |
| [features/request-list.md](features/request-list.md) | รายการคำขอ: ตัวกรองเดือน, ลบคำขอ (เจ้าของ / admin) |
| [features/birthdate-training-code-idcard.md](features/birthdate-training-code-idcard.md) | วันเกิด + รหัสอบรมแทนเลขบัตร, หัวหน้าคณะ, คำนำหน้า, สแกนบัตร/ใบขับขี่ที่ป้อม 1, หน้า HR "ข้อมูลบัตร" |
| [features/id-numbers-group-qr.md](features/id-numbers-group-qr.md) | เลขบัตรประชาชน (ใครเห็น), QR ทั้งคณะ, พิมพ์เลขที่คำขอที่ป้อม |
| [features/idcard-copy-ocr.md](features/idcard-copy-ocr.md) | สำเนาบัตร + อ่านบัตร (Tesseract / Claude), พาสปอร์ต MRZ — ตอนนี้ปิดในฟอร์ม |
| [features/gates.md](features/gates.md) | ป้อม 1 / ป้อม 2, ตรวจก่อนออก, อยู่เกินเวลา, geofence, สีบัตรตามโซน |
| [features/cars-zones-clerk.md](features/cars-zones-clerk.md) | รถ = แถวในตาราง, บัตรต่อคัน, จับเวลา 60 นาทีป้อม 2, บทบาทธุรการ |
| [features/tracker-role.md](features/tracker-role.md) | สิทธิ์ "ผู้ติดตามคำขอ": ดูคำขอเฉพาะหน่วยงานที่กำหนด ดูอย่างเดียว |
| [features/visitor-invites.md](features/visitor-invites.md) | ลิงก์ให้ผู้มาเยือนกรอกข้อมูลเอง แล้วพนักงานรับไปกรอกต่อ (`/invites`, `/i/<token>`) |
| [features/self-submit.md](features/self-submit.md) | ยื่นเองที่ป้อม: รถส่งของ / น้ำตาล-โมลาส-ไม้สับ / น้ำมัน-สารเคมี กรอกเองไม่ต้อง login ได้ QR ทันที, ป้อม 2 รอ จป. + อบรม, หน้าประเมินแยก 2 กล่อง |
| [features/late-visitors.md](features/late-visitors.md) | เพิ่มผู้เข้าพื้นที่หน้างาน (NEW) |
| [features/extend-visit.md](features/extend-visit.md) | ผู้พาเข้าขยายวัน/เวลาเข้าพื้นที่เอง ไม่ต้องอนุมัติ |
| [features/report-past-day.md](features/report-past-day.md) | หน้ารายงานเลือกดูวันย้อนหลังที่ป้อม 1 |
| [features/safety-training.md](features/safety-training.md) | อบรมความปลอดภัย: ชุดอบรม, แบบทดสอบ, ลิงก์ให้ทำเอง, Cloudflare tunnel |
| [features/people-search.md](features/people-search.md) | ค้นหาบุคคล, ประวัติอบรม/ใบรับรอง, Excel |
| [features/behaviour-notes.md](features/behaviour-notes.md) | ประวัติพฤติกรรม (HR บันทึก, เตือนอย่างเดียว) |
| [features/pwa.md](features/pwa.md) | ติดตั้งเป็นแอปบนมือถือ |
| [features/manuals.md](features/manuals.md) | ปุ่ม "คู่มือ" + PDF คู่มือแยกตาม role |

## วิธีดูแลโฟลเดอร์นี้

- ก่อนแก้ส่วนไหนของระบบ อ่านไฟล์ของหัวข้อนั้นก่อน
- ทำงานเสร็จ: แก้ไฟล์หัวข้อให้ตรงกับของจริง + เพิ่มบรรทัดใน [worklog.md](worklog.md) (วันที่ พ.ศ., ทำอะไร, ผู้ใช้ตัดสินใจอะไร)
- หัวข้อใหม่: สร้างไฟล์ใหม่ (ฟีเจอร์ไว้ใน `features/`) แล้วเพิ่มแถวในตารางด้านบน
- เขียนวันที่เป็น พ.ศ. แบบเต็ม (เช่น 15 ธ.ค. 2569) และระบุว่าใครตัดสินใจ (user / customer)
- ห้ามใส่รหัสผ่าน, ค่าใน `.env`, เลขบัตรประชาชน หรือข้อมูลส่วนบุคคลจริงลงในไฟล์เหล่านี้
