-- AlterTable
ALTER TABLE "requests" ADD COLUMN     "approverIds" INTEGER[] DEFAULT ARRAY[]::INTEGER[];

-- Requests already waiting for a department head keep the person they were assigned to.
UPDATE "requests" SET "approverIds" = ARRAY["approverId"] WHERE "status" = 'PENDING_APPROVAL' AND "approverId" IS NOT NULL;
