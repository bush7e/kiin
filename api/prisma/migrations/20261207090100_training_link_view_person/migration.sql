-- A self-service sitting belongs to one person (the clip must be watched by each visitor)
ALTER TABLE "training_views" ADD COLUMN "idCardNo" TEXT;
