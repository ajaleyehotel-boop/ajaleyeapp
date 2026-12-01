CREATE TYPE "CashHandoverStatus" AS ENUM ('PENDING_ASSIGNMENT', 'ASSIGNED', 'COUNTED', 'FOLLOW_UP_REQUIRED', 'RECEIVED');
CREATE TYPE "CashHandoverAssignmentStatus" AS ENUM ('ACTIVE', 'REVOKED', 'COMPLETED');
CREATE TYPE "CashHandoverActionType" AS ENUM ('REQUEST_RECOUNT', 'REQUEST_EXPLANATION');
CREATE TYPE "CashHandoverReviewStatus" AS ENUM ('NOT_REQUIRED', 'OPEN', 'RESOLVED');

CREATE TABLE "CashHandover" (
  "id" TEXT NOT NULL,
  "reference" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "shiftId" TEXT NOT NULL,
  "cashierId" TEXT NOT NULL,
  "posAccountId" TEXT NOT NULL,
  "terminalId" TEXT NOT NULL,
  "deviceId" TEXT,
  "submittedAt" TIMESTAMP(3) NOT NULL,
  "expectedCashMinor" BIGINT NOT NULL,
  "submittedCashMinor" BIGINT NOT NULL,
  "sourceReferences" JSONB,
  "status" "CashHandoverStatus" NOT NULL DEFAULT 'PENDING_ASSIGNMENT',
  "version" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "CashHandover_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CashHandoverAssignment" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "handoverId" TEXT NOT NULL,
  "managerId" TEXT NOT NULL,
  "assignedById" TEXT NOT NULL,
  "status" "CashHandoverAssignmentStatus" NOT NULL DEFAULT 'ACTIVE',
  "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "revokedAt" TIMESTAMP(3),
  "revocationReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "CashHandoverAssignment_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CashHandoverCount" (
  "id" TEXT NOT NULL,
  "handoverId" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "managerId" TEXT NOT NULL,
  "countedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "countedCashMinor" BIGINT NOT NULL,
  "denominations" JSONB,
  "expectedDifferenceMinor" BIGINT NOT NULL,
  "submittedDifferenceMinor" BIGINT NOT NULL,
  "note" TEXT,
  "version" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "CashHandoverCount_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CashHandoverAction" (
  "id" TEXT NOT NULL,
  "handoverId" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "type" "CashHandoverActionType" NOT NULL,
  "note" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "CashHandoverAction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "CashHandoverReceipt" (
  "id" TEXT NOT NULL,
  "handoverId" TEXT NOT NULL,
  "assignmentId" TEXT NOT NULL,
  "countId" TEXT NOT NULL,
  "managerId" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "verificationJti" TEXT NOT NULL,
  "receivedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "receivedCashMinor" BIGINT NOT NULL,
  "expectedDifferenceMinor" BIGINT NOT NULL,
  "submittedDifferenceMinor" BIGINT NOT NULL,
  "explanation" TEXT,
  "decision" TEXT NOT NULL,
  "reviewStatus" "CashHandoverReviewStatus" NOT NULL DEFAULT 'NOT_REQUIRED',
  CONSTRAINT "CashHandoverReceipt_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CashHandover_reference_key" ON "CashHandover"("reference");
CREATE UNIQUE INDEX "CashHandover_shiftId_key" ON "CashHandover"("shiftId");
CREATE INDEX "CashHandover_propertyId_status_submittedAt_idx" ON "CashHandover"("propertyId", "status", "submittedAt");
CREATE INDEX "CashHandover_cashierId_submittedAt_idx" ON "CashHandover"("cashierId", "submittedAt");
CREATE INDEX "CashHandoverAssignment_propertyId_managerId_status_assignedAt_idx" ON "CashHandoverAssignment"("propertyId", "managerId", "status", "assignedAt");
CREATE INDEX "CashHandoverAssignment_handoverId_status_idx" ON "CashHandoverAssignment"("handoverId", "status");
CREATE UNIQUE INDEX "CashHandoverAssignment_one_active_per_handover" ON "CashHandoverAssignment"("handoverId") WHERE "status" = 'ACTIVE';
CREATE INDEX "CashHandoverCount_handoverId_countedAt_idx" ON "CashHandoverCount"("handoverId", "countedAt");
CREATE INDEX "CashHandoverCount_assignmentId_countedAt_idx" ON "CashHandoverCount"("assignmentId", "countedAt");
CREATE INDEX "CashHandoverAction_handoverId_createdAt_idx" ON "CashHandoverAction"("handoverId", "createdAt");
CREATE UNIQUE INDEX "CashHandoverReceipt_handoverId_key" ON "CashHandoverReceipt"("handoverId");
CREATE UNIQUE INDEX "CashHandoverReceipt_assignmentId_key" ON "CashHandoverReceipt"("assignmentId");
CREATE UNIQUE INDEX "CashHandoverReceipt_countId_key" ON "CashHandoverReceipt"("countId");
CREATE UNIQUE INDEX "CashHandoverReceipt_verificationJti_key" ON "CashHandoverReceipt"("verificationJti");
CREATE UNIQUE INDEX "CashHandoverReceipt_managerId_idempotencyKey_key" ON "CashHandoverReceipt"("managerId", "idempotencyKey");
CREATE INDEX "CashHandoverReceipt_handoverId_receivedAt_idx" ON "CashHandoverReceipt"("handoverId", "receivedAt");

ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_shiftId_fkey" FOREIGN KEY ("shiftId") REFERENCES "Shift"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_cashierId_fkey" FOREIGN KEY ("cashierId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandover" ADD CONSTRAINT "CashHandover_posAccountId_fkey" FOREIGN KEY ("posAccountId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandoverAssignment" ADD CONSTRAINT "CashHandoverAssignment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashHandoverAssignment" ADD CONSTRAINT "CashHandoverAssignment_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "CashHandover"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashHandoverAssignment" ADD CONSTRAINT "CashHandoverAssignment_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandoverAssignment" ADD CONSTRAINT "CashHandoverAssignment_assignedById_fkey" FOREIGN KEY ("assignedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandoverCount" ADD CONSTRAINT "CashHandoverCount_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "CashHandover"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashHandoverCount" ADD CONSTRAINT "CashHandoverCount_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "CashHandoverAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashHandoverCount" ADD CONSTRAINT "CashHandoverCount_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandoverAction" ADD CONSTRAINT "CashHandoverAction_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "CashHandover"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashHandoverAction" ADD CONSTRAINT "CashHandoverAction_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "CashHandoverAssignment"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CashHandoverAction" ADD CONSTRAINT "CashHandoverAction_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandoverReceipt" ADD CONSTRAINT "CashHandoverReceipt_handoverId_fkey" FOREIGN KEY ("handoverId") REFERENCES "CashHandover"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandoverReceipt" ADD CONSTRAINT "CashHandoverReceipt_assignmentId_fkey" FOREIGN KEY ("assignmentId") REFERENCES "CashHandoverAssignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandoverReceipt" ADD CONSTRAINT "CashHandoverReceipt_countId_fkey" FOREIGN KEY ("countId") REFERENCES "CashHandoverCount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "CashHandoverReceipt" ADD CONSTRAINT "CashHandoverReceipt_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
