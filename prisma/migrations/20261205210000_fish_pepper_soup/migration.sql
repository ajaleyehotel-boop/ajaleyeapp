INSERT INTO "Product" (
  id, "propertyId", name, sku, category, "priceMinor", active, "productionClass"
)
SELECT
  'food-' || substr(md5(property.id || '|' || menu.sku), 1, 24),
  property.id,
  'Fish Pepper Soup',
  menu.sku,
  'Pepper soup and traditional delicacies',
  250000,
  true,
  'FOOD'::"ProductProductionClass"
FROM "Property" property
CROSS JOIN (
  SELECT 'MENU-' || upper(substr(md5('Pepper soup and traditional delicacies|Fish Pepper Soup'), 1, 20)) AS sku
) menu
WHERE NOT EXISTS (
  SELECT 1 FROM "Product" existing
  WHERE existing."propertyId" = property.id
    AND lower(existing.name) IN ('fish pepper soup', 'fish peppersoup')
    AND existing.sku <> menu.sku
)
ON CONFLICT ("propertyId", sku) DO UPDATE
SET "priceMinor" = EXCLUDED."priceMinor", active = true,
    "productionClass" = EXCLUDED."productionClass";
