-- Self-service training link (door 2)
ALTER TABLE "requests" ADD COLUMN "trainingLinkToken" TEXT;
ALTER TABLE "requests" ADD COLUMN "trainingLinkAt" TIMESTAMP(3);
CREATE UNIQUE INDEX "requests_trainingLinkToken_key" ON "requests"("trainingLinkToken");
ALTER TABLE "training_views" ADD COLUMN "viaLink" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "training_attempts" ADD COLUMN "viaLink" BOOLEAN NOT NULL DEFAULT false;
