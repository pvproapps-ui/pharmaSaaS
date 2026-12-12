-- AlterTable
ALTER TABLE "branch_settings" ADD COLUMN     "onboardedAt" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "language" TEXT NOT NULL DEFAULT 'en';

-- AlterTable
ALTER TABLE "medicines" ADD COLUMN     "barcode" TEXT;

-- CreateIndex
CREATE INDEX "medicines_branchId_barcode_idx" ON "medicines"("branchId", "barcode");

