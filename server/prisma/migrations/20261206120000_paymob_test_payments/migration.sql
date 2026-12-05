CREATE TYPE "PaymobWebhookState" AS ENUM ('PENDING', 'SUCCESS', 'FAILURE');

ALTER TABLE "Payment"
ADD COLUMN "paymobIntentionId" TEXT,
ADD COLUMN "paymobOrderId" TEXT,
ADD COLUMN "paymobClientSecret" TEXT;

CREATE UNIQUE INDEX "Payment_paymobIntentionId_key" ON "Payment"("paymobIntentionId");
CREATE UNIQUE INDEX "Payment_paymobOrderId_key" ON "Payment"("paymobOrderId");

CREATE TABLE "PaymobWebhookEvent" (
  "id" TEXT NOT NULL,
  "transactionId" TEXT NOT NULL,
  "state" "PaymobWebhookState" NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "PaymobWebhookEvent_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymobWebhookEvent_transactionId_key" ON "PaymobWebhookEvent"("transactionId");
