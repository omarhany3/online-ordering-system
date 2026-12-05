CREATE TYPE "InventoryMode" AS ENUM ('TRACK_STOCK', 'ALWAYS_AVAILABLE');

ALTER TABLE "Product"
ADD COLUMN "inventoryMode" "InventoryMode" NOT NULL DEFAULT 'TRACK_STOCK',
ADD CONSTRAINT "Product_stock_nonnegative_check" CHECK ("stock" >= 0);

ALTER TABLE "OrderItem"
ADD COLUMN "stockDeducted" BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE "OrderItem"
ALTER COLUMN "stockDeducted" SET DEFAULT FALSE;
