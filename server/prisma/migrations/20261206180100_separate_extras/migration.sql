CREATE TYPE "ExtraScope" AS ENUM ('ALL_PRODUCTS', 'SELECTED_PRODUCTS', 'SELECTED_CATEGORIES');

CREATE TABLE "ExtraSettings" (
    "id" TEXT NOT NULL DEFAULT 'global',
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ExtraSettings_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Extra" (
    "id" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "descriptionEn" TEXT,
    "descriptionAr" TEXT,
    "categoryNameEn" TEXT NOT NULL DEFAULT 'Other',
    "categoryNameAr" TEXT NOT NULL DEFAULT 'أخرى',
    "price" DECIMAL(10,2) NOT NULL,
    "imageUrl" TEXT,
    "scope" "ExtraScope" NOT NULL DEFAULT 'ALL_PRODUCTS',
    "active" BOOLEAN NOT NULL DEFAULT true,
    "available" BOOLEAN NOT NULL DEFAULT true,
    "inventoryMode" "InventoryMode" NOT NULL DEFAULT 'ALWAYS_AVAILABLE',
    "stock" INTEGER NOT NULL DEFAULT 0,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Extra_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ExtraProduct" (
    "extraId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    CONSTRAINT "ExtraProduct_pkey" PRIMARY KEY ("extraId","productId")
);

CREATE TABLE "ExtraCategory" (
    "extraId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    CONSTRAINT "ExtraCategory_pkey" PRIMARY KEY ("extraId","categoryId")
);

CREATE TABLE "OrderItemExtraSnapshot" (
    "id" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "extraId" TEXT,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    "quantity" INTEGER NOT NULL,
    "stockDeducted" BOOLEAN NOT NULL DEFAULT false,
    CONSTRAINT "OrderItemExtraSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Extra_scope_active_available_displayOrder_idx" ON "Extra"("scope","active","available","displayOrder");
CREATE INDEX "Extra_categoryNameEn_displayOrder_idx" ON "Extra"("categoryNameEn","displayOrder");
CREATE INDEX "ExtraProduct_productId_idx" ON "ExtraProduct"("productId");
CREATE INDEX "ExtraCategory_categoryId_idx" ON "ExtraCategory"("categoryId");
CREATE INDEX "OrderItemExtraSnapshot_orderItemId_idx" ON "OrderItemExtraSnapshot"("orderItemId");
CREATE INDEX "OrderItemExtraSnapshot_extraId_idx" ON "OrderItemExtraSnapshot"("extraId");
CREATE INDEX "OrderItemExtraSnapshot_extraId_stockDeducted_idx" ON "OrderItemExtraSnapshot"("extraId","stockDeducted");

ALTER TABLE "ExtraProduct" ADD CONSTRAINT "ExtraProduct_extraId_fkey"
    FOREIGN KEY ("extraId") REFERENCES "Extra"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExtraProduct" ADD CONSTRAINT "ExtraProduct_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExtraCategory" ADD CONSTRAINT "ExtraCategory_extraId_fkey"
    FOREIGN KEY ("extraId") REFERENCES "Extra"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ExtraCategory" ADD CONSTRAINT "ExtraCategory_categoryId_fkey"
    FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderItemExtraSnapshot" ADD CONSTRAINT "OrderItemExtraSnapshot_orderItemId_fkey"
    FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderItemExtraSnapshot" ADD CONSTRAINT "OrderItemExtraSnapshot_extraId_fkey"
    FOREIGN KEY ("extraId") REFERENCES "Extra"("id") ON DELETE SET NULL ON UPDATE CASCADE;
