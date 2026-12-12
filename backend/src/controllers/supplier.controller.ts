import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId } from '../utils/branch.utils';
import { writeAuditLog } from '../utils/audit.utils';


export const getSuppliers = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { search, productType, page = '1', limit = '20' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (productType === 'GENERIC' || productType === 'BRANDED' || productType === 'GENERAL') where.productType = productType;
    if (productType === 'NONE') where.productType = null;
    if (search) {
      where.OR = [
        { name: { contains: String(search), mode: 'insensitive' } },
        { phone: { contains: String(search) } },
        { supplierId: { contains: String(search) } },
      ];
    }

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [suppliers, total] = await Promise.all([
      prisma.supplier.findMany({ where, include: { ledger: true }, orderBy: { name: 'asc' }, skip, take: parseInt(String(limit)) }),
      prisma.supplier.count({ where }),
    ]);

    return res.json({ success: true, data: suppliers, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)), totalPages: Math.max(1, Math.ceil(total / parseInt(String(limit)))) } });
  } catch (err) {
    return next(err);
  }
};

export const getSupplierById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const supplier = await prisma.supplier.findFirst({
      where: { id: req.params.id, branchId },
      include: {
        ledger: true,
        accounts: { include: { payments: true }, orderBy: { date: 'desc' }, take: 10 },
        medicines: { select: { id: true, productName: true, instock: true, mrp: true }, take: 10 },
      },
    });
    if (!supplier) return next(new AppError(404, 'Supplier not found'));
    return res.json({ success: true, data: supplier });
  } catch (err) {
    return next(err);
  }
};

export const createSupplier = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { name, email, note, phone, address, gstNumber, returnPolicyDays, leadTimeDays, productType } = req.body;

    const supplierId = `SUP-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const supplier = await prisma.$transaction(async (tx) => {
      const s = await tx.supplier.create({
        data: {
          supplierId,
          branchId,
          name,
          email,
          note,
          phone,
          address,
          gstNumber: gstNumber || null,
          returnPolicyDays: returnPolicyDays ?? null,
          leadTimeDays: leadTimeDays ?? null,
          productType: productType || null,
          image: req.file ? req.file.filename : null,
        },
      });
      await tx.supplierLedger.create({ data: { supplierId: s.id } });
      return s;
    });

    return res.status(201).json({ success: true, data: supplier });
  } catch (err) {
    return next(err);
  }
};

export const updateSupplier = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.supplier.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Supplier not found'));

    const updateData = { ...req.body };
    if (req.file) updateData.image = req.file.filename;

    const supplier = await prisma.supplier.update({ where: { id: req.params.id }, data: updateData });
    return res.json({ success: true, data: supplier });
  } catch (err) {
    return next(err);
  }
};

export const deleteSupplier = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.supplier.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Supplier not found'));
    if (await prisma.purchase.count({ where: { supplierId: existing.id } })) {
      return next(new AppError(409, `${existing.name} has purchase history and cannot be deleted. Mark the supplier inactive instead.`));
    }
    await prisma.supplier.delete({ where: { id: req.params.id } });
    return res.json({ success: true, message: 'Supplier deleted' });
  } catch (err) {
    return next(err);
  }
};

export const getSupplierLedger = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const supplier = await prisma.supplier.findFirst({
      where: { id: req.params.id, branchId },
      include: {
        ledger: true,
        accounts: { include: { payments: { include: { bank: true }, orderBy: { date: 'desc' } }, purchase: { select: { invoiceNo: true, purchaseDate: true } } }, orderBy: { date: 'desc' } },
      },
    });
    if (!supplier) return next(new AppError(404, 'Supplier not found'));
    return res.json({ success: true, data: supplier });
  } catch (err) {
    return next(err);
  }
};

export const makeSupplierPayment = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { supplierId, accountId, type, bankId, chequeNo, issueDate, receiverName, receiverContact, paidAmount } = req.body;
    const amount = Math.round(Number(paidAmount) * 100) / 100;

    const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, branchId } });
    if (!supplier) return next(new AppError(404, 'Supplier not found'));

    if (bankId && !(await prisma.bank.findFirst({ where: { id: bankId, branchId } }))) {
      return next(new AppError(400, 'Bank account not found in this branch'));
    }
    if (type === 'CHEQUE' && !chequeNo) return next(new AppError(400, 'Cheque number is required'));

    const payment = await prisma.$transaction(async (tx) => {
      const account = await tx.supplierAccount.findFirst({
        where: { id: accountId, supplierId, purchase: { branchId } },
        include: { purchase: { select: { invoiceNo: true } } },
      });
      if (!account) throw new AppError(404, 'Purchase invoice not found for this supplier');
      if (amount > Number(account.dueAmount) + 0.001) {
        throw new AppError(400, `Amount ${amount} exceeds the ${Number(account.dueAmount).toFixed(2)} due on invoice ${account.purchase.invoiceNo}`);
      }

      const p = await tx.supplierPayment.create({
        data: {
          supplierId, accountId, type,
          bankId: bankId || null,
          chequeNo: chequeNo || null,
          issueDate: issueDate ? new Date(issueDate) : null,
          receiverName: receiverName || null,
          receiverContact: receiverContact || null,
          paidAmount: amount,
          date: new Date(),
        },
      });
      await tx.supplierAccount.update({
        where: { id: accountId },
        data: { paidAmount: { increment: amount }, dueAmount: { decrement: amount } },
      });
      await tx.supplierLedger.upsert({
        where: { supplierId },
        update: { totalPaid: { increment: amount }, totalDue: { decrement: amount } },
        create: { supplierId, totalPaid: amount, totalDue: -amount },
      });
      return { p, invoiceNo: account.purchase.invoiceNo };
    });

    await writeAuditLog({
      req, action: 'PAYMENT', entity: 'Supplier', entityId: supplierId,
      description: `Paid ${amount} (${type}) to ${supplier.name} against ${payment.invoiceNo}`,
    });

    return res.json({ success: true, message: 'Payment recorded', data: payment.p });
  } catch (err) {
    return next(err);
  }
};
