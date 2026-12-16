ALTER TABLE "CarWashStockEntry" ADD COLUMN "paidFromTill" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "CarWashHandover" (
  "propertyId" TEXT NOT NULL REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "day" TEXT NOT NULL,
  "cashMinor" BIGINT NOT NULL,
  "nonCashMinor" BIGINT NOT NULL,
  "tillCostsMinor" BIGINT NOT NULL,
  "countedMinor" BIGINT NOT NULL,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "receivedMinor" BIGINT,
  "confirmedAt" TIMESTAMP(3),
  PRIMARY KEY ("propertyId", "day")
);

ALTER TABLE "CarWashHandover" ENABLE ROW LEVEL SECURITY;

INSERT INTO "CarWashService" ("id", "propertyId", "name", "priceMinor")
SELECT 'wash-rate-' || md5(p.id || ':Truck'), p.id, 'Truck', 500000
FROM "Property" p
WHERE EXISTS (SELECT 1 FROM "Outlet" o WHERE o."propertyId" = p.id AND o.type = 'HOTEL')
  AND NOT EXISTS (
    SELECT 1 FROM "CarWashService" s WHERE s."propertyId" = p.id AND lower(s."name") = 'truck'
  )
ON CONFLICT ("propertyId", "name") DO NOTHING;
