# Request list: month filter + admin delete (11 ธ.ค. 2569, user request)

[← index](../index.md)

`/requests` has a month picker ("ทุกเดือน", then this month → December of next year, Thai BE names; `GET /requests?month=YYYY-MM` filters on `visitDateFrom`) and chips showing
the number of requests and people (`visitors` in the list response = visitor rows of the matching requests).
ADMIN sees a red trash button per row (desktop + phone) → confirm dialog → `DELETE /requests/:id` (`@Roles('ADMIN')` + check in
`RequestsService.remove`): hard delete, cascades to visitors/gate logs/issues/notifications, removes attachment/gate-photo files and
ID card copies no other request uses; the request number is not reused; audited (entity `request`, action `DELETE`, `oldData`).
