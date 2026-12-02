BEGIN;

ALTER TYPE "ProductionEventType" ADD VALUE IF NOT EXISTS 'ISSUED';
ALTER TYPE "DiscrepancyRule" ADD VALUE IF NOT EXISTS 'ISSUED_QUANTITY_MISMATCH';

ALTER TABLE "ProductionEvent"
  ALTER COLUMN "shiftId" DROP NOT NULL,
  ADD COLUMN "stationAccountId" TEXT,
  ADD COLUMN "deviceId" TEXT;

CREATE INDEX "ProductionEvent_stationAccountId_occurredAt_idx"
  ON "ProductionEvent"("stationAccountId", "occurredAt");

ALTER TABLE "ProductionEvent"
  ADD CONSTRAINT "ProductionEvent_stationAccountId_fkey"
  FOREIGN KEY ("stationAccountId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION "check_production_integrity"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  ticket_property TEXT;
  ticket_order TEXT;
  ticket_department "ProductionDepartment";
  item_order TEXT;
  item_product TEXT;
  item_destination TEXT;
  employee_property TEXT;
  shift_user TEXT;
  shift_property TEXT;
  shift_active BOOLEAN;
  station_property TEXT;
  station_active BOOLEAN;
  station_permissions TEXT[];
BEGIN
  IF TG_TABLE_NAME = 'ProductionTicket' THEN
    IF NEW."orderId" IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM "Order" o JOIN "Outlet" x ON x.id = o."outletId"
      WHERE o.id = NEW."orderId" AND x."propertyId" = NEW."propertyId"
    ) THEN
      RAISE EXCEPTION 'production ticket property mismatch' USING ERRCODE = '23514';
    END IF;
    RETURN NEW;
  END IF;

  SELECT "propertyId", "orderId", department
    INTO ticket_property, ticket_order, ticket_department
    FROM "ProductionTicket" WHERE id = NEW."ticketId";
  SELECT "propertyId" INTO employee_property FROM "User" WHERE id = NEW."employeeId";

  IF ticket_property IS DISTINCT FROM NEW."propertyId"
     OR ticket_department IS DISTINCT FROM NEW.department
     OR employee_property IS DISTINCT FROM NEW."propertyId" THEN
    RAISE EXCEPTION 'production event actor or property mismatch' USING ERRCODE = '23514';
  END IF;

  IF (NEW."shiftId" IS NULL) = (NEW."stationAccountId" IS NULL) THEN
    RAISE EXCEPTION 'production event requires exactly one shift or station provenance' USING ERRCODE = '23514';
  END IF;

  IF NEW."shiftId" IS NOT NULL THEN
    SELECT s."userId", x."propertyId", s."endedAt" IS NULL AND s."closeStatus" = 'ACTIVE'
      INTO shift_user, shift_property, shift_active
      FROM "Shift" s JOIN "Outlet" x ON x.id = s."outletId"
      WHERE s.id = NEW."shiftId";
    IF shift_user IS DISTINCT FROM NEW."employeeId"
       OR shift_property IS DISTINCT FROM NEW."propertyId"
       OR shift_active IS DISTINCT FROM TRUE THEN
      RAISE EXCEPTION 'production event shift mismatch' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW."stationAccountId" IS NOT NULL THEN
    SELECT "propertyId", active, permissions
      INTO station_property, station_active, station_permissions
      FROM "User" WHERE id = NEW."stationAccountId";
    IF NEW.department IS DISTINCT FROM 'KITCHEN'::"ProductionDepartment"
       OR station_property IS DISTINCT FROM NEW."propertyId"
       OR station_active IS DISTINCT FROM TRUE
       OR NOT ('kitchen.station' = ANY(COALESCE(station_permissions, ARRAY[]::TEXT[])))
       OR NEW."employeeId" IS NOT DISTINCT FROM NEW."stationAccountId"
       OR NEW."deviceId" IS NULL
       OR length(trim(NEW."deviceId")) = 0 THEN
      RAISE EXCEPTION 'production event station mismatch' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF NEW."stationAccountId" IS NULL AND NEW."deviceId" IS NOT NULL THEN
    RAISE EXCEPTION 'production event device requires station provenance' USING ERRCODE = '23514';
  END IF;

  IF NEW."orderId" IS DISTINCT FROM ticket_order THEN
    RAISE EXCEPTION 'production event order mismatch' USING ERRCODE = '23514';
  END IF;
  IF NEW."orderItemId" IS NOT NULL THEN
    SELECT "orderId", "productId", destination
      INTO item_order, item_product, item_destination
      FROM "OrderItem" WHERE id = NEW."orderItemId";
    IF item_order IS DISTINCT FROM NEW."orderId"
       OR item_product IS DISTINCT FROM NEW."productId"
       OR item_destination IS DISTINCT FROM NEW.department::TEXT THEN
      RAISE EXCEPTION 'production event item mismatch' USING ERRCODE = '23514';
    END IF;
  ELSIF NEW.type <> 'KITCHEN_ONLY'
        AND NEW.type NOT IN ('ACCEPTED', 'PREPARING', 'READY', 'COLLECTED') THEN
    RAISE EXCEPTION 'quantity production event requires an order item' USING ERRCODE = '23514';
  END IF;
  IF NEW."productId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Product" p
      WHERE p.id = NEW."productId" AND p."propertyId" = NEW."propertyId"
  ) THEN
    RAISE EXCEPTION 'production product property mismatch' USING ERRCODE = '23514';
  END IF;
  IF NEW."correctionOfId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "ProductionEvent" e
      WHERE e.id = NEW."correctionOfId" AND e."ticketId" = NEW."ticketId"
  ) THEN
    RAISE EXCEPTION 'production correction mismatch' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

-- Once an order exists, the ordered product, quantity and production destination are audit snapshots.
DROP TRIGGER IF EXISTS "OrderItem_destination_immutable" ON "OrderItem";
CREATE OR REPLACE FUNCTION "protect_item_destination"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.destination IS DISTINCT FROM OLD.destination
     OR NEW.quantity IS DISTINCT FROM OLD.quantity
     OR NEW."productId" IS DISTINCT FROM OLD."productId" THEN
    RAISE EXCEPTION 'production order item snapshot is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "OrderItem_destination_immutable"
  BEFORE UPDATE OF destination, quantity, "productId" ON "OrderItem"
  FOR EACH ROW EXECUTE FUNCTION "protect_item_destination"();

COMMIT;
