-- AlterTable
ALTER TABLE "gate_logs" ADD COLUMN     "exitChecked" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "gate_issues" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "visitorId" INTEGER NOT NULL,
    "gate" "GateKind" NOT NULL,
    "reason" TEXT NOT NULL,
    "note" TEXT,
    "photo" TEXT,
    "guardId" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "releasedAt" TIMESTAMP(3),
    "releasedById" INTEGER,

    CONSTRAINT "gate_issues_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gate_issues_visitorId_idx" ON "gate_issues"("visitorId");

-- AddForeignKey
ALTER TABLE "gate_issues" ADD CONSTRAINT "gate_issues_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gate_issues" ADD CONSTRAINT "gate_issues_visitorId_fkey" FOREIGN KEY ("visitorId") REFERENCES "request_visitors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gate_issues" ADD CONSTRAINT "gate_issues_guardId_fkey" FOREIGN KEY ("guardId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
