# คู่มือการใช้งานแยกตาม role (16 ธ.ค. 2569)

[← index](../index.md)

User asked for picture manuals ("ขอแบบดูแล้วรู้"), one per role, then for a button / icons in the site that split them by role.

- **Button:** `web/components/Manuals.tsx`, "คู่มือ" in the top bar of every page (icon only on phones, also on the guards' `/gate`). Opens icon cards of the manuals for the person's own roles; ADMIN sees all 8. REQUESTER also gets the บุคคลภายนอก manual, to forward to visitors.
- **Files:** `web/public/manuals/{requester,visitor,approver,hr,safety,security,clerk,admin}.pdf` — static, so anyone with the link can open them without login. Keep only made-up names and no passwords in them.
- **Changing a manual** = replace the PDF and rebuild the web on the server (`build.ps1`). Files uploaded at เอกสาร/แบบฟอร์ม are separate and need no rebuild.
- **Source** (this PC only, gitignored): `handover/old/manual-source/` — `final.cjs` takes the screenshots from a trial system with made-up data, `build.cjs` makes the 16-page combined PDF, `split.cjs` the 8 separate ones (then copy them to `web/public/manuals/`). A changed screen needs new screenshots.
  Trial system: `trial-db.cjs create` (empty DB `manual_tmp` beside the dev DB) → migrate, seed, handover-data → API on :4100 and a built copy of `web/` (basePath `/enter`) on :3100 → `seed.cjs`, `more.cjs`, `cards.cjs` → `final.cjs [r v ap h s g c ad]`. The user's own dev servers can stay on. Needs `puppeteer-core` + `qrcode` in a scratch `node_modules`.
- **Redone 16 ธ.ค. 2569 (user):** ผู้ขออนุญาต is 3 pages (type per person, who needs a birth date); HR is 3 pages — the user missed a guide to **ข้อมูลบัตรผู้เข้าพื้นที่**, now a page of its own, plus ค้นหาบุคคล / รายงาน / เอกสาร / ตั้งค่า. Every menu of a role should be at least named in its manual.
- On phones under 430px the short title in the top bar is hidden, to make room for the button.
- **รปภ. Android install guide (user, 17 ธ.ค. 2569):** 3 pages (install, home-screen shortcut + location / camera permission, troubleshooting), `คู่มือ-6-รปภ-ติดตั้งแอป-Android.pdf` + 3 PNGs in `handover/คู่มือการใช้งาน/`. Source `android-shots.cjs` (real screens from the dev servers, `g1` at ป้อม 2) → `android.cjs`. Chrome / Android screens are drawings marked "ภาพจำลอง". Not in `web/public/manuals/` yet.

## ทำใหม่ทั้งชุด 21 ธ.ค. 2569 (user: ทำเล่มที่ยังไม่มี และแก้ของเดิมให้เป็นปัจจุบัน)

- 11 files in `web/public/manuals/`; every screen retaken in the current look and order (QR at HR's approval, จป. + training only for ป้อม 2).
- New: `driver` (คนขับรถยื่นเอง) and `security-android` — shown to SECURITY; `tracker` — shown to TRACKER (had no "คู่มือ" button before). ADMIN sees all.
- New pages: ผู้ขออนุญาต 4 (visitor link), บุคคลภายนอก 1 (filling the link), จป. 2 (training), ผู้ดูแลระบบ 2 (self-submit QR sign).
- The visitor link, card search and "save your card" pages describe features that were not on the live site yet that day: publish the manuals together with that release.
- Source now: `pages.js` (all texts) + `gen.cjs` → `build.cjs` (combined + one PDF per role, replaces `split.cjs`), `put.cjs` copies them into place. Trial data: `reset.sh` (runs seed, more, cards, seed2, seed3). Build the web copy with `MSYS_NO_PATHCONV=1 BASE_PATH=/enter`, copy `node_modules` with robocopy /MT, run at most 2 screenshot jobs at once, and give the trial API its own `UPLOAD_DIR` (its hourly sweep deletes unknown card photos).
- If the menu "ลิงก์ให้ผู้มาเยือนกรอก" is renamed: retake `r1`, `v1` and most pages with a sidebar of the requester, HR and admin.
- Drivers open their manual from `/self` and `/self/<token>` with `ManualLink` (user, same day: the page had no way to it); page 3 of that manual shows the computer layout (`sfpc.cjs` takes the pictures from the running dev site).
- Checked against the code the same day (user: "เช็คคู่มือ ทุกอันที"): `quotes.cjs` lists every quoted button/menu name that is not in the source (only 4 Android system words are left). `final-dev.cjs` takes pictures from the running dev web with the trial API behind it, so no web copy has to be built.
- Old set: `handover/old/คู่มือเดิม-ก่อน-21-ธค-2569/`.

## แก้ 23 ธ.ค. 2569 (user: "แก้ไข้คู่มือ" — ตามงานวันเดียวกัน)

- บุคคลภายนอก อบรม ขั้น 1 = หน้า `/train` (ภาพ `tr1`): หน้าเข้าสู่ระบบ → "เข้าอบรมและสอบ" → เลข 6 หลักข้างชื่อบนบัตรเหลือง.
- ผู้ขออนุญาต (บัตร), คนขับรถ ขั้น 5, กรอบสีบัตร, ตารางติดปัญหา: บอกเลขเข้าอบรมบนบัตร.
- จป. ขั้น 1: ภาพ `s1` มีป้าย "อาจซ้ำกับ" (เครื่องหมาย ค) + ปุ่ม "ยกเลิกใบนี้".
- รปภ. ป้อม 2 ขั้น 2: ภาพ `q5` ใช้คำขอ 0013 ของข้อมูลทดลอง (เข้าป้อม 1 แล้ว, จป. อนุญาต, ยังไม่อบรม) เพื่อให้เห็นกล่อง QR อบรม.
- ถ่ายใหม่: `login`, `sf0`, `sf1`–`sf7`, `r5`–`r10`, `s1`–`s6`, `q1`–`q5`, `tr1`. ภาพอื่นยังเป็นของ 21 ธ.ค. (วันที่ในภาพเป็น 21 ธ.ค.).
- ข้อมูลทดลองวันนี้: วันที่ใน seed เปลี่ยนเป็น 2026-12-23; ก่อนถ่าย `k`/`s` ต้องให้ 0013 เข้าป้อม 1, ตั้ง safetyState PASS และยื่นซ้ำ 1 ใบด้วยทะเบียนพิมพ์ต่างกัน.
- `put.cjs` ล้มที่โฟลเดอร์ `andpg` (ไม่มีแล้ว): ภาพหน้า Android ในโฟลเดอร์ LINE คัดลอกจากชุดเดิมแทน (คู่มือ Android ไม่ได้แก้).
- 23 ธ.ค. รอบ 2: ถ่าย `q1`–`q5` ใหม่หลังย่อกล่อง QR อบรม. อย่า `nest build` ระหว่างที่ `npm run api` (watch) รันอยู่ — มันลบ `dist` แล้ว API dev ล้ม; `dist/main.js` ที่ระบบทดลองใช้ถูก build จาก watch อยู่แล้ว.

## แก้ 24 ธ.ค. 2569
- HR ขั้น "รายงาน": job ใหม่ `h6` ใน final-dev.cjs (รอข้อความ "คำขอที่ยื่นเข้ามา", clip สูง 600, mark เมนู + ช่องดูวันที่). ข้อความ: ก เปิดเมนู ดูยอดวันนี้พร้อมจำนวนคำขอ / ข เลือกวันที่ดูย้อนหลัง.
- ข้อมูลทดลอง (seed/seed2/seed3/more) ต้องใช้วันที่ = วันนี้ ไม่งั้นส่งคำขอไม่ได้ ("วันที่เข้าพื้นที่ผ่านไปแล้ว") — เปลี่ยน `D` ก่อนรัน reset.sh ทุกครั้งที่ข้ามวัน.
- trial API ใช้ `api/dist/main.js` ที่ `npm run api` (watch) build ไว้แล้ว — ไม่ต้อง `nest build` เอง.
- ผู้ขออนุญาตขั้น "บัตรเหลือง ส่งลิงก์อบรม": job ใหม่ `r5` ใน final-dev.cjs (mark ปุ่ม "คัดลอก" รายคน + "คัดลอกทุกรายชื่อ"); เอา r5 แบบเก่าออกจาก job `r2` แล้ว.

## แก้ 26 ธ.ค. 2569
- รปภ. ป้อม 1 ขาเข้า ขั้น 4 = "อย่าลืมกด “บันทึกเข้า”" ภาพ `g9a` (หน้าต่างเตือนหลังบันทึกบัตรครบ); กล่องล่างบอกว่าปิดหน้าต่างก่อนบันทึกเข้าระบบจะถาม; หน้าปก: "สแกนบัตร ใส่เลขบัตร กดบันทึกเข้า" + ตารางติดปัญหาเพิ่ม "ป้อม 2 ขึ้น ต้องผ่านป้อม 1 ก่อน". ภาพ g4b (ตรวจทะเบียน) ไม่ได้ใช้ในหน้านี้แล้ว.
- job ใหม่ `g9` ใน final-dev.cjs: ใส่เลขบัตรผ่าน API ให้ทุกคนของ 0006 ยกเว้นคนสุดท้าย → พิมพ์เลขคนสุดท้ายในหน้าป้อม → ถ่าย `g9a`, กด "ไปกดบันทึกเข้า" แล้วกดปิด → `g9b` (ยังไม่ได้ใช้). ต้องรันหลัง reset.sh ใหม่ (ห้ามรันหลัง job `g` ซึ่งบันทึกเข้าไปแล้ว). seed วันที่ = 2026-12-26.
- คัดลอกเข้า `web/public/manuals/` เฉพาะ security.pdf (เล่มอื่นเนื้อหาเดิม); LINE: `17-รปภ-ป้อม1-ขาเข้า.png`.
- HR หน้า 13 (ข้อมูลบัตร): ภาพ `i1` ถ่ายใหม่ (job `fix2`, เพิ่ม mark จ ที่ "ระบบบันทึกให้ใน…" แถว 2) — ข้อความ จ "ไม่ได้กดภายใน 3 วัน ระบบบันทึกให้เอง ดูเวลาที่เหลือตรงนี้"; กล่องล่าง "กด … หรือค้างเกิน 3 วัน ระบบจะลบรูปบัตรถาวร". คัดลอก hr.pdf + LINE `13-HR-2-ข้อมูลบัตร.png`. (`fix2` ถ่าย `s7` ใหม่ด้วย — safety.pdf ใน web ไม่ได้เปลี่ยน)
