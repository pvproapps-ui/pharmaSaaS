-- Split payments at the counter (e.g. part cash, part UPI)
CREATE TABLE "sale_tenders" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "mode" "SalePaymentMode" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "reference" TEXT,
    CONSTRAINT "sale_tenders_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "sale_tenders_saleId_idx" ON "sale_tenders"("saleId");
ALTER TABLE "sale_tenders" ADD CONSTRAINT "sale_tenders_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;
