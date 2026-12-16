WITH room_plan(number, type_name) AS (
  VALUES
    ('101', 'Executive'), ('102', 'Executive'), ('103', 'Executive'),
    ('104', 'Executive'), ('105', 'Executive'), ('110', 'Executive'),
    ('111', 'Executive'), ('112', 'Executive'), ('113', 'Executive'),
    ('114', 'Executive'), ('115', 'Executive'),
    ('106', 'Standard'), ('107', 'Standard'), ('108', 'Standard'),
    ('109', 'Standard'), ('116', 'Standard'), ('117', 'Standard'),
    ('118', 'Standard')
)
UPDATE "Room" room
SET "roomTypeId" = room_type.id, "version" = room."version" + 1
FROM room_plan, "Outlet" outlet, "RoomType" room_type
WHERE room.number = room_plan.number
  AND room."outletId" = outlet.id
  AND outlet.type = 'HOTEL'
  AND room_type."propertyId" = outlet."propertyId"
  AND room_type.name = room_plan.type_name
  AND room."roomTypeId" IS DISTINCT FROM room_type.id;
