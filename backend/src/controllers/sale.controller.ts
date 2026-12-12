import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { nextInvoiceNo } from '../utils/invoice.utils';
import { quoteSale } from '../utils/pricing.utils';
import { recordSale } from '../utils/sale.service';
import { getBranchId, dateRange } from '../utils/branch.utils';
import { lockRow, recordMovement } from '../utils/stock.ledger';
import { redemptionValue, reverseSaleLoyalty } from '../utils/loyalty';


export const getSales = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { search, customerId, payStatus, from, to, page = '1', limit = '20' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (search) {
      where.OR = [
        { invoiceNo: { contains: String(search), mode: 'insensitive' } },
        { customer: { name: { contains: String(search), mode: 'insensitive' } } },
      ];
    }
    if (customerId) where.customerId = customerId;
    if (payStatus) where.payStatus = payStatus;
    if (from || to) {
      where.createdAt = {};
      if (from) (where.createdAt as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.createdAt as Record<string, unknown>).lte = dateRange(undefined, to)!.lte;
    }

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [sales, total] = await Promise.all([
      prisma.sale.findMany({
        where,
        include: {
          customer: { select: { id: true, name: true, type: true } },
          user: { select: { id: true, name: true } },
          details: { include: { medicine: { select: { id: true, productName: true } }, batch: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.sale.count({ where }),
    ]);

    return res.json({ success: true, data: sales, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)), totalPages: Math.max(1, Math.ceil(total / parseInt(String(limit)))) } });
  } catch (err) {
    return next(err);
  }
};

export const getSaleById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const sale = await prisma.sale.findFirst({
      where: { id: req.params.id, branchId },
      include: {
        customer: true,
        user: { select: { id: true, name: true } },
        tenders: true,
        details: {
          include: {
            medicine: { select: { id: true, productName: true, genericName: true, form: true, strength: true, hsnCode: true } },
            batch: { select: { id: true, batchNo: true, expiryDate: true } },
          },
        },
        returns: true,
        payments: {
          include: { collector: { select: { id: true, name: true } } },
          orderBy: { createdAt: 'desc' },
        },
      },
    });
    if (!sale) return next(new AppError(404, 'Sale not found'));
    return res.json({ success: true, data: sale });
  } catch (err) {
    return next(err);
  }
};

/** POST /sales/quote — authoritative totals for the POS before billing */
export const quote = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const redeem = await redemptionValue(prisma, branchId, req.body.customerId, req.body.redeemPoints);
    const q = await quoteSale(prisma, branchId, req.body.items, (Number(req.body.extraDiscount) || 0) + redeem.value, { customerId: req.body.customerId });
    return res.json({ success: true, data: { ...q, loyaltyRedeemed: redeem } });
  } catch (err) {
    return next(err);
  }
};

export const createSale = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const sale = await recordSale({ branchId, userId: req.user!.userId, role: req.user!.role, input: req.body });

    const fullSale = await prisma.sale.findUnique({
      where: { id: sale.id },
      include: { customer: true, tenders: true, details: { include: { medicine: true, batch: true } } },
    });

    await writeAuditLog({
      req, action: 'CREATE', entity: 'Sale', entityId: sale.id,
      description: `Sale created: ${sale.invoiceNo}, Amount: ${sale.totalAmount}, Status: ${sale.payStatus}`,
    });

    return res.status(201).json({ success: true, data: fullSale });
  } catch (err) {
    return next(err);
  }
};

export const saleReturn = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { saleId, items, refundMode } = req.body;

    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { code: true } });
    if (!branch) return next(new AppError(404, 'Branch not found'));

    const result = await prisma.$transaction(async (tx) => {
      // Serialise returns on one invoice so two at once cannot both pass the "returnable" check
      const owned = await tx.sale.findFirst({ where: { id: saleId, branchId }, select: { id: true } });
      if (!owned) throw new AppError(404, 'Sale not found');
      await lockRow(tx, 'sales', owned.id);
      const sale = await tx.sale.findFirst({
        where: { id: saleId, branchId },
        include: {
          details: { orderBy: { id: 'asc' } },
          returns: { include: { details: true } },
        },
      });
      if (!sale) throw new AppError(404, 'Sale not found');
      if (sale.status === 'CANCELLED') throw new AppError(400, 'This invoice was cancelled');

      // Quantity already returned per medicine on this invoice
      const returnedBefore = new Map<string, number>();
      for (const r of sale.returns) for (const d of r.details) {
        returnedBefore.set(d.medicineId, (returnedBefore.get(d.medicineId) ?? 0) + d.qty);
      }

      let refundTotal = 0;
      let deductionTotal = 0;
      const lines: { medicineId: string; qty: number; total: number; deduction: number }[] = [];
      const moveIds: string[] = [];

      for (const item of items as { medicineId: string; qty: number; deduction?: number }[]) {
        const details = sale.details.filter((d) => d.medicineId === item.medicineId);
        if (!details.length) throw new AppError(400, 'Item was not part of this sale');
        const sold = details.reduce((s, d) => s + d.qty, 0);
        const already = returnedBefore.get(item.medicineId) ?? 0;
        if (item.qty > sold - already) {
          throw new AppError(400, `Cannot return ${item.qty} — only ${sold - already} of this item remain returnable on the invoice`);
        }

        // Walk the invoice lines: skip what earlier returns consumed, restock the rest
        let skip = already;
        let left = item.qty;
        let value = 0;
        for (const d of details) {
          const avail = Math.max(0, d.qty - skip);
          skip = Math.max(0, skip - d.qty);
          const take = Math.min(avail, left);
          if (take <= 0) continue;
          value += Number(d.totalPrice) / d.qty * take;
          if (d.batchId) {
            await tx.medicineBatch.update({ where: { id: d.batchId }, data: { qty: { increment: take }, isActive: true } });
          }
          await tx.medicine.update({ where: { id: item.medicineId }, data: { instock: { increment: take }, saleQty: { decrement: take } } });
          const mv = await recordMovement(tx, {
            branchId, medicineId: item.medicineId, batchId: d.batchId, type: 'SALE_RETURN', qty: take, unitCost: Number(d.suppRate ?? 0),
            refType: 'SaleReturn', reason: `Return on ${sale.invoiceNo}`, userId: req.user!.userId,
          });
          if (mv) moveIds.push(mv.id);
          left -= take;
          if (left === 0) break;
        }

        value = Math.round(value * 100) / 100;
        const deduction = Math.min(value, Math.max(0, Number(item.deduction) || 0));
        refundTotal += value - deduction;
        deductionTotal += deduction;
        lines.push({ medicineId: item.medicineId, qty: item.qty, total: value, deduction });
        returnedBefore.set(item.medicineId, already + item.qty);
      }

      refundTotal = Math.round(refundTotal * 100) / 100;

      // Credit note first settles any balance still due on the invoice; the rest is refunded
      const adjustDue = Math.min(Number(sale.dueAmount), refundTotal);
      const cashRefund = Math.round((refundTotal - adjustDue) * 100) / 100;
      const newDue = Math.round((Number(sale.dueAmount) - adjustDue) * 100) / 100;
      const newPaid = Math.round((Number(sale.paidAmount) - cashRefund) * 100) / 100;
      await tx.sale.update({
        where: { id: sale.id },
        data: {
          dueAmount: newDue,
          paidAmount: newPaid,
          payStatus: newDue <= 0 ? 'PAID' : newPaid <= 0 ? 'DUE' : 'PARTIAL',
        },
      });

      const invoiceNo = await nextInvoiceNo(tx as never, branchId, branch.code, 'RET');
      const ret = await tx.saleReturn.create({
        data: {
          returnId: invoiceNo,
          branchId,
          customerId: sale.customerId,
          saleId: sale.id,
          invoiceNo,
          returnDate: new Date(),
          totalDeduction: Math.round(deductionTotal * 100) / 100,
          totalAmount: refundTotal,
          entryId: req.user!.userId,
          counter: refundMode || (cashRefund > 0 ? 'CASH' : 'ADJUST_DUE'),
          refundAmount: cashRefund,
          refundMode: cashRefund > 0 ? (refundMode || 'CASH') : null,
          details: { create: lines.map((l) => ({ ...l, date: new Date() })) },
        },
      });

      await tx.stockMovement.updateMany({ where: { id: { in: moveIds } }, data: { refId: ret.id, refNo: invoiceNo } });

      await reverseSaleLoyalty(tx, { branchId, saleId: sale.id, customerId: sale.customerId, fraction: Number(sale.totalAmount) > 0 ? refundTotal / Number(sale.totalAmount) : 0, userId: req.user!.userId, note: `Return ${invoiceNo}` });

      if (sale.customerId) {
        await tx.customerLedger.updateMany({
          where: { customerId: sale.customerId },
          data: {
            totalBalance: { decrement: refundTotal },
            totalDue: { decrement: adjustDue },
            totalPaid: { decrement: cashRefund },
          },
        });
      }
      return { ret, sale, refundTotal, adjustDue, cashRefund };
    });

    await writeAuditLog({
      req, action: 'CREATE', entity: 'SaleReturn', entityId: result.ret.id,
      description: `Return ${result.ret.invoiceNo} on ${result.sale.invoiceNo}: credit ${result.refundTotal} (due adjusted ${result.adjustDue}, refunded ${result.cashRefund})`,
    });

    return res.status(201).json({
      success: true,
      message: 'Return processed successfully',
      data: { returnNo: result.ret.invoiceNo, creditAmount: result.refundTotal, dueAdjusted: result.adjustDue, cashRefund: result.cashRefund },
    });
  } catch (err) {
    return next(err);
  }
};

export const getTodaySales = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayEnd = new Date(today);
    todayEnd.setHours(23, 59, 59, 999);

    const [sales, totals] = await Promise.all([
      prisma.sale.findMany({
        where: { branchId, createdAt: { gte: today, lte: todayEnd } },
        include: {
          customer: { select: { id: true, name: true } },
          details: { include: { medicine: { select: { productName: true } } } },
        },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.sale.aggregate({
        where: { branchId, status: 'COMPLETED', createdAt: { gte: today, lte: todayEnd } },
        _sum: { totalAmount: true, paidAmount: true, dueAmount: true, totalDiscount: true, cgstAmount: true, sgstAmount: true },
        _count: true,
      }),
    ]);

    return res.json({ success: true, data: { sales, totals } });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /sales/:id/cancel — void an invoice. Stock goes back to its batches and
 * the customer's account is reversed; the invoice number stays for the audit trail.
 */
export const cancelSale = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { reason } = req.body;

    const sale = await prisma.$transaction(async (tx) => {
      const owned = await tx.sale.findFirst({ where: { id: req.params.id, branchId }, select: { id: true } });
      if (!owned) throw new AppError(404, 'Sale not found');
      await lockRow(tx, 'sales', owned.id);
      const s = await tx.sale.findFirst({
        where: { id: req.params.id, branchId },
        include: { details: true, returns: { select: { id: true } } },
      });
      if (!s) throw new AppError(404, 'Sale not found');
      if (s.status === 'CANCELLED') throw new AppError(400, 'Invoice is already cancelled');
      if (s.returns.length) throw new AppError(400, 'This invoice has returns — return the remaining items instead of cancelling');

      for (const d of s.details) {
        if (d.batchId) {
          await tx.medicineBatch.update({ where: { id: d.batchId }, data: { qty: { increment: d.qty }, isActive: true } });
        }
        await tx.medicine.update({ where: { id: d.medicineId }, data: { instock: { increment: d.qty }, saleQty: { decrement: d.qty } } });
        await recordMovement(tx, {
          branchId, medicineId: d.medicineId, batchId: d.batchId, type: 'SALE_CANCEL', qty: d.qty, unitCost: Number(d.suppRate ?? 0),
          refType: 'Sale', refId: s.id, refNo: s.invoiceNo, reason: reason, userId: req.user!.userId,
        });
      }

      if (s.customerId) {
        await tx.customerLedger.updateMany({
          where: { customerId: s.customerId },
          data: {
            totalBalance: { decrement: s.totalAmount },
            totalPaid: { decrement: s.paidAmount },
            totalDue: { decrement: s.dueAmount },
          },
        });
      }

      await reverseSaleLoyalty(tx, { branchId, saleId: s.id, customerId: s.customerId, fraction: 1, userId: req.user!.userId, note: `Invoice ${s.invoiceNo} cancelled` });

      return tx.sale.update({
        where: { id: s.id },
        data: { status: 'CANCELLED', cancelledAt: new Date(), cancelledById: req.user!.userId, cancelReason: reason, dueAmount: 0 },
      });
    });

    await writeAuditLog({
      req, action: 'UPDATE', entity: 'Sale', entityId: sale.id,
      description: `Invoice ${sale.invoiceNo} cancelled (${sale.totalAmount}). Reason: ${reason}`,
    });
    return res.json({ success: true, data: sale, message: `Invoice ${sale.invoiceNo} cancelled — refund ${Number(sale.paidAmount).toFixed(2)} if collected` });
  } catch (err) {
    return next(err);
  }
};
