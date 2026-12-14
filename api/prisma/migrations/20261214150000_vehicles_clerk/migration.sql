-- Cars as their own rows (zone + pass per car), ป้อม 2 60-minute timer per car, overstay history, role ธุรการ (user, 14 ธ.ค. 2569).
ALTER TYPE "RoleCode" ADD VALUE 'CLERK';

CREATE TABLE "request_vehicles" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER NOT NULL,
    "seq" INTEGER NOT NULL,
    "plate" TEXT NOT NULL,
    "factoryAccess" BOOLEAN,
    "passToken" TEXT,
    "addedLateAt" TIMESTAMP(3),
    "factoryInAt" TIMESTAMP(3),
    "factoryOverNotifiedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "request_vehicles_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "request_vehicles_passToken_key" ON "request_vehicles"("passToken");
CREATE INDEX "request_vehicles_requestId_idx" ON "request_vehicles"("requestId");
ALTER TABLE "request_vehicles" ADD CONSTRAINT "request_vehicles_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "request_visitors" ADD COLUMN "vehicleId" INTEGER;
ALTER TABLE "request_visitors" ADD COLUMN "factoryAccess" BOOLEAN;
ALTER TABLE "request_visitors" ADD CONSTRAINT "request_visitors_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "request_vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE "factory_overstays" (
    "id" SERIAL NOT NULL,
    "requestId" INTEGER,
    "vehicleId" INTEGER,
    "requestNo" TEXT NOT NULL,
    "plate" TEXT NOT NULL,
    "plateKey" TEXT NOT NULL,
    "applicantOrg" TEXT NOT NULL,
    "orgKey" TEXT NOT NULL,
    "enteredAt" TIMESTAMP(3) NOT NULL,
    "exitedAt" TIMESTAMP(3),
    "minutes" INTEGER NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "factory_overstays_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "factory_overstays_plateKey_idx" ON "factory_overstays"("plateKey");
CREATE INDEX "factory_overstays_orgKey_idx" ON "factory_overstays"("orgKey");
CREATE INDEX "factory_overstays_enteredAt_idx" ON "factory_overstays"("enteredAt");
ALTER TABLE "factory_overstays" ADD CONSTRAINT "factory_overstays_vehicleId_fkey" FOREIGN KEY ("vehicleId") REFERENCES "request_vehicles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Existing requests: one car row per distinct plate, zone = the request's zone; visitors keep the request's zone.
INSERT INTO "request_vehicles" ("requestId", "seq", "plate", "factoryAccess", "passToken")
SELECT d."requestId", ROW_NUMBER() OVER (PARTITION BY d."requestId" ORDER BY d.first_seq), d.plate, COALESCE(r."factoryAccess", false),
       CASE WHEN r."status" IN ('APPROVED','IN_PROGRESS','COMPLETED') THEN md5(random()::text || d."requestId" || d.plate) ELSE NULL END
FROM (
  SELECT "requestId", MIN(TRIM("vehiclePlate")) AS plate, MIN("seq") AS first_seq
  FROM "request_visitors" WHERE "vehiclePlate" IS NOT NULL AND TRIM("vehiclePlate") <> ''
  GROUP BY "requestId", UPPER(REGEXP_REPLACE("vehiclePlate", '\s+', '', 'g'))
) d JOIN "requests" r ON r."id" = d."requestId";

UPDATE "request_visitors" v SET "vehicleId" = c."id"
FROM "request_vehicles" c
WHERE c."requestId" = v."requestId" AND v."vehiclePlate" IS NOT NULL
  AND UPPER(REGEXP_REPLACE(c."plate", '\s+', '', 'g')) = UPPER(REGEXP_REPLACE(v."vehiclePlate", '\s+', '', 'g'));

UPDATE "request_visitors" v SET "factoryAccess" = r."factoryAccess" FROM "requests" r WHERE r."id" = v."requestId";
