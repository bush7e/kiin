-- CreateEnum
CREATE TYPE "GateKind" AS ENUM ('ENTRANCE', 'FACTORY');

-- AlterTable
ALTER TABLE "gate_logs" ADD COLUMN     "gate" "GateKind";

-- AlterTable
ALTER TABLE "request_visitors" ADD COLUMN     "inFactory" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "gate" "GateKind";
