# Gates (ป้อม รปภ.)

[← index](../index.md)

Two gates: `GateKind.ENTRANCE` = ป้อม 1 (โซนออฟฟิศ, everyone must pass first) and `FACTORY` = ป้อม 2 (โซนโรงงาน).
Admin may give a guard a home gate (`User.gate`, optional, shown in the user edit dialog when SECURITY is ticked); a guard without one picks it on the gate page.
It only matters while the geofence is OFF — once ON the gate comes from the phone's position, so no per-guard gate is needed (user, 14 ธ.ค. 2569;
the "ต้องตั้งค่าเพิ่ม" filter no longer flags guards without a gate).
ป้อม 2 also needs จป.'s approval and the person's training (user, 16 ธ.ค. 2569 — see [workflow.md](../workflow.md)).
Rules (`GateService.checkIn/checkOut`): ป้อม 2 entry needs the visitor already INSIDE via ป้อม 1 (`RequestVisitor.inFactory` marks "in the factory zone");
ป้อม 2 exit only clears `inFactory`; the final exit is at ป้อม 1 (allowed even if the ป้อม 2 exit was forgotten, noted in the log).

**ตรวจก่อนออก (exit check, user's request 7 ธ.ค. 2569 — anti-theft; built simple because guards are not tech-savvy):** **checked once, at ป้อม 1 only**
(user's decision 7 ธ.ค. 2569: ป้อม 2 exit just marks "left the factory zone", one tap, no dialog, no `exitCheck` needed, holds are not released there).
Every ป้อม 1 "บันทึกออก" (single, group, guard console + general view) opens `ExitCheckDialog` (`web/components/gate-shared.tsx`): name + car plate in big text, two huge
buttons **"ปกติ — ให้ออก"** / **"พบปัญหา"**. The API refuses an exit without `exitCheck: 'PASS'` (`GateActionDto`/`GroupActionDto`); the log gets
`GateLog.exitChecked`. "พบปัญหา" → tap a reason (พบของบริษัทในรถ / พบของในกระเป๋า-สัมภาระ / ไม่ยอมให้ตรวจ / อื่นๆ = note required), optional note
and phone-camera photo → `POST /gate/visitors/:id/issue` (multipart, SECURITY) creates a `GateIssue` (table `gate_issues`) and notifies the HR role
+ the host employee (type `GATE_ISSUE`). The person is **not** checked out: stays INSIDE, red "รอ HR ตรวจสอบ" tag in the lists (`hold`), button turns
red "รอ HR · ตรวจอีกครั้ง". A later PASS exits them and releases the issue (`releasedAt/releasedById`, log note "ปล่อยออกหลังแจ้งปัญหาขาออก").
HR has no separate "release" button — HR/the host go to the gate and the guard presses ปกติ.
**HR page "ปัญหาขาออก"** (`/gate-issues`, menu for HR with badge `tasks.gateIssues` = open count, red banner on the home page; API `GET /gate/issues?tab=open|all&q=&from=&to=`,
`@Roles('HR')`): tab รอตรวจสอบ (held now) / ประวัติทั้งหมด (search + date range), host employee + phone, photo, and **"บันทึกผลการตรวจสอบ"**
(`PUT /gate/issues/:id/hr`: `hrResult` NO_PROBLEM / RECOVERED / POLICE / OTHER — note required except NO_PROBLEM; `hrNote/hrAt/hrById`; audit entity `gate_issue`).
Recording a result does NOT release the person. The request detail shows a red card of all issues (with HR's result);
the photo (`GET /gate/issues/:id/photo`) is for HR/SECURITY/ADMIN only. Gate detail warns "มาครั้งก่อนเคยตรวจขาออกไม่ผ่าน N ครั้ง" by ID number (`pastIssues`).
(The test issues on 2569/0041–0042 were removed with the demo-data wipe of 9 ธ.ค. 2569.)

**อยู่เกินเวลา (overstay, user's request 7 ธ.ค. 2569)** — logic in `api/src/gate/overtime.ts`. Deadline of a stay = `timeTo` on the day of the
last ป้อม 1 entry, capped at `visitDateTo` (multi-day visits have a daily window). Entering outside the time is still only a warning (not blocked).
`GET /gate/inside` returns `deadline` + `overdueMin`; guard console has an orange "อยู่เกินเวลา" KPI (click → inside tab), overdue people sorted first
with an orange `OverdueTag`. `GateService.notifyOverdue` runs every 5 min: ≥15 min → notify the host employee, ≥60 min → notify the HR role
(type `OVERDUE`, one notification per request, once per stay via `RequestVisitor.overdueNotifiedAt/overdueHrNotifiedAt`, cleared on each ป้อม 1 entry).
Exit is always allowed; a late exit at ป้อม 1 stores `GateLog.overtimeMin` and the note "ออกเกินเวลา …". Request detail returns `overtime`
(still inside + late exits) shown as an orange card. Thresholds are constants `OVERDUE_HOST_MIN` / `OVERDUE_HR_MIN`.

**พื้นที่ป้อม (geofence, user's request 9 ธ.ค. 2569)** — logic `api/src/gate/geofence.ts`, web `lib/geo.ts`, `components/gate-geo.tsx` (guard banner),
`components/geofence-admin.tsx` + `gate-map.tsx` (Leaflet + OpenStreetMap tiles; tab "ป้อม รปภ. (พื้นที่ป้อม)" in /admin, **ADMIN only**, `GET/PUT /admin/geofence`).
Each gate = centre + radius (20–2000 m), stored as JSON in `system_settings` key `gate.geofence` with an on/off switch (can't switch on until both gates are pinned; changes audited, entity `setting`).
Pins are set by "ใช้ตำแหน่งที่ฉันยืนอยู่ตอนนี้" (best of 10 s GPS), clicking/dragging on the map (edge handle = radius) or pasting Google Maps coordinates.
**While on:** any guard may work either gate (shift swaps) — the gate of every in/out/group/issue action is decided **on the server** from the phone's
lat/lng/accuracy sent with it (`GeoDto`), nearest circle containing it; no position / outside every circle / accuracy > 150 m → refused. **10 ธ.ค. 2569 (user): the same rule now also covers scanning a pass and typing a request number — `GET /gate/qr/:token` takes lat/lng/accuracy for guards (not ADMIN/HR), the guard UI disables scan, typed-number and plate boxes when outside (`locked` in GuardConsole); the desktop echo of a phone scan passes `echo=1` and is allowed only for a token scanned in the last minute. Lists (today/inside/logs) stay viewable.** `User.gate` and the
on-screen gate picker are ignored (used again when off). ADMIN is not checked. `GateLog.geoChecked/geoLat/geoLng/geoAccuracyM/geoDistanceM`; the request
detail now has a "บันทึกเข้า-ออกที่ป้อม" card (gate, guard, distance). GPS needs HTTPS and a phone; a desktop PC in a booth can't be located (not handled — user said phones).
GPS can be faked — deters use from elsewhere, not a determined cheat. Tested 9 ธ.ค. 2569 with simulated positions (API + UI); **ON with both gates pinned (radius 50 m) as of 12 ธ.ค. 2569** — so demo guard accounts on a PC are refused; use `ad` (not checked) or send the pin coordinates in API tests. End-to-end flow test 12 ธ.ค. 2569: 34/34 (form → หัวหน้าฝ่าย return/approve → HR → จป. → ป้อม 1 → ป้อม 2 handbook → exit check → COMPLETED).

Pass colour by zone (customer, 2 ธ.ค. 2569): โซนนอก (`factoryAccess = false`) = **บัตรเขียว**, โซนใน (`true`) = **บัตรเหลือง**. Colours, names and
wording live only in `web/components/zone-card.tsx` (`zoneCard`, `ZoneCardChip`, `ZoneCardInfo`, `ZoneCardBanner`), used by the QR pass
(header band + print colour), the gate dialog and waiting list, the request detail, the assess page and the form's zone choice.
Only the on-screen QR pass is coloured — the FM-51110-60 PDF is unchanged; no physical-card tracking.
