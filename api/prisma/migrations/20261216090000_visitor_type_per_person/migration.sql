-- Visitor type + training set per person, and types whose birth date is not asked (user, 16 ธ.ค. 2569).
ALTER TABLE "visitor_types" ADD COLUMN "requiresBirthDate" BOOLEAN NOT NULL DEFAULT true;

UPDATE "visitor_types" SET "requiresBirthDate" = false WHERE "name" IN (
  'กลุ่มหน่วยงานภาครัฐและองค์กรอิสระ',
  'กลุ่มสื่อมวลชนและผู้ผลิตสื่อประชาสัมพันธ์',
  'กลุ่มคณะผู้เยี่ยมชมและศึกษาดูงาน',
  'กลุ่มคณะผู้ตรวจประเมินภายนอก'
);

ALTER TABLE "request_visitors" ADD COLUMN "visitorTypeId" INTEGER;
ALTER TABLE "request_visitors" ADD COLUMN "visitorTypeOther" TEXT;
ALTER TABLE "request_visitors" ADD COLUMN "trainingSetId" INTEGER;

-- Everyone on an earlier request had the request's type and set.
UPDATE "request_visitors" v
SET "visitorTypeId" = r."visitorTypeId", "visitorTypeOther" = r."visitorTypeOther", "trainingSetId" = r."trainingSetId"
FROM "requests" r WHERE r."id" = v."requestId";

ALTER TABLE "request_visitors" ADD CONSTRAINT "request_visitors_visitorTypeId_fkey" FOREIGN KEY ("visitorTypeId") REFERENCES "visitor_types"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "request_visitors" ADD CONSTRAINT "request_visitors_trainingSetId_fkey" FOREIGN KEY ("trainingSetId") REFERENCES "training_sets"("id") ON DELETE SET NULL ON UPDATE CASCADE;
