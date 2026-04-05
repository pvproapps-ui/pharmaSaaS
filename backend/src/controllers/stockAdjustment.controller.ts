import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

export const getAdjustments = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { from, to, medicineId, page = '1', limit = '20' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (medicineId) where.medicineId = medicineId;
    if (from || to) {
      where.createdAt = {};
      if (from) (where.createdAt as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.createdAt as Record<string, unknown>).lte = new Date(String(to));
    }

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [adjustments, total] = await Promise.all([
      prisma.stockAdjustment.findMany({
        where,
        include: {
          medicine: { select: { id: true, productName: true, genericName: true } },
          adjustedBy: { select: { id: true, name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.stockAdjustment.count({ where }),
    ]);

    return res.json({ success: true, data: adjustments, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)) } });
  } catch (err) {
    return next(err);
  }
};

export const createAdjustment = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { medicineId, type, qty, reason, notes } = req.body;

    const medicine = await prisma.medicine.findFirst({ where: { id: medicineId, branchId } });
    if (!medicine) return next(new AppError(404, 'Medicine not found'));

    const previousQty = medicine.instock;
    const adjQty = parseInt(qty);
    const newQty = type === 'ADD' ? previousQty + adjQty : previousQty - adjQty;

    if (newQty < 0) {
      return next(new AppError(400, `Cannot remove ${adjQty} units — only ${previousQty} in stock`));
    }

    const adjustment = await prisma.$transaction(async (tx) => {
      const adj = await tx.stockAdjustment.create({
        data: {
          branchId,
          medicineId,
          adjustedById: req.user!.userId,
          type,
          qty: adjQty,
          previousQty,
          newQty,
          reason,
          notes: notes || null,
        },
      });

      await tx.medicine.update({
        where: { id: medicineId },
        data: { instock: newQty },
      });

      return adj;
    });

    await writeAuditLog({
      req,
      action: 'ADJUST',
      entity: 'Medicine',
      entityId: medicineId,
      description: `Stock ${type}: ${adjQty} units. Reason: ${reason}. ${previousQty} → ${newQty}`,
      oldValues: { instock: previousQty },
      newValues: { instock: newQty },
    });

    return res.status(201).json({ success: true, data: adjustment });
  } catch (err) {
    return next(err);
  }
};
