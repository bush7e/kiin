# Cars: zone + pass per car, ป้อม 2 60-minute timer, role ธุรการ (user, 14 ธ.ค. 2569)

[← index](../index.md)

Decisions (AskUserQuestion, all the recommended options): **one pass per car**, people without a car pick their own zone (and keep a personal pass),
the 60-minute clock is **per car**, repeat offences are matched by **plate + company**.
- **Cars are rows now**: `RequestVehicle` (table `request_vehicles`: plate, `factoryAccess` true = บัตรเหลือง / false = บัตรเขียว / null = not chosen (draft),
  `passToken`, `addedLateAt`, `factoryInAt`, `factoryOverNotifiedAt`); `RequestVisitor.vehicleId` + `factoryAccess` (zone per person = the car's, or own when walking).
  Migration `20261214150000_vehicles_clerk` also backfilled older requests (one car per distinct plate, zone = the request's). `vehiclePlate` per visitor is kept.
  Form: each car in "รถที่นำเข้ามา" has a `ZonePicker` (zone-card.tsx); "ไม่ได้นำรถเข้ามา" shows one per person; section 2's zone radio became a note.
  The API (`RequestsService.saveCarsAndVisitors`) saves `dto.vehicles` then links visitors by plate; `Request.factoryAccess` = "someone goes into the factory" (null while any zone missing; submit asks for every zone).
- **Passes** (`/print/[id]/passes`): one card per car (plate in a dark box, colour by the car's zone, riders listed) + a personal card for each person without a car.
  `issuePasses` gives every car a `passToken`. Scanning a car's pass at the gate opens the party with that car's riders ticked (`vehicleId` in the `/gate/qr` reply).
  The group QR / typed request number still open the whole party.
- **Gate**: ป้อม 2 entry checks the **person's** zone. The dialog shows a cars box (zone, riders, clock, "เคยเกินเวลา N ครั้ง"); per-person zone chips; the guard console has a
  "รถในโซนโรงงาน (ป้อม 2)" panel (`components/factory-cars.tsx`, `GET /gate/factory-cars`, SECURITY + CLERK) with a countdown per car.
- **Timer** (`api/src/gate/factory-timer.ts`, `FACTORY_LIMIT_MIN = 60`): the first rider's ป้อม 2 entry sets `factoryInAt`; when no rider of that car is left in the zone
  (ป้อม 2 exit, or a ป้อม 1 exit with the ป้อม 2 exit forgotten) the stay ends. `GateService.notifyFactoryOver` runs every minute: past 60 min → notify the SECURITY + CLERK roles
  (type `FACTORY_OVERTIME`, once per stay) and create a `FactoryOverstay` row (table `factory_overstays`, copies of plate / company / request number, kept if the request is deleted);
  the exit fills `exitedAt` + final minutes. People without a car have no timer.
- **Live countdown (user, 15 ธ.ค. 2569):** `CarClock` (gate-shared.tsx) ticks every second as mm:ss from `factoryInAt`, orange for the last 10 min, then red counting up; `big` = the large digits in the "รถในโซนโรงงาน" cards. `web/lib/clock.ts` corrects a wrong device clock from the API replies' `Date` header.
- **Contact numbers (user, 15 ธ.ค. 2569):** `CarContacts` (gate-shared.tsx) shows call buttons for the visiting party (`applicantPhone`) and the host employee from the last 10 minutes on and while over, in the "รถในโซนโรงงาน" cards and the gate dialog; the FACTORY_OVERTIME alert has both numbers too. Demo user `r` got a made-up phone 0890000000.
- **Who sees the 60-minute clock (user, 15 ธ.ค. 2569): only a guard at ป้อม 2 and ธุรการ** (+ ADMIN, when ป้อม 2 is picked on /gate). ป้อม 1 gets no panel, no clock / numbers / "เคยเกินเวลา" in the gate dialog, and no FACTORY_OVERTIME alert. `GET /gate/factory-cars` checks the gate (position, or home / picked gate when the geofence is off) and returns `[]` otherwise; alerts go to `GateService.factoryGateGuards()` (latest gate record in 12 h, else home gate) + CLERK.
- **Repeat offences** (counting fixed 15 ธ.ค. 2569: "before" = overstays on *other* requests, filtered in JS because `NOT {requestId}` in SQL also dropped rows of deleted requests; lists use `past.plate()/past.org()` per request): `pastOverstays` (by `plateKeyOf` = plate without spaces/dashes, and `orgKeyOf` = company name without บริษัท/จำกัด/spaces). On submit a match → CLERK notified
  (type `FACTORY_REPEAT`); the request page (staff roles) shows an amber warning (`factoryRepeat` in the detail API); gate dialog + factory-cars list show counts.
- **Role ธุรการ = `CLERK`** (RoleCode, migration above). Menu "รถเข้าพื้นที่ (ธุรการ)" → `/vehicles` (API `api/src/vehicles/vehicles.ts`, `@Roles('CLERK')`):
  day view (date picker; KPIs: cars / green / yellow / over 60; filter chips; each car → company, request, type, purpose, areas, host, riders, ป้อม 1 / ป้อม 2 times, overstays)
  and tab "ประวัติเกิน 60 นาที" (search plate/company/request, date range, counts per plate and company). CLERK may read request details (`canViewAll`, ID numbers masked)
  but has **no approval step**. Demo account `c` (password 0000, added to the seed and the dev DB).
- Tested 27/27 by API (form → approval → car pass scan → ป้อม 2 deny/allow → clock moved back 61 min → alerts → exit → ธุรการ pages → repeat warning → late-added car)
  and in the browser (form pickers, 3 passes in the right colours, ธุรการ page, guard panel + gate dialog).
- 18 ธ.ค. 2569 (user): a person whose car at ป้อม 1 differs from the request is moved to the real car (new car row added on the request if needed), so the 60-minute clock, alerts and overstay history use the real plate — see [gates.md](gates.md) "รถที่มาจริง".

**ตารางบนคอม (user, 18 ธ.ค. 2569):** หน้ารถเข้าพื้นที่ (ธุรการ) บนจอ md+ เป็นตาราง 1 แถว/คัน (ทะเบียน+บัตร, บริษัท/คำขอ, คนในรถ, ป้อม 1 / ป้อม 2 เข้า–ออก, เวลาในโซนโรงงาน); กดแถวเปิดรายละเอียดใต้แถว (`CarDetails` ใช้ร่วมกับการ์ด). แถวที่เกินเวลาเป็นสีแดง, หัวตารางติดใต้แถบบน. มือถือยังเป็นการ์ด.

**ดาวน์โหลด Excel (user, 19 ธ.ค. 2569):** ปุ่มบนหัวหน้า `/vehicles` → เลือกช่วงวันที่ (ไม่เกิน 1 ปี) → `GET /vehicles/export?from=&to=` (CLERK + ADMIN, `api/src/vehicles/vehicles-export.ts`). 3 แผ่น: รถเข้าพื้นที่ (1 แถว/คัน/วัน), คนในรถ, เกิน 60 นาที. ไม่ขึ้นกับตัวกรองในหน้า, ไม่มีเลขบัตร, บันทึกใน audit_logs ทุกครั้ง. เวลาเข้า-ออกคิดแบบเดียวกับ `GET /vehicles/day` — แก้ที่หนึ่งต้องแก้อีกที่ด้วย.
