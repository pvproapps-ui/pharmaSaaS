import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { getBranchId, dateRange } from '../utils/branch.utils';


/** Record a credit settlement payment from a customer */
export const collectPayment = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { customerId, saleId, amount, mode, reference, notes } = req.body;
    const payAmount = Math.round(Number(amount) * 100) / 100;

    const customer = await prisma.customer.findFirst({ where: { id: customerId, branchId } });
    if (!customer) return next(new AppError(404, 'Customer not found'));

    const result = await prisma.$transaction(async (tx) => {
      // Bills this payment settles: the named one, or oldest dues first
      const sales = saleId
        ? await tx.sale.findMany({ where: { id: saleId, branchId, customerId } })
        : await tx.sale.findMany({ where: { branchId, customerId, dueAmount: { gt: 0 } }, orderBy: { createdAt: 'asc' } });
      if (saleId && !sales.length) throw new AppError(404, 'Sale not found for this customer');

      const ledger = await tx.customerLedger.findUnique({ where: { customerId } });
      const outstanding = saleId ? Number(sales[0].dueAmount) : Number(ledger?.totalDue ?? 0);
      if (payAmount > outstanding + 0.001) {
        throw new AppError(400, `Payment ${payAmount} exceeds the outstanding ${outstanding.toFixed(2)}${saleId ? ' on this bill' : ''}`);
      }

      let left = payAmount;
      const settled: string[] = [];
      for (const sale of sales) {
        if (left <= 0) break;
        const apply = Math.min(left, Number(sale.dueAmount));
        if (apply <= 0) continue;
        const newDue = Math.round((Number(sale.dueAmount) - apply) * 100) / 100;
        await tx.sale.update({
          where: { id: sale.id },
          data: { paidAmount: { increment: apply }, dueAmount: newDue, payStatus: newDue <= 0 ? 'PAID' : 'PARTIAL' },
        });
        settled.push(sale.invoiceNo);
        left = Math.round((left - apply) * 100) / 100;
      }

      const p = await tx.salePayment.create({
        data: {
          branchId, customerId,
          saleId: saleId || (sales.length === 1 ? sales[0].id : null),
          amount: payAmount,
          mode: mode || 'CASH',
          reference: reference || null,
          notes: notes || (settled.length > 1 ? `Settles ${settled.join(', ')}` : null),
          collectedBy: req.user!.userId,
        },
      });

      await tx.customerLedger.upsert({
        where: { customerId },
        update: { totalPaid: { increment: payAmount }, totalDue: { decrement: payAmount } },
        create: { customerId, totalBalance: 0, totalPaid: payAmount, totalDue: -payAmount },
      });
      return { p, settled };
    });

    await writeAuditLog({
      req, action: 'PAYMENT', entity: 'Customer', entityId: customerId,
      description: `Payment collected: ${payAmount} via ${mode}. Customer: ${customer.name}. Bills: ${result.settled.join(', ') || '—'}`,
    });

    return res.status(201).json({ success: true, data: result.p });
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
      if (to) (where.createdAt as Record<string, unknown>).lte = dateRange(undefined, to)!.lte;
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

    return res.json({ success: true, data: payments, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)), totalPages: Math.max(1, Math.ceil(total / parseInt(String(limit)))) } });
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
