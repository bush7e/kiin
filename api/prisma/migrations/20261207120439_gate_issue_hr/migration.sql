-- AlterTable
ALTER TABLE "gate_issues" ADD COLUMN     "hrAt" TIMESTAMP(3),
ADD COLUMN     "hrById" INTEGER,
ADD COLUMN     "hrNote" TEXT,
ADD COLUMN     "hrResult" TEXT;

-- AddForeignKey
ALTER TABLE "gate_issues" ADD CONSTRAINT "gate_issues_hrById_fkey" FOREIGN KEY ("hrById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
