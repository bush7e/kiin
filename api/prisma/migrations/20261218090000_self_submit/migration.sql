-- บุคคลภายนอกยื่นเข้าเองที่ป้อม (user, 18 ธ.ค. 2569)
ALTER TABLE "requests" ADD COLUMN "selfSubmitted" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "requests" ADD COLUMN "selfToken" TEXT;
CREATE UNIQUE INDEX "requests_selfToken_key" ON "requests"("selfToken");

ALTER TABLE "training_sets" ADD COLUMN "selfService" BOOLEAN NOT NULL DEFAULT false;
-- the three groups the customer named: ส่งของ / พัสดุ, รับ-ส่งน้ำตาล / โมลาส / ไม้สับ, ส่งน้ำมันและสารเคมี
UPDATE "training_sets" SET "selfService" = true
WHERE "name" LIKE '%พัสดุ%' OR "name" LIKE '%โมลาส%' OR "name" LIKE '%ไม้สับ%' OR "name" LIKE '%น้ำมัน%';
