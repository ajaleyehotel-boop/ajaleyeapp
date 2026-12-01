CREATE TYPE "CashHandoverRequestStatus" AS ENUM ('PENDING', 'RESPONDED', 'SUPERSEDED', 'OBSOLETE');
CREATE TYPE "CashHandoverResponseType" AS ENUM ('EXPLANATION', 'RECOUNT', 'ADDENDUM');

ALTER TABLE "CashHandoverAction"
  ADD COLUMN "propertyId" TEXT,
  ADD COLUMN "status" "CashHandoverRequestStatus" NOT NULL DEFAULT 'PENDING',
  ADD COLUMN "idempotencyKey" TEXT,
  ADD COLUMN "payloadHash" TEXT,
  ADD COLUMN "respondedAt" TIMESTAMP(3),
  ADD COLUMN "supersededAt" TIMESTAMP(3),
  ADD COLUMN "obsoleteAt" TIMESTAMP(3),
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;

UPDATE "CashHandoverAction" a SET
  "propertyId" = h."propertyId",
  "idempotencyKey" = 'legacy-' || a.id,
  "payloadHash" = 'legacy-' || a.id
FROM "CashHandover" h WHERE h.id = a."handoverId";

ALTER TABLE "CashHandoverAction"
  ALTER COLUMN "propertyId" SET NOT NULL,
  ALTER COLUMN "idempotencyKey" SET NOT NULL,
  ALTER COLUMN "payloadHash" SET NOT NULL;

CREATE TABLE "CashHandoverResponse" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "handoverId" TEXT NOT NULL,
  "requestId" TEXT NOT NULL,
  "cashierId" TEXT NOT NULL,
  "respondingEmployeeId" TEXT NOT NULL,
  "type" "CashHandoverResponseType" NOT NULL,
  "explanation" TEXT,
  "recountCashMinor" BIGINT,
  "denominations" JSONB,
  "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "idempotencyKey" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "verificationJti" TEXT NOT NULL,
  "late" BOOLEAN NOT NULL DEFAULT false,
  "version" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "CashHandoverResponse_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CashHandoverAction_actorId_idempotencyKey_key" ON "CashHandoverAction"("actorId", "idempotencyKey");
CREATE INDEX "CashHandoverAction_propertyId_status_createdAt_idx" ON "CashHandoverAction"("propertyId", "status", "createdAt");
CREATE UNIQUE INDEX "CashHandoverResponse_verificationJti_key" ON "CashHandoverResponse"("verificationJti");
CREATE UNIQUE INDEX "CashHandoverResponse_respondingEmployeeId_idempotencyKey_key" ON "CashHandoverResponse"("respondingEmployeeId", "idempotencyKey");
CREATE INDEX "CashHandoverResponse_handoverId_submittedAt_idx" ON "CashHandoverResponse"("handoverId", "submittedAt");
CREATE INDEX "CashHandoverResponse_requestId_submittedAt_idx" ON "CashHandoverResponse"("requestId", "submittedAt");

ALTER TABLE "CashHandoverAction" ADD CONSTRAINT "CashHandoverAction_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashHandoverResponse" ADD CONSTRAINT "CashHandoverResponse_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashHandoverResponse" ADD CONSTRAINT "CashHandoverResponse_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "CashHandover"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashHandoverResponse" ADD CONSTRAINT "CashHandoverResponse_requestId_fkey" FOREIGN KEY ("requestId") REFERENCES "CashHandoverAction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandoverResponse" ADD CONSTRAINT "CashHandoverResponse_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandoverResponse" ADD CONSTRAINT "CashHandoverResponse_respondingEmployeeId_fkey" FOREIGN KEY ("respondingEmployeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
