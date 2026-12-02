BEGIN;

ALTER TABLE "User"
  ADD COLUMN "transactionPinHash" TEXT,
  ADD COLUMN "pinFailedAttempts" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "pinLockedUntil" TIMESTAMP(3),
  ADD COLUMN "pinUpdatedAt" TIMESTAMP(3),
  ADD COLUMN "transactionPinVersion" INTEGER NOT NULL DEFAULT 0;

CREATE TYPE "PinResetDeliveryStatus" AS ENUM ('PENDING', 'SENT', 'FAILED');

CREATE TABLE "StaffPinResetToken" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "requestedByPosId" TEXT,
  "tokenHash" CHAR(64) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "deliveryStatus" "PinResetDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "sentAt" TIMESTAMP(3),
  "requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "StaffPinResetToken_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "StaffPinResetToken_tokenHash_key" ON "StaffPinResetToken"("tokenHash");
CREATE INDEX "StaffPinResetToken_userId_requestedAt_idx" ON "StaffPinResetToken"("userId", "requestedAt");
CREATE INDEX "StaffPinResetToken_requestedByPosId_requestedAt_idx" ON "StaffPinResetToken"("requestedByPosId", "requestedAt");
CREATE INDEX "StaffPinResetToken_propertyId_expiresAt_idx" ON "StaffPinResetToken"("propertyId", "expiresAt");

ALTER TABLE "StaffPinResetToken"
  ADD CONSTRAINT "StaffPinResetToken_propertyId_fkey"
  FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StaffPinResetToken"
  ADD CONSTRAINT "StaffPinResetToken_userId_fkey"
  FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "StaffPinResetToken"
  ADD CONSTRAINT "StaffPinResetToken_requestedByPosId_fkey"
  FOREIGN KEY ("requestedByPosId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

COMMIT;
