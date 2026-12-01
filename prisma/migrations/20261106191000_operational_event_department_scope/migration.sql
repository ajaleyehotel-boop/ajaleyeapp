ALTER TABLE "OperationalEvent" ADD COLUMN "targetDepartment" TEXT;

DROP TRIGGER production_ticket_outbox ON "ProductionTicket";
DROP TRIGGER production_event_outbox ON "ProductionEvent";
DROP FUNCTION emit_production_ticket_update();
DROP FUNCTION emit_production_event_update();

CREATE FUNCTION emit_production_ticket_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE outlet_id text;
BEGIN
  IF NEW."orderId" IS NOT NULL THEN SELECT "outletId" INTO outlet_id FROM "Order" WHERE id=NEW."orderId"; END IF;
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetOutletId","targetDepartment") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','ProductionTicket',NEW.id,TG_OP,NEW.version,NULL,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','ProductionTicket',NEW.id,TG_OP,NEW.version,NULL,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'STAFF','ProductionTicket',NEW.id,TG_OP,NEW.version,outlet_id,NEW.department::text);
  RETURN NEW;
END $$;

CREATE FUNCTION emit_production_event_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE outlet_id text;
BEGIN
  IF NEW."orderId" IS NOT NULL THEN SELECT "outletId" INTO outlet_id FROM "Order" WHERE id=NEW."orderId"; END IF;
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetOutletId","targetDepartment") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','ProductionEvent',NEW.id,TG_OP,0,NULL,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','ProductionEvent',NEW.id,TG_OP,0,NULL,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'STAFF','ProductionEvent',NEW.id,TG_OP,0,outlet_id,NEW.department::text);
  RETURN NEW;
END $$;

CREATE TRIGGER production_ticket_outbox AFTER INSERT OR UPDATE ON "ProductionTicket" FOR EACH ROW EXECUTE FUNCTION emit_production_ticket_update();
CREATE TRIGGER production_event_outbox AFTER INSERT ON "ProductionEvent" FOR EACH ROW EXECUTE FUNCTION emit_production_event_update();
