import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { Prisma } from '@prisma/client';
import { FEATURES } from '../utils/entitlements';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';

// ── helpers ──────────────────────────────────────────────────────────────────

const syncExpiredSubscriptions = async () => {
  const now = new Date();
  // Mark ACTIVE subs whose grace period is fully past as EXPIRED
  await prisma.branchSubscription.updateMany({
    where: {
      status: 'ACTIVE',
      endDate: { lt: now },
    },
    data: { status: 'GRACE' },
  });
  // Mark GRACE subs fully expired
  await prisma.$executeRaw`
    UPDATE branch_subscriptions
    SET status = 'EXPIRED'
    WHERE status = 'GRACE'
      AND "endDate" + ("gracePeriodDays" * INTERVAL '1 day') < NOW()
  `;
};

// ── Plans ─────────────────────────────────────────────────────────────────────

export const getPlans = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const plans = await prisma.subscriptionPlan.findMany({
      orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
    });
    return res.json({ success: true, data: plans });
  } catch (err) { return next(err); }
};

export const createPlan = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name, description, monthlyPrice, yearlyPrice, amcCharge, otcCharge, maxUsers, maxMedicines, features, sortOrder, entitlements } = req.body;
    const plan = await prisma.subscriptionPlan.create({
      data: {
        name, description,
        monthlyPrice: parseFloat(monthlyPrice) || 0,
        yearlyPrice: parseFloat(yearlyPrice) || 0,
        amcCharge: parseFloat(amcCharge) || 0,
        otcCharge: parseFloat(otcCharge) || 0,
        maxUsers: maxUsers ? parseInt(maxUsers) : null,
        maxMedicines: maxMedicines ? parseInt(maxMedicines) : null,
        features: features || null,
        ...(entitlements !== undefined ? { entitlements: Array.isArray(entitlements) ? entitlements.filter((f: string) => f in FEATURES) : Prisma.DbNull } : {}),
        sortOrder: parseInt(sortOrder) || 0,
      },
    });
    return res.status(201).json({ success: true, data: plan });
  } catch (err) { return next(err); }
};

export const updatePlan = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name, description, monthlyPrice, yearlyPrice, amcCharge, otcCharge, maxUsers, maxMedicines, features, sortOrder, entitlements } = req.body;
    const plan = await prisma.subscriptionPlan.update({
      where: { id: req.params.id },
      data: {
        name, description,
        monthlyPrice: parseFloat(monthlyPrice) || 0,
        yearlyPrice: parseFloat(yearlyPrice) || 0,
        amcCharge: parseFloat(amcCharge) || 0,
        otcCharge: parseFloat(otcCharge) || 0,
        maxUsers: maxUsers ? parseInt(maxUsers) : null,
        maxMedicines: maxMedicines ? parseInt(maxMedicines) : null,
        features: features || null,
        ...(entitlements !== undefined ? { entitlements: Array.isArray(entitlements) ? entitlements.filter((f: string) => f in FEATURES) : Prisma.DbNull } : {}),
        sortOrder: parseInt(sortOrder) || 0,
      },
    });
    return res.json({ success: true, data: plan });
  } catch (err) { return next(err); }
};

export const togglePlan = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: req.params.id } });
    if (!plan) return next(new AppError(404, 'Plan not found'));
    const updated = await prisma.subscriptionPlan.update({
      where: { id: req.params.id },
      data: { isActive: !plan.isActive },
    });
    return res.json({ success: true, data: updated });
  } catch (err) { return next(err); }
};

// ── Branch Subscriptions ──────────────────────────────────────────────────────

export const getBranchSubscription = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await syncExpiredSubscriptions();
    const { branchId } = req.params;
    const [current, history] = await Promise.all([
      prisma.branchSubscription.findFirst({
        where: { branchId, status: { in: ['ACTIVE', 'GRACE'] } },
        include: { plan: true, payments: { orderBy: { paidAt: 'desc' } } },
        orderBy: { createdAt: 'desc' },
      }),
      prisma.branchSubscription.findMany({
        where: { branchId },
        include: { plan: true },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
    ]);
    return res.json({ success: true, data: { current, history } });
  } catch (err) { return next(err); }
};

export const createSubscription = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { branchId } = req.params;
    const {
      planId, interval, startDate, pricePaid, otcPaid, amcPaid,
      discountApplied, referralCode, notes, gracePeriodDays,
      paymentMethod, paymentReference, paymentBank, paymentNotes,
    } = req.body;

    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan) return next(new AppError(404, 'Plan not found'));

    const start = startDate ? new Date(startDate) : new Date();
    const months = interval === 'YEARLY' ? 12 : 1;
    const end = new Date(start);
    end.setMonth(end.getMonth() + months);

    // Resolve referral
    let referralId: string | undefined;
    if (referralCode) {
      const referral = await prisma.referral.findUnique({ where: { referralCode } });
      if (referral && referral.status === 'PENDING') {
        await prisma.referral.update({
          where: { id: referral.id },
          data: { refereeBranchId: branchId, status: 'ACTIVE' },
        });
        referralId = referral.id;
      }
    }

    const subscription = await prisma.$transaction(async (tx) => {
      const sub = await tx.branchSubscription.create({
        data: {
          branchId, planId, interval,
          status: 'ACTIVE',
          startDate: start,
          endDate: end,
          gracePeriodDays: parseInt(gracePeriodDays) || 7,
          pricePaid: parseFloat(pricePaid) || 0,
          otcPaid: parseFloat(otcPaid) || 0,
          amcPaid: parseFloat(amcPaid) || 0,
          discountApplied: parseFloat(discountApplied) || 0,
          referralId,
          notes,
          renewedById: req.user!.userId,
        },
        include: { plan: true },
      });

      await tx.paymentRecord.create({
        data: {
          branchId,
          subscriptionId: sub.id,
          amount: parseFloat(pricePaid) || 0,
          method: paymentMethod || 'CASH',
          reference: paymentReference || null,
          bankName: paymentBank || null,
          notes: paymentNotes || null,
          recordedById: req.user!.userId,
        },
      });

      return sub;
    });

    return res.status(201).json({ success: true, data: subscription });
  } catch (err) { return next(err); }
};

export const renewSubscription = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { branchId } = req.params;
    const {
      planId, interval, pricePaid, amcPaid, discountApplied, notes, gracePeriodDays,
      paymentMethod, paymentReference, paymentBank, paymentNotes,
    } = req.body;

    const plan = await prisma.subscriptionPlan.findUnique({ where: { id: planId } });
    if (!plan) return next(new AppError(404, 'Plan not found'));

    // Expire any existing active sub
    await prisma.branchSubscription.updateMany({
      where: { branchId, status: { in: ['ACTIVE', 'GRACE'] } },
      data: { status: 'EXPIRED' },
    });

    const start = new Date();
    const months = interval === 'YEARLY' ? 12 : 1;
    const end = new Date(start);
    end.setMonth(end.getMonth() + months);

    // Find & redeem active referral for this branch
    let referralId: string | undefined;
    let finalDiscount = parseFloat(discountApplied) || 0;
    const activeReferral = await prisma.referral.findFirst({
      where: { refereeBranchId: branchId, status: 'ACTIVE' },
    });
    if (activeReferral) {
      const refDiscount = activeReferral.discountPercent
        ? (parseFloat(pricePaid) * Number(activeReferral.discountPercent)) / 100
        : Number(activeReferral.discountAmount);
      finalDiscount = Math.max(finalDiscount, refDiscount);
      referralId = activeReferral.id;
    }

    const subscription = await prisma.$transaction(async (tx) => {
      const sub = await tx.branchSubscription.create({
        data: {
          branchId, planId, interval,
          status: 'ACTIVE',
          startDate: start,
          endDate: end,
          gracePeriodDays: parseInt(gracePeriodDays) || 7,
          pricePaid: parseFloat(pricePaid) || 0,
          otcPaid: 0,
          amcPaid: parseFloat(amcPaid) || 0,
          discountApplied: finalDiscount,
          referralId,
          notes,
          renewedById: req.user!.userId,
        },
        include: { plan: true },
      });

      await tx.paymentRecord.create({
        data: {
          branchId,
          subscriptionId: sub.id,
          amount: parseFloat(pricePaid) || 0,
          method: paymentMethod || 'CASH',
          reference: paymentReference || null,
          bankName: paymentBank || null,
          notes: paymentNotes || null,
          recordedById: req.user!.userId,
        },
      });

      if (activeReferral) {
        await tx.referral.update({
          where: { id: activeReferral.id },
          data: { status: 'REDEEMED', redeemedAt: new Date() },
        });
      }

      return sub;
    });

    return res.status(201).json({ success: true, data: subscription });
  } catch (err) { return next(err); }
};

export const updateSubscriptionStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { status } = req.body;
    const sub = await prisma.branchSubscription.update({
      where: { id: req.params.id },
      data: { status },
    });
    return res.json({ success: true, data: sub });
  } catch (err) { return next(err); }
};

// ── Expiry Alerts ─────────────────────────────────────────────────────────────

export const getExpiringBranches = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await syncExpiredSubscriptions();
    const in30days = new Date();
    in30days.setDate(in30days.getDate() + 30);
    const subs = await prisma.branchSubscription.findMany({
      where: {
        status: { in: ['ACTIVE', 'GRACE'] },
        endDate: { lte: in30days },
      },
      include: { branch: { select: { id: true, name: true, code: true } }, plan: true },
      orderBy: { endDate: 'asc' },
    });
    return res.json({ success: true, data: subs });
  } catch (err) { return next(err); }
};

// ── Referrals ─────────────────────────────────────────────────────────────────

export const getReferrals = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const referrals = await prisma.referral.findMany({
      include: {
        referrerBranch: { select: { id: true, name: true, code: true } },
        refereeBranch: { select: { id: true, name: true, code: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ success: true, data: referrals });
  } catch (err) { return next(err); }
};

export const createReferral = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { referrerBranchId, refereeEmail, discountAmount, discountPercent, expiresAt } = req.body;
    const branch = await prisma.branch.findUnique({ where: { id: referrerBranchId } });
    if (!branch) return next(new AppError(404, 'Referrer branch not found'));
    const code = `REF-${branch.code}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
    const referral = await prisma.referral.create({
      data: {
        referrerBranchId,
        refereeEmail: refereeEmail || null,
        referralCode: code,
        discountAmount: parseFloat(discountAmount) || 0,
        discountPercent: discountPercent ? parseFloat(discountPercent) : null,
        expiresAt: expiresAt ? new Date(expiresAt) : null,
      },
    });
    return res.status(201).json({ success: true, data: referral });
  } catch (err) { return next(err); }
};

export const getBranchReferrals = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const referrals = await prisma.referral.findMany({
      where: { referrerBranchId: req.params.branchId },
      include: {
        refereeBranch: { select: { id: true, name: true, code: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    return res.json({ success: true, data: referrals });
  } catch (err) { return next(err); }
};
