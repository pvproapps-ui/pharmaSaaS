import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

export const getSuppliers = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { search, page = '1', limit = '20' } = req.query;

    const where: Record<string, unknown> = { branchId };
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

    return res.json({ success: true, data: suppliers, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)) } });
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
    const { name, email, note, phone, address } = req.body;

    const supplierId = `SUP-${Date.now()}`;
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
        accounts: { include: { payments: { include: { bank: true } } }, orderBy: { date: 'desc' } },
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

    const supplier = await prisma.supplier.findFirst({ where: { id: supplierId, branchId } });
    if (!supplier) return next(new AppError(404, 'Supplier not found'));

    const account = await prisma.supplierAccount.findUnique({ where: { id: accountId } });
    if (!account) return next(new AppError(404, 'Account not found'));

    await prisma.$transaction(async (tx) => {
      await tx.supplierPayment.create({
        data: {
          supplierId,
          accountId,
          type,
          bankId: bankId || null,
          chequeNo,
          issueDate: issueDate ? new Date(issueDate) : null,
          receiverName,
          receiverContact,
          paidAmount,
          date: new Date(),
        },
      });

      await tx.supplierAccount.update({
        where: { id: accountId },
        data: {
          paidAmount: { increment: paidAmount },
          dueAmount: { decrement: paidAmount },
        },
      });

      await tx.supplierLedger.update({
        where: { supplierId },
        data: { totalPaid: { increment: paidAmount }, totalDue: { decrement: paidAmount } },
      });
    });

    return res.json({ success: true, message: 'Payment recorded' });
  } catch (err) {
    return next(err);
  }
};
