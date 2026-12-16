CREATE TABLE "StockValuation" (
  "propertyId" TEXT NOT NULL REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "outlet" TEXT NOT NULL,
  "day" TEXT NOT NULL,
  "valueMinor" BIGINT NOT NULL CHECK ("valueMinor" >= 0),
  "recordedAt" TIMESTAMP(3) NOT NULL,
  PRIMARY KEY ("propertyId", "outlet", "day")
);
