INSERT INTO "Product" ("id", "propertyId", "name", "sku", "category", "priceMinor")
SELECT
  'amenity-' || md5(property."id" || '|' || amenity.sku),
  property."id", amenity.name, amenity.sku, 'Lodging supplies', 0
FROM "Property" property
CROSS JOIN (VALUES ('LODGING-SOAP', 'Guest soap'), ('LODGING-TOILET-ROLL', 'Toilet roll')) amenity(sku, name)
ON CONFLICT ("propertyId", "sku") DO NOTHING;
