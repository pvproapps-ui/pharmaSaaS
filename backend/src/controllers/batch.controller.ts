import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { AppError } from '../middleware/error.middleware';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

/** List all batches for a medicine */
export const getBatchesByMedicine = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { medicineId } = req.params;
    const { active } = req.query;

    const where: Record<string, unknown> = { medicineId, branchId };
    if (active === 'true') where.isActive = true;

    const batches = await prisma.medicineBatch.findMany({
      where,
      include: { purchase: { select: { id: true, invoiceNo: true, purchaseDate: true } } },
      orderBy: { expiryDate: 'asc' },
    });
    return res.json({ success: true, data: batches });
  } catch (err) {
    return next(err);
  }
};

/** All batches across branch — expiry view */
export const getAllBatches = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { status, page = '1', limit = '50' } = req.query;
    const now = new Date();

    const where: Record<string, unknown> = { branchId };
    if (status === 'expired') where.expiryDate = { lt: now };
    if (status === 'expiring') where.expiryDate = { gte: now, lte: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000) };
    if (status === 'active') { where.isActive = true; where.expiryDate = { gte: now }; }

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [batches, total] = await Promise.all([
      prisma.medicineBatch.findMany({
        where,
        include: { medicine: { select: { id: true, productName: true, genericName: true } } },
        orderBy: { expiryDate: 'asc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.medicineBatch.count({ where }),
    ]);

    return res.json({ success: true, data: batches, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)) } });
  } catch (err) {
    return next(err);
  }
};

/** Expiry summary: expired, expiring soon, active */
export const getBatchExpirySummary = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const now = new Date();
    const in30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
    const in60 = new Date(now.getTime() + 60 * 24 * 60 * 60 * 1000);

    const [expired, expiring30, expiring60] = await Promise.all([
      prisma.medicineBatch.count({ where: { branchId, expiryDate: { lt: now }, qty: { gt: 0 } } }),
      prisma.medicineBatch.count({ where: { branchId, expiryDate: { gte: now, lt: in30 }, qty: { gt: 0 } } }),
      prisma.medicineBatch.count({ where: { branchId, expiryDate: { gte: in30, lt: in60 }, qty: { gt: 0 } } }),
    ]);

    return res.json({ success: true, data: { expired, expiring30, expiring60 } });
  } catch (err) {
    return next(err);
  }
};

/** Get a single batch */
export const getBatchById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const batch = await prisma.medicineBatch.findFirst({
      where: { id: req.params.id, branchId },
      include: {
        medicine: true,
        purchase: { select: { id: true, invoiceNo: true, purchaseDate: true } },
      },
    });
    if (!batch) return next(new AppError(404, 'Batch not found'));
    return res.json({ success: true, data: batch });
  } catch (err) {
    return next(err);
  }
};
