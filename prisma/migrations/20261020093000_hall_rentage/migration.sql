CREATE TYPE "HallBookingStatus" AS ENUM ('ENQUIRY', 'TENTATIVE', 'CONFIRMED', 'COMPLETED', 'CANCELLED');

CREATE TABLE "Hall" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "capacity" INTEGER,
  "rentalRateMinor" BIGINT,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "Hall_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HallBooking" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "hallId" TEXT NOT NULL,
  "eventName" TEXT NOT NULL,
  "clientName" TEXT NOT NULL,
  "clientPhone" TEXT,
  "startsAt" TIMESTAMP(3) NOT NULL,
  "endsAt" TIMESTAMP(3) NOT NULL,
  "bookingMinor" BIGINT NOT NULL,
  "status" "HallBookingStatus" NOT NULL DEFAULT 'ENQUIRY',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "HallBooking_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "HallPayment" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "hallBookingId" TEXT NOT NULL,
  "amountMinor" BIGINT NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HallPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "Hall_propertyId_name_key" ON "Hall"("propertyId", "name");
CREATE INDEX "Hall_propertyId_active_idx" ON "Hall"("propertyId", "active");
CREATE UNIQUE INDEX "HallBooking_reference_key" ON "HallBooking"("reference");
CREATE INDEX "HallBooking_propertyId_startsAt_status_idx" ON "HallBooking"("propertyId", "startsAt", "status");
CREATE INDEX "HallBooking_hallId_startsAt_endsAt_idx" ON "HallBooking"("hallId", "startsAt", "endsAt");
CREATE UNIQUE INDEX "HallPayment_reference_key" ON "HallPayment"("reference");
CREATE INDEX "HallPayment_hallBookingId_receivedAt_idx" ON "HallPayment"("hallBookingId", "receivedAt");
ALTER TABLE "Hall" ADD CONSTRAINT "Hall_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HallBooking" ADD CONSTRAINT "HallBooking_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "HallBooking" ADD CONSTRAINT "HallBooking_hallId_fkey" FOREIGN KEY ("hallId") REFERENCES "Hall"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "HallPayment" ADD CONSTRAINT "HallPayment_hallBookingId_fkey" FOREIGN KEY ("hallBookingId") REFERENCES "HallBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
