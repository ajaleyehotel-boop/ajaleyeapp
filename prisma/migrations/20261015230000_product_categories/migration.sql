ALTER TABLE "Product" ADD COLUMN "category" TEXT NOT NULL DEFAULT 'Other';
CREATE INDEX "Product_propertyId_category_idx" ON "Product"("propertyId", "category");
