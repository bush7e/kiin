-- CreateEnum
CREATE TYPE "PersonRecordKind" AS ENUM ('TRAINING', 'CERTIFICATE');

-- CreateTable
CREATE TABLE "person_records" (
    "id" SERIAL NOT NULL,
    "idCardNo" TEXT NOT NULL,
    "kind" "PersonRecordKind" NOT NULL,
    "title" TEXT NOT NULL,
    "issuedAt" DATE,
    "expiresAt" DATE,
    "note" TEXT,
    "fileName" TEXT,
    "filePath" TEXT,
    "mimeType" TEXT,
    "createdBy" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "person_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "person_records_idCardNo_idx" ON "person_records"("idCardNo");

-- AddForeignKey
ALTER TABLE "person_records" ADD CONSTRAINT "person_records_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
