ALTER TABLE "Addon"
ADD COLUMN "inventoryMode" "InventoryMode" NOT NULL DEFAULT 'ALWAYS_AVAILABLE',
ADD COLUMN "stock" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "OrderItemAddon"
ADD COLUMN "quantity" INTEGER NOT NULL DEFAULT 1,
ADD COLUMN "stockDeducted" BOOLEAN NOT NULL DEFAULT false;

UPDATE "OrderItemAddon" AS snapshot
SET "quantity" = item."quantity"
FROM "OrderItem" AS item
WHERE snapshot."orderItemId" = item."id";

CREATE INDEX "OrderItemAddon_addonId_stockDeducted_idx"
ON "OrderItemAddon"("addonId", "stockDeducted");
