-- AlterTable
ALTER TABLE "requests" ALTER COLUMN "factoryAccess" DROP NOT NULL,
ALTER COLUMN "factoryAccess" DROP DEFAULT;
