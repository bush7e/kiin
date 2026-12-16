# คู่มือการใช้งานแยกตาม role (16 ธ.ค. 2569)

[← index](../index.md)

User asked for picture manuals ("ขอแบบดูแล้วรู้"), one per role, then for a button / icons in the site that split them by role.

- **Button:** `web/components/Manuals.tsx`, "คู่มือ" in the top bar of every page (icon only on phones, also on the guards' `/gate`). Opens icon cards of the manuals for the person's own roles; ADMIN sees all 8. REQUESTER also gets the บุคคลภายนอก manual, to forward to visitors.
- **Files:** `web/public/manuals/{requester,visitor,approver,hr,safety,security,clerk,admin}.pdf` — static, so anyone with the link can open them without login. Keep only made-up names and no passwords in them.
- **Changing a manual** = replace the PDF and rebuild the web on the server (`build.ps1`). Files uploaded at เอกสาร/แบบฟอร์ม are separate and need no rebuild.
- **Source** (this PC only, gitignored): `handover/old/manual-source/` — `final.cjs` takes the screenshots from a trial system with made-up data, `build.cjs` makes the 13-page combined PDF, `split.cjs` the 8 separate ones. A changed screen needs new screenshots.
- On phones under 430px the short title in the top bar is hidden, to make room for the button.
