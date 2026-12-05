CREATE TYPE "CouponDiscountType" AS ENUM ('PERCENTAGE', 'FIXED_AMOUNT');

CREATE TABLE "DeliveryZone" (
  "id" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "threshold" DECIMAL(10,2) NOT NULL DEFAULT 500,
  "feeBelowThreshold" DECIMAL(10,2) NOT NULL DEFAULT 25,
  "feeAtOrAboveThreshold" DECIMAL(10,2) NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "DeliveryZone_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "DeliveryZone_threshold_nonnegative" CHECK ("threshold" >= 0),
  CONSTRAINT "DeliveryZone_fee_below_nonnegative" CHECK ("feeBelowThreshold" >= 0),
  CONSTRAINT "DeliveryZone_fee_above_nonnegative" CHECK ("feeAtOrAboveThreshold" >= 0)
);

CREATE UNIQUE INDEX "DeliveryZone_name_key" ON "DeliveryZone"("name");
CREATE INDEX "DeliveryZone_active_name_idx" ON "DeliveryZone"("active", "name");

CREATE TABLE "Coupon" (
  "id" TEXT NOT NULL,
  "code" TEXT NOT NULL,
  "discountType" "CouponDiscountType" NOT NULL,
  "discountValue" DECIMAL(10,2) NOT NULL,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "maxUses" INTEGER,
  "usedCount" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Coupon_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "Coupon_discount_positive" CHECK ("discountValue" > 0),
  CONSTRAINT "Coupon_percentage_max" CHECK ("discountType" <> 'PERCENTAGE' OR "discountValue" <= 100),
  CONSTRAINT "Coupon_usage_nonnegative" CHECK ("usedCount" >= 0),
  CONSTRAINT "Coupon_max_uses_positive" CHECK ("maxUses" IS NULL OR "maxUses" > 0)
);

CREATE UNIQUE INDEX "Coupon_code_key" ON "Coupon"("code");
CREATE INDEX "Coupon_active_expiresAt_idx" ON "Coupon"("active", "expiresAt");

ALTER TABLE "Order"
ADD COLUMN "deliveryZoneId" TEXT,
ADD COLUMN "discountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0,
ADD COLUMN "couponId" TEXT,
ADD COLUMN "couponCode" TEXT,
ADD COLUMN "couponUsageReleased" BOOLEAN NOT NULL DEFAULT FALSE;

CREATE INDEX "Order_deliveryZoneId_idx" ON "Order"("deliveryZoneId");
CREATE INDEX "Order_couponId_idx" ON "Order"("couponId");

ALTER TABLE "Order"
ADD CONSTRAINT "Order_deliveryZoneId_fkey"
FOREIGN KEY ("deliveryZoneId") REFERENCES "DeliveryZone"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Order"
ADD CONSTRAINT "Order_couponId_fkey"
FOREIGN KEY ("couponId") REFERENCES "Coupon"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "DeliveryZone" (
  "id", "name", "threshold", "feeBelowThreshold", "feeAtOrAboveThreshold", "active"
)
VALUES (
  gen_random_uuid()::text, 'Cairo', 500, 25, 0, TRUE
);
