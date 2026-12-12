-- CreateEnum
CREATE TYPE "PendingSaleStatus" AS ENUM ('PENDING', 'CONFIRMED', 'DISCARDED');

-- CreateTable
CREATE TABLE "pending_sales" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "transcript" TEXT NOT NULL,
    "status" "PendingSaleStatus" NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT NOT NULL,
    "confirmedById" TEXT,
    "confirmedAt" TIMESTAMP(3),
    "saleId" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "pending_sales_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pending_sale_items" (
    "id" TEXT NOT NULL,
    "pendingSaleId" TEXT NOT NULL,
    "spokenText" TEXT NOT NULL,
    "medicineId" TEXT,
    "qty" INTEGER NOT NULL,
    "matchScore" DECIMAL(4,3),

    CONSTRAINT "pending_sale_items_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pending_sales_saleId_key" ON "pending_sales"("saleId");

-- CreateIndex
CREATE INDEX "pending_sales_branchId_status_createdAt_idx" ON "pending_sales"("branchId", "status", "createdAt");

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_confirmedById_fkey" FOREIGN KEY ("confirmedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_sales" ADD CONSTRAINT "pending_sales_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "sales"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_sale_items" ADD CONSTRAINT "pending_sale_items_pendingSaleId_fkey" FOREIGN KEY ("pendingSaleId") REFERENCES "pending_sales"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pending_sale_items" ADD CONSTRAINT "pending_sale_items_medicineId_fkey" FOREIGN KEY ("medicineId") REFERENCES "medicines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

