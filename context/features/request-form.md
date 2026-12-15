# Request form layout (user, 14 ธ.ค. 2569: "เป็นสัดส่วน ดูง่าย ชัดเจน")

[← index](../index.md)

`RequestForm.tsx` is split into numbered parts, each a `Section` with an id, a "ครบแล้ว / ยังไม่ครบ / ไม่บังคับ" pill and a green tick when done:
1 วัน-เวลา และผู้ขออนุญาต (two `Group` boxes) · 2 รถที่นำเข้ามา / โซน · 3 รายชื่อผู้เข้าพื้นที่ (one card per person with a header bar) · 4 วัตถุประสงค์และพื้นที่ ·
5 ประเภทบุคคลภายนอก และชุดอบรม · 6 เอกสารประกอบ (optional) · 7 อบรมความปลอดภัย (only when a set is chosen). A sticky `StepBar` under the app header shows
"กรอกแล้ว N/M ส่วน" + one chip per part (click = scroll). The completion rules (`state` in the component) mirror the submit checks — keep them in step.
Error messages and hints refer to these part numbers ("ส่วนที่ 5" etc.). Older notes below that say "section 1/2/3/4" of the form mean the earlier layout
(old 1 = now 1–3 + 6, old 2 = 4, old 3 = 5, old 4 = 7). The printed FM-51110-60 PDF keeps its own numbering.

## Cars on the request form

The visitor section of `RequestForm.tsx` has a "รถที่นำเข้ามา" panel: type each plate once, then every visitor picks which car they ride in
("นั่งรถคัน") or "ไม่ได้นำรถเข้ามา". This is only the entry UI — the database, API, the printed FM-51110-60 PDF, QR passes and the gate still use
one `vehiclePlate` per visitor (the form copies the car's plate to each rider on save; opening a draft regroups people with the same plate,
ignoring spacing/case). The PDF layout was deliberately left unchanged (customer). The people search (`/people`) and profile show the cars a
person has come with (`vehicles` in `api/src/people/people.ts`: distinct plates, newest first; the profile also has a plate column in the visit history).
