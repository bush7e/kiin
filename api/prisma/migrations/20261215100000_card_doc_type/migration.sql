-- Which document the guard read at ป้อม 1: thai_id | driving_licence | passport (null = typed by hand / before this change)
ALTER TABLE "request_visitors" ADD COLUMN "idCardDocType" TEXT;
