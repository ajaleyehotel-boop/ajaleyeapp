CREATE EXTENSION IF NOT EXISTS btree_gist;

DO $$ BEGIN CREATE TYPE "RoomReadinessStatus" AS ENUM ('READY','CLEANING_REQUIRED','CLEANING','INSPECTION_REQUIRED','OUT_OF_SERVICE'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN CREATE TYPE "LaundryEventType" AS ENUM ('RECEIVED','ITEM_COUNT_CONFIRMED','PROCESSING_STARTED','READY','DELIVERED','INCIDENT'); EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE "Reservation" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "HallBooking" ADD COLUMN "holdExpiresAt" TIMESTAMP(3);
ALTER TABLE "HallBooking" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "HallBooking" ADD COLUMN "createdById" TEXT;
ALTER TABLE "HallBooking" ADD COLUMN "confirmedById" TEXT;
ALTER TABLE "LaundryOrder" ADD COLUMN "version" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "Reservation" ADD CONSTRAINT "Reservation_no_active_room_overlap"
  EXCLUDE USING gist (
    "roomId" WITH =,
    tsrange("checkInAt", "checkOutAt", '[)') WITH &&
  ) WHERE (status IN ('PENDING','CONFIRMED','CHECKED_IN'));

ALTER TABLE "HallBooking" ADD CONSTRAINT "HallBooking_no_blocking_overlap"
  EXCLUDE USING gist (
    "hallId" WITH =,
    tsrange("startsAt", "endsAt", '[)') WITH &&
  ) WHERE (status IN ('TENTATIVE','CONFIRMED'));

CREATE TABLE "HallBookingEvent" (
  "id" TEXT PRIMARY KEY,
  "bookingId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "fromStatus" "HallBookingStatus",
  "toStatus" "HallBookingStatus",
  "note" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "HallBookingEvent_bookingId_fkey" FOREIGN KEY ("bookingId") REFERENCES "HallBooking"("id") ON DELETE CASCADE,
  CONSTRAINT "HallBookingEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX "HallBookingEvent_actorId_idempotencyKey_key" ON "HallBookingEvent"("actorId","idempotencyKey");
CREATE INDEX "HallBookingEvent_bookingId_createdAt_idx" ON "HallBookingEvent"("bookingId","createdAt");

CREATE TABLE "LaundryServiceRate" (
  "id" TEXT PRIMARY KEY,
  "propertyId" TEXT NOT NULL,
  "service" "LaundryService" NOT NULL,
  "itemName" TEXT NOT NULL,
  "unitPriceMinor" BIGINT NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "version" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "LaundryServiceRate_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE,
  CONSTRAINT "LaundryServiceRate_positive_price" CHECK ("unitPriceMinor" >= 0)
);
CREATE UNIQUE INDEX "LaundryServiceRate_propertyId_service_itemName_key" ON "LaundryServiceRate"("propertyId","service","itemName");
CREATE INDEX "LaundryServiceRate_propertyId_active_service_idx" ON "LaundryServiceRate"("propertyId","active","service");

CREATE TABLE "LaundryOrderItem" (
  "id" TEXT PRIMARY KEY,
  "laundryOrderId" TEXT NOT NULL,
  "serviceRateId" TEXT NOT NULL,
  "itemNameSnapshot" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "unitPriceMinor" BIGINT NOT NULL,
  "totalMinor" BIGINT NOT NULL,
  CONSTRAINT "LaundryOrderItem_laundryOrderId_fkey" FOREIGN KEY ("laundryOrderId") REFERENCES "LaundryOrder"("id") ON DELETE CASCADE,
  CONSTRAINT "LaundryOrderItem_serviceRateId_fkey" FOREIGN KEY ("serviceRateId") REFERENCES "LaundryServiceRate"("id") ON DELETE RESTRICT,
  CONSTRAINT "LaundryOrderItem_positive_quantity" CHECK (quantity > 0),
  CONSTRAINT "LaundryOrderItem_snapshot_total" CHECK ("totalMinor" = "unitPriceMinor" * quantity)
);
CREATE INDEX "LaundryOrderItem_laundryOrderId_idx" ON "LaundryOrderItem"("laundryOrderId");

CREATE TABLE "LaundryEvent" (
  "id" TEXT PRIMARY KEY,
  "laundryOrderId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "type" "LaundryEventType" NOT NULL,
  "itemCount" INTEGER,
  "note" TEXT,
  "idempotencyKey" TEXT,
  "payloadHash" TEXT,
  "verificationRef" TEXT,
  "version" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "LaundryEvent_laundryOrderId_fkey" FOREIGN KEY ("laundryOrderId") REFERENCES "LaundryOrder"("id") ON DELETE CASCADE,
  CONSTRAINT "LaundryEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX "LaundryEvent_actorId_idempotencyKey_key" ON "LaundryEvent"("actorId","idempotencyKey");
CREATE UNIQUE INDEX "LaundryEvent_verificationRef_key" ON "LaundryEvent"("verificationRef");

CREATE TABLE "RoomServiceState" (
  "roomId" TEXT PRIMARY KEY,
  "readiness" "RoomReadinessStatus" NOT NULL DEFAULT 'READY',
  "housekeepingStatus" TEXT NOT NULL DEFAULT 'CLEAR',
  "maintenanceStatus" TEXT NOT NULL DEFAULT 'CLEAR',
  "updatedById" TEXT,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 0,
  CONSTRAINT "RoomServiceState_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE
);

CREATE TABLE "RoomServiceEvent" (
  "id" TEXT PRIMARY KEY,
  "roomId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "taskId" TEXT,
  "readiness" "RoomReadinessStatus" NOT NULL,
  "housekeeping" TEXT NOT NULL,
  "maintenance" TEXT NOT NULL,
  "note" TEXT,
  "idempotencyKey" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "verificationRef" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RoomServiceEvent_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "RoomServiceState"("roomId") ON DELETE CASCADE,
  CONSTRAINT "RoomServiceEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT
);
CREATE UNIQUE INDEX "RoomServiceEvent_actorId_idempotencyKey_key" ON "RoomServiceEvent"("actorId","idempotencyKey");
CREATE UNIQUE INDEX "RoomServiceEvent_verificationRef_key" ON "RoomServiceEvent"("verificationRef");
CREATE INDEX "RoomServiceEvent_roomId_createdAt_idx" ON "RoomServiceEvent"("roomId","createdAt");

CREATE FUNCTION reject_property_history_mutation() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'PROPERTY_SERVICE_HISTORY_IS_APPEND_ONLY' USING ERRCODE='23514'; END $$;
CREATE TRIGGER hall_booking_event_append_only BEFORE UPDATE OR DELETE ON "HallBookingEvent" FOR EACH ROW EXECUTE FUNCTION reject_property_history_mutation();
CREATE TRIGGER laundry_event_append_only BEFORE UPDATE OR DELETE ON "LaundryEvent" FOR EACH ROW EXECUTE FUNCTION reject_property_history_mutation();
CREATE TRIGGER room_service_event_append_only BEFORE UPDATE OR DELETE ON "RoomServiceEvent" FOR EACH ROW EXECUTE FUNCTION reject_property_history_mutation();

CREATE FUNCTION emit_hall_booking_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","requiredPermission") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','HallBooking',NEW.id,TG_OP,NEW.version,'hall.booking.manage'),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','HallBooking',NEW.id,TG_OP,NEW.version,NULL);
  RETURN NEW;
END $$;
CREATE TRIGGER hall_booking_outbox AFTER INSERT OR UPDATE ON "HallBooking" FOR EACH ROW EXECUTE FUNCTION emit_hall_booking_update();

CREATE FUNCTION emit_laundry_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetDepartment") VALUES
    (gen_random_uuid()::text,NEW."propertyId",'MANAGER','LaundryOrder',NEW.id,TG_OP,NEW.version,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'OWNER_OPERATIONAL','LaundryOrder',NEW.id,TG_OP,NEW.version,NULL),
    (gen_random_uuid()::text,NEW."propertyId",'STAFF','LaundryOrder',NEW.id,TG_OP,NEW.version,'LAUNDRY');
  RETURN NEW;
END $$;
CREATE TRIGGER laundry_order_outbox AFTER INSERT OR UPDATE ON "LaundryOrder" FOR EACH ROW EXECUTE FUNCTION emit_laundry_update();

CREATE FUNCTION emit_room_state_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE property_id text; outlet_id text;
BEGIN
  SELECT x."propertyId",r."outletId" INTO property_id,outlet_id FROM "Room" r JOIN "Outlet" x ON x.id=r."outletId" WHERE r.id=NEW."roomId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetOutletId") VALUES
    (gen_random_uuid()::text,property_id,'MANAGER','RoomServiceState',NEW."roomId",TG_OP,NEW.version,NULL),
    (gen_random_uuid()::text,property_id,'OWNER_OPERATIONAL','RoomServiceState',NEW."roomId",TG_OP,NEW.version,NULL),
    (gen_random_uuid()::text,property_id,'STAFF','RoomServiceState',NEW."roomId",TG_OP,NEW.version,outlet_id);
  RETURN NEW;
END $$;
CREATE TRIGGER room_state_outbox AFTER INSERT OR UPDATE ON "RoomServiceState" FOR EACH ROW EXECUTE FUNCTION emit_room_state_update();

CREATE FUNCTION emit_reservation_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE property_id text; outlet_id text;
BEGIN
  SELECT x."propertyId",r."outletId" INTO property_id,outlet_id FROM "Room" r JOIN "Outlet" x ON x.id=r."outletId" WHERE r.id=NEW."roomId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetOutletId") VALUES
    (gen_random_uuid()::text,property_id,'MANAGER','Reservation',NEW.id,TG_OP,NEW.version,NULL),
    (gen_random_uuid()::text,property_id,'OWNER_OPERATIONAL','Reservation',NEW.id,TG_OP,NEW.version,NULL),
    (gen_random_uuid()::text,property_id,'STAFF','Reservation',NEW.id,TG_OP,NEW.version,outlet_id);
  RETURN NEW;
END $$;
CREATE TRIGGER reservation_outbox AFTER INSERT OR UPDATE ON "Reservation" FOR EACH ROW EXECUTE FUNCTION emit_reservation_update();

CREATE FUNCTION emit_room_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE property_id text;
BEGIN
  SELECT "propertyId" INTO property_id FROM "Outlet" WHERE id=NEW."outletId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion","targetOutletId") VALUES
    (gen_random_uuid()::text,property_id,'MANAGER','Room',NEW.id,TG_OP,NEW.version,NULL),
    (gen_random_uuid()::text,property_id,'OWNER_OPERATIONAL','Room',NEW.id,TG_OP,NEW.version,NULL),
    (gen_random_uuid()::text,property_id,'STAFF','Room',NEW.id,TG_OP,NEW.version,NEW."outletId");
  RETURN NEW;
END $$;
CREATE TRIGGER room_outbox AFTER UPDATE ON "Room" FOR EACH ROW EXECUTE FUNCTION emit_room_update();

CREATE FUNCTION emit_hall_payment_update() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE property_id text; booking_version integer;
BEGIN
  SELECT "propertyId",version INTO property_id,booking_version FROM "HallBooking" WHERE id=NEW."hallBookingId";
  INSERT INTO "OperationalEvent"("id","propertyId",audience,"entityType","entityId","eventType","recordVersion") VALUES
    (gen_random_uuid()::text,property_id,'OWNER_FINANCIAL','HallPayment',NEW.id,TG_OP,booking_version),
    (gen_random_uuid()::text,property_id,'OWNER_OPERATIONAL','HallPayment',NEW.id,'CLEARANCE_STATUS_CHANGED',booking_version),
    (gen_random_uuid()::text,property_id,'MANAGER','HallPayment',NEW.id,'CLEARANCE_STATUS_CHANGED',booking_version);
  RETURN NEW;
END $$;
CREATE TRIGGER hall_payment_outbox AFTER INSERT ON "HallPayment" FOR EACH ROW EXECUTE FUNCTION emit_hall_payment_update();
