-- AlterTable
ALTER TABLE "gate_logs" ADD COLUMN     "overtimeMin" INTEGER;

-- AlterTable
ALTER TABLE "request_visitors" ADD COLUMN     "overdueHrNotifiedAt" TIMESTAMP(3),
ADD COLUMN     "overdueNotifiedAt" TIMESTAMP(3);
