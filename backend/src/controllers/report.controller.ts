import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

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
      if (to) (where.createdAt as Record<string, unknown>).lte = new Date(String(to));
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
        where,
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
      if (to) (where.purchaseDate as Record<string, unknown>).lte = new Date(String(to));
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

/** Profit & Loss report */
export const getProfitLossReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { from, to } = req.query;

    const dateFilter: Record<string, unknown> = {};
    if (from) dateFilter.gte = new Date(String(from));
    if (to) dateFilter.lte = new Date(String(to));

    const saleWhere: Record<string, unknown> = { branchId };
    const purchaseWhere: Record<string, unknown> = { branchId };
    if (from || to) {
      saleWhere.createdAt = dateFilter;
      purchaseWhere.purchaseDate = dateFilter;
    }

    // Revenue: sum of totalAmount from sales
    const salesData = await prisma.sale.aggregate({
      where: saleWhere,
      _sum: { totalAmount: true, totalDiscount: true, cgstAmount: true, sgstAmount: true, paidAmount: true, dueAmount: true },
      _count: true,
    });

    // Cost of goods: sum of suppRate * qty from sale details (within date range)
    const cogs = await prisma.$queryRaw<Array<{ total_cost: number }>>`
      SELECT COALESCE(SUM(sd."suppRate" * sd."qty"), 0) as total_cost
      FROM sale_details sd
      JOIN sales s ON sd."saleId" = s."id"
      WHERE s."branchId" = ${branchId}
      ${from ? prisma.$queryRaw`AND s."createdAt" >= ${new Date(String(from))}` : prisma.$queryRaw``}
      ${to ? prisma.$queryRaw`AND s."createdAt" <= ${new Date(String(to))}` : prisma.$queryRaw``}
    `;

    // Purchases cost
    const purchasesData = await prisma.purchase.aggregate({
      where: purchaseWhere,
      _sum: { grandTotal: true },
      _count: true,
    });

    const revenue = Number(salesData._sum.totalAmount ?? 0);
    const costOfGoods = Number(cogs[0]?.total_cost ?? 0);
    const grossProfit = revenue - costOfGoods;
    const totalDiscount = Number(salesData._sum.totalDiscount ?? 0);
    const totalGst = Number(salesData._sum.cgstAmount ?? 0) + Number(salesData._sum.sgstAmount ?? 0);

    return res.json({
      success: true,
      data: {
        revenue,
        costOfGoods,
        grossProfit,
        grossProfitMargin: revenue > 0 ? ((grossProfit / revenue) * 100).toFixed(2) : '0.00',
        totalDiscount,
        totalGst,
        netRevenue: revenue - totalGst,
        salesCount: salesData._count,
        purchaseTotal: Number(purchasesData._sum.grandTotal ?? 0),
        purchaseCount: purchasesData._count,
        paidAmount: Number(salesData._sum.paidAmount ?? 0),
        dueAmount: Number(salesData._sum.dueAmount ?? 0),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/** GST summary report */
export const getGstReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { from, to } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (from || to) {
      where.createdAt = {};
      if (from) (where.createdAt as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.createdAt as Record<string, unknown>).lte = new Date(String(to));
    }

    const salesGst = await prisma.sale.aggregate({
      where,
      _sum: { taxableAmount: true, cgstAmount: true, sgstAmount: true, igstAmount: true, totalAmount: true },
      _count: true,
    });

    // GST breakdown by rate from sale_details
    const byRate = await prisma.$queryRaw<Array<{ gstRate: number; taxable: number; cgst: number; sgst: number; igst: number }>>`
      SELECT
        sd."gstRate",
        SUM(sd."totalPrice" - COALESCE(sd."cgstAmount", 0) - COALESCE(sd."sgstAmount", 0) - COALESCE(sd."igstAmount", 0)) as taxable,
        SUM(COALESCE(sd."cgstAmount", 0)) as cgst,
        SUM(COALESCE(sd."sgstAmount", 0)) as sgst,
        SUM(COALESCE(sd."igstAmount", 0)) as igst
      FROM sale_details sd
      JOIN sales s ON sd."saleId" = s."id"
      WHERE s."branchId" = ${branchId}
        AND sd."gstRate" IS NOT NULL
        ${from ? prisma.$queryRaw`AND s."createdAt" >= ${new Date(String(from))}` : prisma.$queryRaw``}
        ${to ? prisma.$queryRaw`AND s."createdAt" <= ${new Date(String(to))}` : prisma.$queryRaw``}
      GROUP BY sd."gstRate"
      ORDER BY sd."gstRate"
    `;

    return res.json({
      success: true,
      data: {
        summary: salesGst,
        byRate,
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
        where: { branchId, createdAt: { gte: today, lte: todayEnd } },
        _sum: { totalAmount: true, paidAmount: true, dueAmount: true },
      }),
      prisma.purchase.aggregate({
        where: { branchId, createdAt: { gte: today, lte: todayEnd } },
        _sum: { grandTotal: true },
      }),
      prisma.closing.findFirst({ where: { branchId }, orderBy: { date: 'desc' } }),
      prisma.sale.groupBy({
        by: ['paymentMode'],
        where: { branchId, createdAt: { gte: today, lte: todayEnd } },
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
