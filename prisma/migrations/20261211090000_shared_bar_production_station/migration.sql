BEGIN;

-- Match drink production provenance to the shared service-station workflow.
-- Keep Kitchen station and original-order employee checks in place.
CREATE OR REPLACE FUNCTION "check_production_integrity"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  ticket_property TEXT;
  ticket_order TEXT;
  ticket_department "ProductionDepartment";
  ticket_outlet TEXT;
  order_staff TEXT;
  order_payment_point TEXT;
  item_order TEXT;
  item_product TEXT;
  item_destination TEXT;
  employee_property TEXT;
  employee_active BOOLEAN;
  shift_user TEXT;
  shift_property TEXT;
  shift_active BOOLEAN;
  station_property TEXT;
  station_active BOOLEAN;
  station_permissions TEXT[];
  station_staff_id TEXT;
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

  SELECT t."propertyId", t."orderId", t.department,
         o."outletId", o."staffId", o."intendedPaymentPoint"
    INTO ticket_property, ticket_order, ticket_department,
         ticket_outlet, order_staff, order_payment_point
    FROM "ProductionTicket" t
    LEFT JOIN "Order" o ON o.id = t."orderId"
    WHERE t.id = NEW."ticketId";
  SELECT "propertyId", active
    INTO employee_property, employee_active
    FROM "User" WHERE id = NEW."employeeId";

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
    SELECT "propertyId", active, permissions, "staffId"
      INTO station_property, station_active, station_permissions, station_staff_id
      FROM "User" WHERE id = NEW."stationAccountId";
    IF station_property IS DISTINCT FROM NEW."propertyId"
       OR station_active IS DISTINCT FROM TRUE
       OR employee_active IS DISTINCT FROM TRUE
       OR NEW."employeeId" IS NOT DISTINCT FROM NEW."stationAccountId"
       OR NEW."deviceId" IS NULL
       OR length(trim(NEW."deviceId")) = 0 THEN
      RAISE EXCEPTION 'production event station mismatch' USING ERRCODE = '23514';
    END IF;

    IF NEW.department = 'KITCHEN'::"ProductionDepartment" THEN
      IF NOT ('kitchen.station' = ANY(COALESCE(station_permissions, ARRAY[]::TEXT[]))) THEN
        RAISE EXCEPTION 'production event Kitchen station mismatch' USING ERRCODE = '23514';
      END IF;
    ELSIF NEW.department IN ('INDOOR_BAR'::"ProductionDepartment", 'LOUNGE'::"ProductionDepartment") THEN
      IF NOT ('pos.login' = ANY(COALESCE(station_permissions, ARRAY[]::TEXT[])))
         OR station_staff_id IS NULL
         OR station_staff_id NOT IN ('RCP-01', 'IBR-01', 'LNG-01')
         OR NEW."employeeId" IS DISTINCT FROM order_staff
         OR NOT EXISTS (
           SELECT 1 FROM "Outlet" x
           WHERE x.id = ticket_outlet
             AND x."propertyId" = NEW."propertyId"
             AND (
               x.type = 'HOTEL'::"OutletType"
               OR (NEW.department = 'INDOOR_BAR'::"ProductionDepartment" AND x.type = 'BAR'::"OutletType")
               OR (NEW.department = 'LOUNGE'::"ProductionDepartment" AND x.type = 'LOUNGE'::"OutletType")
             )
             AND (
               x.type = 'BAR'::"OutletType"
               OR order_payment_point = CASE station_staff_id
                 WHEN 'RCP-01' THEN 'RECEPTION'
                 WHEN 'IBR-01' THEN 'INDOOR_BAR'
                 WHEN 'LNG-01' THEN 'LOUNGE'
               END
               OR EXISTS (
                 SELECT 1 FROM "AuditLog" log
                 WHERE log."propertyId" = NEW."propertyId"
                   AND log."entityType" = 'Order' AND log."entityId" = ticket_order
                   AND log.action = 'CREATE_ORDER'
                   AND log."after"->>'posAccountId' = NEW."stationAccountId"
               )
             )
         )
         OR NOT EXISTS (
           SELECT 1 FROM "User" employee
           WHERE employee.id = NEW."employeeId"
             AND (
               (employee.role = 'STAFF'
                AND NOT (employee.permissions && ARRAY['pos.login','kitchen.station','car-wash.station','kitchen.record_production']::TEXT[]))
               OR EXISTS (
                 SELECT 1 FROM "UserOutlet" uo
                 WHERE uo."userId" = employee.id AND uo."outletId" = ticket_outlet
               )
             )
         ) THEN
        RAISE EXCEPTION 'production event POS station mismatch' USING ERRCODE = '23514';
      END IF;
    ELSE
      RAISE EXCEPTION 'production event station department mismatch' USING ERRCODE = '23514';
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

COMMIT;
