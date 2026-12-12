import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from './error.middleware';
import { AuthRequest } from './auth.middleware';

export type AccessLevel = 'full' | 'grace' | 'read-only';

/**
 * Subscription state of a branch. Branches that were never put on a plan are
 * not billed (full access). After the end date the grace period still gives
 * full access; after that the pharmacy keeps read and export access to its own
 * data — nothing is deleted or locked away — but cannot record new business.
 */
export async function branchAccess(branchId: string): Promise<{ level: AccessLevel; endDate: Date | null; status: string | null }> {
  const now = new Date();
  const sub = await prisma.branchSubscription.findFirst({ where: { branchId }, orderBy: [{ endDate: 'desc' }, { createdAt: 'desc' }] });
  if (!sub) return { level: 'full', endDate: null, status: null };
  if (sub.status === 'SUSPENDED') return { level: 'read-only', endDate: sub.endDate, status: sub.status };

  const graceEnd = new Date(sub.endDate);
  graceEnd.setDate(graceEnd.getDate() + sub.gracePeriodDays);
  if (graceEnd < now || sub.status === 'EXPIRED') {
    if (sub.status !== 'EXPIRED') await prisma.branchSubscription.update({ where: { id: sub.id }, data: { status: 'EXPIRED' } });
    return { level: 'read-only', endDate: sub.endDate, status: 'EXPIRED' };
  }
  return { level: sub.endDate < now ? 'grace' : 'full', endDate: sub.endDate, status: sub.status };
}

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

export const requireActiveSubscription = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (req.user?.role === 'MASTER_ADMIN') return next();
    const branchId = req.user?.branchId;
    if (!branchId) return next();

    const access = await branchAccess(branchId);
    res.setHeader('X-Subscription-Access', access.level);
    if (access.level === 'read-only' && !READ_METHODS.has(req.method)) {
      return next(new AppError(402, access.status === 'SUSPENDED'
        ? 'SUBSCRIPTION_READ_ONLY: This account is suspended. You can still view and export your data — contact PharmaSmart support.'
        : 'SUBSCRIPTION_READ_ONLY: Your subscription has expired. You can still view and export your data — renew to record new sales and stock.'));
    }
    return next();
  } catch (err) {
    return next(err);
  }
};
