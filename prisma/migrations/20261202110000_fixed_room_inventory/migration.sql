WITH room_types(name) AS (
  VALUES ('Standard'), ('Executive'), ('Suite')
)
INSERT INTO "RoomType" (id, "propertyId", name, "baseRateMinor")
SELECT 'roomtype-' || substr(md5(property.id || room_types.name), 1, 20), property.id, room_types.name, 0
FROM "Property" property CROSS JOIN room_types
ON CONFLICT ("propertyId", name) DO NOTHING;

WITH room_plan(number, type_name) AS (
  VALUES
    ('101','Standard'),('102','Standard'),('103','Standard'),('104','Standard'),
    ('105','Standard'),('106','Standard'),('107','Standard'),('108','Standard'),
    ('109','Executive'),('110','Executive'),('111','Executive'),('112','Executive'),
    ('113','Executive'),('114','Executive'),('115','Executive'),('116','Executive'),
    ('117','Executive'),('118','Executive'),('119','Suite')
)
INSERT INTO "Room" (id, "outletId", "roomTypeId", number, status, version)
SELECT
  'room-' || substr(md5(outlet.id || room_plan.number), 1, 24),
  outlet.id,
  room_type.id,
  room_plan.number,
  'AVAILABLE'::"RoomStatus",
  0
FROM "Outlet" outlet
INNER JOIN room_plan ON true
INNER JOIN "RoomType" room_type
  ON room_type."propertyId" = outlet."propertyId" AND room_type.name = room_plan.type_name
WHERE outlet.type = 'HOTEL'
ON CONFLICT ("outletId", number) DO UPDATE SET "roomTypeId" = EXCLUDED."roomTypeId";
