ALTER TYPE "PaymobWebhookState" ADD VALUE 'REFUNDED';
ALTER TYPE "LoyaltyTransactionKind" ADD VALUE 'REFUND';

ALTER TABLE "OrderStatusHistory"
ADD COLUMN "isBaseline" BOOLEAN NOT NULL DEFAULT false;

INSERT INTO "OrderStatusHistory" (
    "id",
    "orderId",
    "actorId",
    "status",
    "actorRole",
    "isBaseline",
    "createdAt"
)
SELECT
    gen_random_uuid()::text,
    o."id",
    NULL,
    o."status",
    NULL,
    true,
    CURRENT_TIMESTAMP
FROM "Order" AS o
WHERE NOT EXISTS (
    SELECT 1
    FROM "OrderStatusHistory" AS history
    WHERE history."orderId" = o."id"
);
