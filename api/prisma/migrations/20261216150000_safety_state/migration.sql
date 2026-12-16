-- HR approval issues the QR (ป้อม 1); จป. + training only guard ป้อม 2 (user, 16 ธ.ค. 2569)
CREATE TYPE "SafetyState" AS ENUM ('WAIT', 'PASS', 'REJECT');
ALTER TABLE "requests" ADD COLUMN "safetyState" "SafetyState";

-- Requests จป. already allowed under the old order stay allowed.
-- (Those still in PENDING_SAFETY are released by WorkflowService when the API starts: they get their QR and wait for จป. there.)
UPDATE "requests" r SET "safetyState" = 'PASS'
WHERE r."status" IN ('APPROVED', 'IN_PROGRESS', 'COMPLETED', 'EXPIRED')
  AND EXISTS (SELECT 1 FROM "risk_assessments" a WHERE a."requestId" = r."id" AND a."isCurrent" AND NOT a."isDraft" AND a."result" IN ('PASS', 'CONDITIONAL'));
