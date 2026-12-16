UPDATE "CarWashService" AS bicycle
SET "name" = 'Motorcycle'
WHERE LOWER(bicycle."name") = 'bicycle'
  AND NOT EXISTS (
    SELECT 1 FROM "CarWashService" AS motorcycle
    WHERE motorcycle."propertyId" = bicycle."propertyId" AND LOWER(motorcycle."name") = 'motorcycle'
  );

UPDATE "CarWashService" AS bicycle
SET "active" = false
WHERE LOWER(bicycle."name") = 'bicycle'
  AND EXISTS (
    SELECT 1 FROM "CarWashService" AS motorcycle
    WHERE motorcycle."propertyId" = bicycle."propertyId" AND LOWER(motorcycle."name") = 'motorcycle'
      AND motorcycle."active" = true
  );
