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

**Outdated since 16 ธ.ค. 2569** (QR at HR's approval, จป. + training only for ป้อม 2; part 4 label): requester, HR, จป. and รปภ. manuals still show the old order — retake when the user asks.
