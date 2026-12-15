# ประวัติพฤติกรรม (HR behaviour notes, user 14 ธ.ค. 2569)

[← index](../index.md)

HR writes what a person did ("ขโมยของ", "ทะเลาะวิวาท", … or own text; date, request no., detail) on the person's profile in ค้นหาบุคคล — card
"บันทึกประวัติพฤติกรรม", one row = one incident (table `person_behaviors`, migration `20261214180000_person_behaviors`; key = ID number or
`P:name|birth` like person_records). API in people.ts: `POST /people/:ref/behaviors`, `PUT|DELETE /people/behaviors/:id` (**HR only**, ADMIN passes; จป. reads), audited
(entity `person`, ADD/UPDATE/DELETE_BEHAVIOR). Lookup helper `behaviorFor()` in `api/src/people/behavior.ts` (follows earlier rows that tie ID ↔ name + birth date).
**It never blocks** (user chose: only warn). Warnings: people list chip "มีประวัติพฤติกรรม N ครั้ง"; on submit every HR user gets `PERSON_HISTORY`
(name + kinds); request page red box for HR/จป./ผู้จัดการฝ่าย/รปภ. (`behavior` in the detail API; not for the host); จป.'s history panel; gate dialog
red line per person (`behavior` on gate visitors); the host's form shows "มีประวัติ … N ครั้ง" per person with **count only** (`POST /requests/history-check`).
Tested 14/14 by API + profile, dialog, request page and form in the browser. Exit-check problems (`gate_issues`) are separate and still warn at the gate by ID number.
