-- AlterTable
ALTER TABLE "gate_logs" ADD COLUMN     "geoChecked" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "geoLat" DOUBLE PRECISION,
ADD COLUMN     "geoLng" DOUBLE PRECISION,
ADD COLUMN     "geoAccuracyM" INTEGER,
ADD COLUMN     "geoDistanceM" INTEGER;
