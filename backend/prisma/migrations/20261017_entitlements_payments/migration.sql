-- AlterTable
ALTER TABLE "subscription_plans" ADD COLUMN     "entitlements" JSONB;

-- CreateTable
CREATE TABLE "subscription_payments" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "interval" "PlanInterval" NOT NULL,
    "baseAmount" DECIMAL(12,2) NOT NULL,
    "gstPercent" DECIMAL(5,2) NOT NULL,
    "gstAmount" DECIMAL(12,2) NOT NULL,
    "total" DECIMAL(12,2) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'INR',
    "gateway" TEXT NOT NULL DEFAULT 'razorpay',
    "orderId" TEXT NOT NULL,
    "paymentId" TEXT,
    "status" TEXT NOT NULL DEFAULT 'CREATED',
    "invoiceNo" TEXT,
    "subscriptionId" TEXT,
    "createdById" TEXT,
    "rawEvent" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMP(3),

    CONSTRAINT "subscription_payments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "subscription_payments_orderId_key" ON "subscription_payments"("orderId");

-- CreateIndex
CREATE INDEX "subscription_payments_branchId_createdAt_idx" ON "subscription_payments"("branchId", "createdAt");

-- AddForeignKey
ALTER TABLE "subscription_payments" ADD CONSTRAINT "subscription_payments_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- One gap-free invoice number series for PharmaSmart's own subscription invoices
CREATE SEQUENCE IF NOT EXISTS subscription_invoice_seq START 1;
