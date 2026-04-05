import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from './error.middleware';
import { AuthRequest } from './auth.middleware';

export const requireActiveSubscription = async (req: AuthRequest, res: Response, next: NextFunction) => {
  if (req.user?.role === 'MASTER_ADMIN') return next();
  const branchId = req.user?.branchId;
  if (!branchId) return next();

  const now = new Date();
  const sub = await prisma.branchSubscription.findFirst({
    where: { branchId, status: { in: ['ACTIVE', 'GRACE'] } },
    orderBy: { createdAt: 'desc' },
  });

  if (!sub) {
    // Check if the branch has ever had a subscription (i.e. billing is actually enforced for this branch)
    const anySubForBranch = await prisma.branchSubscription.findFirst({ where: { branchId } });
    if (!anySubForBranch) {
      // No subscription ever assigned — allow access (master admin hasn't set up billing yet)
      return next();
    }
    // Had a subscription before but none active now — blocked
    return next(new AppError(403, 'No active subscription. Please contact your administrator.'));
  }

  // Check if fully expired (past grace period)
  const graceEnd = new Date(sub.endDate);
  graceEnd.setDate(graceEnd.getDate() + sub.gracePeriodDays);
  if (graceEnd < now) {
    await prisma.branchSubscription.update({ where: { id: sub.id }, data: { status: 'EXPIRED' } });
    return next(new AppError(403, 'Your subscription has expired. Please contact your administrator to renew.'));
  }

  // Within grace — warn but allow
  if (sub.endDate < now) {
    res.setHeader('X-Subscription-Warning', 'grace-period');
  }

  return next();
};
