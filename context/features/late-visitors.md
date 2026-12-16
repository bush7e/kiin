# Visitors added at the site (มาเพิ่มหน้างาน, user 14 ธ.ค. 2569)

[← index](../index.md)

**16 ธ.ค. 2569 (user: "ป้อม 1 ไม่ต้องอบรม"):** ป้อม 1 no longer asks these people for training; ป้อม 2 does, like for everyone (`assertLateTrained` removed).
The first factory-zone person added to an office-only request sends it to จป. (`safetyState` WAIT). The ป้อม 1 notes below are history.

When more people turn up than were approved, the host, **HR** (user, 15 ธ.ค. 2569 — e.g. the host is away; HR then also sees the training codes and gets "ส่งลิงก์อบรม", and the host is notified "<HR name> เพิ่มผู้เข้าพื้นที่…") or ADMIN presses "เพิ่มผู้เข้าพื้นที่ (มาเพิ่มหน้างาน)" in the visitor list on the request page
(`components/add-visitor.tsx`; `POST /requests/:id/visitors` → `RequestsService.addVisitor`): title + name, visitor type (starts as the head's; 16 ธ.ค. 2569), birth date (only if that type needs it), position, car.
Only APPROVED / IN_PROGRESS requests up to `visitDateTo`, and **only when the person's type has a training set that is on** (user: else "เพิ่มไม่ได้" — file a new request).
No new approval: the row gets the next seq, a training code, its own QR token and `RequestVisitor.addedLateAt/addedLateById` (migration `20261214120000_visitor_added_late`);
`visitorCount` +1; every HR user gets a notification (type `VISITOR_ADDED`: name, age, position, car — no ID number); audited (entity `request`, action `ADD_VISITOR`).
**ป้อม 1 refuses the person until they hold a valid pass for their own type's set** (`GateService.assertLateTrained`, single + group entry; an earlier unexpired pass
matched by name + birth date or ID counts; a set switched off = no check). They train through the request's existing link with their own code.
A red "NEW · เพิ่มหน้างาน" tag (`components/new-tag.tsx`) shows on the request page, the gate dialog (+ "ต้องผ่านแบบทดสอบก่อนบันทึกเข้าป้อม 1") and the guard/general gate lists.
Tested 19/19 by API + in the browser.
