-- CreateTable
CREATE TABLE "risk_criteria" (
    "id" SERIAL NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "risk_criteria_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "risk_criteria_code_key" ON "risk_criteria"("code");

-- Default criteria (codes match items already stored in risk_assessments)
INSERT INTO "risk_criteria" ("code", "name", "sortOrder") VALUES
  ('work', 'ลักษณะงาน (เช่น งานไฟฟ้า งานเชื่อม งานสูง)', 1),
  ('area', 'พื้นที่ปฏิบัติงาน (พื้นที่ควบคุม พื้นที่อับอากาศ ฯลฯ)', 2),
  ('tools', 'เครื่องมือ/อุปกรณ์', 3),
  ('chemicals', 'สารเคมี/วัตถุอันตราย', 4),
  ('environment', 'สภาพแวดล้อม (ความร้อน เสียง ฝุ่น ฯลฯ)', 5),
  ('experience', 'ประสบการณ์และความชำนาญของผู้ปฏิบัติงาน', 6);
