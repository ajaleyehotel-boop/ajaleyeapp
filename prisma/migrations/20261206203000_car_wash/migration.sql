CREATE TYPE "CarWashStage" AS ENUM ('QUEUED', 'WASHING', 'READY', 'COLLECTED');
CREATE TYPE "CarWashResource" AS ENUM ('FUEL', 'LIQUID_WASH', 'ENGINE_OIL');
CREATE TYPE "CarWashStockAction" AS ENUM ('PURCHASE', 'COUNT', 'OIL_CHANGE');

CREATE TABLE "CarWashService" (
  "id" TEXT PRIMARY KEY,
  "propertyId" TEXT NOT NULL REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "priceMinor" BIGINT NOT NULL CHECK ("priceMinor" > 0),
  "active" BOOLEAN NOT NULL DEFAULT true
);
CREATE UNIQUE INDEX "CarWashService_propertyId_name_key" ON "CarWashService"("propertyId", "name");

CREATE TABLE "CarWashJob" (
  "orderId" TEXT PRIMARY KEY REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "vehicleType" TEXT NOT NULL,
  "vehicleRef" TEXT NOT NULL,
  "serviceName" TEXT NOT NULL,
  "stage" "CarWashStage" NOT NULL DEFAULT 'QUEUED',
  "stageAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "CarWashJob_stage_idx" ON "CarWashJob"("stage");

CREATE TABLE "CarWashSupply" (
  "propertyId" TEXT NOT NULL REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "resource" "CarWashResource" NOT NULL,
  "litres" DECIMAL(12,3) NOT NULL DEFAULT 0 CHECK ("litres" >= 0),
  "alertLitres" DECIMAL(12,3) CHECK ("alertLitres" >= 0),
  PRIMARY KEY ("propertyId", "resource")
);

CREATE TABLE "CarWashStockEntry" (
  "id" TEXT PRIMARY KEY,
  "propertyId" TEXT NOT NULL,
  "resource" "CarWashResource" NOT NULL,
  "type" "CarWashStockAction" NOT NULL,
  "litres" DECIMAL(12,3) NOT NULL CHECK ("litres" >= 0),
  "balance" DECIMAL(12,3) NOT NULL CHECK ("balance" >= 0),
  "costMinor" BIGINT CHECK ("costMinor" >= 0),
  "note" TEXT,
  "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY ("propertyId", "resource") REFERENCES "CarWashSupply"("propertyId", "resource") ON DELETE CASCADE ON UPDATE CASCADE
);
CREATE INDEX "CarWashStockEntry_propertyId_recordedAt_idx" ON "CarWashStockEntry"("propertyId", "recordedAt");

INSERT INTO "CarWashService" ("id", "propertyId", "name", "priceMinor")
SELECT 'wash-rate-' || md5(p.id || ':' || rates.name), p.id, rates.name, rates.price_minor
FROM "Property" p
CROSS JOIN (VALUES ('Car', 200000), ('Bicycle', 100000), ('Tricycle', 100000), ('SUV', 250000), ('Bus', 300000)) AS rates(name, price_minor)
WHERE EXISTS (SELECT 1 FROM "Outlet" o WHERE o."propertyId" = p.id AND o.type = 'HOTEL')
ON CONFLICT ("propertyId", "name") DO NOTHING;
