CREATE TYPE "DiscrepancyRule" AS ENUM ('LEGACY_VARIANCE','PRODUCTION_QUANTITY_MISMATCH','KITCHEN_ONLY_PRODUCTION','READY_WITHOUT_PRODUCTION','SERVED_WITHOUT_PRODUCTION','SETTLEMENT_OVERDUE','CANCELLATION_AFTER_PREPARATION','EXTRA_REVIEW','WASTE_REVIEW','REMAKE_REVIEW','SYNC_CONFLICT');
CREATE TYPE "VarianceRespondentStatus" AS ENUM ('PENDING','SUBMITTED','WAIVED');
CREATE TYPE "VarianceResponseKind" AS ENUM ('INITIAL','ADDENDUM');
CREATE TYPE "VarianceDecisionType" AS ENUM ('OPERATIONALLY_RESOLVED','DISMISSED','REQUEST_EXPLANATION','ESCALATE_FINANCIAL');

ALTER TABLE "VarianceCase"
  ALTER COLUMN "outletId" DROP NOT NULL,
  ALTER COLUMN "orderId" DROP NOT NULL,
  ALTER COLUMN "salesStaffId" DROP NOT NULL,
  ADD COLUMN "orderItemId" TEXT,
  ADD COLUMN "productionTicketId" TEXT,
  ADD COLUMN "productionEventId" TEXT,
  ADD COLUMN "paymentId" TEXT,
  ADD COLUMN "detectionRule" "DiscrepancyRule" NOT NULL DEFAULT 'LEGACY_VARIANCE',
  ADD COLUMN "sourceType" TEXT NOT NULL DEFAULT 'LegacyVariance',
  ADD COLUMN "sourceId" TEXT,
  ADD COLUMN "sourceVersion" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "evidence" JSONB,
  ADD COLUMN "requiresFinancialReview" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "detectedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE "VarianceCaseRespondent" (
  "id" TEXT NOT NULL,"caseId" TEXT NOT NULL,"userId" TEXT NOT NULL,"role" TEXT NOT NULL,
  "status" "VarianceRespondentStatus" NOT NULL DEFAULT 'PENDING',"requestedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,"submittedAt" TIMESTAMP(3),
  CONSTRAINT "VarianceCaseRespondent_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "VarianceCaseResponse" (
  "id" TEXT NOT NULL,"caseId" TEXT NOT NULL,"respondentId" TEXT NOT NULL,"userId" TEXT NOT NULL,"kind" "VarianceResponseKind" NOT NULL,
  "explanation" TEXT NOT NULL,"idempotencyKey" TEXT NOT NULL,"payloadHash" TEXT NOT NULL,"verificationRef" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VarianceCaseResponse_pkey" PRIMARY KEY ("id")
);
CREATE TABLE "VarianceCaseDecision" (
  "id" TEXT NOT NULL,"caseId" TEXT NOT NULL,"managerId" TEXT NOT NULL,"type" "VarianceDecisionType" NOT NULL,"reason" TEXT NOT NULL,
  "idempotencyKey" TEXT NOT NULL,"payloadHash" TEXT NOT NULL,"createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "VarianceCaseDecision_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "VarianceCase_open_source_version_key" ON "VarianceCase"("propertyId","detectionRule","sourceType","sourceId","sourceVersion") WHERE status NOT IN ('RESOLVED','DISMISSED');
CREATE INDEX "VarianceCase_propertyId_detectionRule_status_detectedAt_idx" ON "VarianceCase"("propertyId","detectionRule",status,"detectedAt");
CREATE INDEX "VarianceCase_sourceType_sourceId_sourceVersion_idx" ON "VarianceCase"("sourceType","sourceId","sourceVersion");
CREATE UNIQUE INDEX "VarianceCaseRespondent_caseId_userId_key" ON "VarianceCaseRespondent"("caseId","userId");
CREATE INDEX "VarianceCaseRespondent_userId_status_requestedAt_idx" ON "VarianceCaseRespondent"("userId","status","requestedAt");
CREATE UNIQUE INDEX "VarianceCaseResponse_verificationRef_key" ON "VarianceCaseResponse"("verificationRef");
CREATE UNIQUE INDEX "VarianceCaseResponse_userId_idempotencyKey_key" ON "VarianceCaseResponse"("userId","idempotencyKey");
CREATE UNIQUE INDEX "VarianceCaseResponse_one_initial_idx" ON "VarianceCaseResponse"("respondentId") WHERE "kind" = 'INITIAL';
CREATE INDEX "VarianceCaseResponse_caseId_createdAt_idx" ON "VarianceCaseResponse"("caseId","createdAt");
CREATE UNIQUE INDEX "VarianceCaseDecision_managerId_idempotencyKey_key" ON "VarianceCaseDecision"("managerId","idempotencyKey");
CREATE INDEX "VarianceCaseDecision_caseId_createdAt_idx" ON "VarianceCaseDecision"("caseId","createdAt");

ALTER TABLE "VarianceCase" ADD CONSTRAINT "VarianceCase_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianceCase" ADD CONSTRAINT "VarianceCase_productionTicketId_fkey" FOREIGN KEY ("productionTicketId") REFERENCES "ProductionTicket"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianceCase" ADD CONSTRAINT "VarianceCase_productionEventId_fkey" FOREIGN KEY ("productionEventId") REFERENCES "ProductionEvent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianceCase" ADD CONSTRAINT "VarianceCase_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "VarianceCaseRespondent" ADD CONSTRAINT "VarianceCaseRespondent_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "VarianceCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianceCaseRespondent" ADD CONSTRAINT "VarianceCaseRespondent_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VarianceCaseResponse" ADD CONSTRAINT "VarianceCaseResponse_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "VarianceCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianceCaseResponse" ADD CONSTRAINT "VarianceCaseResponse_respondentId_fkey" FOREIGN KEY ("respondentId") REFERENCES "VarianceCaseRespondent"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianceCaseResponse" ADD CONSTRAINT "VarianceCaseResponse_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "VarianceCaseDecision" ADD CONSTRAINT "VarianceCaseDecision_caseId_fkey" FOREIGN KEY ("caseId") REFERENCES "VarianceCase"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "VarianceCaseDecision" ADD CONSTRAINT "VarianceCaseDecision_managerId_fkey" FOREIGN KEY ("managerId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION protect_variance_evidence() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'clarification evidence is append-only' USING ERRCODE='23514'; END $$ LANGUAGE plpgsql;
CREATE TRIGGER "VarianceCaseResponse_append_only" BEFORE UPDATE OR DELETE ON "VarianceCaseResponse" FOR EACH ROW EXECUTE FUNCTION protect_variance_evidence();
CREATE TRIGGER "VarianceCaseDecision_append_only" BEFORE UPDATE OR DELETE ON "VarianceCaseDecision" FOR EACH ROW EXECUTE FUNCTION protect_variance_evidence();

CREATE OR REPLACE FUNCTION check_variance_case_links() RETURNS trigger AS $$
BEGIN
 IF NEW."orderId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "Order" o JOIN "Outlet" x ON x.id=o."outletId" WHERE o.id=NEW."orderId" AND x."propertyId"=NEW."propertyId") THEN RAISE EXCEPTION 'variance order property mismatch' USING ERRCODE='23514'; END IF;
 IF NEW."productionTicketId" IS NOT NULL AND NOT EXISTS(SELECT 1 FROM "ProductionTicket" p WHERE p.id=NEW."productionTicketId" AND p."propertyId"=NEW."propertyId") THEN RAISE EXCEPTION 'variance production property mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER "VarianceCase_link_integrity" BEFORE INSERT OR UPDATE ON "VarianceCase" FOR EACH ROW EXECUTE FUNCTION check_variance_case_links();
