-- Billed and free quantities on purchase lines may be half packs ("4.5 + 0.5 free"); stock stays in whole packs
ALTER TABLE "purchase_histories" ALTER COLUMN "qty" SET DATA TYPE DOUBLE PRECISION;
ALTER TABLE "purchase_histories" ALTER COLUMN "freeQty" SET DATA TYPE DOUBLE PRECISION;
