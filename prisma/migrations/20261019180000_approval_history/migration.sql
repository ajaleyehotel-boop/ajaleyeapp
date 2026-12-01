CREATE TYPE "ApprovalAction" AS ENUM ('SUBMITTED', 'APPROVED', 'REJECTED', 'SENT_BACK', 'CLARIFICATION_REQUESTED');
CREATE TABLE "ApprovalHistory" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "purchaseOrderId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "action" "ApprovalAction" NOT NULL,
  "comment" TEXT,
  "previousStatus" "PurchaseOrderStatus" NOT NULL,
  "nextStatus" "PurchaseOrderStatus" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ApprovalHistory_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "ApprovalHistory_propertyId_createdAt_idx" ON "ApprovalHistory"("propertyId", "createdAt");
CREATE INDEX "ApprovalHistory_purchaseOrderId_createdAt_idx" ON "ApprovalHistory"("purchaseOrderId", "createdAt");
ALTER TABLE "ApprovalHistory" ADD CONSTRAINT "ApprovalHistory_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalHistory" ADD CONSTRAINT "ApprovalHistory_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ApprovalHistory" ADD CONSTRAINT "ApprovalHistory_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
