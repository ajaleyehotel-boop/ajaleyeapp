ALTER TYPE "DiscrepancyRule" ADD VALUE IF NOT EXISTS 'INGREDIENT_EARLY_STOCKOUT';

ALTER TABLE "InventoryItem"
  ADD COLUMN "portionProductIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "portionsPerUnit" DECIMAL(14,6),
  ADD COLUMN "alertPercentage" INTEGER,
  ADD COLUMN "expectedPortions" DECIMAL(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN "servedPortions" DECIMAL(18,6) NOT NULL DEFAULT 0,
  ADD COLUMN "portionAlertSent" BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN "yieldRun" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "StockMovement"
  ADD COLUMN "purchaseCostMinor" BIGINT,
  ADD COLUMN "countedQuantity" DECIMAL(14,3);

CREATE INDEX "InventoryItem_portionProductIds_gin" ON "InventoryItem" USING GIN ("portionProductIds");

WITH ingredients(name, code, unit) AS (VALUES
  ('Vegetables','VEGETABLES','kg'), ('Rice','RICE','kg'), ('Pepper','PEPPER','kg'),
  ('Egusi (melon seeds)','EGUSI','kg'), ('Cassava flour','CASSAVA-FLOUR','kg'), ('Yam flour','YAM-FLOUR','kg'),
  ('Semo','SEMO','kg'), ('Fresh yam tubers','YAM-TUBERS','tuber'), ('Poundo yam flour','POUNDO-YAM-FLOUR','kg'),
  ('Beans','BEANS','kg'), ('Garri','GARRI','kg'), ('Fresh meat','FRESH-MEAT','kg'),
  ('Chicken','CHICKEN','kg'), ('Custard powder','CUSTARD-POWDER','kg')
), seeded_products AS (
  INSERT INTO "Product" (id, "propertyId", name, sku, category, "priceMinor")
  SELECT 'ingredient-' || md5(property.id || '|' || ingredients.code), property.id, ingredients.name,
    'INGREDIENT-' || ingredients.code, 'Kitchen ingredients', 0
  FROM "Property" property CROSS JOIN ingredients
  ON CONFLICT ("propertyId", sku) DO UPDATE SET sku = EXCLUDED.sku
  RETURNING id, "propertyId", sku
)
INSERT INTO "InventoryItem" (id, "outletId", "productId", unit)
SELECT 'ingredient-stock-' || md5(outlet.id || '|' || product.id), outlet.id, product.id, ingredients.unit
FROM seeded_products product
JOIN ingredients ON product.sku = 'INGREDIENT-' || ingredients.code
JOIN "Outlet" outlet ON outlet."propertyId" = product."propertyId" AND outlet.type = 'RESTAURANT'
ON CONFLICT ("outletId", "productId") DO NOTHING;
