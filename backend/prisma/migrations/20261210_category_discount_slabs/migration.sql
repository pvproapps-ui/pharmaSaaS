-- Third product category for discount slabs: general (non-medicine) products
ALTER TYPE "ProductType" ADD VALUE IF NOT EXISTS 'GENERAL';

-- What a supplier deals in (fallback category for its medicines)
ALTER TABLE "suppliers" ADD COLUMN "productType" "ProductType";

-- Automatic category discount slabs (off until the pharmacy switches them on)
ALTER TABLE "branch_settings" ADD COLUMN "autoDiscountEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "branch_settings" ADD COLUMN "discountSlabs" JSONB;
