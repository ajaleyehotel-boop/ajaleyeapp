-- Correct schema drift discovered by the disposable seven-day scenario.
-- These columns already exist in the checked-in Prisma model but were absent
-- from the applied migration history. No data is inferred or backfilled.
ALTER TABLE "OperationalEvent"
  ADD COLUMN IF NOT EXISTS "outletId" TEXT;

ALTER TABLE "Order"
  ADD COLUMN IF NOT EXISTS "hallBookingId" TEXT;

CREATE INDEX IF NOT EXISTS "Order_hallBookingId_createdAt_idx"
  ON "Order"("hallBookingId", "createdAt");

DO $$ BEGIN
  ALTER TABLE "OperationalEvent"
    ADD CONSTRAINT "OperationalEvent_outletId_fkey"
    FOREIGN KEY ("outletId") REFERENCES "Outlet"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "Order"
    ADD CONSTRAINT "Order_hallBookingId_fkey"
    FOREIGN KEY ("hallBookingId") REFERENCES "HallBooking"("id") ON DELETE SET NULL;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
