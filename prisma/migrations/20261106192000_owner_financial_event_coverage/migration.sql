CREATE FUNCTION emit_outlet_financial_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE property_id text;
BEGIN
  SELECT "propertyId" INTO property_id FROM "Outlet" WHERE id=NEW."outletId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion") VALUES
    (gen_random_uuid()::text,property_id,'OWNER_FINANCIAL',TG_TABLE_NAME,NEW.id,TG_OP,0),
    (gen_random_uuid()::text,property_id,'OWNER_OPERATIONAL',TG_TABLE_NAME,NEW.id,TG_OP,0);
  RETURN NEW;
END $$;
CREATE TRIGGER cash_movement_outbox AFTER INSERT OR UPDATE ON "CashMovement" FOR EACH ROW EXECUTE FUNCTION emit_outlet_financial_update();

CREATE FUNCTION emit_refund_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE property_id text;
BEGIN
  SELECT x."propertyId" INTO property_id FROM "Order" o JOIN "Outlet" x ON x.id=o."outletId" WHERE o.id=NEW."orderId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion") VALUES
    (gen_random_uuid()::text,property_id,'OWNER_FINANCIAL','Refund',NEW.id,TG_OP,0),
    (gen_random_uuid()::text,property_id,'OWNER_OPERATIONAL','Refund',NEW.id,TG_OP,0),
    (gen_random_uuid()::text,property_id,'MANAGER','Refund',NEW.id,'SETTLEMENT_STATUS_CHANGED',0);
  RETURN NEW;
END $$;
CREATE TRIGGER refund_outbox AFTER INSERT ON "Refund" FOR EACH ROW EXECUTE FUNCTION emit_refund_update();

CREATE FUNCTION emit_receipt_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetOutletId") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_FINANCIAL','GoodsReceipt',NEW.id,TG_OP,0,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','GoodsReceipt',NEW.id,TG_OP,0,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','GoodsReceipt',NEW.id,'QUANTITY_STATUS_CHANGED',0,NEW."outletId");
  RETURN NEW;
END $$;
CREATE TRIGGER goods_receipt_outbox AFTER INSERT OR UPDATE ON "GoodsReceipt" FOR EACH ROW EXECUTE FUNCTION emit_receipt_update();

CREATE FUNCTION emit_purchase_order_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetOutletId") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_FINANCIAL','PurchaseOrder',NEW.id,TG_OP,0,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','PurchaseOrder',NEW.id,TG_OP,0,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','PurchaseOrder',NEW.id,'QUANTITY_STATUS_CHANGED',0,NEW."outletId");
  RETURN NEW;
END $$;
CREATE TRIGGER purchase_order_outbox AFTER INSERT OR UPDATE ON "PurchaseOrder" FOR EACH ROW EXECUTE FUNCTION emit_purchase_order_update();

CREATE FUNCTION emit_stock_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE property_id text;
BEGIN
  SELECT "propertyId" INTO property_id FROM "Outlet" WHERE id=NEW."outletId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetEmployeeId","targetOutletId") VALUES
    (gen_random_uuid()::text,property_id,'STAFF','StockMovement',NEW.id,TG_OP,0,NEW."staffId",NEW."outletId"),
    (gen_random_uuid()::text,property_id,'MANAGER','StockMovement',NEW.id,TG_OP,0,NULL,NEW."outletId"),
    (gen_random_uuid()::text,property_id,'OWNER_OPERATIONAL','StockMovement',NEW.id,TG_OP,0,NULL,NULL);
  RETURN NEW;
END $$;
CREATE TRIGGER stock_movement_outbox AFTER INSERT ON "StockMovement" FOR EACH ROW EXECUTE FUNCTION emit_stock_update();
