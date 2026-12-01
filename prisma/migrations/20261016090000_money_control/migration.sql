CREATE TYPE "CashMovementType" AS ENUM ('CASH_DEPOSIT', 'TILL_TRANSFER', 'BANK_DEPOSIT', 'CASH_WITHDRAWAL');
CREATE TYPE "CashMovementStatus" AS ENUM ('PENDING', 'COMPLETED', 'CANCELLED');

CREATE TABLE "CashMovement" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "outletId" TEXT NOT NULL,
  "staffId" TEXT NOT NULL,
  "type" "CashMovementType" NOT NULL,
  "status" "CashMovementStatus" NOT NULL DEFAULT 'PENDING',
  "fromLocation" TEXT NOT NULL,
  "toLocation" TEXT NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "note" TEXT,
  "completedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CashMovement_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CashMovement_reference_key" ON "CashMovement"("reference");
CREATE UNIQUE INDEX "CashMovement_idempotencyKey_key" ON "CashMovement"("idempotencyKey");
CREATE INDEX "CashMovement_outletId_status_createdAt_idx" ON "CashMovement"("outletId", "status", "createdAt");
CREATE INDEX "CashMovement_staffId_createdAt_idx" ON "CashMovement"("staffId", "createdAt");
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_outletId_fkey" FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
