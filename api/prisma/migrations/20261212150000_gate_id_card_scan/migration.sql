ALTER TABLE "request_visitors" ADD COLUMN "idCardName" TEXT;
ALTER TABLE "request_visitors" ADD COLUMN "idCardExpiry" DATE;
ALTER TABLE "request_visitors" ADD COLUMN "idCardCheckedAt" TIMESTAMP(3);
ALTER TABLE "request_visitors" ADD COLUMN "idCardCheckedById" INTEGER;
