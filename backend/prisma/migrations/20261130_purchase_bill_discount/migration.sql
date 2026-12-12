-- Invoice-level discount and round off on purchases (additive)
ALTER TABLE "purchases" ADD COLUMN "billDiscount" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "purchases" ADD COLUMN "roundOff" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "purchase_histories" ADD COLUMN "billDiscount" DECIMAL(12,2) NOT NULL DEFAULT 0;
