CREATE TYPE "OperationalEventAudience" AS ENUM ('STAFF','MANAGER','OWNER_OPERATIONAL','OWNER_FINANCIAL');

CREATE TABLE "OperationalEvent" (
  "sequence" BIGSERIAL PRIMARY KEY,
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "audience" "OperationalEventAudience" NOT NULL,
  "entityType" TEXT NOT NULL,
  "entityId" TEXT NOT NULL,
  "eventType" TEXT NOT NULL,
  "recordVersion" INTEGER NOT NULL,
  "targetEmployeeId" TEXT,
  "targetOutletId" TEXT,
  "requiredPermission" TEXT,
  "committedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OperationalEvent_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE,
  CONSTRAINT "OperationalEvent_targetEmployeeId_fkey" FOREIGN KEY ("targetEmployeeId") REFERENCES "User"("id") ON DELETE CASCADE
);

CREATE UNIQUE INDEX "OperationalEvent_id_key" ON "OperationalEvent"("id");
CREATE INDEX "OperationalEvent_propertyId_audience_sequence_idx" ON "OperationalEvent"("propertyId","audience","sequence");
CREATE INDEX "OperationalEvent_targetEmployeeId_sequence_idx" ON "OperationalEvent"("targetEmployeeId","sequence");
CREATE INDEX "OperationalEvent_committedAt_idx" ON "OperationalEvent"("committedAt");

-- Retention is performed by an explicit maintenance job, never by a request.
-- Deployments should delete rows older than the documented replay window only
-- after monitoring the oldest active client cursor.

CREATE FUNCTION emit_task_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId","targetOutletId","requiredPermission") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','OperationalTask',NEW.id,TG_OP,NEW.version,NULL,NULL,'task.review'),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','OperationalTask',NEW.id,TG_OP,NEW.version,NULL,NULL,NULL);
  IF NEW."assignedToId" IS NOT NULL OR NEW."serviceArea" IS NOT NULL THEN
    INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId","targetOutletId")
      VALUES(gen_random_uuid()::text,NEW."propertyId",'STAFF','OperationalTask',NEW.id,TG_OP,NEW.version,NEW."assignedToId",NEW."serviceArea");
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER operational_task_outbox AFTER INSERT OR UPDATE ON "OperationalTask" FOR EACH ROW EXECUTE FUNCTION emit_task_update();

CREATE FUNCTION emit_service_assignment_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'STAFF','ServiceAssignment',NEW.id,TG_OP,NEW.version,NEW."receivingEmployeeId"),
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','ServiceAssignment',NEW.id,TG_OP,NEW.version,NEW."requestedById"),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','ServiceAssignment',NEW.id,TG_OP,NEW.version,NULL);
  RETURN NEW;
END $$;
CREATE TRIGGER service_assignment_outbox AFTER INSERT OR UPDATE ON "ServiceAssignment" FOR EACH ROW EXECUTE FUNCTION emit_service_assignment_update();

CREATE FUNCTION emit_variance_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","requiredPermission") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','VarianceCase',NEW.id,TG_OP,NEW.version,'variance.review'),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','VarianceCase',NEW.id,TG_OP,NEW.version,NULL);
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId")
    SELECT gen_random_uuid()::text,NEW."propertyId",'STAFF','VarianceCase',NEW.id,TG_OP,NEW.version,r."userId" FROM "VarianceCaseRespondent" r WHERE r."caseId"=NEW.id;
  RETURN NEW;
END $$;
CREATE TRIGGER variance_case_outbox AFTER INSERT OR UPDATE ON "VarianceCase" FOR EACH ROW EXECUTE FUNCTION emit_variance_update();

CREATE FUNCTION emit_order_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE property_id text;
BEGIN
  SELECT "propertyId" INTO property_id FROM "Outlet" WHERE id=NEW."outletId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion") VALUES
    (gen_random_uuid()::text,property_id,'MANAGER','Order',NEW.id,TG_OP,0),
    (gen_random_uuid()::text,property_id,'OWNER_OPERATIONAL','Order',NEW.id,TG_OP,0);
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId","targetOutletId") VALUES
    (gen_random_uuid()::text,property_id,'STAFF','Order',NEW.id,TG_OP,0,NEW."staffId",NEW."outletId");
  IF NEW."currentServiceEmployeeId" IS NOT NULL AND NEW."currentServiceEmployeeId"<>NEW."staffId" THEN
    INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId","targetOutletId") VALUES
      (gen_random_uuid()::text,property_id,'STAFF','Order',NEW.id,TG_OP,0,NEW."currentServiceEmployeeId",NEW."outletId");
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER order_outbox AFTER INSERT OR UPDATE ON "Order" FOR EACH ROW EXECUTE FUNCTION emit_order_update();

CREATE FUNCTION emit_production_ticket_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE outlet_id text;
BEGIN
  IF NEW."orderId" IS NOT NULL THEN SELECT "outletId" INTO outlet_id FROM "Order" WHERE id=NEW."orderId"; END IF;
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetOutletId") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','ProductionTicket',NEW.id,TG_OP,NEW.version,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','ProductionTicket',NEW.id,TG_OP,NEW.version,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'STAFF','ProductionTicket',NEW.id,TG_OP,NEW.version,outlet_id);
  RETURN NEW;
END $$;
CREATE FUNCTION emit_production_event_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE outlet_id text;
BEGIN
  IF NEW."orderId" IS NOT NULL THEN SELECT "outletId" INTO outlet_id FROM "Order" WHERE id=NEW."orderId"; END IF;
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetOutletId") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','ProductionEvent',NEW.id,TG_OP,0,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','ProductionEvent',NEW.id,TG_OP,0,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'STAFF','ProductionEvent',NEW.id,TG_OP,0,outlet_id);
  RETURN NEW;
END $$;
CREATE TRIGGER production_ticket_outbox AFTER INSERT OR UPDATE ON "ProductionTicket" FOR EACH ROW EXECUTE FUNCTION emit_production_ticket_update();
CREATE TRIGGER production_event_outbox AFTER INSERT ON "ProductionEvent" FOR EACH ROW EXECUTE FUNCTION emit_production_event_update();

CREATE FUNCTION emit_payment_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE property_id text; outlet_id text;
BEGIN
  SELECT o."outletId",x."propertyId" INTO outlet_id,property_id FROM "Order" o JOIN "Outlet" x ON x.id=o."outletId" WHERE o.id=NEW."orderId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion") VALUES
    (gen_random_uuid()::text,property_id,'OWNER_FINANCIAL','Payment',NEW.id,TG_OP,0),
    (gen_random_uuid()::text,property_id,'OWNER_OPERATIONAL','Payment',NEW.id,TG_OP,0),
    (gen_random_uuid()::text,property_id,'MANAGER','Payment',NEW.id,'SETTLEMENT_STATUS_CHANGED',0);
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId","targetOutletId") VALUES
    (gen_random_uuid()::text,property_id,'STAFF','Payment',NEW.id,'SETTLEMENT_STATUS_CHANGED',0,NEW."staffId",outlet_id);
  RETURN NEW;
END $$;
CREATE TRIGGER payment_outbox AFTER INSERT OR UPDATE ON "Payment" FOR EACH ROW EXECUTE FUNCTION emit_payment_update();

CREATE FUNCTION emit_handover_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'STAFF','CashHandover',NEW.id,TG_OP,NEW.version,NEW."cashierId"),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','CashHandover',NEW.id,TG_OP,NEW.version,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_FINANCIAL','CashHandover',NEW.id,TG_OP,NEW.version,NULL);
  RETURN NEW;
END $$;
CREATE TRIGGER cash_handover_outbox AFTER INSERT OR UPDATE ON "CashHandover" FOR EACH ROW EXECUTE FUNCTION emit_handover_update();

CREATE FUNCTION emit_handover_assignment_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cashier_id text;
BEGIN
  SELECT "cashierId" INTO cashier_id FROM "CashHandover" WHERE id=NEW."handoverId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','CashHandoverAssignment',NEW.id,TG_OP,NEW.version,NEW."managerId"),
    (gen_random_uuid()::text,NEW."propertyId",'STAFF','CashHandoverAssignment',NEW.id,TG_OP,NEW.version,cashier_id),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','CashHandoverAssignment',NEW.id,TG_OP,NEW.version,NULL);
  RETURN NEW;
END $$;
CREATE TRIGGER cash_handover_assignment_outbox AFTER INSERT OR UPDATE ON "CashHandoverAssignment" FOR EACH ROW EXECUTE FUNCTION emit_handover_assignment_update();

CREATE FUNCTION emit_handover_action_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cashier_id text; manager_id text;
BEGIN
  SELECT "cashierId" INTO cashier_id FROM "CashHandover" WHERE id=NEW."handoverId";
  SELECT "managerId" INTO manager_id FROM "CashHandoverAssignment" WHERE id=NEW."assignmentId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'STAFF','CashHandoverAction',NEW.id,TG_OP,NEW.version,cashier_id),
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','CashHandoverAction',NEW.id,TG_OP,NEW.version,manager_id),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','CashHandoverAction',NEW.id,TG_OP,NEW.version,NULL);
  RETURN NEW;
END $$;
CREATE TRIGGER cash_handover_action_outbox AFTER INSERT OR UPDATE ON "CashHandoverAction" FOR EACH ROW EXECUTE FUNCTION emit_handover_action_update();

CREATE FUNCTION emit_handover_response_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE manager_id text;
BEGIN
  SELECT a."managerId" INTO manager_id FROM "CashHandoverAction" r JOIN "CashHandoverAssignment" a ON a.id=r."assignmentId" WHERE r.id=NEW."requestId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'STAFF','CashHandoverResponse',NEW.id,TG_OP,NEW.version,NEW."respondingEmployeeId"),
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','CashHandoverResponse',NEW.id,TG_OP,NEW.version,manager_id),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','CashHandoverResponse',NEW.id,TG_OP,NEW.version,NULL);
  RETURN NEW;
END $$;
CREATE TRIGGER cash_handover_response_outbox AFTER INSERT ON "CashHandoverResponse" FOR EACH ROW EXECUTE FUNCTION emit_handover_response_update();
