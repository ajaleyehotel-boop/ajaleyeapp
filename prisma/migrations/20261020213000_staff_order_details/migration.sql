ALTER TABLE "Order"
ADD COLUMN "serviceType" TEXT NOT NULL DEFAULT 'DINE_IN',
ADD COLUMN "specialRequests" TEXT,
ADD COLUMN "intendedPaymentPoint" TEXT;
