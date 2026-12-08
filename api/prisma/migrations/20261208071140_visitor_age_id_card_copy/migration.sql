-- AlterTable
ALTER TABLE "request_visitors" ADD COLUMN     "age" INTEGER,
ADD COLUMN     "idCardCopyId" INTEGER;

-- CreateTable
CREATE TABLE "id_card_copies" (
    "id" SERIAL NOT NULL,
    "filePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "fileSize" INTEGER NOT NULL,
    "uploadedBy" INTEGER NOT NULL,
    "uploadedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "id_card_copies_pkey" PRIMARY KEY ("id")
);

-- AddForeignKey
ALTER TABLE "request_visitors" ADD CONSTRAINT "request_visitors_idCardCopyId_fkey" FOREIGN KEY ("idCardCopyId") REFERENCES "id_card_copies"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "id_card_copies" ADD CONSTRAINT "id_card_copies_uploadedBy_fkey" FOREIGN KEY ("uploadedBy") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
