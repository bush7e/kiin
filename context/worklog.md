# บันทึกการทำงาน (worklog)

[← index](index.md)

ใหม่สุดอยู่บน. รายละเอียดของแต่ละฟีเจอร์อยู่ในไฟล์หัวข้อ — ที่นี่บันทึกสั้นๆ ว่าวันไหนทำอะไร.
งานก่อน 15 ธ.ค. 2569 ดูจากวันที่ในไฟล์หัวข้อและ `git log`.

## 16 ธ.ค. 2569

- **HR อนุมัติแล้วออก QR ทันที; จป. + การอบรม ตรวจเฉพาะป้อม 2** (user) — กติกาใหม่อยู่บนสุดของ [workflow.md](workflow.md); migration `20261216150000_safety_state`. ทดสอบ API 32 ข้อ + หน้าคำขอ/คิว จป./บัตรผ่าน/ป้อม 1/ป้อม 2. คู่มือยังเป็นลำดับเดิม.
- ผู้ส่งคำขอลบคำขอของตัวเองได้ (user) จากรายการและหน้ารายละเอียด; ที่อนุมัติแล้วต้องยกเลิกก่อน, มีบันทึกที่ป้อมแล้วลบได้เฉพาะ admin ([features/request-list.md](features/request-list.md)). ทดสอบ API ครบทุกสถานะ + หน้าจอ.
- คลิปอบรมเลื่อนข้ามไม่ได้ ต้องดูจบจริงปุ่มทำแบบทดสอบถึงเปิด (user) — ทั้งลิงก์ผู้เข้าพื้นที่และโหมดอบรมบนเครื่องพนักงาน; รายละเอียดใน [features/safety-training.md](features/safety-training.md). ยังไม่ได้ลองบนมือถือจริง.
- ฟอร์มส่วนที่ 4: เปลี่ยนชื่อช่อง "ฝ่าย / ส่วนที่บุคคลภายนอกจะไปทำงาน" เป็น "หน่วยงานต้นสังกัดของผู้ขออนุญาต" (user) ทั้งฟอร์ม หน้าคำขอ ตั้งค่า ข้อความเตือน และ Excel; ตัวเลือกและสายอนุมัติเหมือนเดิม. ภาพในคู่มือผู้ขออนุญาต (ขั้นส่วนที่ 4) ยังเป็นคำเดิม.
- ประเภทบุคคลภายนอก + ชุดอบรม เลือกเป็นรายคน และ 4 กลุ่ม (รัฐ/สื่อ/เยี่ยมชม/ผู้ตรวจประเมิน) ไม่ต้องใส่วันเกิด (user) — [features/request-form.md](features/request-form.md); ใบ FM-51110-60 คงเดิม (ติ๊กประเภทของหัวหน้าคณะ).
  มี migration `20261216090000_visitor_type_per_person`. ทดสอบด้วยสคริปต์ API 36 ข้อ + หน้าจอบนฐานข้อมูลชั่วคราว (ลบแล้ว). ยังไม่ commit.
- คู่มือทั้ง 8 เล่มถ่ายภาพใหม่ (user): HR มีหน้า "ข้อมูลบัตรผู้เข้าพื้นที่" และเมนูอื่นครบ, ผู้ขออนุญาตมีหน้าเลือกประเภทรายคน — [features/manuals.md](features/manuals.md). ระหว่างถ่ายพบและแก้หน้าประเมินของ จป. ที่ขึ้นว่าไม่ได้เลือกชุดอบรมทุกคำขอ (ยังอ่าน `set` แบบเก่า).
- ปุ่ม "คู่มือ" บนแถบบนทุกหน้า แสดงไอคอนคู่มือตาม role ([features/manuals.md](features/manuals.md)) — ทดสอบครบทุก role บนคอม/มือถือ และ build แบบ `/enter`; ยังไม่ขึ้นเซิร์ฟเวอร์จริง.
- คู่มือแยกเล่มละ role 8 ไฟล์ที่ `handover/คู่มือการใช้งาน/แยกแต่ละหน้าที่/` (gitignored): หน้าเริ่มต้นของ role + หน้าจากเล่มรวม; สร้างด้วย `handover/old/manual-source/split.cjs` (รันหลัง `build.cjs`). ขึ้นเว็บจริงได้เองที่เมนู เอกสาร/แบบฟอร์ม → อัปโหลดเอกสาร (HR/ADMIN) ไม่ต้อง build ใหม่.

## 15 ธ.ค. 2569

- คู่มือใช้งานแยกตาม role (user: "ขอแบบดูแล้วรู้"): PDF A4 แนวนอน 13 หน้า + ภาพแยกหน้า ที่ `handover/คู่มือการใช้งาน/` (gitignored) ใช้ภาพหน้าจอจริงกับข้อมูลสมมติจากฐานข้อมูลชั่วคราว (ลบแล้ว); สคริปต์ถ่ายภาพ/จัดหน้าเก็บที่ `handover/old/manual-source/`. หน้าจอเปลี่ยน = ต้องถ่ายใหม่.
- build.ps1: ตรวจระบบหลัง build รอได้ 3.5 นาที (เกิน startupTimeLimit 180 วินาทีของ IIS) และบอก HTTP status ที่ได้ + สถานะ app pool เมื่อไม่ตอบ — บนเซิร์ฟเวอร์ build แล้ว web ไม่ตอบโดยไม่มี log ใหม่ใน logs\iis (Node.js ไม่ถูกเปิด) ยังหาสาเหตุอยู่

- ย้ายที่อยู่จาก `https://kiin.surinsugar.com` ไป `https://app.surinsugar.com/enter` (user — เจ้านายไม่ชอบชื่อ kiin): Next.js basePath จาก `PUBLIC_URL`, `withBase()` ให้ลิงก์/รูป/fetch ที่ Next ไม่เติมให้, cookie login จำกัด path `/enter`, `build.ps1` สร้าง application ย่อย `/enter` ใน site DoPlant (ไม่แตะ root/binding/ใบรับรองของ DoPlant) และปิด site `kiin` เดิม. ลอง build + launcher ใต้ `/enter` บนเครื่องนี้แล้ว (หน้า, asset, api, login/logout ผ่าน), ส่วน IIS ยังไม่ได้ลองบนเครื่องจริง. รายละเอียด: [running.md](running.md).
- IIS รันระบบเองแทน service (user): `build.ps1 -SetupIis/-IisOnly` ใช้ site ที่ผูกโดเมนอยู่แล้ว (`kiin`) → app pool `visitor-permit` → `iis/start.cjs` เปิด web + api; ไม่แตะค่าระดับเซิร์ฟเวอร์ (มี site อื่น 15 ตัว), สำรองค่า IIS ก่อนแก้. ลอง launcher บนเครื่องนี้แล้ว, ส่วนตั้ง IIS ยังไม่ได้ลองบนเครื่องจริง.
- เซิร์ฟเวอร์ D:\kiin: `build.ps1` ผ่านครั้งแรก — ติดตั้ง PostgreSQL 17 (พอร์ต 5432), ฐานข้อมูลใหม่ว่าง → สร้างตาราง + seed + แบบฟอร์ม/ชุดอบรม, build api/web ผ่าน. ยังเหลือ: service (NSSM), IIS + HTTPS, ปิดบัญชีทดลอง.
- `build.ps1` (user: "เปลี่ยนให้เป็น port 5432"): `.env` ที่ชี้ฐานข้อมูลทดลอง 5433 → รันแบบ administrator แล้วย้ายไป PostgreSQL พอร์ต 5432 ให้เอง ไม่ต้องใส่ `-SetupDb`.
- เพิ่ม `setup-db.ps1` + `build.ps1 -SetupDb` (user): ติดตั้ง PostgreSQL ถ้ายังไม่มี, สร้างผู้ใช้/ฐานข้อมูล, ย้ายข้อมูลเดิม (จากฐานข้อมูลทดลอง 5433 หรือไฟล์ `-Export`), เขียน `DATABASE_URL` ลง `api/.env` — ลองย้ายจริงบนเครื่องนี้เข้า cluster ทดลองแล้ว, ส่วนดาวน์โหลด/ติดตั้ง PostgreSQL ยังไม่ได้ลอง. รายละเอียดใน running.md.
- `api/scripts/dev-db.mjs` อ่านค่าเชื่อมต่อฐานข้อมูลจาก `DATABASE_URL` ใน `api/.env` แทนค่าที่เขียนไว้ในโค้ด (user); ไม่พิมพ์รหัสผ่านบนหน้าจอแล้ว.
- Deploy บน IIS (user): เพิ่ม `build.ps1` (build/อัปเดต + ตั้ง IIS ด้วย `-SetupIis`/`-IisOnly`) และ `iis/web.config` (reverse proxy → :3000, http→https, win-acme, 15 MB) — DEPLOY.md ข้อ 7 / 11 แก้ตาม, รายละเอียดใน running.md. ยังไม่ได้ลองบน IIS จริง.
- เพิ่ม `check-db.ps1` (user): ตรวจ PostgreSQL บนเซิร์ฟเวอร์ — ติดตั้งหรือยัง, service, พอร์ต, `DATABASE_URL` ชี้ถูกไหม, login ได้ไหม + บอกวิธีแก้ (อ่านอย่างเดียว).
- `build.ps1` รอบ 2 (user, หลัง IT รันบนเซิร์ฟเวอร์แล้วล้มเพราะใช้ `.env` ของเครื่องพัฒนา): ตรวจ `.env`/ฐานข้อมูลก่อนเริ่ม, ข้าม npm ci เมื่อแพ็กเกจไม่เปลี่ยน, สำรองฐานข้อมูลก่อน migrate, ล้มแล้วคืน build เดิม + เปิด service กลับ, log ใน `logs/`.
- ล้างข้อมูลเดโมใน dev DB (user, ~11:45): คำขอ 34 รายการ ผู้เข้าพื้นที่ รถ บันทึกป้อม รูปบัตร ประวัติอบรม/พฤติกรรม แจ้งเตือน audit log — เลขคำขอเริ่ม 0001 ใหม่ (id ในตารางนับต่อ).
  เก็บผู้ใช้ 23 คน, ผู้จัดการฝ่าย, การตั้งค่า, ชุดอบรม, เอกสาร. สำรองไว้ที่ `handover/backup-before-demo-wipe-20261215/` (pg_dump + uploads, มีข้อมูลบัตร — ห้ามส่งต่อ).
- สแกนบัตรรถให้เห็นเฉพาะคนในรถ: ทำแล้ว user ให้ย้อนกลับ (ยังแสดงทั้งคณะ) — patch เก็บที่ `handover/old/scan-pass-own-people-only.patch`.
- สร้างโฟลเดอร์ `context/` (user): ย้ายเนื้อหาจาก `CLAUDE.md` แยกเป็นไฟล์ตามหัวข้อ + `index.md` นำทาง; `CLAUDE.md` เหลือแค่กฎหลัก + ชี้มาที่นี่.
  `context/` ไม่อยู่ใน zip ของ IT (`.gitattributes` export-ignore).
- `package.json` (root): เพิ่ม scripts `build:web`, `start:web`, `prod:web`, `build:api`, `start:api`, `build`.
  Production: `npm run db` → `npm run start:api` → `npm run start:web` (3 terminal). ต้องหยุด `next dev` ก่อน `build:web` (ใช้ `web/.next` ร่วมกัน).
  `build:web` ล้มครั้งแรกเพราะโหลด Google Fonts ไม่ได้ (`next/font` … reading '1') — รันซ้ำผ่าน.
- PowerShell execution policy = `RemoteSigned` (CurrentUser) ตามที่ user ขอ → ใช้ `npm` ตรงๆ ได้แล้ว ไม่ต้อง `npm.cmd`.
