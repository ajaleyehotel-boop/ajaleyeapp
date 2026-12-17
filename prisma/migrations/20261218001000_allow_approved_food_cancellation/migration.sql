BEGIN;

CREATE OR REPLACE FUNCTION "protect_item_destination"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.destination IS DISTINCT FROM OLD.destination
     OR NEW."productId" IS DISTINCT FROM OLD."productId"
     OR (
       NEW.quantity IS DISTINCT FROM OLD.quantity
       AND NOT (
         OLD.destination = 'KITCHEN'
         AND OLD.quantity > 0
         AND NEW.quantity = 0
         AND NEW."totalMinor" = 0
         AND EXISTS (
           SELECT 1
           FROM "AuditLog" AS request
           JOIN "Order" AS ordered ON ordered.id = OLD."orderId"
           JOIN "Outlet" AS outlet ON outlet.id = ordered."outletId"
           WHERE request."propertyId" = outlet."propertyId"
             AND request."entityType" = 'Order'
             AND request."entityId" = ordered.id
             AND request.action = 'REQUEST_ORDER_EDIT'
             AND request.status = 'Pending'
             AND request.after #>> '{correction,change,itemId}' = OLD.id
             AND request.after #> '{correction,change,quantity}' = '0'::jsonb
         )
       )
     ) THEN
    RAISE EXCEPTION 'production order item snapshot is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

COMMIT;
