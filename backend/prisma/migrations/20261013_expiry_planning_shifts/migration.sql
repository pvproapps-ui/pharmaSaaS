-- CreateEnum
CREATE TYPE "ShiftStatus" AS ENUM ('OPEN', 'CLOSED');

-- AlterTable
ALTER TABLE "branch_settings" ADD COLUMN     "coverDays" INTEGER NOT NULL DEFAULT 30,
ADD COLUMN     "purchaseBudget" DECIMAL(12,2),
ADD COLUMN     "safetyStockDays" INTEGER NOT NULL DEFAULT 7;

-- AlterTable
ALTER TABLE "medicines" ADD COLUMN     "minOrderQty" INTEGER;

-- AlterTable
ALTER TABLE "sale_returns" ADD COLUMN     "refundAmount" DECIMAL(12,2),
ADD COLUMN     "refundMode" TEXT;

-- AlterTable
ALTER TABLE "suppliers" ADD COLUMN     "leadTimeDays" INTEGER,
ADD COLUMN     "returnPolicyDays" INTEGER;

-- CreateTable
CREATE TABLE "cash_shifts" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" "ShiftStatus" NOT NULL DEFAULT 'OPEN',
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openingCash" DECIMAL(12,2) NOT NULL,
    "closedAt" TIMESTAMP(3),
    "cashSales" DECIMAL(12,2),
    "cashCollections" DECIMAL(12,2),
    "cashRefunds" DECIMAL(12,2),
    "cashExpenses" DECIMAL(12,2),
    "expectedCash" DECIMAL(12,2),
    "countedCash" DECIMAL(12,2),
    "variance" DECIMAL(12,2),
    "upiSales" DECIMAL(12,2),
    "cardSales" DECIMAL(12,2),
    "notes" TEXT,
    "closedById" TEXT,

    CONSTRAINT "cash_shifts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cash_shifts_branchId_openedAt_idx" ON "cash_shifts"("branchId", "openedAt");

-- CreateIndex
CREATE INDEX "cash_shifts_userId_status_idx" ON "cash_shifts"("userId", "status");

-- AddForeignKey
ALTER TABLE "cash_shifts" ADD CONSTRAINT "cash_shifts_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Past returns: what was refunded is not stored, so leave refundAmount empty (reports treat it as unknown)
