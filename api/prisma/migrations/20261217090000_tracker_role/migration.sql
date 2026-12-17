-- ผู้ติดตามคำขอ (TRACKER): sees, read-only, the requests of the units chosen for them (user, 17 ธ.ค. 2569)
ALTER TYPE "RoleCode" ADD VALUE 'TRACKER';
ALTER TABLE "users" ADD COLUMN "trackedUnitIds" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[];
