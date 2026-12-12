import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId, dateRange } from '../utils/branch.utils';
import { Prisma } from '@prisma/client';


export const getSalesReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { from, to, customerId, payStatus, paymentMode, page = '1', limit = '100' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (customerId) where.customerId = customerId;
    if (payStatus) where.payStatus = payStatus;
    if (paymentMode) where.paymentMode = paymentMode;
    if (from || to) {
      where.createdAt = {};
      if (from) (where.createdAt as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.createdAt as Record<string, unknown>).lte = dateRange(undefined, to)!.lte;
    }

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [sales, totals] = await Promise.all([
      prisma.sale.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true } },
          details: {
            include: { medicine: { select: { productName: true } } },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.sale.aggregate({
        where: { ...where, status: 'COMPLETED' },
        _sum: {
          totalAmount: true, paidAmount: true, dueAmount: true,
          totalDiscount: true, cgstAmount: true, sgstAmount: true, igstAmount: true, taxableAmount: true,
        },
        _count: true,
      }),
    ]);

    return res.json({ success: true, data: { sales, totals } });
  } catch (err) {
    return next(err);
  }
};

export const getPurchaseReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { from, to, supplierId, page = '1', limit = '100' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (supplierId) where.supplierId = supplierId;
    if (from || to) {
      where.purchaseDate = {};
      if (from) (where.purchaseDate as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.purchaseDate as Record<string, unknown>).lte = dateRange(undefined, to)!.lte;
    }

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [purchases, totals] = await Promise.all([
      prisma.purchase.findMany({
        where,
        include: { supplier: { select: { id: true, name: true } }, histories: { include: { medicine: { select: { productName: true } } } } },
        orderBy: { purchaseDate: 'desc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.purchase.aggregate({
        where,
        _sum: { grandTotal: true, totalDiscount: true, cgstAmount: true, sgstAmount: true },
        _count: true,
      }),
    ]);

    return res.json({ success: true, data: { purchases, totals } });
  } catch (err) {
    return next(err);
  }
};

export const getStockReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { status, supplierId, category } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (supplierId) where.supplierId = supplierId;
    if (category) where.category = category;
    if (status === 'low') where.instock = { gt: 0, lte: 10 };
    if (status === 'out') where.instock = 0;
    if (status === 'expired') where.expireDate = { lt: new Date() };
    if (status === 'expiring') where.expireDate = { lte: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), gte: new Date() };

    const medicines = await prisma.medicine.findMany({
      where,
      include: { supplier: { select: { id: true, name: true } }, rack: true },
      orderBy: { productName: 'asc' },
    });

    return res.json({ success: true, data: medicines });
  } catch (err) {
    return next(err);
  }
};

const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Profit & Loss report — returns netted out, profit measured before GST */
export const getProfitLossReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    return res.json({ success: true, data: await computeProfitLoss(getBranchId(req), dateRange(req.query.from, req.query.to)) });
  } catch (err) {
    return next(err);
  }
};

/** Shared by the API and the assistant */
export async function computeProfitLoss(branchId: string, range?: { gte?: Date; lte?: Date }) {
    const fromSql = range?.gte ? Prisma.sql`AND s."createdAt" >= ${range.gte}` : Prisma.empty;
    const toSql = range?.lte ? Prisma.sql`AND s."createdAt" <= ${range.lte}` : Prisma.empty;
    const rFromSql = range?.gte ? Prisma.sql`AND r."returnDate" >= ${range.gte}` : Prisma.empty;
    const rToSql = range?.lte ? Prisma.sql`AND r."returnDate" <= ${range.lte}` : Prisma.empty;

    const [salesData, cogs, returns, returnedCost, purchasesData] = await Promise.all([
      prisma.sale.aggregate({
        where: { branchId, status: 'COMPLETED', ...(range ? { createdAt: range } : {}) },
        _sum: { totalAmount: true, totalDiscount: true, cgstAmount: true, sgstAmount: true, igstAmount: true, taxableAmount: true, paidAmount: true, dueAmount: true },
        _count: true,
      }),
      prisma.$queryRaw<Array<{ total_cost: unknown }>>`
        SELECT COALESCE(SUM(COALESCE(sd."suppRate", 0) * sd."qty"), 0) AS total_cost
        FROM sale_details sd JOIN sales s ON sd."saleId" = s."id"
        WHERE s."branchId" = ${branchId} AND s."status" = 'COMPLETED' ${fromSql} ${toSql}`,
      prisma.saleReturn.aggregate({
        where: { branchId, ...(range ? { returnDate: range } : {}) },
        _sum: { totalAmount: true, totalDeduction: true },
        _count: true,
      }),
      // Cost of returned units, valued at the average cost on the original invoice
      prisma.$queryRaw<Array<{ cost: unknown; tax: unknown }>>`
        SELECT COALESCE(SUM(rd."qty" * avgc.unit_cost), 0) AS cost,
               COALESCE(SUM(rd."total" * avgc.tax_share), 0) AS tax
        FROM sale_return_details rd
        JOIN sale_returns r ON rd."returnId" = r."id"
        JOIN LATERAL (
          SELECT SUM(COALESCE(sd."suppRate", 0) * sd."qty") / NULLIF(SUM(sd."qty"), 0) AS unit_cost,
                 SUM(COALESCE(sd."cgstAmount", 0) + COALESCE(sd."sgstAmount", 0) + COALESCE(sd."igstAmount", 0)) / NULLIF(SUM(sd."totalPrice"), 0) AS tax_share
          FROM sale_details sd WHERE sd."saleId" = r."saleId" AND sd."medicineId" = rd."medicineId"
        ) avgc ON TRUE
        WHERE r."branchId" = ${branchId} ${rFromSql} ${rToSql}`,
      prisma.purchase.aggregate({
        where: { branchId, ...(range ? { purchaseDate: range } : {}) },
        _sum: { grandTotal: true },
        _count: true,
      }),
    ]);
    const expenses = await prisma.expense.groupBy({
      by: ['category'],
      where: { branchId, ...(range ? { date: range } : {}) },
      _sum: { amount: true },
    });
    const totalExpenses = expenses.reduce((t, e) => t + n(e._sum.amount), 0);

    // Stock losses the ledger recorded in the period, at cost
    const losses = await prisma.stockMovement.groupBy({
      by: ['type'],
      where: { branchId, type: { in: ['WRITE_OFF', 'ADJUSTMENT', 'COUNT'] }, ...(range ? { createdAt: range } : {}) },
      _sum: { value: true },
    });
    const lossOf = (type: string) => -n(losses.find((l) => l.type === type)?._sum.value);
    const writeOffLoss = lossOf('WRITE_OFF');
    // Adjustments and counts can go either way; a positive figure is a net loss
    const adjustmentLoss = lossOf('ADJUSTMENT') + lossOf('COUNT');

    const grossSales = n(salesData._sum.totalAmount);
    const returnsAmount = n(returns._sum.totalAmount) + n(returns._sum.totalDeduction);
    const revenue = grossSales - returnsAmount;
    const outputGst = n(salesData._sum.cgstAmount) + n(salesData._sum.sgstAmount) + n(salesData._sum.igstAmount) - n(returnedCost[0]?.tax);
    const netRevenue = revenue - outputGst;
    const costOfGoods = n(cogs[0]?.total_cost) - n(returnedCost[0]?.cost);
    const grossProfit = netRevenue - costOfGoods;

    return {
        grossSales: r2(grossSales),
        returns: r2(returnsAmount),
        returnCount: returns._count,
        revenue: r2(revenue),
        totalGst: r2(outputGst),
        netRevenue: r2(netRevenue),
        costOfGoods: r2(costOfGoods),
        grossProfit: r2(grossProfit),
        grossProfitMargin: netRevenue > 0 ? ((grossProfit / netRevenue) * 100).toFixed(2) : '0.00',
        expenses: r2(totalExpenses),
        expensesByCategory: expenses.map((e) => ({ category: e.category, amount: r2(n(e._sum.amount)) })),
        writeOffLoss: r2(writeOffLoss),
        adjustmentLoss: r2(adjustmentLoss),
        netProfit: r2(grossProfit - totalExpenses - writeOffLoss - adjustmentLoss),
        netProfitMargin: netRevenue > 0 ? (((grossProfit - totalExpenses - writeOffLoss - adjustmentLoss) / netRevenue) * 100).toFixed(2) : '0.00',
        basis: 'Net profit = gross profit − expenses entered in PharmaSmart − stock written off − net stock adjustments/count differences (all at cost). Costs not recorded here (rent paid elsewhere, salaries not entered as expenses) are not included.',
        costingPolicy: 'Cost of goods = the actual purchase cost (after discount, excluding GST) of the batch each unit was sold from.',
        totalDiscount: r2(n(salesData._sum.totalDiscount)),
        salesCount: salesData._count,
        purchaseTotal: r2(n(purchasesData._sum.grandTotal)),
        purchaseCount: purchasesData._count,
        paidAmount: r2(n(salesData._sum.paidAmount)),
        dueAmount: r2(n(salesData._sum.dueAmount)),
    };
}

/** GST summary — output tax by rate, less credit notes (sale returns) */
export const getGstReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const range = dateRange(req.query.from, req.query.to);
    const fromSql = range?.gte ? Prisma.sql`AND s."createdAt" >= ${range.gte}` : Prisma.empty;
    const toSql = range?.lte ? Prisma.sql`AND s."createdAt" <= ${range.lte}` : Prisma.empty;
    const rFromSql = range?.gte ? Prisma.sql`AND r."returnDate" >= ${range.gte}` : Prisma.empty;
    const rToSql = range?.lte ? Prisma.sql`AND r."returnDate" <= ${range.lte}` : Prisma.empty;

    const [salesGst, byRateRaw, returnsByRate, inputGst] = await Promise.all([
      prisma.sale.aggregate({
        where: { branchId, status: 'COMPLETED', ...(range ? { createdAt: range } : {}) },
        _sum: { taxableAmount: true, cgstAmount: true, sgstAmount: true, igstAmount: true, totalAmount: true },
        _count: true,
      }),
      prisma.$queryRaw<Array<{ gstRate: unknown; taxable: unknown; cgst: unknown; sgst: unknown; igst: unknown }>>`
        SELECT COALESCE(sd."gstRate", 0) AS "gstRate",
          SUM(sd."totalPrice" - COALESCE(sd."cgstAmount", 0) - COALESCE(sd."sgstAmount", 0) - COALESCE(sd."igstAmount", 0)) AS taxable,
          SUM(COALESCE(sd."cgstAmount", 0)) AS cgst,
          SUM(COALESCE(sd."sgstAmount", 0)) AS sgst,
          SUM(COALESCE(sd."igstAmount", 0)) AS igst
        FROM sale_details sd JOIN sales s ON sd."saleId" = s."id"
        WHERE s."branchId" = ${branchId} AND s."status" = 'COMPLETED' ${fromSql} ${toSql}
        GROUP BY COALESCE(sd."gstRate", 0) ORDER BY 1`,
      // Credit notes: returned value split into taxable/tax using the original invoice's tax share
      prisma.$queryRaw<Array<{ gstRate: unknown; value: unknown; tax: unknown }>>`
        SELECT COALESCE(x.rate, 0) AS "gstRate", SUM(rd."total") AS value, SUM(rd."total" * COALESCE(x.tax_share, 0)) AS tax
        FROM sale_return_details rd
        JOIN sale_returns r ON rd."returnId" = r."id"
        JOIN LATERAL (
          SELECT MAX(sd."gstRate") AS rate,
                 SUM(COALESCE(sd."cgstAmount", 0) + COALESCE(sd."sgstAmount", 0) + COALESCE(sd."igstAmount", 0)) / NULLIF(SUM(sd."totalPrice"), 0) AS tax_share
          FROM sale_details sd WHERE sd."saleId" = r."saleId" AND sd."medicineId" = rd."medicineId"
        ) x ON TRUE
        WHERE r."branchId" = ${branchId} ${rFromSql} ${rToSql}
        GROUP BY COALESCE(x.rate, 0)`,
      prisma.purchase.aggregate({
        where: { branchId, ...(range ? { purchaseDate: range } : {}) },
        _sum: { cgstAmount: true, sgstAmount: true },
      }),
    ]);

    const returnsMap = new Map(returnsByRate.map((r) => [n(r.gstRate), r]));
    const byRate = byRateRaw.map((row) => {
      const ret = returnsMap.get(n(row.gstRate));
      const retTax = n(ret?.tax);
      const retTaxable = n(ret?.value) - retTax;
      const igst = n(row.igst);
      return {
        gstRate: n(row.gstRate),
        taxable: r2(n(row.taxable) - retTaxable),
        cgst: r2(n(row.cgst) - (igst > 0 ? 0 : retTax / 2)),
        sgst: r2(n(row.sgst) - (igst > 0 ? 0 : retTax / 2)),
        igst: r2(igst - (igst > 0 ? retTax : 0)),
        creditNoteValue: r2(n(ret?.value)),
      };
    });

    return res.json({
      success: true,
      data: {
        summary: salesGst,
        byRate,
        creditNotes: r2(returnsByRate.reduce((s2, r) => s2 + n(r.value), 0)),
        outputTax: r2(byRate.reduce((s2, r) => s2 + r.cgst + r.sgst + r.igst, 0)),
        inputTax: r2(n(inputGst._sum.cgstAmount) + n(inputGst._sum.sgstAmount)),
      },
    });
  } catch (err) {
    return next(err);
  }
};

export const getClosingReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayEnd = new Date(today);
    todayEnd.setHours(23, 59, 59, 999);

    const [salesSummary, purchaseSummary, lastClosing, paymentModeSummary] = await Promise.all([
      prisma.sale.aggregate({
        where: { branchId, status: 'COMPLETED', createdAt: { gte: today, lte: todayEnd } },
        _sum: { totalAmount: true, paidAmount: true, dueAmount: true },
        _count: true,
      }),
      prisma.purchase.aggregate({
        where: { branchId, createdAt: { gte: today, lte: todayEnd } },
        _sum: { grandTotal: true },
        _count: true,
      }),
      prisma.closing.findFirst({ where: { branchId }, orderBy: { date: 'desc' } }),
      prisma.sale.groupBy({
        by: ['paymentMode'],
        where: { branchId, status: 'COMPLETED', createdAt: { gte: today, lte: todayEnd } },
        _sum: { totalAmount: true },
        _count: true,
      }),
    ]);

    return res.json({ success: true, data: { salesSummary, purchaseSummary, lastClosing, paymentModeSummary, date: today } });
  } catch (err) {
    return next(err);
  }
};

export const saveClosing = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { openingBalance, cashIn, cashOut, cashInHand, closingBalance, adjustment } = req.body;

    const closing = await prisma.closing.create({
      data: {
        branchId,
        date: new Date(),
        openingBalance: parseFloat(openingBalance) || 0,
        cashIn: parseFloat(cashIn) || 0,
        cashOut: parseFloat(cashOut) || 0,
        cashInHand: parseFloat(cashInHand) || 0,
        closingBalance: parseFloat(closingBalance) || 0,
        adjustment: parseFloat(adjustment) || 0,
        entryId: req.user!.userId,
      },
    });

    return res.status(201).json({ success: true, data: closing });
  } catch (err) {
    return next(err);
  }
};

export const getCustomerBalanceReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const customers = await prisma.customer.findMany({
      where: { branchId },
      include: { ledger: true },
      orderBy: { name: 'asc' },
    });
    return res.json({ success: true, data: customers });
  } catch (err) {
    return next(err);
  }
};

export const getSupplierBalanceReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const suppliers = await prisma.supplier.findMany({
      where: { branchId },
      include: { ledger: true },
      orderBy: { name: 'asc' },
    });
    return res.json({ success: true, data: suppliers });
  } catch (err) {
    return next(err);
  }
};
