import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { AppError } from '../middleware/error.middleware';
import { lockRow, removeStock, linkMovements } from '../utils/stock.ledger';
import { getBranchId } from '../utils/branch.utils';
import { writeAuditLog } from '../utils/audit.utils';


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
    if (status === 'expired') { where.expiryDate = { lt: now }; where.qty = { gt: 0 }; }
    if (status === 'expiring') where.expiryDate = { gte: now, lte: new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000) };
    if (status === 'active') { where.isActive = true; where.expiryDate = { gte: now }; }

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [batches, total] = await Promise.all([
      prisma.medicineBatch.findMany({
        where,
        include: {
          medicine: { select: { id: true, productName: true, genericName: true } },
          purchase: { select: { id: true, invoiceNo: true, supplier: { select: { id: true, name: true } } } },
        },
        orderBy: { expiryDate: 'asc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.medicineBatch.count({ where }),
    ]);

    return res.json({ success: true, data: batches, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)), totalPages: Math.max(1, Math.ceil(total / parseInt(String(limit)))) } });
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

/** Remove a batch's remaining stock (expired/damaged) and record it as a stock adjustment + WRITE_OFF ledger rows */
async function writeOffBatch(tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0], batchId: string, branchId: string, userId: string, reason: string) {
  await lockRow(tx, 'medicine_batches', batchId);
  const b = await tx.medicineBatch.findFirst({ where: { id: batchId, branchId }, include: { medicine: true } });
  if (!b) throw new AppError(404, 'Batch not found');
  if (b.qty <= 0) return null;
  const chunks = await removeStock(tx, { branchId, medicineId: b.medicineId, qty: b.qty, batchId: b.id, type: 'WRITE_OFF', refType: 'StockAdjustment', reason, userId });
  const adj = await tx.stockAdjustment.create({
    data: {
      branchId, medicineId: b.medicineId, adjustedById: userId, type: 'REMOVE', qty: b.qty,
      previousQty: b.medicine.instock, newQty: b.medicine.instock - b.qty, reason,
      notes: `Batch ${b.batchNo} (exp ${b.expiryDate.toISOString().slice(0, 10)}) written off`,
    },
  });
  await linkMovements(tx, chunks.map((c) => c.movementId), adj.id);
  return adj;
}

export const writeOff = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const reason = String(req.body?.reason || 'Expired');
    const adj = await prisma.$transaction((tx) => writeOffBatch(tx, req.params.id, branchId, req.user!.userId, reason));
    if (!adj) return next(new AppError(400, 'This batch has no stock left'));
    await writeAuditLog({ req, action: 'ADJUST', entity: 'MedicineBatch', entityId: req.params.id, description: `Batch written off: ${adj.qty} units (${reason})` });
    return res.json({ success: true, data: adj });
  } catch (err) {
    return next(err);
  }
};

/** Write off every expired batch that still holds stock */
export const writeOffAllExpired = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const expired = await prisma.medicineBatch.findMany({ where: { branchId, qty: { gt: 0 }, expiryDate: { lt: new Date() } }, select: { id: true } });
    let units = 0;
    await prisma.$transaction(async (tx) => {
      for (const b of expired) {
        const adj = await writeOffBatch(tx, b.id, branchId, req.user!.userId, 'Expired');
        units += adj?.qty ?? 0;
      }
    });
    await writeAuditLog({ req, action: 'ADJUST', entity: 'MedicineBatch', description: `Expired stock written off: ${expired.length} batches, ${units} units` });
    return res.json({ success: true, data: { batches: expired.length, units } });
  } catch (err) {
    return next(err);
  }
};
