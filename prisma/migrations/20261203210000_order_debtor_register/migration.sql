BEGIN;

CREATE TABLE "OrderDebt" (
    "orderId" TEXT NOT NULL,
    "customerName" TEXT NOT NULL,
    "phone" TEXT NOT NULL,
    "email" TEXT,
    "promisedDate" DATE NOT NULL,
    "recordedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrderDebt_pkey" PRIMARY KEY ("orderId"),
    CONSTRAINT "OrderDebt_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "OrderDebt_recordedAt_idx" ON "OrderDebt"("recordedAt");
ALTER TABLE "Payment" ADD COLUMN "terminalReference" TEXT;
CREATE UNIQUE INDEX "Payment_outletId_terminalReference_key" ON "Payment"("outletId", "terminalReference");

CREATE FUNCTION emit_order_debt_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE property_id text;
BEGIN
    SELECT x."propertyId" INTO property_id
    FROM "Order" o JOIN "Outlet" x ON x.id = o."outletId"
    WHERE o.id = NEW."orderId";
    INSERT INTO "OperationalEvent" ("id", "propertyId", audience, "entityType", "entityId", "eventType", "recordVersion")
    VALUES
      (gen_random_uuid()::text, property_id, 'OWNER_FINANCIAL', 'OrderDebt', NEW."orderId", TG_OP, 0),
      (gen_random_uuid()::text, property_id, 'MANAGER', 'OrderDebt', NEW."orderId", TG_OP, 0);
    RETURN NEW;
END $$;

CREATE TRIGGER order_debt_outbox AFTER INSERT OR UPDATE ON "OrderDebt"
FOR EACH ROW EXECUTE FUNCTION emit_order_debt_update();

COMMIT;
