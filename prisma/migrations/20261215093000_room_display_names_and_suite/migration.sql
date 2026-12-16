BEGIN;

ALTER TABLE "Room" ADD COLUMN "displayName" TEXT;

INSERT INTO "RoomType" (id, "propertyId", name, "baseRateMinor")
SELECT 'suite-type-' || x."propertyId", x."propertyId", 'Suite', 5000000
FROM "Outlet" x
WHERE x.type = 'HOTEL'
  AND EXISTS (SELECT 1 FROM "Room" r WHERE r."outletId" = x.id AND r.number = '101')
ON CONFLICT ("propertyId", name) DO NOTHING;

INSERT INTO "Room" (id, "outletId", "roomTypeId", number)
SELECT 'suite-room-' || x.id, x.id, t.id, 'Suite'
FROM "Outlet" x
JOIN "RoomType" t ON t."propertyId" = x."propertyId" AND t.name = 'Suite'
WHERE x.type = 'HOTEL'
  AND EXISTS (SELECT 1 FROM "Room" r WHERE r."outletId" = x.id AND r.number = '101')
ON CONFLICT ("outletId", number) DO NOTHING;

COMMIT;
