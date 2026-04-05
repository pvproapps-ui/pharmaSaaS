import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { nextInvoiceNo } from '../utils/invoice.utils';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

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
      if (to) (where.createdAt as Record<string, unknown>).lte = new Date(String(to));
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

    return res.json({ success: true, data: sales, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)) } });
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

export const createSale = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const {
      customerId, items, totalDiscount, taxableAmount, cgstAmount, sgstAmount, igstAmount,
      totalAmount, paidAmount, payStatus, paymentMode, counter, notes,
    } = req.body;

    const dueAmount = parseFloat(totalAmount) - parseFloat(paidAmount);
    const now = new Date();
    const monthYear = `${now.getMonth() + 1}-${now.getFullYear()}`;

    // Get branch code for invoice numbering
    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { code: true } });
    if (!branch) return next(new AppError(404, 'Branch not found'));

    // ── Expiry check BEFORE transaction ──────────────────────────────────────
    for (const item of items) {
      // If a specific batch is selected, check that batch's expiry
      if (item.batchId) {
        const batch = await prisma.medicineBatch.findUnique({ where: { id: item.batchId } });
        if (batch && batch.expiryDate < now) {
          const med = await prisma.medicine.findUnique({ where: { id: item.medicineId }, select: { productName: true } });
          return next(new AppError(400, `Cannot sell expired medicine: ${med?.productName || item.medicineId} (Batch: ${batch.batchNo}, Expired: ${batch.expiryDate.toLocaleDateString()})`));
        }
        if (batch && batch.qty < item.qty) {
          const med = await prisma.medicine.findUnique({ where: { id: item.medicineId }, select: { productName: true } });
          return next(new AppError(400, `Insufficient batch stock for ${med?.productName}: available ${batch.qty}, requested ${item.qty}`));
        }
      } else {
        // No batch selected — check primary expiry on medicine
        const med = await prisma.medicine.findUnique({
          where: { id: item.medicineId },
          select: { expireDate: true, productName: true, instock: true },
        });
        if (!med) return next(new AppError(404, `Medicine not found: ${item.medicineId}`));
        if (med.expireDate && med.expireDate < now) {
          return next(new AppError(400, `Cannot sell expired medicine: ${med.productName}`));
        }
        if (med.instock < item.qty) {
          return next(new AppError(400, `Insufficient stock for ${med.productName}: available ${med.instock}, requested ${item.qty}`));
        }
      }
    }

    const sale = await prisma.$transaction(async (tx) => {
      // Generate sequential invoice number
      const invoiceNo = await nextInvoiceNo(tx as never, branchId, branch.code, 'INV');
      const saleId = `SAL-${Date.now()}`;

      const newSale = await tx.sale.create({
        data: {
          saleId,
          branchId,
          customerId: customerId || null,
          invoiceNo,
          totalDiscount: parseFloat(totalDiscount) || 0,
          taxableAmount: parseFloat(taxableAmount) || 0,
          cgstAmount: parseFloat(cgstAmount) || 0,
          sgstAmount: parseFloat(sgstAmount) || 0,
          igstAmount: parseFloat(igstAmount) || 0,
          totalAmount: parseFloat(totalAmount),
          paidAmount: parseFloat(paidAmount),
          dueAmount: Math.max(0, dueAmount),
          payStatus: payStatus || (dueAmount <= 0 ? 'PAID' : dueAmount >= parseFloat(totalAmount) ? 'DUE' : 'PARTIAL'),
          paymentMode: paymentMode || 'CASH',
          counter: counter || null,
          entryId: req.user!.userId,
          monthYear,
          salesTime: now.toTimeString().split(' ')[0],
          notes: notes || null,
        },
      });

      // Create sale details and update stock
      for (const item of items) {
        let resolvedBatchId: string | null = item.batchId || null;

        // FIFO batch selection if no batch specified
        if (!resolvedBatchId) {
          const fifoB = await tx.medicineBatch.findFirst({
            where: {
              medicineId: item.medicineId,
              branchId,
              qty: { gte: item.qty },
              expiryDate: { gte: now },
              isActive: true,
            },
            orderBy: { expiryDate: 'asc' }, // FIFO: earliest expiry first
          });
          resolvedBatchId = fifoB?.id ?? null;
        }

        await tx.saleDetail.create({
          data: {
            saleId: newSale.id,
            medicineId: item.medicineId,
            batchId: resolvedBatchId,
            hsnCode: item.hsnCode || null,
            gstRate: item.gstRate ? parseFloat(item.gstRate) : null,
            cgstAmount: item.cgstAmount ? parseFloat(item.cgstAmount) : null,
            sgstAmount: item.sgstAmount ? parseFloat(item.sgstAmount) : null,
            igstAmount: item.igstAmount ? parseFloat(item.igstAmount) : null,
            cartoon: item.cartoon || 0,
            qty: parseInt(item.qty),
            rate: parseFloat(item.rate),
            suppRate: item.suppRate ? parseFloat(item.suppRate) : null,
            totalPrice: parseFloat(item.totalPrice),
            discount: item.discount ? parseFloat(item.discount) : null,
            totalDiscount: item.totalDiscount ? parseFloat(item.totalDiscount) : null,
          },
        });

        // Decrement batch qty (if batch found)
        if (resolvedBatchId) {
          await tx.medicineBatch.update({
            where: { id: resolvedBatchId },
            data: {
              qty: { decrement: parseInt(item.qty) },
              isActive: true, // will be set false post-update if needed
            },
          });
          // Mark batch inactive if depleted
          const updBatch = await tx.medicineBatch.findUnique({ where: { id: resolvedBatchId } });
          if (updBatch && updBatch.qty <= 0) {
            await tx.medicineBatch.update({ where: { id: resolvedBatchId }, data: { isActive: false } });
          }
        }

        // Decrement medicine instock
        await tx.medicine.update({
          where: { id: item.medicineId },
          data: {
            instock: { decrement: parseInt(item.qty) },
            saleQty: { increment: parseInt(item.qty) },
          },
        });
      }

      // Update customer ledger
      if (customerId) {
        await tx.customerLedger.upsert({
          where: { customerId },
          update: {
            totalBalance: { increment: parseFloat(totalAmount) },
            totalPaid: { increment: parseFloat(paidAmount) },
            totalDue: { increment: Math.max(0, dueAmount) },
          },
          create: {
            customerId,
            totalBalance: parseFloat(totalAmount),
            totalPaid: parseFloat(paidAmount),
            totalDue: Math.max(0, dueAmount),
          },
        });
      }

      return newSale;
    });

    const fullSale = await prisma.sale.findUnique({
      where: { id: sale.id },
      include: {
        customer: true,
        details: { include: { medicine: true, batch: true } },
      },
    });

    await writeAuditLog({
      req,
      action: 'CREATE',
      entity: 'Sale',
      entityId: sale.id,
      description: `Sale created: ${fullSale?.invoiceNo}, Amount: ${totalAmount}`,
    });

    return res.status(201).json({ success: true, data: fullSale });
  } catch (err) {
    return next(err);
  }
};

export const saleReturn = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { saleId, items, totalDeduction, totalAmount } = req.body;

    const sale = await prisma.sale.findFirst({
      where: { id: saleId, branchId },
      include: { details: { include: { batch: true } } },
    });
    if (!sale) return next(new AppError(404, 'Sale not found'));

    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { code: true } });

    const returnId = `RET-${Date.now()}`;
    await prisma.$transaction(async (tx) => {
      const invoiceNo = await nextInvoiceNo(tx as never, branchId, branch!.code, 'RET');
      const ret = await tx.saleReturn.create({
        data: {
          returnId,
          branchId,
          customerId: sale.customerId,
          saleId,
          invoiceNo,
          returnDate: new Date(),
          totalDeduction: parseFloat(totalDeduction) || 0,
          totalAmount: parseFloat(totalAmount),
          entryId: req.user!.userId,
        },
      });

      for (const item of items) {
        await tx.saleReturnDetail.create({
          data: {
            returnId: ret.id,
            medicineId: item.medicineId,
            qty: parseInt(item.qty),
            total: parseFloat(item.total),
            deduction: parseFloat(item.deduction) || 0,
            date: new Date(),
          },
        });

        // Restore batch qty if batch is linked
        const origDetail = sale.details.find((d) => d.medicineId === item.medicineId);
        if (origDetail?.batchId) {
          await tx.medicineBatch.update({
            where: { id: origDetail.batchId },
            data: { qty: { increment: parseInt(item.qty) }, isActive: true },
          });
        }

        await tx.medicine.update({
          where: { id: item.medicineId },
          data: { instock: { increment: parseInt(item.qty) } },
        });
      }

      // Update customer ledger
      if (sale.customerId) {
        await tx.customerLedger.updateMany({
          where: { customerId: sale.customerId },
          data: {
            totalBalance: { decrement: parseFloat(totalAmount) },
          },
        });
      }
    });

    await writeAuditLog({ req, action: 'CREATE', entity: 'SaleReturn', entityId: saleId, description: `Return processed for sale ${sale.invoiceNo}` });

    return res.status(201).json({ success: true, message: 'Return processed successfully' });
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
        where: { branchId, createdAt: { gte: today, lte: todayEnd } },
        _sum: { totalAmount: true, paidAmount: true, dueAmount: true, totalDiscount: true, cgstAmount: true, sgstAmount: true },
        _count: true,
      }),
    ]);

    return res.json({ success: true, data: { sales, totals } });
  } catch (err) {
    return next(err);
  }
};
