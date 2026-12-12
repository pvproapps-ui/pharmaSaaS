import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { AppError } from '../middleware/error.middleware';
import { APP_TZ } from '../config';

export const getDashboard = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = req.user?.branchId;
    if (!branchId) return next(new AppError(400, 'Branch context required'));

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayEnd = new Date(today);
    todayEnd.setHours(23, 59, 59, 999);
    const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
    const expirySoon = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);

    const [
      todaySales,
      monthSales,
      todayPurchase,
      totalMedicines,
      shortStockMedicines,
      expiringSoonMedicines,
      expiredMedicines,
      totalCustomers,
      totalSuppliers,
      recentSales,
      topSelling,
      weeklySales,
    ] = await Promise.all([
      // Today's sales
      prisma.sale.aggregate({
        where: { branchId, status: 'COMPLETED', createdAt: { gte: today, lte: todayEnd } },
        _sum: { totalAmount: true, paidAmount: true, dueAmount: true },
        _count: true,
      }),
      // Month sales
      prisma.sale.aggregate({
        where: { branchId, status: 'COMPLETED', createdAt: { gte: monthStart } },
        _sum: { totalAmount: true },
        _count: true,
      }),
      // Today's purchases
      prisma.purchase.aggregate({
        where: { branchId, createdAt: { gte: today, lte: todayEnd } },
        _sum: { grandTotal: true },
        _count: true,
      }),
      // Medicine counts
      prisma.medicine.count({ where: { branchId } }),
      // Short stock
      prisma.medicine.findMany({
        where: { branchId, instock: { lte: 10 } },
        select: { id: true, productName: true, instock: true, shortStock: true },
        orderBy: { instock: 'asc' },
        take: 10,
      }),
      // Expiring soon
      prisma.medicine.findMany({
        where: { branchId, expireDate: { lte: expirySoon, gte: new Date() } },
        select: { id: true, productName: true, expireDate: true, instock: true },
        orderBy: { expireDate: 'asc' },
        take: 10,
      }),
      // Expired
      prisma.medicine.count({ where: { branchId, expireDate: { lt: new Date() } } }),
      prisma.customer.count({ where: { branchId } }),
      prisma.supplier.count({ where: { branchId } }),
      // Recent sales
      prisma.sale.findMany({
        where: { branchId },
        include: { customer: { select: { name: true } }, details: true },
        orderBy: { createdAt: 'desc' },
        take: 8,
      }),
      // Top selling medicines
      prisma.medicine.findMany({
        where: { branchId },
        orderBy: { saleQty: 'desc' },
        select: { id: true, productName: true, saleQty: true, mrp: true, instock: true },
        take: 8,
      }),
      // Weekly sales for chart (last 7 days)
      prisma.$queryRaw<Array<{ date: Date; total: number }>>`
        SELECT DATE("createdAt" AT TIME ZONE 'UTC' AT TIME ZONE ${APP_TZ}) as date, SUM("totalAmount") as total
        FROM sales
        WHERE "branchId" = ${branchId}
          AND "status" = 'COMPLETED'
          AND "createdAt" >= NOW() - INTERVAL '7 days'
        GROUP BY 1
        ORDER BY date ASC
      `,
    ]);

    return res.json({
      success: true,
      data: {
        kpis: {
          todaySalesAmount: Number(todaySales._sum.totalAmount || 0),
          todaySalesCount: todaySales._count,
          todayPaidAmount: Number(todaySales._sum.paidAmount || 0),
          todayDueAmount: Number(todaySales._sum.dueAmount || 0),
          monthSalesAmount: Number(monthSales._sum.totalAmount || 0),
          monthSalesCount: monthSales._count,
          todayPurchaseAmount: Number(todayPurchase._sum.grandTotal || 0),
          totalMedicines,
          expiredMedicines,
          totalCustomers,
          totalSuppliers,
        },
        shortStockMedicines,
        expiringSoonMedicines,
        recentSales,
        topSelling,
        weeklySales,
      },
    });
  } catch (err) {
    return next(err);
  }
};

export const getMasterDashboard = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (req.user?.role !== 'MASTER_ADMIN') return next(new AppError(403, 'Master admin only'));

    const [totalBranches, activeBranches, totalUsers, totalSales, branchSummaries] = await Promise.all([
      prisma.branch.count(),
      prisma.branch.count({ where: { isActive: true } }),
      prisma.user.count({ where: { role: { not: 'MASTER_ADMIN' } } }),
      prisma.sale.aggregate({ where: { status: 'COMPLETED' }, _sum: { totalAmount: true }, _count: true }),
      prisma.branch.findMany({
        include: {
          _count: { select: { users: true, medicines: true, sales: true, customers: true } },
        },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);

    return res.json({
      success: true,
      data: {
        totalBranches,
        activeBranches,
        totalUsers,
        totalSalesAmount: Number(totalSales._sum.totalAmount || 0),
        totalSalesCount: totalSales._count,
        branchSummaries,
      },
    });
  } catch (err) {
    return next(err);
  }
};
