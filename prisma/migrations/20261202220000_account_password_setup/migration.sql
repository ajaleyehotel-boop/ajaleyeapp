ALTER TABLE "User"
  ADD COLUMN "passwordChangeRequired" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "passwordVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "accountRecoveryEmail" TEXT;

CREATE TABLE "AccountPasswordResetToken" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "userId" TEXT NOT NULL REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "tokenHash" CHAR(64) NOT NULL,
  "passwordVersion" INTEGER NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "usedAt" TIMESTAMP(3),
  "revokedAt" TIMESTAMP(3),
  "deliveryStatus" "PinResetDeliveryStatus" NOT NULL DEFAULT 'PENDING',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "AccountPasswordResetToken_tokenHash_key" ON "AccountPasswordResetToken"("tokenHash");
CREATE INDEX "AccountPasswordResetToken_userId_createdAt_idx" ON "AccountPasswordResetToken"("userId", "createdAt");
