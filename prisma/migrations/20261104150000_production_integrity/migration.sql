CREATE FUNCTION "check_production_integrity"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE ticket_property TEXT; ticket_order TEXT; ticket_department "ProductionDepartment"; item_order TEXT; item_product TEXT; item_destination TEXT; employee_property TEXT; shift_user TEXT; shift_property TEXT;
BEGIN
  IF TG_TABLE_NAME = 'ProductionTicket' THEN
    IF NEW."orderId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "Order" o JOIN "Outlet" x ON x.id=o."outletId"
      WHERE o.id=NEW."orderId" AND x."propertyId"=NEW."propertyId") THEN
      RAISE EXCEPTION 'production ticket property mismatch' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  SELECT "propertyId","orderId",department INTO ticket_property,ticket_order,ticket_department FROM "ProductionTicket" WHERE id=NEW."ticketId";
  SELECT "propertyId" INTO employee_property FROM "User" WHERE id=NEW."employeeId";
  SELECT s."userId",x."propertyId" INTO shift_user,shift_property FROM "Shift" s JOIN "Outlet" x ON x.id=s."outletId" WHERE s.id=NEW."shiftId";
  IF ticket_property IS DISTINCT FROM NEW."propertyId" OR ticket_department IS DISTINCT FROM NEW.department OR employee_property IS DISTINCT FROM NEW."propertyId" OR shift_user IS DISTINCT FROM NEW."employeeId" OR shift_property IS DISTINCT FROM NEW."propertyId" THEN
    RAISE EXCEPTION 'production event actor or property mismatch' USING ERRCODE='23514';
  END IF;
  IF NEW."orderId" IS DISTINCT FROM ticket_order THEN RAISE EXCEPTION 'production event order mismatch' USING ERRCODE='23514'; END IF;
  IF NEW."orderItemId" IS NOT NULL THEN
    SELECT "orderId","productId",destination INTO item_order,item_product,item_destination FROM "OrderItem" WHERE id=NEW."orderItemId";
    IF item_order IS DISTINCT FROM NEW."orderId" OR item_product IS DISTINCT FROM NEW."productId" OR item_destination IS DISTINCT FROM NEW.department::text THEN
      RAISE EXCEPTION 'production event item mismatch' USING ERRCODE='23514';
    END IF;
  ELSIF NEW.type <> 'KITCHEN_ONLY' AND NEW.type NOT IN ('ACCEPTED','PREPARING','READY','COLLECTED') THEN
    RAISE EXCEPTION 'quantity production event requires an order item' USING ERRCODE='23514';
  END IF;
  IF NEW."productId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Product" p WHERE p.id=NEW."productId" AND p."propertyId"=NEW."propertyId") THEN RAISE EXCEPTION 'production product property mismatch' USING ERRCODE='23514'; END IF;
  IF NEW."correctionOfId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "ProductionEvent" e WHERE e.id=NEW."correctionOfId" AND e."ticketId"=NEW."ticketId") THEN RAISE EXCEPTION 'production correction mismatch' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "ProductionTicket_integrity" BEFORE INSERT OR UPDATE ON "ProductionTicket" FOR EACH ROW EXECUTE FUNCTION "check_production_integrity"();
CREATE TRIGGER "ProductionEvent_integrity" BEFORE INSERT ON "ProductionEvent" FOR EACH ROW EXECUTE FUNCTION "check_production_integrity"();

CREATE FUNCTION "protect_production_evidence"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'production evidence is append-only' USING ERRCODE='23514'; END $$;
CREATE TRIGGER "ProductionEvent_append_only" BEFORE UPDATE OR DELETE ON "ProductionEvent" FOR EACH ROW EXECUTE FUNCTION "protect_production_evidence"();
CREATE FUNCTION "protect_order_attribution"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW."staffId" IS DISTINCT FROM OLD."staffId" THEN RAISE EXCEPTION 'original ordering employee is immutable' USING ERRCODE='23514'; END IF; RETURN NEW; END $$;
CREATE TRIGGER "Order_original_staff_immutable" BEFORE UPDATE OF "staffId" ON "Order" FOR EACH ROW EXECUTE FUNCTION "protect_order_attribution"();
CREATE FUNCTION "protect_item_destination"() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.destination IS DISTINCT FROM OLD.destination THEN RAISE EXCEPTION 'production destination snapshot is immutable' USING ERRCODE='23514'; END IF; RETURN NEW; END $$;
CREATE TRIGGER "OrderItem_destination_immutable" BEFORE UPDATE OF destination ON "OrderItem" FOR EACH ROW EXECUTE FUNCTION "protect_item_destination"();
