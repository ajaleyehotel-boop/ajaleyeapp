CREATE TYPE "ProductProductionClass" AS ENUM ('FOOD', 'DRINK');
CREATE TYPE "ProductionDepartment" AS ENUM ('KITCHEN', 'INDOOR_BAR', 'LOUNGE');
CREATE TYPE "ProductionTicketStatus" AS ENUM ('NEW', 'ACCEPTED', 'PREPARING', 'READY', 'COLLECTED');
CREATE TYPE "ProductionEventType" AS ENUM ('RECEIVED', 'ACCEPTED', 'PREPARING', 'PREPARED', 'REJECTED', 'EXTRA', 'REMAKE', 'WASTE', 'READY', 'COLLECTED', 'KITCHEN_ONLY', 'CORRECTION');

ALTER TABLE "Product" ADD COLUMN "productionClass" "ProductProductionClass";

CREATE TABLE "ProductionTicket" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "orderId" TEXT,
  "department" "ProductionDepartment" NOT NULL,
  "status" "ProductionTicketStatus" NOT NULL DEFAULT 'NEW',
  "version" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ProductionTicket_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductionEvent" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "ticketId" TEXT NOT NULL,
  "orderId" TEXT,
  "orderItemId" TEXT,
  "productId" TEXT,
  "department" "ProductionDepartment" NOT NULL,
  "type" "ProductionEventType" NOT NULL,
  "quantity" DECIMAL(14,3),
  "employeeId" TEXT NOT NULL,
  "shiftId" TEXT NOT NULL,
  "reason" TEXT,
  "correctionOfId" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "reviewStatus" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
  "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "version" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "ProductionEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ProductionTicket_reference_key" ON "ProductionTicket"("reference");
CREATE UNIQUE INDEX "ProductionTicket_orderId_department_key" ON "ProductionTicket"("orderId", "department");
CREATE INDEX "ProductionTicket_propertyId_department_status_createdAt_idx" ON "ProductionTicket"("propertyId", "department", "status", "createdAt");
CREATE UNIQUE INDEX "ProductionEvent_employeeId_idempotencyKey_key" ON "ProductionEvent"("employeeId", "idempotencyKey");
CREATE INDEX "ProductionEvent_ticketId_occurredAt_idx" ON "ProductionEvent"("ticketId", "occurredAt");
CREATE INDEX "ProductionEvent_orderItemId_occurredAt_idx" ON "ProductionEvent"("orderItemId", "occurredAt");
CREATE INDEX "ProductionEvent_propertyId_department_occurredAt_idx" ON "ProductionEvent"("propertyId", "department", "occurredAt");

ALTER TABLE "ProductionTicket" ADD CONSTRAINT "ProductionTicket_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductionTicket" ADD CONSTRAINT "ProductionTicket_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_ticketId_fkey" FOREIGN KEY ("ticketId") REFERENCES "ProductionTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ProductionEvent" ADD CONSTRAINT "ProductionEvent_correctionOfId_fkey" FOREIGN KEY ("correctionOfId") REFERENCES "ProductionEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Historical classifications and audit prose are deliberately not converted.
-- Existing OrderItem.destination values remain immutable routing snapshots.
