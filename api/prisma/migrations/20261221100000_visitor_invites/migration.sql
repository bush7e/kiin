-- ลิงก์ให้บุคคลภายนอกกรอกข้อมูลเอง (user, 21 ธ.ค. 2569)
CREATE TYPE "InviteStatus" AS ENUM ('OPEN', 'SUBMITTED', 'RETURNED', 'USED', 'DECLINED', 'CANCELLED');

CREATE TABLE "visitor_invites" (
    "id" SERIAL NOT NULL,
    "token" TEXT NOT NULL,
    "hostId" INTEGER NOT NULL,
    "label" TEXT NOT NULL,
    "visitorTypeId" INTEGER NOT NULL,
    "visitorTypeOther" TEXT,
    "trainingSetId" INTEGER,
    "status" "InviteStatus" NOT NULL DEFAULT 'OPEN',
    "expiresOn" DATE NOT NULL,
    "data" JSONB,
    "message" TEXT,
    "submittedAt" TIMESTAMP(3),
    "requestId" INTEGER,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "visitor_invites_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "visitor_invites_token_key" ON "visitor_invites"("token");
CREATE INDEX "visitor_invites_hostId_status_idx" ON "visitor_invites"("hostId", "status");
ALTER TABLE "visitor_invites" ADD CONSTRAINT "visitor_invites_hostId_fkey" FOREIGN KEY ("hostId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "visitor_invites" ADD CONSTRAINT "visitor_invites_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE SET NULL ON UPDATE CASCADE;
