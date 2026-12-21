# ลิงก์ให้ผู้มาเยือนกรอกข้อมูลเอง (`/invites`, `/i/<token>`)

[← index](../index.md)

**User, 21 ธ.ค. 2569:** บุคคลภายนอกกรอกข้อมูลส่วนตัวเอง แล้วพนักงานที่พาเข้ากดรับว่าเป็นคนที่จะพาเข้า กรอกวัตถุประสงค์/สถานที่ แล้วส่งผู้จัดการฝ่ายตามเดิม.
Built and tested on dev; the 3 groups of [ยื่นเองที่ป้อม](self-submit.md) are unchanged (no escort), and the all-by-employee form stays.

## Flow

1. Employee (role REQUESTER) → `/invites` → "สร้างลิงก์ใหม่": a name for themselves + ประเภทบุคคลภายนอก + **card colour** → copy text / link, share.
2. The head of the party opens `/i/<token>` (no login) and fills in org, address, phone, cars and everybody (name, position, car, birth date only if the type asks for it).
3. The employee gets a bell notification (`type: 'INVITE'`, opens `/invites`) and a menu badge, then:
   - **รับและกรอกต่อ** → `/requests/new?invite=<id>`: the normal form, prefilled; the employee adds dates, purpose, areas (the zone is filled in from the card colour, changeable per car / person). The link becomes USED only when the request is first saved (draft or send).
   - **ให้แก้ไข** + message → the same link opens again with what was typed; the employee has to send it again.
   - **ไม่รับ** + message → closed.
4. From there the [workflow](../workflow.md) is unchanged.

## เลือกสีบัตรตอนสร้างลิงก์ (user, 21 ธ.ค. 2569: "บัตรเขียวไม่ต้องทำข้อสอบ บัตรเหลืองต้องอบรม")

- `VisitorInvite.factoryAccess` (migration `20261221150000_invite_zone`), one colour for the whole party, required: เขียว = no training anywhere on the link; เหลือง = everybody trains, and a training set must be chosen when the type has none of its own (web + API).
- If the employee changes a car or person to the other colour in the request form, training follows the request, not the link.
- Links made before this have null: the employee picks the zone in the form as before.

## อบรมต่อจากลิงก์ (user, 21 ธ.ค. 2569: "ทำอบรมต่อเลย หรือข้ามไปทำวันหลัง แต่ต้องส่งรายชื่อไปก่อน")

- After the list is sent, `/i/<token>` shows each person with their 6-digit code: "เริ่มอบรม", copy/share link per person (always shown, also for one person), or "ข้ามไปก่อน". The same link comes back to this page.
- `/t/<same token>?code=` runs the normal training before any request exists: `TrainingLinkController.open()` finds the request first, else the invite (SUBMITTED).
  While RETURNED it waits for the corrected list; the codes of unchanged people are kept.
- On taking the list the request gets `trainingLinkToken` = the invite's token and the same codes, so links already sent keep working. If the employee renews the training link, the old one stops.
- Passes: contractor 365 days as usual. Visit-end sets (VISITOR): until the invite's last day, then `assertTrained` moves it to the last visit day on submit.
- Who trains: see the card colour above. "ข้ามไปก่อน" stays on yellow links — ป้อม 2 lets nobody in untrained.
- The employee sees อบรมผ่านแล้ว / ยังไม่อบรม per person on `/invites`.

- Computer or phone (user, 21 ธ.ค. 2569): the page is two columns on a computer, and each person has "ทำบนมือถือ" (QR of their training link, computer only) beside "คัดลอกลิงก์" and "เริ่มอบรม".

## บัตรผ่านในลิงก์เดิม (user, 21 ธ.ค. 2569)

- Once the request is APPROVED / IN_PROGRESS, `/i/<token>` shows the same green / yellow passes as `/print/<id>/passes` (both use `web/lib/passes.ts`), with save / share, the ป้อม 2 state and the training below.
- Before that it shows only where the request stands (ผู้จัดการฝ่าย → HR). QR tokens leave the API only in those two states (`visitOf()` in `invites.ts`); never ID numbers, birth dates or the reason of a refusal. The page refreshes every 20 s.
- Anyone with the link sees the passes of the whole party. Nothing is sent by itself: the employee uses "ส่งบัตรผ่าน" on `/invites` (same link, new text) or the visitor opens the link again.

## Rules (proposed by us, accepted with "เริ่มทำเลย")

- One link per party; fill-in for 7 days (`VALID_DAYS`); a sent list waits 30 days for the employee (`WAIT_DAYS`, `expiresOn` moves), then it is wiped; after taking, training is open until the last visit day; at most 30 open links per employee, 50 people per link. A link is seen and handled only by its owner — ADMIN too.
- **ID numbers are not asked** (the guard records the card at ป้อม 1). The **zone is the employee's** decision, never the visitor's.
- `VisitorInvite.data` (personal data) is wiped when taken, declined or cancelled, and by the hourly sweep once old (`KEEP_DAYS`). After sending, the public link returns only names + training codes; the full data only while RETURNED.
- Link address: on localhost → LAN address; else `PUBLIC_URL`; else the page's own origin.

## Code

- API `api/src/requests/invites.ts` (`/api/invites` for the owner, `/api/invite/:token` public; the random token is the only key), `RequestDto.inviteId` in `requests.service.ts` `create()`, migration `20261221100000_visitor_invites`.
- Web `web/app/i/[token]/page.tsx`, `web/app/(main)/invites/page.tsx`, `web/lib/invite.ts`, `invite` prop of `RequestForm`.
- `RequestForm` keeps the id of a request it already saved (`savedId`): sending again after a failed submit updates it, so no duplicate request.
