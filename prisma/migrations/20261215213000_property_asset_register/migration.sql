CREATE TABLE "PropertyAsset" (
  "id" TEXT PRIMARY KEY,
  "propertyId" TEXT NOT NULL REFERENCES "Property"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "category" TEXT,
  "unit" TEXT NOT NULL,
  "tag" TEXT,
  "notes" TEXT
);
CREATE UNIQUE INDEX "PropertyAsset_propertyId_tag_key" ON "PropertyAsset"("propertyId", "tag");
CREATE INDEX "PropertyAsset_propertyId_name_idx" ON "PropertyAsset"("propertyId", "name");

CREATE TABLE "AssetBalance" (
  "id" TEXT PRIMARY KEY,
  "assetId" TEXT NOT NULL REFERENCES "PropertyAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "location" TEXT NOT NULL,
  "condition" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL CHECK ("quantity" >= 0),
  "version" INTEGER NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX "AssetBalance_assetId_location_condition_key" ON "AssetBalance"("assetId", "location", "condition");

CREATE TABLE "AssetMovement" (
  "id" TEXT PRIMARY KEY,
  "assetId" TEXT NOT NULL REFERENCES "PropertyAsset"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "actorName" TEXT NOT NULL,
  "actorId" TEXT NOT NULL,
  "kind" TEXT NOT NULL,
  "fromLocation" TEXT,
  "toLocation" TEXT NOT NULL,
  "fromCondition" TEXT,
  "toCondition" TEXT NOT NULL,
  "quantity" INTEGER NOT NULL,
  "beforeCount" INTEGER,
  "afterCount" INTEGER,
  "reason" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "AssetMovement_assetId_createdAt_idx" ON "AssetMovement"("assetId", "createdAt");
