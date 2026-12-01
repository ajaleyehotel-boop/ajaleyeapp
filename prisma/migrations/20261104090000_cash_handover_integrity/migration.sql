-- Enforce the denormalized property and identity boundaries used by the
-- cash-handover services. Ordinary single-column foreign keys only prove that
-- each row exists; these constraint triggers prove that the rows belong to the
-- same handover and property.
CREATE FUNCTION "check_cash_handover_integrity"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  expected_property TEXT;
  expected_handover TEXT;
  expected_manager TEXT;
  expected_cashier TEXT;
BEGIN
  IF TG_TABLE_NAME = 'CashHandover' THEN
    SELECT o."propertyId" INTO expected_property
      FROM "Shift" s JOIN "Outlet" o ON o.id = s."outletId"
      WHERE s.id = NEW."shiftId";
    IF expected_property IS DISTINCT FROM NEW."propertyId"
       OR NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id = NEW."cashierId" AND u."propertyId" = NEW."propertyId")
       OR NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id = NEW."posAccountId" AND u."propertyId" = NEW."propertyId") THEN
      RAISE EXCEPTION 'cash handover property mismatch' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'CashHandoverAssignment' THEN
    IF NOT EXISTS (SELECT 1 FROM "CashHandover" h WHERE h.id = NEW."handoverId" AND h."propertyId" = NEW."propertyId")
       OR NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id = NEW."managerId" AND u."propertyId" = NEW."propertyId")
       OR NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id = NEW."assignedById" AND u."propertyId" = NEW."propertyId") THEN
      RAISE EXCEPTION 'cash handover assignment property mismatch' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'CashHandoverCount' THEN
    SELECT a."handoverId", a."managerId", h."propertyId"
      INTO expected_handover, expected_manager, expected_property
      FROM "CashHandoverAssignment" a JOIN "CashHandover" h ON h.id = a."handoverId"
      WHERE a.id = NEW."assignmentId";
    IF expected_handover IS DISTINCT FROM NEW."handoverId"
       OR expected_manager IS DISTINCT FROM NEW."managerId" THEN
      RAISE EXCEPTION 'cash handover count identity mismatch' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'CashHandoverAction' THEN
    SELECT a."handoverId", a."managerId", a."propertyId"
      INTO expected_handover, expected_manager, expected_property
      FROM "CashHandoverAssignment" a WHERE a.id = NEW."assignmentId";
    IF expected_handover IS DISTINCT FROM NEW."handoverId"
       OR expected_manager IS DISTINCT FROM NEW."actorId"
       OR expected_property IS DISTINCT FROM NEW."propertyId" THEN
      RAISE EXCEPTION 'cash handover request identity mismatch' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'CashHandoverReceipt' THEN
    SELECT a."handoverId", a."managerId" INTO expected_handover, expected_manager
      FROM "CashHandoverAssignment" a WHERE a.id = NEW."assignmentId";
    IF expected_handover IS DISTINCT FROM NEW."handoverId"
       OR expected_manager IS DISTINCT FROM NEW."managerId"
       OR NOT EXISTS (SELECT 1 FROM "CashHandoverCount" c WHERE c.id = NEW."countId" AND c."handoverId" = NEW."handoverId" AND c."assignmentId" = NEW."assignmentId" AND c."managerId" = NEW."managerId") THEN
      RAISE EXCEPTION 'cash handover receipt identity mismatch' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'CashHandoverResponse' THEN
    SELECT r."handoverId", r."propertyId", h."cashierId"
      INTO expected_handover, expected_property, expected_cashier
      FROM "CashHandoverAction" r JOIN "CashHandover" h ON h.id = r."handoverId"
      WHERE r.id = NEW."requestId";
    IF expected_handover IS DISTINCT FROM NEW."handoverId"
       OR expected_property IS DISTINCT FROM NEW."propertyId"
       OR expected_cashier IS DISTINCT FROM NEW."cashierId"
       OR expected_cashier IS DISTINCT FROM NEW."respondingEmployeeId" THEN
      RAISE EXCEPTION 'cash handover response identity mismatch' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "CashHandover_integrity"
BEFORE INSERT OR UPDATE ON "CashHandover"
FOR EACH ROW EXECUTE FUNCTION "check_cash_handover_integrity"();
CREATE TRIGGER "CashHandoverAssignment_integrity"
BEFORE INSERT OR UPDATE ON "CashHandoverAssignment"
FOR EACH ROW EXECUTE FUNCTION "check_cash_handover_integrity"();
CREATE TRIGGER "CashHandoverCount_integrity"
BEFORE INSERT OR UPDATE ON "CashHandoverCount"
FOR EACH ROW EXECUTE FUNCTION "check_cash_handover_integrity"();
CREATE TRIGGER "CashHandoverAction_integrity"
BEFORE INSERT OR UPDATE ON "CashHandoverAction"
FOR EACH ROW EXECUTE FUNCTION "check_cash_handover_integrity"();
CREATE TRIGGER "CashHandoverReceipt_integrity"
BEFORE INSERT OR UPDATE ON "CashHandoverReceipt"
FOR EACH ROW EXECUTE FUNCTION "check_cash_handover_integrity"();
CREATE TRIGGER "CashHandoverResponse_integrity"
BEFORE INSERT OR UPDATE ON "CashHandoverResponse"
FOR EACH ROW EXECUTE FUNCTION "check_cash_handover_integrity"();
