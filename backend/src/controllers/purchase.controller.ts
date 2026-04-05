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

export const getPurchases = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { search, supplierId, from, to, page = '1', limit = '20' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (search) {
      where.OR = [
        { invoiceNo: { contains: String(search), mode: 'insensitive' } },
        { supplier: { name: { contains: String(search), mode: 'insensitive' } } },
      ];
    }
    if (supplierId) where.supplierId = supplierId;
    if (from || to) {
      where.purchaseDate = {};
      if (from) (where.purchaseDate as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.purchaseDate as Record<string, unknown>).lte = new Date(String(to));
    }

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [purchases, total] = await Promise.all([
      prisma.purchase.findMany({
        where,
        include: {
          supplier: { select: { id: true, name: true } },
          user: { select: { id: true, name: true } },
          histories: { include: { medicine: { select: { id: true, productName: true } } } },
        },
        orderBy: { purchaseDate: 'desc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.purchase.count({ where }),
    ]);

    return res.json({ success: true, data: purchases, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)) } });
  } catch (err) {
    return next(err);
  }
};

export const getPurchaseById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const purchase = await prisma.purchase.findFirst({
      where: { id: req.params.id, branchId },
      include: {
        supplier: true,
        user: { select: { id: true, name: true } },
        histories: { include: { medicine: true } },
        batches: true,
        account: { include: { payments: { include: { bank: true } } } },
      },
    });
    if (!purchase) return next(new AppError(404, 'Purchase not found'));
    return res.json({ success: true, data: purchase });
  } catch (err) {
    return next(err);
  }
};

export const createPurchase = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const {
      supplierId, invoiceNo, purchaseDate, details,
      totalDiscount, cgstAmount, sgstAmount, grandTotal, items,
    } = req.body;

    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { code: true } });
    if (!branch) return next(new AppError(404, 'Branch not found'));

    const purchase = await prisma.$transaction(async (tx) => {
      const purchaseInvoiceNo = invoiceNo || await nextInvoiceNo(tx as never, branchId, branch.code, 'PUR');
      const purchaseId = `PUR-${Date.now()}`;

      const p = await tx.purchase.create({
        data: {
          purchaseId,
          branchId,
          supplierId,
          invoiceNo: purchaseInvoiceNo,
          purchaseDate: purchaseDate ? new Date(purchaseDate) : new Date(),
          details,
          totalDiscount: parseFloat(totalDiscount) || 0,
          cgstAmount: parseFloat(cgstAmount) || 0,
          sgstAmount: parseFloat(sgstAmount) || 0,
          grandTotal: parseFloat(grandTotal),
          entryId: req.user!.userId,
        },
      });

      for (const item of items) {
        const qty = parseInt(item.qty);
        const supplierPrice = parseFloat(item.supplierPrice);
        const mrp = item.mrp ? parseFloat(item.mrp) : supplierPrice;

        // Create MedicineBatch for proper batch tracking
        let batch = null;
        if (item.batchNo || item.expireDate) {
          batch = await tx.medicineBatch.create({
            data: {
              medicineId: item.medicineId,
              branchId,
              purchaseId: p.id,
              batchNo: item.batchNo || `BATCH-${Date.now()}`,
              expiryDate: item.expireDate ? new Date(item.expireDate) : new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
              qty,
              purchasePrice: supplierPrice,
              mrp,
              isActive: true,
            },
          });
        }

        await tx.purchaseHistory.create({
          data: {
            purchaseId: p.id,
            medicineId: item.medicineId,
            supplierId,
            batchId: batch?.id ?? null,
            batchNo: item.batchNo || null,
            qty,
            supplierPrice,
            discount: item.discount ? parseFloat(item.discount) : null,
            expireDate: item.expireDate ? new Date(item.expireDate) : null,
            hsnCode: item.hsnCode || null,
            gstRate: item.gstRate ? parseFloat(item.gstRate) : null,
            cgstAmount: item.cgstAmount ? parseFloat(item.cgstAmount) : null,
            sgstAmount: item.sgstAmount ? parseFloat(item.sgstAmount) : null,
            totalAmount: parseFloat(item.totalAmount),
          },
        });

        // Update medicine stock and sync primary batch info
        await tx.medicine.update({
          where: { id: item.medicineId },
          data: {
            instock: { increment: qty },
            tradePrice: supplierPrice,
            expireDate: item.expireDate ? new Date(item.expireDate) : undefined,
            batchNo: item.batchNo || undefined,
            hsnCode: item.hsnCode || undefined,
          },
        });
      }

      // Create supplier account
      await tx.supplierAccount.create({
        data: {
          supplierId,
          purchaseId: p.id,
          totalAmount: parseFloat(grandTotal),
          dueAmount: parseFloat(grandTotal),
          date: new Date(),
        },
      });

      // Update supplier ledger
      await tx.supplierLedger.upsert({
        where: { supplierId },
        update: {
          totalAmount: { increment: parseFloat(grandTotal) },
          totalDue: { increment: parseFloat(grandTotal) },
        },
        create: {
          supplierId,
          totalAmount: parseFloat(grandTotal),
          totalDue: parseFloat(grandTotal),
        },
      });

      return p;
    });

    await writeAuditLog({
      req,
      action: 'CREATE',
      entity: 'Purchase',
      entityId: purchase.id,
      description: `Purchase created: ${purchase.invoiceNo}, Total: ${grandTotal}`,
    });

    return res.status(201).json({ success: true, data: purchase });
  } catch (err) {
    return next(err);
  }
};

export const purchaseReturn = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { purchaseId, items, totalDeduction } = req.body;

    const purchase = await prisma.purchase.findFirst({
      where: { id: purchaseId, branchId },
      include: { histories: true },
    });
    if (!purchase) return next(new AppError(404, 'Purchase not found'));

    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { code: true } });

    await prisma.$transaction(async (tx) => {
      const returnId = `PRET-${Date.now()}`;
      const invoiceNo = await nextInvoiceNo(tx as never, branchId, branch!.code, 'PRET');

      const ret = await tx.purchaseReturn.create({
        data: {
          returnId,
          purchaseId,
          supplierId: purchase.supplierId,
          invoiceNo,
          returnDate: new Date(),
          totalDeduction: parseFloat(totalDeduction) || 0,
        },
      });

      for (const item of items) {
        await tx.purchaseReturnDetail.create({
          data: {
            returnId: ret.id,
            purchaseId,
            supplierId: purchase.supplierId,
            medicineId: item.medicineId,
            returnQty: parseInt(item.qty),
            deductionAmount: parseFloat(item.deductionAmount),
          },
        });

        // Reduce batch qty if applicable
        const hist = purchase.histories.find((h) => h.medicineId === item.medicineId);
        if (hist?.batchId) {
          await tx.medicineBatch.update({
            where: { id: hist.batchId },
            data: { qty: { decrement: parseInt(item.qty) } },
          });
        }

        await tx.medicine.update({
          where: { id: item.medicineId },
          data: { instock: { decrement: parseInt(item.qty) } },
        });
      }
    });

    await writeAuditLog({ req, action: 'CREATE', entity: 'PurchaseReturn', entityId: purchaseId, description: 'Purchase return processed' });

    return res.status(201).json({ success: true, message: 'Purchase return processed' });
  } catch (err) {
    return next(err);
  }
};
