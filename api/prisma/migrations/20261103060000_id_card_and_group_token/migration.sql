-- AlterTable
ALTER TABLE "request_visitors" ADD COLUMN "idCardNo" TEXT;

-- AlterTable
ALTER TABLE "requests" ADD COLUMN "groupToken" TEXT;

-- CreateIndex
CREATE UNIQUE INDEX "requests_groupToken_key" ON "requests"("groupToken");
