ALTER TABLE "Product"
ADD COLUMN "costPriceMinor" BIGINT NOT NULL DEFAULT 0,
ADD COLUMN "packageSize" INTEGER NOT NULL DEFAULT 1;

WITH latest_cost AS (
  SELECT DISTINCT ON (gri."productId")
    gri."productId",
    CASE
      WHEN gri."unitsPerPackage" > 0
      THEN ROUND(gri."purchaseCostMinor" / gri."unitsPerPackage")::BIGINT
      ELSE 0
    END AS "unitCostMinor"
  FROM "GoodsReceiptItem" gri
  INNER JOIN "GoodsReceipt" gr ON gr.id = gri."goodsReceiptId"
  ORDER BY gri."productId", gr."receivedAt" DESC, gr."createdAt" DESC
)
UPDATE "Product" product
SET "costPriceMinor" = latest_cost."unitCostMinor"
FROM latest_cost
WHERE product.id = latest_cost."productId";

WITH drinks(name, sku, pack_size, cost_naira, retail_naira) AS (
  VALUES
    ('Orijin Bitters','DRINK-ORIJIN-BITTERS',24,21000,1500),('Trophy','DRINK-TROPHY',12,8500,1100),('Goldberg','DRINK-GOLDBERG',12,9500,1200),('Hero','DRINK-HERO',12,9000,1300),
    ('Heineken','DRINK-HEINEKEN',12,14000,1500),('Black Trophy','DRINK-BLACK-TROPHY',12,11000,1500),('Budweiser','DRINK-BUDWEISER',12,13000,1600),('33','DRINK-33',12,9800,1300),
    ('Maltina','DRINK-MALTINA',12,5300,800),('Desperado','DRINK-DESPERADO',20,23000,1400),('Water','DRINK-WATER',12,1700,300),('Climax','DRINK-CLIMAX',12,8000,500),
    ('Tiger','DRINK-TIGER',20,17000,1000),('Fayrouz','DRINK-FAYROUZ',24,11500,800),('Gulder','DRINK-GULDER',12,13100,1300),('Star Radler','DRINK-STAR-RADLER',20,13400,1000),
    ('Orijin','DRINK-ORIJIN',12,10300,1300),('Smirnoff Ice','DRINK-SMIRNOFF-ICE',12,16500,1800),('Medium Stout','DRINK-MEDIUM-STOUT',18,19200,1300),('Eagle Stout','DRINK-EAGLE-STOUT',12,9500,1200),
    ('Fearless','DRINK-FEARLESS',12,4000,700),('Hollandia Small','DRINK-HOLLANDIA-SMALL',10,10000,1500),('Big Legend','DRINK-BIG-LEGEND',12,12500,1500),('Malta Guinness','DRINK-MALTA-GUINNESS',24,14000,800),
    ('Williams','DRINK-WILLIAMS',12,12000,1000),('Small Ice Pineapple','DRINK-SMALL-ICE-PINEAPPLE',24,900,1500),('Small Ice DB','DRINK-SMALL-ICE-DB',24,19800,1200),('Star','DRINK-STAR',12,1000,750),
    ('Ace/Bitter','DRINK-ACE-BITTER',24,1000,700),('Climax Can','DRINK-CLIMAX-CAN',24,1000,400),('Medium Legend','DRINK-MEDIUM-LEGEND',20,17500,1200),('Better Malt','DRINK-BETTER-MALT',24,1000,500),
    ('Hollandia Yoghurt','DRINK-HOLLANDIA-YOGHURT',10,16500,2500),('Black Goldberg','DRINK-BLACK-GOLDBERG',20,14000,1000),('Flying Fish','DRINK-FLYING-FISH',20,14000,1500),('Monster Can','DRINK-MONSTER-CAN',24,1500,1500),
    ('Predator','DRINK-PREDATOR',12,5300,800),('5Alive','DRINK-5ALIVE',6,7000,2000),('Black Bullet','DRINK-BLACK-BULLET',24,28000,2000),('Chivita','DRINK-CHIVITA',10,15000,2300),
    ('Zag','DRINK-ZAG',24,1000,700),('Big Ben','DRINK-BIG-BEN',24,1000,800),('Lacoco','DRINK-LACOCO',24,10500,900),('Coco Samba','DRINK-COCO-SAMBA',48,14500,800),
    ('D General','DRINK-D-GENERAL',24,9400,700),('Super Commando','DRINK-SUPER-COMMANDO',12,3200,500)
)
INSERT INTO "Product" (id, "propertyId", name, sku, category, "costPriceMinor", "packageSize", "priceMinor", active, "productionClass")
SELECT 'drink-' || substr(md5(property.id || drinks.sku),1,24), property.id, drinks.name, drinks.sku, 'Drinks', drinks.cost_naira * 100, drinks.pack_size, drinks.retail_naira * 100, true, 'DRINK'::"ProductProductionClass"
FROM "Property" property CROSS JOIN drinks
ON CONFLICT ("propertyId", sku) DO UPDATE SET name=EXCLUDED.name, category='Drinks', "costPriceMinor"=EXCLUDED."costPriceMinor", "packageSize"=EXCLUDED."packageSize", "priceMinor"=EXCLUDED."priceMinor", active=true, "productionClass"='DRINK'::"ProductProductionClass";
