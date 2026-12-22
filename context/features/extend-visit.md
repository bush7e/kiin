# ขยายวัน/เวลาเข้าพื้นที่ (user, 22 ธ.ค. 2569)

[← index](../index.md)

User: งานวันเดียวทำไม่ทัน อยากให้ผู้พาเข้าขยายวันและเวลาเองได้ — **ไม่ต้องอนุมัติ, ไม่จำกัดจำนวนวัน, ปุ่มอยู่ที่หัวการ์ด "ส่วนที่ 1: ข้อมูลทั่วไป"**.

- Button "ขยายวัน/เวลา" (`web/components/extend-visit.tsx`) on the request page — host or HR (ADMIN passes), not self-submitted requests,
  status APPROVED / IN_PROGRESS / COMPLETED / EXPIRED. Dialog: new last day (≥ old last day and ≥ today), daily start/end time (end > start), reason (optional).
- `POST /requests/:id/extend` → `RequestsService.extend`: updates `visitDateTo`, `timeFrom`, `timeTo` only (`visitDateFrom` unchanged).
  A closed request opens again: COMPLETED → IN_PROGRESS if anyone ever came through a gate, else APPROVED; EXPIRED → APPROVED. Same QR / passes / training codes.
- History row `ActionType.EXTEND` (migration `20261222100000_extend_visit`), comment "ขยายถึง … (เดิม …) · เหตุผล"; audit `EXTEND` with old/new values.
- Notifications type `EXTENDED`: every HR user, the approving manager (`approverId`) and the host when HR did it; ผู้ติดตามคำขอ via `track`.
- Everything that reads the visit window (gate deny/time warning, overstay deadline, passes, training link, hourly close job) simply uses the new values.
- Tested 22 ธ.ค. 2569 on demo 2569/0084: 403 for another requester, 400 for past date / end ≤ start / self-submit / no change, EXPIRED → APPROVED, browser dialog on mobile width.

**ผลอบรมขยายตาม (user, 22 ธ.ค. 2569):** ชุดอบรมที่ใช้ได้ "ถึงวันสุดท้ายที่ขอเข้า" (`validUntilVisitEnd`, ผู้มาเยือน 4 กลุ่ม) — `extend()` เลื่อน `trainingAttempt.expiresAt` ของผลผ่านที่ผูกกับคำขอนี้ไปเป็นวันสุดท้ายใหม่ (เลื่อนออกเท่านั้น) ไม่งั้นป้อม 2 จะขึ้น "ยังไม่อบรม" ในวันที่ขยาย. ผู้รับเหมา (365 วัน) / ชุด 30 วัน ไม่เกี่ยว. ทดสอบ: ผลอบรมทดสอบบน 2569/0084 เลื่อน 24→26 ธ.ค. แล้วลบทิ้ง (คำขอเดโมนี้ตอนนี้ถึง 26 ธ.ค.).
