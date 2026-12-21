# Request form layout (user, 14 ธ.ค. 2569: "เป็นสัดส่วน ดูง่าย ชัดเจน")

[← index](../index.md)

`RequestForm.tsx` is split into numbered parts, each a `Section` with an id, a "ครบแล้ว / ยังไม่ครบ / ไม่บังคับ" pill and a green tick when done:
1 วัน-เวลา และผู้ขออนุญาต (two `Group` boxes) · 2 รถที่นำเข้ามา / โซน · 3 รายชื่อผู้เข้าพื้นที่ (one card per person with a header bar) · 4 วัตถุประสงค์และพื้นที่ ·
5 เอกสารประกอบ (optional) · 6 อบรมความปลอดภัย (only when somebody has a set that is on). A sticky `StepBar` under the app header shows
"กรอกแล้ว N/M ส่วน" + one chip per part (click = scroll). The completion rules (`state` in the component) mirror the submit checks — keep them in step.
Error messages and hints refer to these part numbers ("ส่วนที่ 5" etc.). Older notes below that say "section 1/2/3/4" of the form mean the earlier layout
(old 1 = now 1–3 + 5, old 2 = 4, old 3 = the type on each person's card in 3, old 4 = 6). The printed FM-51110-60 PDF keeps its own numbering.

## Visitor type + training set per person (user, 16 ธ.ค. 2569)

The old part 5 (one type for the whole request) is gone: every person card in part 3 has a "ประเภทบุคคลภายนอก" select
(`web/components/visitor-type.tsx`: types, the 3 named jobs under อื่นๆ, "อื่นๆ (ระบุเอง)" + text). The training set follows the type and is shown under it;
the host picks a set by hand only for the free text or a type without a set. A new person starts with the previous person's type.
- **Birth date only where `VisitorType.requiresBirthDate`** (admin → ประเภทบุคคลภายนอก → "ต้องกรอกวันเดือนปีเกิด"): off for รัฐ / สื่อ / เยี่ยมชม / ผู้ตรวจประเมิน,
  on for ผู้รับเหมา and everything under "อื่นๆ" (the user named the 3 delivery jobs; free text was not mentioned, kept required). Switching to a no-birth type clears the date.
- Columns `RequestVisitor.visitorTypeId / visitorTypeOther / trainingSetId` (migration `20261216090000_visitor_type_per_person`, backfilled from the request).
  `api/src/common/visitor-type.ts` resolves them on save (same rule as `typeInfo` in the web file — keep in step).
- **The FM-51110-60 PDF stays as it was (user):** `Request.visitorTypeId/visitorTypeOther/trainingSetId` = person 1's (หัวหน้าคณะ) and that is the one tick printed.
  The by-type report also still counts requests by the head's type; the Excel export, detail, gate and vehicle pages list every type in the party.

## Cars on the request form

The visitor section of `RequestForm.tsx` has a "รถที่นำเข้ามา" panel: type each plate once, then every visitor picks which car they ride in
("นั่งรถคัน") or "ไม่ได้นำรถเข้ามา". This is only the entry UI — the database, API, the printed FM-51110-60 PDF, QR passes and the gate still use
one `vehiclePlate` per visitor (the form copies the car's plate to each rider on save; opening a draft regroups people with the same plate,
ignoring spacing/case). The PDF layout was deliberately left unchanged (customer). The people search (`/people`) and profile show the cars a
person has come with (`vehicles` in `api/src/people/people.ts`: distinct plates, newest first; the profile also has a plate column in the visit history).

**ชื่อ / นามสกุล in two boxes** (user, 19 ธ.ค. 2569): `NameInputs` (`web/components/name-input.tsx`), used by the request form and the add-visitor dialog. The API still gets one `fullName` (title + first + one space + surname; returning visitors are matched on it), no migration; saved names are split at the first space. A full name typed in the first box moves the surname over on blur. Submitting with นาย/นาง/นางสาว needs a surname (`missingSurname`); other titles may have a single name. `/self` uses `TitledNameInputs` (same file): title picker + both boxes for the driver and each companion, all required the same way; a title typed inside the name box ("นายสมชาย") is moved to the picker on blur. `TITLES` / `composeName` live there too, so `/self` does not load the request form.
