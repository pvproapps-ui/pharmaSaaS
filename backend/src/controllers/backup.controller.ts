import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

/** Export all branch data as JSON */
export const exportBackup = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);

    const branch = await prisma.branch.findUnique({ where: { id: branchId }, include: { settings: true } });
    if (!branch) return next(new AppError(404, 'Branch not found'));

    const [medicines, customers, suppliers, sales, purchases, batches, adjustments] = await Promise.all([
      prisma.medicine.findMany({ where: { branchId } }),
      prisma.customer.findMany({ where: { branchId }, include: { ledger: true } }),
      prisma.supplier.findMany({ where: { branchId }, include: { ledger: true } }),
      prisma.sale.findMany({ where: { branchId }, include: { details: true } }),
      prisma.purchase.findMany({ where: { branchId }, include: { histories: true } }),
      prisma.medicineBatch.findMany({ where: { branchId } }),
      prisma.stockAdjustment.findMany({ where: { branchId } }),
    ]);

    const backup = {
      exportedAt: new Date().toISOString(),
      version: '2.0',
      branchId,
      branchCode: branch.code,
      branchName: branch.name,
      data: {
        branch,
        medicines,
        customers,
        suppliers,
        sales,
        purchases,
        medicineBatches: batches,
        stockAdjustments: adjustments,
      },
    };

    await writeAuditLog({ req, action: 'EXPORT', entity: 'Branch', entityId: branchId, description: 'Full backup exported' });

    res.setHeader('Content-Type', 'application/json');
    res.setHeader('Content-Disposition', `attachment; filename="backup_${branch.code}_${new Date().toISOString().split('T')[0]}.json"`);
    return res.send(JSON.stringify(backup, null, 2));
  } catch (err) {
    return next(err);
  }
};
