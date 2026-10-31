-- AlterTable
ALTER TABLE "requests" ADD COLUMN     "approvalDepartmentId" INTEGER;

-- AddForeignKey
ALTER TABLE "requests" ADD CONSTRAINT "requests_approvalDepartmentId_fkey" FOREIGN KEY ("approvalDepartmentId") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;
