CREATE TYPE "LaundryService" AS ENUM ('WASHING', 'IRONING', 'WASH_AND_IRON', 'DRY_CLEAN');
CREATE TYPE "LaundryStatus" AS ENUM ('RECEIVED', 'WASHING', 'IRONING', 'READY', 'DELIVERED', 'CANCELLED');
CREATE TYPE "LaundryPaymentStatus" AS ENUM ('UNPAID', 'PAID', 'REFUNDED');

CREATE TABLE "LaundryOrder" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "guestName" TEXT NOT NULL,
  "roomNumber" TEXT,
  "itemSummary" TEXT NOT NULL,
  "service" "LaundryService" NOT NULL,
  "status" "LaundryStatus" NOT NULL DEFAULT 'RECEIVED',
  "paymentStatus" "LaundryPaymentStatus" NOT NULL DEFAULT 'UNPAID',
  "amountMinor" BIGINT NOT NULL,
  "dueAt" TIMESTAMP(3) NOT NULL,
  "paidAt" TIMESTAMP(3),
  "deliveredAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LaundryOrder_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LaundryOrder_reference_key" ON "LaundryOrder"("reference");
CREATE INDEX "LaundryOrder_propertyId_status_dueAt_idx" ON "LaundryOrder"("propertyId", "status", "dueAt");
CREATE INDEX "LaundryOrder_propertyId_createdAt_idx" ON "LaundryOrder"("propertyId", "createdAt");
ALTER TABLE "LaundryOrder" ADD CONSTRAINT "LaundryOrder_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
