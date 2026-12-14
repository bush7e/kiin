-- The host adds a person who turned up at the site after approval (user, 14 ธ.ค. 2569); they must pass the quiz before ป้อม 1.
ALTER TABLE "request_visitors" ADD COLUMN "addedLateAt" TIMESTAMP(3);
ALTER TABLE "request_visitors" ADD COLUMN "addedLateById" INTEGER;
