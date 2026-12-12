-- CreateTable
CREATE TABLE "supplier_products" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "medicineId" TEXT NOT NULL,
    "supplierCode" TEXT,
    "billName" TEXT,
    "lastPrice" DECIMAL(12,2),
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "bill_scans" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "filePath" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'READ',
    "result" JSONB,
    "warnings" JSONB,
    "error" TEXT,
    "purchaseId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "bill_scans_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "supplier_products_supplierId_billName_idx" ON "supplier_products"("supplierId", "billName");

-- CreateIndex
CREATE INDEX "supplier_products_supplierId_supplierCode_idx" ON "supplier_products"("supplierId", "supplierCode");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_products_supplierId_medicineId_key" ON "supplier_products"("supplierId", "medicineId");

-- CreateIndex
CREATE INDEX "bill_scans_branchId_createdAt_idx" ON "bill_scans"("branchId", "createdAt");

-- AddForeignKey
ALTER TABLE "supplier_products" ADD CONSTRAINT "supplier_products_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "bill_scans" ADD CONSTRAINT "bill_scans_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

