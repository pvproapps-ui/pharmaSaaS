import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId } from '../utils/branch.utils';


export const getCustomers = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { search, type, page = '1', limit = '20' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (search) {
      where.OR = [
        { name: { contains: String(search), mode: 'insensitive' } },
        { pharmacyName: { contains: String(search), mode: 'insensitive' } },
        { contact: { contains: String(search) } },
        { customerId: { contains: String(search) } },
      ];
    }
    if (type) where.type = type;

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [customers, total] = await Promise.all([
      prisma.customer.findMany({ where, include: { ledger: true }, orderBy: { name: 'asc' }, skip, take: parseInt(String(limit)) }),
      prisma.customer.count({ where }),
    ]);

    return res.json({ success: true, data: customers, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)), totalPages: Math.max(1, Math.ceil(total / parseInt(String(limit)))) } });
  } catch (err) {
    return next(err);
  }
};

export const getCustomerById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const customer = await prisma.customer.findFirst({
      where: { id: req.params.id, branchId },
      include: {
        ledger: true,
        sales: { orderBy: { createdAt: 'desc' }, take: 10, include: { details: true } },
      },
    });
    if (!customer) return next(new AppError(404, 'Customer not found'));
    return res.json({ success: true, data: customer });
  } catch (err) {
    return next(err);
  }
};

export const createCustomer = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { name, pharmacyName, email, type, contact, address, note, regularDiscount, targetAmount, targetDiscount, gstNumber, stateCode, whatsappOptIn, marketingOptIn } = req.body;

    const customerId = `CUS-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const customer = await prisma.$transaction(async (tx) => {
      const c = await tx.customer.create({
        data: {
          customerId,
          branchId,
          name,
          pharmacyName,
          email,
          type: type || 'REGULAR',
          contact,
          address,
          note,
          regularDiscount,
          targetAmount,
          targetDiscount,
          gstNumber: gstNumber ? String(gstNumber).toUpperCase() : null,
          stateCode: stateCode || (gstNumber ? String(gstNumber).slice(0, 2) : null),
          ...(whatsappOptIn || marketingOptIn ? { whatsappOptIn: !!whatsappOptIn, marketingOptIn: !!marketingOptIn, consentUpdatedAt: new Date(), consentSource: 'At registration' } : {}),
          image: req.file ? req.file.filename : null,
        },
      });
      await tx.customerLedger.create({ data: { customerId: c.id } });
      return c;
    });

    return res.status(201).json({ success: true, data: customer });
  } catch (err) {
    return next(err);
  }
};

export const updateCustomer = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.customer.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Customer not found'));

    const updateData = { ...req.body };
    if (req.file) updateData.image = req.file.filename;
    if (updateData.gstNumber) {
      updateData.gstNumber = String(updateData.gstNumber).toUpperCase();
      if (!updateData.stateCode) updateData.stateCode = updateData.gstNumber.slice(0, 2);
    }

    const customer = await prisma.customer.update({ where: { id: req.params.id }, data: updateData });
    return res.json({ success: true, data: customer });
  } catch (err) {
    return next(err);
  }
};

export const deleteCustomer = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.customer.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Customer not found'));
    if (await prisma.sale.count({ where: { customerId: existing.id } })) {
      return next(new AppError(409, `${existing.name} has sales history and cannot be deleted.`));
    }
    await prisma.customer.delete({ where: { id: req.params.id } });
    return res.json({ success: true, message: 'Customer deleted' });
  } catch (err) {
    return next(err);
  }
};

export const getCustomerLedger = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const customer = await prisma.customer.findFirst({
      where: { id: req.params.id, branchId },
      include: {
        ledger: true,
        sales: {
          orderBy: { createdAt: 'desc' },
          select: { id: true, invoiceNo: true, totalAmount: true, paidAmount: true, dueAmount: true, payStatus: true, createdAt: true },
        },
      },
    });
    if (!customer) return next(new AppError(404, 'Customer not found'));

    const [payments, returns] = await Promise.all([
      prisma.salePayment.findMany({
        where: { branchId, customerId: customer.id },
        include: { sale: { select: { invoiceNo: true } }, collector: { select: { name: true } } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
      prisma.saleReturn.findMany({
        where: { branchId, customerId: customer.id },
        include: { sale: { select: { invoiceNo: true } } },
        orderBy: { createdAt: 'desc' },
        take: 200,
      }),
    ]);
    return res.json({ success: true, data: { ...customer, payments, returns } });
  } catch (err) {
    return next(err);
  }
};
