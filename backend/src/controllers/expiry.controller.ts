import { Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId } from '../utils/branch.utils';

const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const DAY = 86400000;
export const EXPIRY_BUCKETS = [30, 60, 90, 180] as const;

/** Supplier return window: can expired stock of this batch still go back? */
export function returnEligibility(expiry: Date, policyDays: number | null | undefined, now = new Date()) {
  if (policyDays == null) return { status: 'unknown' as const, deadline: null };
  const deadline = new Date(expiry.getTime() + policyDays * DAY);
  return { status: now <= deadline ? 'eligible' as const : 'lapsed' as const, deadline };
}

/** Units a branch is expected to sell of one medicine per day, from the last 60 days */
async function dailyVelocity(medicineIds: string[], since: Date) {
  if (!medicineIds.length) return new Map<string, number>();
  const rows = await prisma.saleDetail.groupBy({
    by: ['medicineId'],
    where: { medicineId: { in: medicineIds }, sale: { status: 'COMPLETED', createdAt: { gte: since } } },
    _sum: { qty: true },
  });
  const days = Math.max(1, (Date.now() - since.getTime()) / DAY);
  return new Map(rows.map((r) => [r.medicineId, (r._sum.qty ?? 0) / days]));
}

/**
 * GET /expiry/overview?horizon=90 — everything about stock that is expiring or
 * expired: value at risk (at cost), buckets, breakdowns, supplier-return
 * eligibility, transfer suggestions, and losses/recoveries that the stock
 * ledger can actually prove.
 */
export const getExpiryOverview = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const horizon = Math.min(365, Math.max(7, parseInt(String(req.query.horizon ?? '90')) || 90));
    return res.json({ success: true, data: await buildExpiryOverview(branchId, horizon) });
  } catch (err) {
    return next(err);
  }
};

/** Shared by the API, insights and the assistant */
export async function buildExpiryOverview(branchId: string, horizon = 90) {
    const now = new Date();
    const until = new Date(now.getTime() + horizon * DAY);
    const sixtyAgo = new Date(now.getTime() - 60 * DAY);

    const batches = await prisma.medicineBatch.findMany({
      where: { branchId, qty: { gt: 0 }, expiryDate: { lte: new Date(now.getTime() + 180 * DAY) } },
      include: {
        medicine: { select: { id: true, productName: true, strength: true, form: true, barcode: true, category: true, manufacturer: true, supplier: { select: { id: true, name: true, returnPolicyDays: true } } } },
        purchase: { select: { id: true, invoiceNo: true, supplier: { select: { id: true, name: true, returnPolicyDays: true } } } },
      },
      orderBy: { expiryDate: 'asc' },
    });

    const velocity = await dailyVelocity([...new Set(batches.map((b) => b.medicineId))], sixtyAgo);

    // Units ahead in the FEFO queue: a batch only sells after earlier-expiring ones of the same medicine
    const queued = new Map<string, number>();
    const buckets = Object.fromEntries([...EXPIRY_BUCKETS.map((d) => [`d${d}`, { batches: 0, units: 0, costValue: 0, mrpValue: 0 }]), ['expired', { batches: 0, units: 0, costValue: 0, mrpValue: 0 }]]) as Record<string, { batches: number; units: number; costValue: number; mrpValue: number }>;
    const bySupplier = new Map<string, { supplier: string; costValue: number; units: number }>();
    const byCategory = new Map<string, { category: string; costValue: number; units: number }>();
    let atRiskCost = 0, estimatedLoss = 0;

    const list = batches.map((b) => {
      const days = Math.ceil((b.expiryDate.getTime() - now.getTime()) / DAY);
      const cost = b.qty * n(b.purchasePrice);
      const mrp = b.qty * n(b.mrp);
      const bucket = days < 0 ? 'expired' : `d${EXPIRY_BUCKETS.find((d) => days <= d) ?? 180}`;
      const sup = b.purchase?.supplier ?? b.medicine.supplier ?? null;
      const sellable = b.status === 'ACTIVE' && days >= 0;

      // Estimated units unsold at expiry, assuming recent sales continue (an estimate, labelled as such)
      const v = velocity.get(b.medicineId) ?? 0;
      const ahead = queued.get(b.medicineId) ?? 0;
      const sellableBefore = sellable ? Math.max(0, Math.floor(v * days) - ahead) : 0;
      const projectedUnsold = Math.max(0, b.qty - sellableBefore);
      queued.set(b.medicineId, ahead + (sellable ? b.qty : 0));

      if (days <= horizon) {
        buckets[bucket].batches += 1; buckets[bucket].units += b.qty;
        buckets[bucket].costValue += cost; buckets[bucket].mrpValue += mrp;
        atRiskCost += cost;
        estimatedLoss += projectedUnsold * n(b.purchasePrice);
        const sKey = sup?.id ?? 'none';
        const s = bySupplier.get(sKey) ?? { supplier: sup?.name ?? 'No supplier on record', costValue: 0, units: 0 };
        s.costValue += cost; s.units += b.qty; bySupplier.set(sKey, s);
        const cKey = b.medicine.category || 'Uncategorised';
        const c = byCategory.get(cKey) ?? { category: cKey, costValue: 0, units: 0 };
        c.costValue += cost; c.units += b.qty; byCategory.set(cKey, c);
      }
      return {
        id: b.id, batchNo: b.batchNo, expiryDate: b.expiryDate, daysLeft: days, qty: b.qty, status: b.status, statusReason: b.statusReason,
        costValue: r2(cost), mrpValue: r2(mrp), unitCost: n(b.purchasePrice),
        medicine: { id: b.medicine.id, productName: b.medicine.productName, strength: b.medicine.strength, category: b.medicine.category },
        supplier: sup ? { id: sup.id, name: sup.name } : null,
        purchase: b.purchase ? { id: b.purchase.id, invoiceNo: b.purchase.invoiceNo } : null,
        supplierReturn: returnEligibility(b.expiryDate, sup?.returnPolicyDays, now),
        salesPerDay: r2(v),
        projectedUnsold,
        inHorizon: days <= horizon,
      };
    });

    // Sister branches (same owner) that sell the product faster: candidates for a transfer
    const transferSuggestions: { batchId: string; medicine: string; qty: number; daysLeft: number; toBranch: { id: string; name: string }; theirSalesPerDay: number }[] = [];
    const me = await prisma.branch.findUnique({ where: { id: branchId }, select: { organizationId: true } });
    if (me?.organizationId) {
      const sisters = await prisma.branch.findMany({ where: { organizationId: me.organizationId, id: { not: branchId }, isActive: true }, select: { id: true, name: true } });
      const candidates = list.filter((b) => b.status === 'ACTIVE' && b.daysLeft >= 15 && b.daysLeft <= horizon && b.projectedUnsold > 0);
      for (const b of candidates.slice(0, 50)) {
        const src = batches.find((x) => x.id === b.id)!.medicine;
        let best: { id: string; name: string; v: number } | null = null;
        for (const s of sisters) {
          const twin = await prisma.medicine.findFirst({
            where: {
              branchId: s.id,
              OR: [
                ...(src.barcode ? [{ barcode: src.barcode }] : []),
                { productName: { equals: src.productName, mode: Prisma.QueryMode.insensitive }, strength: src.strength, form: src.form },
              ],
            },
            select: { id: true },
          });
          if (!twin) continue;
          const v = (await dailyVelocity([twin.id], sixtyAgo)).get(twin.id) ?? 0;
          if (v > b.salesPerDay && v * (b.daysLeft - 7) >= Math.min(b.projectedUnsold, b.qty) * 0.5 && (!best || v > best.v)) best = { ...s, v };
        }
        if (best) transferSuggestions.push({ batchId: b.id, medicine: `${b.medicine.productName}${b.medicine.strength ? ` ${b.medicine.strength}` : ''}`, qty: b.projectedUnsold, daysLeft: b.daysLeft, toBranch: { id: best.id, name: best.name }, theirSalesPerDay: r2(best.v) });
      }
    }

    // Outcomes the ledger can prove, last 12 months
    const yearAgo = new Date(now.getTime() - 365 * DAY);
    const outcomes = await prisma.$queryRaw<{ month: string; type: string; units: bigint; value: unknown }[]>`
      SELECT to_char(date_trunc('month', sm."createdAt" AT TIME ZONE 'Asia/Kolkata'), 'YYYY-MM') AS month, sm."type",
             SUM(-sm."qty") AS units, SUM(-COALESCE(sm."value", 0)) AS value
      FROM stock_movements sm
      JOIN medicine_batches b ON b."id" = sm."batchId"
      WHERE sm."branchId" = ${branchId} AND sm."createdAt" >= ${yearAgo}
        AND (
          sm."type" = 'WRITE_OFF'
          -- returned to the supplier or sent to a sister branch within 90 days of expiry
          OR (sm."type" IN ('PURCHASE_RETURN', 'TRANSFER_OUT') AND b."expiryDate" <= sm."createdAt" + INTERVAL '90 days')
        )
      GROUP BY 1, 2 ORDER BY 1`;
    const monthly = new Map<string, { month: string; writtenOff: number; returnedToSupplier: number; transferred: number }>();
    for (const o of outcomes) {
      const m = monthly.get(o.month) ?? { month: o.month, writtenOff: 0, returnedToSupplier: 0, transferred: 0 };
      const v = r2(n(o.value));
      if (o.type === 'WRITE_OFF') m.writtenOff += v; else if (o.type === 'PURCHASE_RETURN') m.returnedToSupplier += v; else m.transferred += v;
      monthly.set(o.month, m);
    }
    const months = [...monthly.values()];
    const sum = (k: 'writtenOff' | 'returnedToSupplier' | 'transferred') => r2(months.reduce((s, m) => s + m[k], 0));
    const returnPending = list.filter((b) => b.status === 'RETURN_PENDING');

    Object.values(buckets).forEach((b) => { b.costValue = r2(b.costValue); b.mrpValue = r2(b.mrpValue); });
    return {
        horizon,
        totals: {
          atRiskCostValue: r2(atRiskCost),
          estimatedLossCost: r2(estimatedLoss),
          expiredOnHandCost: buckets.expired.costValue,
          returnPendingCount: returnPending.length,
          returnPendingCost: r2(returnPending.reduce((s, b) => s + b.costValue, 0)),
          supplierReturnEligibleCost: r2(list.filter((b) => b.inHorizon && b.supplierReturn.status === 'eligible').reduce((s, b) => s + b.costValue, 0)),
        },
        buckets,
        bySupplier: [...bySupplier.values()].map((s) => ({ ...s, costValue: r2(s.costValue) })).sort((a, b) => b.costValue - a.costValue),
        byCategory: [...byCategory.values()].map((c) => ({ ...c, costValue: r2(c.costValue) })).sort((a, b) => b.costValue - a.costValue),
        batches: list.filter((b) => b.inHorizon),
        transferSuggestions,
        outcomes: {
          last12Months: { writtenOff: sum('writtenOff'), returnedToSupplier: sum('returnedToSupplier'), transferred: sum('transferred') },
          monthly: months,
          basis: 'From the stock ledger: write-offs are recorded losses; returns and transfers count as recovered only for stock within 90 days of expiry when it left.',
        },
        estimateNote: 'Estimated loss assumes the last 60 days’ sales rate continues and earlier-expiring batches sell first. It is a forecast, not a recorded figure.',
    };
}
