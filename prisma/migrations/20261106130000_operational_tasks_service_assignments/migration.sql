CREATE TYPE "OperationalTaskType" AS ENUM ('ORDER_FOLLOW_UP', 'KITCHEN_FOLLOW_UP', 'BAR_FOLLOW_UP', 'LOUNGE_FOLLOW_UP', 'HOUSEKEEPING', 'MAINTENANCE', 'ROOM_READINESS', 'GUEST_REQUEST', 'LAUNDRY_FOLLOW_UP', 'LAUNDRY_INCIDENT', 'HALL_SETUP', 'HALL_SERVICE');
CREATE TYPE "OperationalTaskStatus" AS ENUM ('OPEN', 'ASSIGNED', 'ACKNOWLEDGED', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED');
CREATE TYPE "OperationalTaskPriority" AS ENUM ('LOW', 'NORMAL', 'HIGH', 'URGENT');
CREATE TYPE "ServiceAssignmentStatus" AS ENUM ('REQUESTED', 'ACCEPTED', 'REVOKED', 'CANCELLED');

CREATE TABLE "OperationalTask" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "type" "OperationalTaskType" NOT NULL,
  "status" "OperationalTaskStatus" NOT NULL DEFAULT 'OPEN',
  "title" TEXT NOT NULL,
  "note" TEXT,
  "serviceArea" TEXT NOT NULL,
  "assignedDepartment" TEXT,
  "priority" "OperationalTaskPriority" NOT NULL DEFAULT 'NORMAL',
  "roomId" TEXT,
  "reservationId" TEXT,
  "laundryOrderId" TEXT,
  "hallBookingId" TEXT,
  "orderId" TEXT,
  "orderItemId" TEXT,
  "assignedToId" TEXT,
  "createdById" TEXT NOT NULL,
  "dueAt" TIMESTAMP(3),
  "completedAt" TIMESTAMP(3),
  "acknowledgedAt" TIMESTAMP(3),
  "startedAt" TIMESTAMP(3),
  "cancelledAt" TIMESTAMP(3),
  "reviewedAt" TIMESTAMP(3),
  "cancellationReason" TEXT,
  "version" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "OperationalTask_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OperationalTaskEvent" (
  "id" TEXT NOT NULL,
  "taskId" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "action" TEXT NOT NULL,
  "note" TEXT,
  "fromStatus" "OperationalTaskStatus",
  "toStatus" "OperationalTaskStatus",
  "idempotencyKey" TEXT,
  "payloadHash" TEXT,
  "verificationRef" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "OperationalTaskEvent_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Order" ADD COLUMN "currentServiceEmployeeId" TEXT;

CREATE TABLE "ServiceAssignment" (
  "id" TEXT NOT NULL,
  "propertyId" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "previousEmployeeId" TEXT,
  "receivingEmployeeId" TEXT NOT NULL,
  "requestedById" TEXT NOT NULL,
  "approvedById" TEXT,
  "reason" TEXT NOT NULL,
  "status" "ServiceAssignmentStatus" NOT NULL DEFAULT 'REQUESTED',
  "acceptedAt" TIMESTAMP(3),
  "idempotencyKey" TEXT NOT NULL,
  "payloadHash" TEXT NOT NULL,
  "acceptanceIdempotencyKey" TEXT,
  "acceptancePayloadHash" TEXT,
  "verificationRef" TEXT,
  "version" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ServiceAssignment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "OperationalTaskEvent_verificationRef_key" ON "OperationalTaskEvent"("verificationRef");
CREATE UNIQUE INDEX "OperationalTaskEvent_actorId_idempotencyKey_key" ON "OperationalTaskEvent"("actorId", "idempotencyKey");
CREATE INDEX "OperationalTask_propertyId_status_dueAt_idx" ON "OperationalTask"("propertyId", "status", "dueAt");
CREATE INDEX "OperationalTask_assignedToId_status_dueAt_idx" ON "OperationalTask"("assignedToId", "status", "dueAt");
CREATE INDEX "OperationalTask_hallBookingId_status_idx" ON "OperationalTask"("hallBookingId", "status");
CREATE INDEX "OperationalTask_propertyId_serviceArea_status_dueAt_idx" ON "OperationalTask"("propertyId", "serviceArea", "status", "dueAt");
CREATE INDEX "OperationalTaskEvent_taskId_createdAt_idx" ON "OperationalTaskEvent"("taskId", "createdAt");
CREATE UNIQUE INDEX "ServiceAssignment_requestedById_idempotencyKey_key" ON "ServiceAssignment"("requestedById", "idempotencyKey");
CREATE UNIQUE INDEX "ServiceAssignment_receivingEmployeeId_acceptanceIdempotencyKey_key" ON "ServiceAssignment"("receivingEmployeeId", "acceptanceIdempotencyKey");
CREATE UNIQUE INDEX "ServiceAssignment_verificationRef_key" ON "ServiceAssignment"("verificationRef");
CREATE INDEX "ServiceAssignment_propertyId_status_createdAt_idx" ON "ServiceAssignment"("propertyId", "status", "createdAt");
CREATE INDEX "ServiceAssignment_receivingEmployeeId_status_createdAt_idx" ON "ServiceAssignment"("receivingEmployeeId", "status", "createdAt");
CREATE UNIQUE INDEX "ServiceAssignment_one_active_order_idx" ON "ServiceAssignment"("orderId") WHERE "status" IN ('REQUESTED', 'ACCEPTED');

ALTER TABLE "OperationalTask" ADD CONSTRAINT "OperationalTask_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OperationalTask" ADD CONSTRAINT "OperationalTask_roomId_fkey" FOREIGN KEY ("roomId") REFERENCES "Room"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OperationalTask" ADD CONSTRAINT "OperationalTask_reservationId_fkey" FOREIGN KEY ("reservationId") REFERENCES "Reservation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OperationalTask" ADD CONSTRAINT "OperationalTask_laundryOrderId_fkey" FOREIGN KEY ("laundryOrderId") REFERENCES "LaundryOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OperationalTask" ADD CONSTRAINT "OperationalTask_hallBookingId_fkey" FOREIGN KEY ("hallBookingId") REFERENCES "HallBooking"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OperationalTask" ADD CONSTRAINT "OperationalTask_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OperationalTask" ADD CONSTRAINT "OperationalTask_orderItemId_fkey" FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OperationalTask" ADD CONSTRAINT "OperationalTask_assignedToId_fkey" FOREIGN KEY ("assignedToId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OperationalTask" ADD CONSTRAINT "OperationalTask_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "OperationalTaskEvent" ADD CONSTRAINT "OperationalTaskEvent_taskId_fkey" FOREIGN KEY ("taskId") REFERENCES "OperationalTask"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OperationalTaskEvent" ADD CONSTRAINT "OperationalTaskEvent_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Order" ADD CONSTRAINT "Order_currentServiceEmployeeId_fkey" FOREIGN KEY ("currentServiceEmployeeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ServiceAssignment" ADD CONSTRAINT "ServiceAssignment_propertyId_fkey" FOREIGN KEY ("propertyId") REFERENCES "Property"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ServiceAssignment" ADD CONSTRAINT "ServiceAssignment_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ServiceAssignment" ADD CONSTRAINT "ServiceAssignment_previousEmployeeId_fkey" FOREIGN KEY ("previousEmployeeId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ServiceAssignment" ADD CONSTRAINT "ServiceAssignment_receivingEmployeeId_fkey" FOREIGN KEY ("receivingEmployeeId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ServiceAssignment" ADD CONSTRAINT "ServiceAssignment_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "ServiceAssignment" ADD CONSTRAINT "ServiceAssignment_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE OR REPLACE FUNCTION check_operational_task_integrity() RETURNS trigger AS $$
BEGIN
  IF NEW."orderId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "Order" o JOIN "Outlet" x ON x.id=o."outletId" WHERE o.id=NEW."orderId" AND x."propertyId"=NEW."propertyId"
  ) THEN RAISE EXCEPTION 'task order property mismatch' USING ERRCODE='23514'; END IF;
  IF NEW."orderItemId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "OrderItem" i JOIN "Order" o ON o.id=i."orderId" JOIN "Outlet" x ON x.id=o."outletId"
    WHERE i.id=NEW."orderItemId" AND x."propertyId"=NEW."propertyId" AND (NEW."orderId" IS NULL OR o.id=NEW."orderId")
  ) THEN RAISE EXCEPTION 'task item property mismatch' USING ERRCODE='23514'; END IF;
  IF NEW."assignedToId" IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM "User" u WHERE u.id=NEW."assignedToId" AND u."propertyId"=NEW."propertyId" AND u.active=true AND NOT ('pos.login'=ANY(u.permissions))
  ) THEN RAISE EXCEPTION 'task assignee property mismatch' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id=NEW."createdById" AND u."propertyId"=NEW."propertyId")
  THEN RAISE EXCEPTION 'task creator property mismatch' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "OperationalTask_integrity" BEFORE INSERT OR UPDATE ON "OperationalTask"
FOR EACH ROW EXECUTE FUNCTION check_operational_task_integrity();

CREATE OR REPLACE FUNCTION protect_operational_task_event() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'task history is append-only' USING ERRCODE='23514';
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "OperationalTaskEvent_append_only" BEFORE UPDATE OR DELETE ON "OperationalTaskEvent"
FOR EACH ROW EXECUTE FUNCTION protect_operational_task_event();

CREATE OR REPLACE FUNCTION check_service_assignment_integrity() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "Order" o JOIN "Outlet" x ON x.id=o."outletId" WHERE o.id=NEW."orderId" AND x."propertyId"=NEW."propertyId"
  ) THEN RAISE EXCEPTION 'service assignment order property mismatch' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id=NEW."receivingEmployeeId" AND u."propertyId"=NEW."propertyId" AND u.active=true AND NOT ('pos.login'=ANY(u.permissions)))
  THEN RAISE EXCEPTION 'service receiver property mismatch' USING ERRCODE='23514'; END IF;
  IF NEW."previousEmployeeId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id=NEW."previousEmployeeId" AND u."propertyId"=NEW."propertyId")
  THEN RAISE EXCEPTION 'previous service employee property mismatch' USING ERRCODE='23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "User" u WHERE u.id=NEW."requestedById" AND u."propertyId"=NEW."propertyId")
  THEN RAISE EXCEPTION 'service requester property mismatch' USING ERRCODE='23514'; END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;

CREATE TRIGGER "ServiceAssignment_integrity" BEFORE INSERT OR UPDATE ON "ServiceAssignment"
FOR EACH ROW EXECUTE FUNCTION check_service_assignment_integrity();
