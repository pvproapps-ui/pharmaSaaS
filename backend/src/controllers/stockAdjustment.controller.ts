import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { getBranchId, dateRange } from '../utils/branch.utils';
import { addStock, removeStock, linkMovements } from '../utils/stock.ledger';


export const getAdjustments = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { from, to, medicineId, page = '1', limit = '20' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (medicineId) where.medicineId = medicineId;
    if (from || to) {
      where.createdAt = {};
      if (from) (where.createdAt as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.createdAt as Record<string, unknown>).lte = dateRange(undefined, to)!.lte;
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

    return res.json({ success: true, data: adjustments, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)), totalPages: Math.max(1, Math.ceil(total / parseInt(String(limit)))) } });
  } catch (err) {
    return next(err);
  }
};

export const createAdjustment = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { medicineId, type, qty, reason, notes, batchId, batchNo, expiryDate } = req.body;
    const adjQty = Number(qty);

    const result = await prisma.$transaction(async (tx) => {
      const medicine = await tx.medicine.findFirst({ where: { id: medicineId, branchId } });
      if (!medicine) throw new AppError(404, 'Medicine not found');

      const ref = { type: 'ADJUSTMENT' as const, refType: 'StockAdjustment', reason, userId: req.user!.userId };
      let chunks;
      if (type === 'ADD') {
        chunks = [await addStock(tx, {
          ...ref, branchId, medicineId, qty: adjQty, batchId: batchId || null,
          newBatch: batchId ? undefined : {
            batchNo: batchNo || `ADJ-${Date.now()}`,
            expiryDate: expiryDate ? new Date(expiryDate) : medicine.expireDate ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
            purchasePrice: Number(medicine.tradePrice),
            mrp: Number(medicine.mrp),
          },
        })];
      } else {
        // The chosen batch, or earliest-expiring stock first (expired stock goes first)
        chunks = await removeStock(tx, { ...ref, branchId, medicineId, qty: adjQty, batchId: batchId || null });
      }
      const touched = chunks.map((c) => `${c.batchNo ?? 'unbatched'}${type === 'ADD' ? '+' : '-'}${c.qty}`);

      const previousQty = medicine.instock;
      const newQty = type === 'ADD' ? previousQty + adjQty : previousQty - adjQty;
      const adj = await tx.stockAdjustment.create({
        data: {
          branchId, medicineId,
          adjustedById: req.user!.userId,
          type, qty: adjQty, previousQty, newQty, reason,
          notes: [notes, touched.length ? `Batches: ${touched.join(', ')}` : null].filter(Boolean).join(' | ') || null,
        },
      });
      await linkMovements(tx, chunks.map((c) => c.movementId), adj.id);
      return { adj, previousQty, newQty, touched };
    });

    await writeAuditLog({
      req,
      action: 'ADJUST',
      entity: 'Medicine',
      entityId: medicineId,
      description: `Stock ${type}: ${adjQty} units. Reason: ${reason}. ${result.previousQty} → ${result.newQty} (${result.touched.join(', ')})`,
      oldValues: { instock: result.previousQty },
      newValues: { instock: result.newQty },
    });

    return res.status(201).json({ success: true, data: result.adj });
  } catch (err) {
    return next(err);
  }
};
