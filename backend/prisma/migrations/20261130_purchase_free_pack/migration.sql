-- Free / scheme quantity kept separately on purchase lines; pack label on medicines (additive)
ALTER TABLE "purchase_histories" ADD COLUMN "freeQty" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "medicines" ADD COLUMN "packSize" TEXT;
