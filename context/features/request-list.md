# Request list: month filter + admin delete (11 ธ.ค. 2569, user request)

[← index](../index.md)

`/requests` has a month picker ("ทุกเดือน", then this month → December of next year, Thai BE names; `GET /requests?month=YYYY-MM` filters on `visitDateFrom`) and chips showing
the number of requests and people (`visitors` in the list response = visitor rows of the matching requests).
**The person who made a request can delete it themselves (user, 16 ธ.ค. 2569)** from the list or the request page (`components/delete-request.tsx`, `canDeleteRequest`): only their own, in
DRAFT / RETURNED / PENDING_* / REJECTED / CANCELLED / EXPIRED. APPROVED → "ยกเลิกคำขอ" first, then delete; IN_PROGRESS / COMPLETED or any gate record → ADMIN only (our choice, keeps the gate history).
The service re-checks status and gate logs under a row lock. The status list exists twice (web + `requests.service.ts`) — change both.

ADMIN sees a red trash button per row (desktop + phone) → confirm dialog → `DELETE /requests/:id` (checked in
`RequestsService.remove`): hard delete, cascades to visitors/gate logs/issues/notifications, removes attachment/gate-photo files and
ID card copies no other request uses; the request number is not reused; audited (entity `request`, action `DELETE`, `oldData`).
