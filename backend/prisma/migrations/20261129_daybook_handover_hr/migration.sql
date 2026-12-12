-- CreateEnum
CREATE TYPE "HandoverStatus" AS ENUM ('PENDING', 'ACKNOWLEDGED', 'DISPUTED');

-- CreateEnum
CREATE TYPE "DayStatus" AS ENUM ('OPEN', 'CLOSED');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'HALF_DAY', 'PAID_LEAVE', 'UNPAID_LEAVE', 'HOLIDAY', 'WEEK_OFF');

-- CreateEnum
CREATE TYPE "AdvanceStatus" AS ENUM ('ACTIVE', 'CLOSED');

-- CreateEnum
CREATE TYPE "PayItemType" AS ENUM ('EARNING', 'DEDUCTION');

-- CreateEnum
CREATE TYPE "PayslipStatus" AS ENUM ('DRAFT', 'FINALIZED', 'PAID');

-- AlterTable
ALTER TABLE "cash_shifts" ADD COLUMN     "handoverAckAmount" DECIMAL(12,2),
ADD COLUMN     "handoverAckAt" TIMESTAMP(3),
ADD COLUMN     "handoverAckNotes" TEXT,
ADD COLUMN     "handoverAmount" DECIMAL(12,2),
ADD COLUMN     "handoverStatus" "HandoverStatus",
ADD COLUMN     "handoverToId" TEXT,
ADD COLUMN     "openedFromShiftId" TEXT;

-- AlterTable
ALTER TABLE "sales" ADD COLUMN     "paidAtSale" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "business_days" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "status" "DayStatus" NOT NULL DEFAULT 'OPEN',
    "openingBalance" DECIMAL(12,2) NOT NULL,
    "carriedForward" DECIMAL(12,2),
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "openedById" TEXT NOT NULL,
    "openingNotes" TEXT,
    "closedAt" TIMESTAMP(3),
    "closedById" TEXT,
    "summary" JSONB,
    "receipts" DECIMAL(12,2),
    "refunds" DECIMAL(12,2),
    "expenses" DECIMAL(12,2),
    "supplierPaid" DECIMAL(12,2),
    "closingBalance" DECIMAL(12,2),
    "actualClosing" DECIMAL(12,2),
    "variance" DECIMAL(12,2),
    "closingNotes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "business_days_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employee_profiles" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "designation" TEXT,
    "dateOfJoining" TEXT,
    "basicSalary" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "hra" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "otherAllowance" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "pfEnabled" BOOLEAN NOT NULL DEFAULT false,
    "esiEnabled" BOOLEAN NOT NULL DEFAULT false,
    "professionalTax" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "weeklyOff" INTEGER DEFAULT 0,
    "bankName" TEXT,
    "bankAccountNo" TEXT,
    "ifsc" TEXT,
    "pan" TEXT,
    "uan" TEXT,
    "esiNo" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "employee_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendances" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "date" TEXT NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "checkIn" TIMESTAMP(3),
    "checkOut" TIMESTAMP(3),
    "notes" TEXT,
    "markedById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_advances" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "issuedOn" TEXT NOT NULL,
    "reason" TEXT,
    "mode" TEXT NOT NULL DEFAULT 'CASH',
    "monthlyRecovery" DECIMAL(12,2) NOT NULL,
    "recovered" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "status" "AdvanceStatus" NOT NULL DEFAULT 'ACTIVE',
    "expenseId" TEXT,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salary_advances_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_adjustments" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "type" "PayItemType" NOT NULL,
    "label" TEXT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "createdById" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payslips" (
    "id" TEXT NOT NULL,
    "branchId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "status" "PayslipStatus" NOT NULL DEFAULT 'DRAFT',
    "daysInMonth" INTEGER NOT NULL,
    "paidDays" DECIMAL(5,1) NOT NULL,
    "lopDays" DECIMAL(5,1) NOT NULL,
    "attendance" JSONB NOT NULL,
    "earnings" JSONB NOT NULL,
    "deductions" JSONB NOT NULL,
    "advanceRecoveries" JSONB NOT NULL DEFAULT '[]',
    "grossEarnings" DECIMAL(12,2) NOT NULL,
    "totalDeductions" DECIMAL(12,2) NOT NULL,
    "netPay" DECIMAL(12,2) NOT NULL,
    "snapshot" JSONB NOT NULL,
    "generatedById" TEXT,
    "finalizedAt" TIMESTAMP(3),
    "finalizedById" TEXT,
    "paidAt" TIMESTAMP(3),
    "paidById" TEXT,
    "paymentMode" TEXT,
    "paymentRef" TEXT,
    "expenseId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "payslips_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "business_days_branchId_status_idx" ON "business_days"("branchId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "business_days_branchId_date_key" ON "business_days"("branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "employee_profiles_userId_key" ON "employee_profiles"("userId");

-- CreateIndex
CREATE INDEX "employee_profiles_branchId_idx" ON "employee_profiles"("branchId");

-- CreateIndex
CREATE INDEX "attendances_branchId_date_idx" ON "attendances"("branchId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "attendances_userId_date_key" ON "attendances"("userId", "date");

-- CreateIndex
CREATE INDEX "salary_advances_branchId_userId_status_idx" ON "salary_advances"("branchId", "userId", "status");

-- CreateIndex
CREATE INDEX "pay_adjustments_branchId_month_idx" ON "pay_adjustments"("branchId", "month");

-- CreateIndex
CREATE INDEX "payslips_branchId_month_idx" ON "payslips"("branchId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "payslips_userId_month_key" ON "payslips"("userId", "month");

-- CreateIndex
CREATE UNIQUE INDEX "cash_shifts_openedFromShiftId_key" ON "cash_shifts"("openedFromShiftId");

-- CreateIndex
CREATE INDEX "cash_shifts_handoverToId_handoverStatus_idx" ON "cash_shifts"("handoverToId", "handoverStatus");

-- AddForeignKey
ALTER TABLE "business_days" ADD CONSTRAINT "business_days_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employee_profiles" ADD CONSTRAINT "employee_profiles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendances" ADD CONSTRAINT "attendances_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendances" ADD CONSTRAINT "attendances_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_advances" ADD CONSTRAINT "salary_advances_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_advances" ADD CONSTRAINT "salary_advances_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_adjustments" ADD CONSTRAINT "pay_adjustments_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_adjustments" ADD CONSTRAINT "pay_adjustments_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_branchId_fkey" FOREIGN KEY ("branchId") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payslips" ADD CONSTRAINT "payslips_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Backfill: what was taken at the counter for existing invoices.
-- paidAmount = paid at billing + later collections − refunds, so undo those.
-- Collections that settled several bills at once (no saleId) cannot be attributed
-- and stay in paidAmount; this only affects day-book figures for past dates.
UPDATE "sales" s SET "paidAtSale" = GREATEST(0, LEAST(s."totalAmount", s."paidAmount" + COALESCE(rr.ref, 0) - COALESCE(pp.amt, 0)))
FROM (SELECT id FROM "sales") base
LEFT JOIN (SELECT "saleId", SUM(COALESCE("refundAmount", 0)) AS ref FROM "sale_returns" GROUP BY 1) rr ON rr."saleId" = base.id
LEFT JOIN (SELECT "saleId", SUM("amount") AS amt FROM "sale_payments" WHERE "saleId" IS NOT NULL GROUP BY 1) pp ON pp."saleId" = base.id
WHERE s.id = base.id;
