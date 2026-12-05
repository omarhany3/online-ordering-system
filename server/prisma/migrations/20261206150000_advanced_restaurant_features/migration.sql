CREATE TYPE "OptionGroupKind" AS ENUM ('VARIANT', 'CUSTOMIZATION');
CREATE TYPE "OptionGroupScope" AS ENUM ('ALL_PRODUCTS', 'SELECTED_PRODUCTS', 'SELECTED_CATEGORIES');
CREATE TYPE "OptionSelectionType" AS ENUM ('SINGLE', 'MULTIPLE');
CREATE TYPE "ReviewStatus" AS ENUM ('PENDING', 'PUBLISHED', 'REJECTED', 'HIDDEN');
CREATE TYPE "LoyaltyTransactionKind" AS ENUM ('EARN', 'REDEEM', 'REVERSAL', 'ADJUSTMENT');

CREATE TABLE "FeatureSetting" (
    "key" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "titleEn" TEXT NOT NULL,
    "titleAr" TEXT NOT NULL,
    "descriptionEn" TEXT NOT NULL,
    "descriptionAr" TEXT NOT NULL,
    "config" JSONB NOT NULL DEFAULT '{}',
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "FeatureSetting_pkey" PRIMARY KEY ("key")
);

CREATE TABLE "ProductOptionGroup" (
    "id" TEXT NOT NULL,
    "kind" "OptionGroupKind" NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "descriptionEn" TEXT,
    "descriptionAr" TEXT,
    "selectionType" "OptionSelectionType" NOT NULL DEFAULT 'SINGLE',
    "scope" "OptionGroupScope" NOT NULL DEFAULT 'ALL_PRODUCTS',
    "required" BOOLEAN NOT NULL DEFAULT false,
    "minSelections" INTEGER NOT NULL DEFAULT 0,
    "maxSelections" INTEGER NOT NULL DEFAULT 1,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProductOptionGroup_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "ProductOption" (
    "id" TEXT NOT NULL,
    "groupId" TEXT NOT NULL,
    "nameEn" TEXT NOT NULL,
    "nameAr" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL DEFAULT 0,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "displayOrder" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProductOption_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OptionGroupProduct" (
    "groupId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    CONSTRAINT "OptionGroupProduct_pkey" PRIMARY KEY ("groupId","productId")
);

CREATE TABLE "OptionGroupCategory" (
    "groupId" TEXT NOT NULL,
    "categoryId" TEXT NOT NULL,
    CONSTRAINT "OptionGroupCategory_pkey" PRIMARY KEY ("groupId","categoryId")
);

CREATE TABLE "OrderItemOptionSnapshot" (
    "id" TEXT NOT NULL,
    "orderItemId" TEXT NOT NULL,
    "optionId" TEXT,
    "kind" "OptionGroupKind" NOT NULL,
    "groupNameEn" TEXT NOT NULL,
    "groupNameAr" TEXT NOT NULL,
    "optionNameEn" TEXT NOT NULL,
    "optionNameAr" TEXT NOT NULL,
    "price" DECIMAL(10,2) NOT NULL,
    CONSTRAINT "OrderItemOptionSnapshot_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "OrderStatusHistory" (
    "id" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "actorId" TEXT,
    "status" "OrderStatus" NOT NULL,
    "actorRole" "Role",
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OrderStatusHistory_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "Favorite" (
    "userId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "Favorite_pkey" PRIMARY KEY ("userId","productId")
);

CREATE TABLE "ProductReview" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "rating" INTEGER,
    "comment" TEXT,
    "status" "ReviewStatus" NOT NULL DEFAULT 'PENDING',
    "adminResponse" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ProductReview_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "LoyaltyTransaction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "orderId" TEXT,
    "kind" "LoyaltyTransactionKind" NOT NULL,
    "points" INTEGER NOT NULL,
    "amount" DECIMAL(10,2),
    "reason" TEXT,
    "expiresAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LoyaltyTransaction_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Order" ADD COLUMN "loyaltyDiscountAmount" DECIMAL(10,2) NOT NULL DEFAULT 0;
ALTER TABLE "Order" ADD COLUMN "loyaltyPointsRedeemed" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN "customizationNotes" TEXT;

CREATE INDEX "ProductOptionGroup_kind_active_displayOrder_idx" ON "ProductOptionGroup"("kind","active","displayOrder");
CREATE INDEX "ProductOption_groupId_active_displayOrder_idx" ON "ProductOption"("groupId","active","displayOrder");
CREATE INDEX "OptionGroupProduct_productId_idx" ON "OptionGroupProduct"("productId");
CREATE INDEX "OptionGroupCategory_categoryId_idx" ON "OptionGroupCategory"("categoryId");
CREATE INDEX "OrderItemOptionSnapshot_orderItemId_idx" ON "OrderItemOptionSnapshot"("orderItemId");
CREATE INDEX "OrderItemOptionSnapshot_optionId_idx" ON "OrderItemOptionSnapshot"("optionId");
CREATE INDEX "OrderStatusHistory_orderId_createdAt_idx" ON "OrderStatusHistory"("orderId","createdAt");
CREATE INDEX "OrderStatusHistory_actorId_createdAt_idx" ON "OrderStatusHistory"("actorId","createdAt");
CREATE INDEX "Favorite_productId_createdAt_idx" ON "Favorite"("productId","createdAt");
CREATE UNIQUE INDEX "ProductReview_orderId_productId_userId_key" ON "ProductReview"("orderId","productId","userId");
CREATE INDEX "ProductReview_productId_status_createdAt_idx" ON "ProductReview"("productId","status","createdAt");
CREATE INDEX "ProductReview_userId_createdAt_idx" ON "ProductReview"("userId","createdAt");
CREATE UNIQUE INDEX "LoyaltyTransaction_orderId_kind_key" ON "LoyaltyTransaction"("orderId","kind");
CREATE INDEX "LoyaltyTransaction_userId_createdAt_idx" ON "LoyaltyTransaction"("userId","createdAt");
CREATE INDEX "LoyaltyTransaction_userId_expiresAt_idx" ON "LoyaltyTransaction"("userId","expiresAt");

ALTER TABLE "ProductOption" ADD CONSTRAINT "ProductOption_groupId_fkey"
    FOREIGN KEY ("groupId") REFERENCES "ProductOptionGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OptionGroupProduct" ADD CONSTRAINT "OptionGroupProduct_groupId_fkey"
    FOREIGN KEY ("groupId") REFERENCES "ProductOptionGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OptionGroupProduct" ADD CONSTRAINT "OptionGroupProduct_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OptionGroupCategory" ADD CONSTRAINT "OptionGroupCategory_groupId_fkey"
    FOREIGN KEY ("groupId") REFERENCES "ProductOptionGroup"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OptionGroupCategory" ADD CONSTRAINT "OptionGroupCategory_categoryId_fkey"
    FOREIGN KEY ("categoryId") REFERENCES "Category"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderItemOptionSnapshot" ADD CONSTRAINT "OrderItemOptionSnapshot_orderItemId_fkey"
    FOREIGN KEY ("orderItemId") REFERENCES "OrderItem"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderItemOptionSnapshot" ADD CONSTRAINT "OrderItemOptionSnapshot_optionId_fkey"
    FOREIGN KEY ("optionId") REFERENCES "ProductOption"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "OrderStatusHistory" ADD CONSTRAINT "OrderStatusHistory_actorId_fkey"
    FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "Favorite" ADD CONSTRAINT "Favorite_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ProductReview" ADD CONSTRAINT "ProductReview_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LoyaltyTransaction" ADD CONSTRAINT "LoyaltyTransaction_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "LoyaltyTransaction" ADD CONSTRAINT "LoyaltyTransaction_orderId_fkey"
    FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "FeatureSetting" ("key","titleEn","titleAr","descriptionEn","descriptionAr","config","updatedAt") VALUES
('product_variants','Product variants','أحجام وأنواع المنتجات','Offer size, portion, or style choices for products.','إتاحة خيارات الحجم أو الحصة أو طريقة التحضير للمنتجات.','{}'::jsonb,CURRENT_TIMESTAMP),
('meal_customization','Meal customization','تخصيص الوجبات','Let customers choose ingredients and add special instructions.','السماح للعملاء باختيار المكونات وإضافة تعليمات خاصة.','{"specialInstructionsEnabled":true,"specialInstructionsMaxLength":300}'::jsonb,CURRENT_TIMESTAMP),
('loyalty_points','Loyalty points','نقاط الولاء','Reward eligible completed orders and allow points to be redeemed.','مكافأة الطلبات المكتملة المؤهلة وإتاحة استبدال النقاط.','{"spendAmount":10,"pointsPerSpend":1,"minimumOrderAmount":0,"minimumRedeemPoints":100,"valuePerPoint":0.1,"maximumRedeemPointsPerOrder":1000,"combineWithCoupons":false,"eligibleStatuses":["DELIVERED"]}'::jsonb,CURRENT_TIMESTAMP),
('favorites','Favorites','المفضلة','Allow signed-in customers to save products for later.','السماح للعملاء المسجلين بحفظ المنتجات للرجوع إليها لاحقاً.','{"showOnCards":true,"showOnDetails":true}'::jsonb,CURRENT_TIMESTAMP),
('reorder','Reorder','إعادة الطلب','Let customers add a previous eligible order to their basket.','السماح للعملاء بإضافة طلب سابق مؤهل إلى السلة.','{"eligibleStatuses":["DELIVERED"],"showInOrderHistory":true}'::jsonb,CURRENT_TIMESTAMP),
('customer_reviews','Customer reviews','تقييمات العملاء','Collect and moderate reviews for products in completed orders.','جمع تقييمات المنتجات التي تم شراؤها ومراجعتها قبل النشر.','{"requireApproval":true,"allowRatings":true,"allowComments":true,"allowEdit":false,"allowDelete":false,"minimumCommentLength":0,"maximumCommentLength":2000,"eligibleStatuses":["DELIVERED"]}'::jsonb,CURRENT_TIMESTAMP),
('order_tracking','Order tracking','تتبع الطلب','Show order progress and status history to customers.','عرض تقدم الطلب وسجل حالته للعملاء.','{"statuses":[{"code":"PENDING","nameEn":"Pending","nameAr":"قيد الانتظار","visible":true,"displayOrder":0},{"code":"CONFIRMED","nameEn":"Confirmed","nameAr":"تم التأكيد","visible":true,"displayOrder":1},{"code":"PREPARING","nameEn":"Preparing","nameAr":"قيد التحضير","visible":true,"displayOrder":2},{"code":"READY","nameEn":"Ready","nameAr":"جاهز","visible":true,"displayOrder":3},{"code":"OUT_FOR_DELIVERY","nameEn":"Out for delivery","nameAr":"خرج للتوصيل","visible":true,"displayOrder":4},{"code":"DELIVERED","nameEn":"Delivered","nameAr":"تم التوصيل","visible":true,"displayOrder":5},{"code":"CANCELLED","nameEn":"Cancelled","nameAr":"ملغي","visible":true,"displayOrder":6}]}'::jsonb,CURRENT_TIMESTAMP);
