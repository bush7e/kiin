-- รับคู่มือความปลอดภัยที่ป้อม 2 (โซนโรงงาน)
ALTER TABLE "request_visitors" ADD COLUMN "handbookAt" TIMESTAMP(3);
ALTER TABLE "request_visitors" ADD COLUMN "handbookById" INTEGER;
ALTER TABLE "gate_logs" ADD COLUMN "handbookGiven" BOOLEAN NOT NULL DEFAULT false;
