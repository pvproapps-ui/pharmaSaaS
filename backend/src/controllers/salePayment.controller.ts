import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

/** Record a credit settlement payment from a customer */
export const collectPayment = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { customerId, saleId, amount, mode, reference, notes } = req.body;

    // Validate customer exists in this branch
    const customer = await prisma.customer.findFirst({ where: { id: customerId, branchId }, include: { ledger: true } });
    if (!customer) return next(new AppError(404, 'Customer not found'));

    const payAmount = parseFloat(amount);
    const currentDue = Number(customer.ledger?.totalDue ?? 0);
    if (payAmount > currentDue + 0.01) {
      return next(new AppError(400, `Payment amount (${payAmount}) exceeds outstanding due (${currentDue.toFixed(2)})`));
    }

    const payment = await prisma.$transaction(async (tx) => {
      const p = await tx.salePayment.create({
        data: {
          branchId,
          customerId,
          saleId: saleId || null,
          amount: payAmount,
          mode: mode || 'CASH',
          reference: reference || null,
          notes: notes || null,
          collectedBy: req.user!.userId,
        },
      });

      // Reduce customer ledger due
      await tx.customerLedger.upsert({
        where: { customerId },
        update: {
          totalPaid: { increment: payAmount },
          totalDue: { decrement: payAmount },
        },
        create: {
          customerId,
          totalBalance: 0,
          totalPaid: payAmount,
          totalDue: -payAmount,
        },
      });

      // If payment linked to a specific sale, update its payStatus
      if (saleId) {
        const sale = await tx.sale.findUnique({ where: { id: saleId } });
        if (sale) {
          const newPaid = Number(sale.paidAmount) + payAmount;
          const newDue = Math.max(0, Number(sale.dueAmount) - payAmount);
          const newStatus = newDue <= 0 ? 'PAID' : newDue < Number(sale.totalAmount) ? 'PARTIAL' : 'DUE';
          await tx.sale.update({
            where: { id: saleId },
            data: { paidAmount: newPaid, dueAmount: newDue, payStatus: newStatus },
          });
        }
      }

      return p;
    });

    await writeAuditLog({
      req,
      action: 'PAYMENT',
      entity: 'Customer',
      entityId: customerId,
      description: `Payment collected: ${payAmount} via ${mode}. Customer: ${customer.name}`,
    });

    return res.status(201).json({ success: true, data: payment });
  } catch (err) {
    return next(err);
  }
};

/** List all payment receipts for a customer */
export const getCustomerPayments = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { customerId } = req.params;
    const { from, to, page = '1', limit = '20' } = req.query;

    const where: Record<string, unknown> = { branchId, customerId };
    if (from || to) {
      where.createdAt = {};
      if (from) (where.createdAt as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.createdAt as Record<string, unknown>).lte = new Date(String(to));
    }

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [payments, total] = await Promise.all([
      prisma.salePayment.findMany({
        where,
        include: {
          collector: { select: { id: true, name: true } },
          sale: { select: { id: true, invoiceNo: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.salePayment.count({ where }),
    ]);

    return res.json({ success: true, data: payments, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)) } });
  } catch (err) {
    return next(err);
  }
};

/** All pending credit customers */
export const getPendingCredits = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const customers = await prisma.customer.findMany({
      where: {
        branchId,
        ledger: { totalDue: { gt: 0 } },
      },
      include: { ledger: true },
      orderBy: { name: 'asc' },
    });
    return res.json({ success: true, data: customers });
  } catch (err) {
    return next(err);
  }
};
