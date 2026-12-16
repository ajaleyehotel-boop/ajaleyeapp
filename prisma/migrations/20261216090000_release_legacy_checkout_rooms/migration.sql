-- Release rooms left in CLEANING by the old checkout workflow.
WITH latest_checkout AS (
    SELECT "roomId", MAX("actualCheckOutAt") AS departed_at
    FROM "Reservation"
    WHERE "status" = 'CHECKED_OUT' AND "actualCheckOutAt" IS NOT NULL
    GROUP BY "roomId"
)
UPDATE "Room" AS room
SET "status" = 'AVAILABLE', "version" = room."version" + 1
FROM latest_checkout AS checkout
WHERE room."id" = checkout."roomId"
  AND room."status" = 'CLEANING'
  AND NOT EXISTS (
      SELECT 1 FROM "Reservation" AS stay
      WHERE stay."roomId" = room."id" AND stay."status" = 'CHECKED_IN'
  )
  AND NOT EXISTS (
      SELECT 1 FROM "RoomServiceState" AS service
      WHERE service."roomId" = room."id"
        AND (service."maintenanceStatus" <> 'CLEAR'
          OR (service."updatedAt" >= checkout.departed_at AND service."readiness" <> 'READY'))
  );
