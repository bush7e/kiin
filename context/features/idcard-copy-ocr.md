# ID card copy + age on the form (user's request 8 ธ.ค. 2569)

[← index](../index.md)

**12 ธ.ค. 2569 (user): the copy upload box was removed from the form — the employee types name / ID number / age by hand; a copy is no longer required to submit.** Age stays required. The upload/OCR code (`IdCardCopyField`, `applyRead`, API endpoints) is kept unused so it can come back; copies on older requests still show on the request detail / gate. The text below describes the old behaviour.

Each visitor on the form has a **"สำเนาบัตรประชาชน / พาสปอร์ต"** box (`web/components/idcard-copy.tsx`) and an **อายุ (ปี)** field. Both are **required to submit**
(user's decision; drafts may leave them empty). Uploading a photo/scan (JPG/PNG/WEBP ≤ 10 MB, no PDF) → `POST /requests/id-card-copies` stores it
(table `id_card_copies`, file `uploads/idcard-<uuid>`) and reads the card (`api/src/common/idcard-ocr.ts`); the form fills only **empty** name / ID number / age
fields, highlights them amber until edited, and warns when a typed value differs from the card. `RequestVisitor.age` + `idCardCopyId` (copies live in their own
table because visitor rows are recreated on every edit; a form may only reference copies its author uploaded or ones already on that request).
Viewing a copy (`GET /requests/id-card-copies/:id`) = same people who see the full ID number (uploader/host, SECURITY, HR, SAFETY, APPROVER, ADMIN), audited
(entity `id_card_copy`, VIEW). Shown on the request detail (อายุ + "ดูสำเนา") and in the guard's gate dialog. Not on the FM PDF.
**Card reading engines:** default = Tesseract on the server (npm `tesseract.js` + `@tesseract.js-data/tha|eng`, copied to `api/.tessdata` on first use; no internet,
nothing leaves the server). Tested on fake cards (8 ธ.ค. 2569): ID number + birth date read on all 3 (clean, tilted photo, grey copy); the Thai name was
1 letter off on the tilted photo — the employee checks it.
**Passports (foreigners, added 8 ธ.ค. 2569):** when no Thai ID number is found, the reader looks for the passport MRZ (2 lines × 44 chars at the bottom
of the photo page; parser `api/src/common/mrz.ts`, English-only Tesseract worker limited to A-Z0-9<). Line 2 must pass the birth-date AND expiry
check digits; the name words are confirmed against the printed part of the page (OCR often reads the `<` filler as K/L/C); the passport number is fixed
with its check digit / the printed number, else returned with `numberUncertain` and the form warns "อาจอ่านผิด (เช่น O กับ 0)". Tested on 6 fake
specimen passports (country UTO): name, birth date, age all correct on 6/6; number correct on 4/6, the 2 others (a number mixing 0 and O) flagged.
The Thai ID number must appear as one 13-digit group on a line — digits glued from across the page are not accepted (that used to "find" fake ID
numbers in passports). Field label is "เลขบัตรประชาชน / พาสปอร์ต". Fake test images live only in the scratchpad, never in the repo. **Optional, IT's choice:** set `ANTHROPIC_API_KEY` in `api/.env` → Claude (`claude-opus-5-5`) reads the card
instead (more accurate, esp. Thai names) and falls back to Tesseract on any error; `IDCARD_OCR=local` forces local. With the key, card images are sent to
Anthropic's API — a PDPA decision for the customer. Never test with a real person's card.
