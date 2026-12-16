INSERT INTO "RoomType" ("id", "propertyId", "name", "baseRateMinor")
SELECT 'roomtype-' || substr(md5(outlet."propertyId" || rates.name), 1, 20),
       outlet."propertyId", rates.name, rates.rate
FROM (SELECT DISTINCT "propertyId" FROM "Outlet" WHERE type = 'HOTEL') outlet
CROSS JOIN (VALUES ('Standard', 1000000), ('Executive', 2000000), ('Suite', 5000000)) rates(name, rate)
ON CONFLICT ("propertyId", "name") DO UPDATE SET "baseRateMinor" = EXCLUDED."baseRateMinor"
WHERE "RoomType"."baseRateMinor" = 0;
