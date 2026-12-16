ALTER TABLE "Reservation"
  ADD COLUMN "roomServicePinNonce" TEXT,
  ADD COLUMN "roomServicePinFailures" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "roomServicePinLockedUntil" TIMESTAMP(3);

UPDATE "Reservation"
SET "roomServicePinNonce" = gen_random_uuid()::text
WHERE status = 'CHECKED_IN' AND "actualCheckOutAt" IS NULL;
