import { Prisma } from '@prisma/client';
import { AppError } from '../middleware/error.middleware';

type Db = Prisma.TransactionClient | import('@prisma/client').PrismaClient;

export interface LoyaltyRules { enabled: boolean; earnPer100: number; pointValue: number; minRedeem: number }

export async function loyaltyRules(db: Db, branchId: string): Promise<LoyaltyRules> {
  const s = await db.branchSettings.findUnique({ where: { branchId }, select: { loyaltyEnabled: true, loyaltyEarnPer100: true, loyaltyPointValue: true, loyaltyMinRedeem: true } });
  return { enabled: !!s?.loyaltyEnabled, earnPer100: Number(s?.loyaltyEarnPer100 ?? 1), pointValue: Number(s?.loyaltyPointValue ?? 1), minRedeem: s?.loyaltyMinRedeem ?? 100 };
}

/** Money value of redeeming points, after checking the rules and the customer's balance */
export async function redemptionValue(db: Db, branchId: string, customerId: string | null | undefined, points: number | null | undefined) {
  const p = Math.floor(Number(points) || 0);
  if (p <= 0) return { points: 0, value: 0 };
  const rules = await loyaltyRules(db, branchId);
  if (!rules.enabled) throw new AppError(400, 'Loyalty points are not switched on for this pharmacy');
  if (!customerId) throw new AppError(400, 'Select the customer to redeem points');
  if (p < rules.minRedeem) throw new AppError(400, `At least ${rules.minRedeem} points are needed to redeem`);
  const c = await db.customer.findFirst({ where: { id: customerId, branchId }, select: { loyaltyPoints: true } });
  if (!c) throw new AppError(400, 'Customer not found in this branch');
  if (c.loyaltyPoints < p) throw new AppError(400, `The customer has only ${c.loyaltyPoints} points`);
  return { points: p, value: Math.round(p * rules.pointValue * 100) / 100 };
}

/** Earn and redeem for a new invoice, inside its transaction */
export async function applySaleLoyalty(tx: Prisma.TransactionClient, o: { branchId: string; customerId: string; saleId: string; billTotal: number; redeemPoints: number; userId: string }) {
  const rules = await loyaltyRules(tx, o.branchId);
  if (!rules.enabled) return { earned: 0, redeemed: 0 };
  if (o.redeemPoints > 0) {
    // Conditional so the same points cannot be spent twice by two bills at once
    const u = await tx.customer.updateMany({ where: { id: o.customerId, loyaltyPoints: { gte: o.redeemPoints } }, data: { loyaltyPoints: { decrement: o.redeemPoints } } });
    if (u.count === 0) throw new AppError(409, 'Loyalty balance changed — please retry');
    await tx.loyaltyEntry.create({ data: { branchId: o.branchId, customerId: o.customerId, saleId: o.saleId, type: 'REDEEM', points: -o.redeemPoints, userId: o.userId } });
  }
  const earned = Math.floor((o.billTotal / 100) * rules.earnPer100);
  if (earned > 0) {
    await tx.customer.update({ where: { id: o.customerId }, data: { loyaltyPoints: { increment: earned } } });
    await tx.loyaltyEntry.create({ data: { branchId: o.branchId, customerId: o.customerId, saleId: o.saleId, type: 'EARN', points: earned, userId: o.userId } });
  }
  return { earned, redeemed: o.redeemPoints };
}

/**
 * Undo loyalty for a cancelled invoice (fraction = 1) or part of it for a
 * return (fraction = refund / bill). Redeemed points come back only on a full
 * cancellation; earned points are taken back in proportion.
 */
export async function reverseSaleLoyalty(tx: Prisma.TransactionClient, o: { branchId: string; saleId: string; customerId: string | null; fraction: number; userId: string; note: string }) {
  if (!o.customerId) return 0;
  const entries = await tx.loyaltyEntry.findMany({ where: { saleId: o.saleId } });
  if (!entries.length) return 0;
  const earned = entries.filter((e) => e.type === 'EARN').reduce((s, e) => s + e.points, 0);
  const redeemed = -entries.filter((e) => e.type === 'REDEEM').reduce((s, e) => s + e.points, 0);
  let delta: number;
  if (o.fraction >= 1) {
    // Cancellation (only possible before any return): undo the earn, give back what was redeemed
    delta = -earned + redeemed;
  } else {
    // Return: take back earned points in proportion, never more than were earned on this invoice
    const takenBack = -entries.filter((e) => e.type === 'REVERSE').reduce((s, e) => s + e.points, 0);
    delta = -Math.min(Math.max(0, earned - takenBack), Math.floor(earned * o.fraction));
  }
  if (!delta) return 0;
  await tx.customer.update({ where: { id: o.customerId }, data: { loyaltyPoints: { increment: delta } } });
  await tx.loyaltyEntry.create({ data: { branchId: o.branchId, customerId: o.customerId, saleId: o.saleId, type: 'REVERSE', points: delta, note: o.note, userId: o.userId } });
  return delta;
}
