-- AlterTable
ALTER TABLE "compositions" ADD COLUMN     "snomedId" TEXT;

-- AlterTable
ALTER TABLE "master_products" ADD COLUMN     "snomedId" TEXT,
ADD COLUMN     "source" TEXT NOT NULL DEFAULT 'manual';

-- CreateIndex
CREATE UNIQUE INDEX "compositions_snomedId_key" ON "compositions"("snomedId");

-- CreateIndex
CREATE UNIQUE INDEX "master_products_snomedId_key" ON "master_products"("snomedId");

