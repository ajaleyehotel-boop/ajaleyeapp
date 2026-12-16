INSERT INTO "RoomType" ("id", "propertyId", "name", "baseRateMinor")
SELECT 'roomtype-' || substr(md5(property.id || 'Suite'), 1, 20), property.id, 'Suite', 0
FROM "Property" property
ON CONFLICT ("propertyId", "name") DO NOTHING;

INSERT INTO "Room" ("id", "outletId", "roomTypeId", "number", "status", "version")
SELECT 'room-' || substr(md5(outlet.id || '119'), 1, 24), outlet.id, suite.id, '119', 'AVAILABLE', 0
FROM "Outlet" outlet
JOIN "RoomType" suite ON suite."propertyId" = outlet."propertyId" AND suite.name = 'Suite'
WHERE outlet.type = 'HOTEL'
  AND NOT EXISTS (
    SELECT 1 FROM "Room" room
    WHERE room."outletId" = outlet.id AND room."roomTypeId" = suite.id
  )
ON CONFLICT ("outletId", "number") DO UPDATE
SET "roomTypeId" = EXCLUDED."roomTypeId", "version" = "Room"."version" + 1;
