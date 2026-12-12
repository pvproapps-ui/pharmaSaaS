import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';

/** Paid features a plan can include. Everything else is in every plan. */
export const FEATURES = {
  ai_assistant: 'Ask PharmaSmart (AI assistant)',
  ai_bill_reading: 'AI supplier-bill reading',
  purchase_planning: 'Purchase planning & forecasts',
  multi_branch: 'Branch transfers & consolidated reports',
  crm: 'Customer reminders, loyalty & retention',
  insights: 'Automatic business insights',
} as const;
export type Feature = keyof typeof FEATURES;

/**
 * Features the branch's current plan unlocks. No subscription, or a plan
 * created before entitlements existed (entitlements = null), unlocks everything
 * so existing pharmacies keep what they have.
 */
export async function branchFeatures(branchId: string): Promise<Set<Feature> | 'all'> {
  const sub = await prisma.branchSubscription.findFirst({ where: { branchId }, orderBy: [{ endDate: 'desc' }, { createdAt: 'desc' }], include: { plan: { select: { entitlements: true } } } });
  if (!sub || sub.plan.entitlements == null) return 'all';
  const list = Array.isArray(sub.plan.entitlements) ? (sub.plan.entitlements as string[]) : [];
  return new Set(list.filter((f): f is Feature => f in FEATURES));
}

/** Route guard: 403 with a clear upgrade message when the plan lacks the feature */
export const requireFeature = (feature: Feature) => async (req: AuthRequest, _res: Response, next: NextFunction) => {
  try {
    if (req.user?.role === 'MASTER_ADMIN' || !req.user?.branchId) return next();
    const f = await branchFeatures(req.user.branchId);
    if (f === 'all' || f.has(feature)) return next();
    return next(new AppError(403, `PLAN_FEATURE: ${FEATURES[feature]} is not part of your plan. Upgrade your subscription to use it.`));
  } catch (err) {
    return next(err);
  }
};
