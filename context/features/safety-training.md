# Safety training (อบรมความปลอดภัย) — step 1 built 5 ธ.ค. 2569, not yet committed

[← index](../index.md)

Plan and the customer's 5 Google Forms: see memory `safety-training-plan.md`. One core keyed by **normalized ID number + set**, 3 doors:
(1) request form section 4 "อบรมความปลอดภัย" on the employee's device (full-screen `TrainingRunner`: rules → clip → pick person → quiz → result),
(2) self-service link (built 7 ธ.ค. 2569, see below), (3) จป. records a pass by hand (`/training` page → "บันทึกผลอบรมด้วยมือ", method MANUAL).
- **Door 2 — "ส่งลิงก์ให้ผู้เข้าพื้นที่ทำเอง"** (section 4 of the form): saves the form first (a new request moves to `/requests/:id/edit?link=1`, which opens
  the dialog), then `POST /training/request/:id/link` (owner/ADMIN; `{renew:true}` replaces the token = cancels the old link) → dialog with link, QR,
  copy/share. One link per request for the whole party (`Request.trainingLinkToken`). Public page `web/app/t/[token]/page.tsx` (no login, outside `(main)`):
  ID number → rules → clip → quiz → "อบรมผ่าน". API `TrainingLinkController` (`/training/link/:token[/identify|/views|/views/:id|/attempts]`, all `@Public`).
  The ID number must be one on that request; the page never lists names/IDs. Each person has their own sitting (`TrainingView.idCardNo`, `viaLink`) and
  must read the rules / watch the clip themselves. Wrong ID numbers lock for 15 min: 5 per address (last X-Forwarded-For hop) or 10 per link (in memory).
  The link works only while the request is DRAFT/RETURNED, its set is on, and until `visitDateTo`. Grading is shared (`TrainingService.grade`);
  link attempts are stored as QUIZ with `viaLink = true` and `userId` = the requester. **Customer decision (7 ธ.ค. 2569): screens show only "ผ่าน" —
  never which channel (link / employee's device)**; the request page hides "บนเครื่องของ…" for link sittings. Section 4 re-checks every 10 s while a link is out.
  **Go-live: IT publishes the site with HTTPS and sets `PUBLIC_URL` in `api/.env`** (the link/QR use it; otherwise the browser's own address, which on the LAN
  only works on the factory Wi-Fi — the dialog says so). Minimum to expose: `/t/*`, `/api/training/link/*`, `/api/training/images/*` and the Next.js assets (`/_next/*`, `/logo.png`).
  **Stop-gap until IT does that (user's go-ahead 7 ธ.ค. 2569): Cloudflare quick tunnel** — free, no account. Run `node scripts/public-tunnel.mjs` in `web/`
  (or preview_start "tunnel"; db + api + web must be running). It starts a filter on 127.0.0.1:3100 that forwards ONLY the paths above to :3000
  (everything else — login, requests, settings, rest of the API — answers a Thai 404; encoded `%2e/%2f/%5c` and backslashes are refused), then
  `cloudflared tunnel --url http://localhost:3100` (exe at `C:\Users\ASUS\cloudflared\cloudflared.exe`, or `CLOUDFLARED=<path>`). The
  `https://<random>.trycloudflare.com` address is written to `api/.public-url` (gitignored), which `publicUrl()` in training.ts reads on every call
  when `PUBLIC_URL` is not set — so links/QR switch to it without an API restart; Ctrl+C deletes the file. **The address changes on every start →
  links sent earlier die; employees must reopen the dialog and resend.** This PC must stay on. Staff keep using :3000 as before. `allowedDevOrigins`
  includes `*.trycloudflare.com`. Behind the tunnel the client IP for the wrong-ID lock is the right-most non-loopback `X-Forwarded-For` hop (`ip()`).
  When IT goes live: set `PUBLIC_URL` and stop using the tunnel (the script is not needed in production).
- **No skipping the clip (user, 16 ธ.ค. 2569):** `TrainingVideo` (web/components/training.tsx) hides YouTube's controls (`controls=0`) and draws its own: play/pause, back 10 s, sound, full screen, and a bar that only
  goes back over the watched part. A 250 ms check compares the position with the clock: a jump past the watched part returns to it, speed is forced to 1x, and `onEnded` fires only when the watched mark reached the end.
  The first tap goes to YouTube itself (iPhones refuse to start it from outside); our layer covers the player after that. จป.'s preview on /training uses `free` = normal controls. The check is in the browser only
  (the server trusts `videoEnded`). Closing or reloading the page starts the clip over; a hidden tab pauses it on phones.
- **Per person since 16 ธ.ค. 2569 (user; [request-form.md](request-form.md)):** each visitor has their own set. `passesFor(visitors)` is keyed by visitor id; `GET /training/request/:id` returns
  `sets[]` + `visitors[].set`; people without a set do not count in "ผ่าน n/m". The form shows one TrainingFormSection per set; still one link per request — the link page gets the set from
  `identify` (after the code). จป.'s manual pass takes the name only for `nameOnly` sets. Notes below about "the request's set" mean the person's set.
- **Visitor type → training set + pass validity (user, 14 ธ.ค. 2569):** `VisitorType.trainingSetId` (migration `20261214090000_visitor_type_training_set`):
  the 4 groups (รัฐ / สื่อ / เยี่ยมชม / ผู้ตรวจประเมิน) → VISITOR, ผู้รับเหมา → contractor set; picking a type on the form selects its set and **shows only that set** (user, 14 ธ.ค. 2569; `autoTrainingSetId` in RequestForm.tsx — the full list
  appears only for "อื่นๆ (ระบุเอง)" or a type with no set; drafts saved with another set switch to the type's set when opened).
  "อื่นๆ" shows the sets no type points to (ส่งของ / น้ำตาล-โมลาส-ไม้สับ / น้ำมัน-สารเคมี) + "อื่นๆ (ระบุเอง)"; the chosen name goes into `visitorTypeOther`
  (printed on the FM form). Validity: `TrainingSet.validUntilVisitEnd` (VISITOR) = pass ends on the request's `visitDateTo` (`TrainingService.passExpiry`;
  re-set on submit in `assertTrained` so date edits are followed; manual/unsaved fallback = `validDays` 1); contractor 365 days; the other three 30 days.
  The mapping + validity are applied by `npm run handover-data` (`applyTypesAndValidity`, runs every time, also creates the ผู้รับเหมา type) — not by the migration.
  จป. can change validity per set on /training ("ผลผ่านใช้ได้ถึงวันสุดท้ายที่ขอเข้า"). Tested 6/6 by API + the form in the browser.
- API `api/src/training/training.ts` (controller `training`); UI `web/components/training.tsx`, จป. page `web/app/(main)/training/page.tsx` (menu for SAFETY).
- Tables: `training_quizzes/questions` (quizzes are shared between sets), `training_sets` (`isActive`, `validDays` 365), `training_views` (rules read /
  clip ended, valid 12 h, required before an attempt), `training_attempts` (`expiresAt`; a pass also writes a `PersonRecord` TRAINING → shows in ค้นหาบุคคล).
- The server grades; the answer key never goes to the browser. Limit 20 attempts per person per day.
- Questions may have pictures (5 ธ.ค. 2569): `TrainingQuestion.image` (shown above the choices) and `choiceImages` (one per choice, "" = none; any picture
  turns the choices into a 2-column card grid like the Google Form). จป. uploads them in the quiz editor (`POST /training/admin/images`, PNG/JPG/WEBP/GIF ≤ 5 MB,
  stored as `<uuid>.<ext>` in `uploads/`); served by `GET /training/images/:file` **without login** (quiz pictures are not personal data; door 2 will need them).
  The pictures are the customer's originals, downloaded from their Google Forms (5 ธ.ค. 2569): the colour-sign question (4 choice pictures, same in
  all 5 forms) and contractor Q9 (class A fire). No other form question has a picture.
  **Quiz pictures and the quizzes below live only in the dev DB + `api/uploads`** (loaded by script, not a migration) — carry them over when deploying.
- `Request.trainingSetId` is chosen in section 3 (or "ไม่มีชุดอบรม"); `RequestsService.submit` → `TrainingService.assertTrained` refuses submit until every
  visitor has a valid pass. **Turning a set off (`isActive = false`) removes the requirement** — the emergency switch.
  **7 ธ.ค. 2569: the user asked to skip training for now → all 5 sets are OFF** (the contractor set was the only one on); switch a set back on in /training.
- Shown on: assess page (`TrainingPanel` assess — warns when no set was chosen; จป. sees wrong answers), request detail, gate dialog (`TrainingGateInfo`).
- Seed data (migration `20261205090100_safety_training_data`): only the contractor set (41 rules + clip + 10 questions, pass 8) is active; VISITOR / พัสดุ /
  น้ำตาล-ไม้สับ / น้ำมัน are loaded but off. **Answer keys are drafts** (`answersConfirmed = false`, flagged "รอ จป. ยืนยัน") until จป. checks them
  (the user will get the keys from จป. and enter them on `/training`).
  Quizzes (re-checked against the forms 5 ธ.ค. 2569, typos fixed): "พัสดุ / น้ำมัน-สารเคมี (6 ข้อ)" → sets พัสดุ + น้ำมัน; "น้ำตาล / โมลาส / ไม้สับ (6 ข้อ)"
  → its set (same as the first except Q6 "เหตุการณ์ไฟไหม้" vs "เหตุการณ์ผิดปกติ"); "VISITOR (3 ข้อ)", pass 2. The form's Q3 is free text
  ("เมื่อมีสัญญาณแจ้งเหตุฉุกเฉินฯ"); the runner has no free-text type, so on 5 ธ.ค. 2569 it was turned into multiple choice with 4 choices **we drafted**
  (key = stop and walk to the nearest assembly point) — จป. must confirm it with the other keys. All 5 forms were re-compared item by item
  (5 ธ.ค. 2569): every question, choice and clip is in; the 41 contractor rules are all there (wording lightly tidied, same meaning).
  The VISITOR set is switched on (it was off in the seed). พัสดุ clip: youtube uAQsn181oDo.
- Delete before go-live: the mockups in `web/public/mockups/` (training.html and the 3 home-page samples home.html, home-classic.html, home-news.html).

**บัตรเขียว = ไม่ต้องอบรม (user, 19 ธ.ค. 2569).** Training is checked at ป้อม 2 only, so a person whose zone is office-only (`factoryAccess ?? request.factoryAccess` is `false`) is left out everywhere:
the form (the type hint says "เข้าเฉพาะโซนออฟฟิศ — ไม่ต้องอบรม", no part 6 when nobody needs it), the pass count in the lists, `GET /training/request/:id` (`officeOnly: true`, `set: null`), the self-service link and the training code.
A zone not chosen yet still counts as needing it. `trainingSetId` stays stored on the visitor, so changing the zone to โซนโรงงาน brings the training back. Adding someone on site still requires a type with an active set (unchanged).

**เข้าอบรมง่ายขึ้น (user, 23 ธ.ค. 2569).** สองทางใหม่ ใช้ลิงก์อบรมของคำขอ + รหัส 6 หลักเดิม (`TrainingService.ensureLink` สร้างลิงก์/รหัสให้เองถ้ายังไม่มี — ลิงก์ที่ส่งไปแล้วใช้ต่อได้):
- **จอป้อม 2:** คนที่อยู่โซนโรงงานแต่ยังไม่ผ่าน (`untrained`) มีกล่อง QR ใต้ชื่อ (`TrainingQr` ใน gate-shared.tsx) → `/t/<link>?code=<รหัส>` รหัสกรอกให้เอง; ขึ้นแม้ จป. ยังไม่อนุญาต (อบรมรอไว้ได้). API gate ส่ง `trainingLink` + `trainingCode` เฉพาะคนที่ยังไม่ผ่าน.
  - ย่อกล่องลง (user, 23 ธ.ค. 2569 "ดูใหญ่ไป"): QR 96px, ข้อความเหลือแค่ "ให้ <ชื่อ> สแกนเพื่ออบรม" + รหัส ("ไม่ต้องอธิบายเยอะ"), บนมือถือ QR กับข้อความอยู่ข้างกัน. ทุกคนที่ยังไม่ผ่านมีกล่องของตัวเอง สแกนแล้วระบุตัวเอง ไม่ต้องพิมพ์รหัส.
- **QR บนบัตรเหลือง** (`pass-card.tsx`) = ลิงก์ `<PUBLIC_URL>/p/<token>` (บัตรเขียวยังเป็นโทเคนเดิม). เครื่องสแกนของ รปภ. ตัดเอาส่วนท้าย = โทเคน จึงใช้ได้เหมือนเดิม; บัตรที่พิมพ์ไปก่อนหน้ายังสแกนที่ป้อมได้ แต่เปิดอบรมไม่ได้. กล้องมือถือเปิด `web/app/p/[token]/page.tsx` (ไม่ต้อง login): ชื่อคนในบัตร + ปุ่ม "เริ่มอบรม" ของคนที่ยังไม่ผ่าน. API `GET /training/pass/:token` (@Public: บัตรรายคน / บัตรรถ / QR กลุ่ม; ส่งแค่ชื่อ ชุดอบรม ผ่านหรือยัง และรหัสของคนที่ยังไม่ผ่าน — ไม่มีวันเกิด/เลขบัตร; คำขอที่ยังไม่อนุมัติหรือยกเลิกตอบ 404) และ `GET /training/base` (ที่อยู่สำหรับ QR). tunnel อนุญาต `/p/*`, `/api/training/base`, `/api/training/pass/*` แล้ว.

**เลขเข้าอบรมบนบัตร + "เข้าอบรมและสอบ" (user, 23 ธ.ค. 2569; ผู้ใช้บอกว่า QR อย่างเดียวช่วยไม่มาก).**
- บัตรเหลือง (`pass-card.tsx`, prop `people[].code`) แสดง "เลขเข้าอบรม" = `trainingCode` ข้างชื่อแต่ละคน + กล่องบอกวิธี. ข้อมูลมาจาก: หน้าบัตรของพนักงาน (detail API, `showCode` = เจ้าของคำขอ / HR / จป. ถ้ายื่นเอง), `/i/<token>` (`visitOf` เพิ่ม `trainingCode`), `/self/<token>`. บัตรเขียวไม่แสดง.
- หน้า login มีปุ่ม "เข้าอบรมและสอบ" → `web/app/train/page.tsx` (ไม่ต้อง login): ใส่รหัส 6 หลัก → `POST /training/link/find` (@Public) หารหัสในคำขอที่ยังเปิด (`LINK_OPEN_STATUSES`, ยังไม่เลยวันสุดท้าย) → `ensureLink` → ไป `/t/<link>?code=`. รหัสไม่ซ้ำแค่ในคำขอเดียว: ถ้าเจอ >1 คำขอ ตอบ `needCheckNo` แล้วหน้าถาม "เลขตรวจสอบบนบัตร" (`2569/0091`, `2569-91`, `2569/0091-2` ได้หมด). รหัสผิดนับรวมกับล็อกต่อ IP ของหน้าลิงก์ (5 ครั้ง / 15 นาที). ตอบแค่ลิงก์ + รหัส ไม่มีชื่อ.
- `/t/<token>?code=` เริ่มอบรมเองทันที (ไม่ต้องกด "เริ่มอบรม" ซ้ำ) — ใช้กับ QR ป้อม 2, หน้า `/p`, `/train`.
- **หน้าต่าง "ส่งลิงก์อบรม" (`TrainingLinkDialog`, user 24 ธ.ค. 2569):** ปุ่ม "คัดลอกข้อความ + ลิงก์" / "แชร์ลิงก์" ของทั้งคณะ ใส่ "รหัสของแต่ละคน: - <ชื่อ>: <รหัส>" ต่อท้ายลิงก์แล้ว (เดิมมีแค่ลิงก์ คนรับไม่รู้รหัส). แต่ละแถวในกรอบ "ส่งให้ทีละคน" เหลือแค่ปุ่ม "คัดลอก" (ลิงก์ + รหัสของคนนั้น) — ปุ่ม "แชร์" รายคนเอาออก (user, 24 ธ.ค. 2569); ปุ่ม "แชร์ลิงก์ (LINE ฯลฯ)" ของทั้งคณะยังอยู่. ช่องลิงก์ + ปุ่ม Copy ก็เอาออกแล้ว (user, 24 ธ.ค. 2569 รอบหลัง) — เหลือ QR, กรอบส่งทีละคน (คัดลอก), "คัดลอกทุกรายชื่อ" (เดิมชื่อ "คัดลอกข้อความ + ลิงก์"), "แชร์ลิงก์" (มือถือ) และ "ยกเลิกลิงก์เดิม".
- tunnel อนุญาต `/train` (API `/api/training/link/find` เข้าแบบเดิมอยู่แล้ว).
- กล่องบนบัตรพิมพ์ที่อยู่จริง (`<PUBLIC_URL ไม่มี https://>/train`). ป้อม: `present()` ใช้ `trainingLinkToken` + `trainingCode` ที่มากับ `gateRequestInclude` (ตัด `trainingCode` ออกจาก response ยกเว้นคนที่ยังไม่ผ่าน) และเรียก `ensureLink` เฉพาะเมื่อยังไม่มี.
- **ผู้ใช้ตัดสิน (23 ธ.ค. 2569):** บัตรรถแสดงรหัสของทุกคนในรถ แม้คนขับจะทำแบบทดสอบแทนได้ — "ไม่เป็นไร"; หน้า `/train` ใส่แค่รหัส 6 หลัก (เลขตรวจสอบถามเฉพาะเมื่อรหัสซ้ำ) แม้จะเดารหัสได้ง่ายกว่าหน้าลิงก์ — "เอาแบบเดิม".
