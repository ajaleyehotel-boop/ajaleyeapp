CREATE TABLE "DailyExpense" (
    "id" TEXT NOT NULL PRIMARY KEY,
    "propertyId" TEXT NOT NULL REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    "outlet" TEXT,
    "amountMinor" BIGINT NOT NULL CHECK ("amountMinor" > 0),
    "description" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "recordedBy" TEXT NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "DailyExpense_propertyId_recordedAt_idx" ON "DailyExpense"("propertyId", "recordedAt");
