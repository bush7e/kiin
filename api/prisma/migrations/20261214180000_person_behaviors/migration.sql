-- ประวัติพฤติกรรมที่ HR บันทึก (user, 14 ธ.ค. 2569)
CREATE TABLE "person_behaviors" (
    "id" SERIAL NOT NULL,
    "personKey" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "incidentAt" DATE,
    "detail" TEXT,
    "requestNo" TEXT,
    "createdBy" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "person_behaviors_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "person_behaviors_personKey_idx" ON "person_behaviors"("personKey");
ALTER TABLE "person_behaviors" ADD CONSTRAINT "person_behaviors_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
