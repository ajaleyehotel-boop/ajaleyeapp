CREATE TABLE "VarianceCase" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "productId" TEXT,
  "salesStaffId" TEXT NOT NULL,
  "kitchenStaffId" TEXT,
  "salesQuantity" DECIMAL(14,3) NOT NULL,
  "kitchenQuantity" DECIMAL(14,3) NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
  "salesResponse" TEXT,
  "responseEvidence" JSONB,
  "respondedAt" TIMESTAMP(3),
  "managerDecision" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "VarianceCase_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "VarianceCase_reference_key" ON "VarianceCase"("reference");
CREATE INDEX "VarianceCase_salesStaffId_status_createdAt_idx" ON "VarianceCase"("salesStaffId", "status", "createdAt");
CREATE INDEX "VarianceCase_propertyId_status_createdAt_idx" ON "VarianceCase"("propertyId", "status", "createdAt");
CREATE INDEX "VarianceCase_orderId_idx" ON "VarianceCase"("orderId");
ALTER TABLE "VarianceCase" ADD CONSTRAINT "VarianceCase_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianceCase" ADD CONSTRAINT "VarianceCase_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianceCase" ADD CONSTRAINT "VarianceCase_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianceCase" ADD CONSTRAINT "VarianceCase_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VarianceCase" ADD CONSTRAINT "VarianceCase_salesStaffId_fkey" FOREIGN KEY ("salesStaffId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VarianceCase" ADD CONSTRAINT "VarianceCase_kitchenStaffId_fkey" FOREIGN KEY ("kitchenStaffId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
