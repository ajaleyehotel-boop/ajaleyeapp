DROP INDEX IF EXISTS "ServiceAssignment_one_active_order_idx";
CREATE UNIQUE INDEX "ServiceAssignment_one_pending_order_idx" ON "ServiceAssignment"("orderId") WHERE "status" = 'REQUESTED';
