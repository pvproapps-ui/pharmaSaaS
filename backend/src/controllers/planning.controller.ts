import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId } from '../utils/branch.utils';
import { forecast } from '../utils/forecast';

const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const DAY = 86400000;
const WINDOW = 90;
const DEFAULT_LEAD = 3;

/**
 * GET /purchase-plan?budget= — what to order, from real sales history.
 * Saleable stock excludes expired and blocked batches. Lines are ranked by
 * urgency (fewest days of cover first) and marked when they fall beyond the
 * budget. Nothing is ordered here: the user approves lines into draft POs.
 */
export const getPurchasePlan = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const budget = req.query.budget != null && req.query.budget !== '' ? Math.max(0, Number(req.query.budget)) : undefined;
    return res.json({ success: true, data: await buildPurchasePlan(branchId, budget) });
  } catch (err) {
    return next(err);
  }
};

/** The plan itself — shared by the API, insights and the assistant. `budget` undefined = branch setting. */
export async function buildPurchasePlan(branchId: string, budgetIn?: number | null) {
    const now = new Date();
    const settings = await prisma.branchSettings.findUnique({ where: { branchId }, select: { purchaseBudget: true, safetyStockDays: true, coverDays: true } });
    const budget = budgetIn !== undefined ? budgetIn : settings?.purchaseBudget != null ? n(settings.purchaseBudget) : null;
    const safetyDays = settings?.safetyStockDays ?? 7;
    const coverDays = settings?.coverDays ?? 30;
    const start = new Date(now.getTime() - (WINDOW - 1) * DAY);
    start.setHours(0, 0, 0, 0);

    const [meds, daily, lastYear, batches, onOrder, lastCost] = await Promise.all([
      prisma.medicine.findMany({
        where: { branchId, isActive: true },
        select: {
          id: true, productName: true, strength: true, form: true, instock: true, tradePrice: true, createdAt: true, category: true,
          reorderLevel: true, reorderQty: true, minOrderQty: true, shortStock: true,
          supplier: { select: { id: true, name: true, leadTimeDays: true } },
        },
      }),
      prisma.$queryRaw<{ medicineId: string; d: Date; q: bigint }[]>`
        SELECT sd."medicineId", (s."createdAt" AT TIME ZONE 'Asia/Kolkata')::date AS d, SUM(sd."qty") AS q
        FROM sale_details sd JOIN sales s ON s."id" = sd."saleId"
        WHERE s."branchId" = ${branchId} AND s."status" = 'COMPLETED' AND s."createdAt" >= ${start}
        GROUP BY 1, 2`,
      prisma.$queryRaw<{ medicineId: string; next30: bigint; year: bigint }[]>`
        SELECT sd."medicineId",
               SUM(CASE WHEN s."createdAt" >= ${new Date(now.getTime() - 365 * DAY)} AND s."createdAt" < ${new Date(now.getTime() - 335 * DAY)} THEN sd."qty" ELSE 0 END) AS next30,
               SUM(CASE WHEN s."createdAt" >= ${new Date(now.getTime() - 365 * DAY)} THEN sd."qty" ELSE 0 END) AS year
        FROM sale_details sd JOIN sales s ON s."id" = sd."saleId"
        WHERE s."branchId" = ${branchId} AND s."status" = 'COMPLETED' AND s."createdAt" >= ${new Date(now.getTime() - 365 * DAY)}
        GROUP BY 1`,
      prisma.medicineBatch.findMany({ where: { branchId, qty: { gt: 0 } }, select: { medicineId: true, qty: true, status: true, expiryDate: true } }),
      prisma.purchaseOrderItem.groupBy({ by: ['medicineId'], where: { purchaseOrder: { branchId, status: { in: ['DRAFT', 'SENT', 'PARTIAL'] } } }, _sum: { qty: true, receivedQty: true } }),
      prisma.$queryRaw<{ medicineId: string; cost: unknown; supplierId: string; supplierName: string; leadTimeDays: number | null }[]>`
        SELECT DISTINCT ON (ph."medicineId") ph."medicineId", b."purchasePrice" AS cost, p."supplierId", sp."name" AS "supplierName", sp."leadTimeDays"
        FROM purchase_histories ph
        JOIN purchases p ON p."id" = ph."purchaseId"
        JOIN suppliers sp ON sp."id" = p."supplierId"
        LEFT JOIN medicine_batches b ON b."id" = ph."batchId"
        WHERE p."branchId" = ${branchId}
        ORDER BY ph."medicineId", p."purchaseDate" DESC`,
    ]);

    const dayIndex = (d: Date) => {
      const k = Math.round((new Date(d).getTime() - start.getTime()) / DAY);
      return Math.min(WINDOW - 1, Math.max(0, k));
    };
    const series = new Map<string, number[]>();
    for (const row of daily) {
      const arr = series.get(row.medicineId) ?? new Array(WINDOW).fill(0);
      arr[dayIndex(row.d)] += Number(row.q);
      series.set(row.medicineId, arr);
    }
    const ly = new Map(lastYear.map((r) => [r.medicineId, r]));
    const saleable = new Map<string, number>();
    const batched = new Map<string, number>();
    for (const b of batches) {
      batched.set(b.medicineId, (batched.get(b.medicineId) ?? 0) + b.qty);
      if (b.status === 'ACTIVE' && b.expiryDate >= now) saleable.set(b.medicineId, (saleable.get(b.medicineId) ?? 0) + b.qty);
    }
    const ordered = new Map(onOrder.map((o) => [o.medicineId, Math.max(0, (o._sum.qty ?? 0) - (o._sum.receivedQty ?? 0))]));
    const last = new Map(lastCost.map((c) => [c.medicineId, c]));

    const lines = [];
    const deadStock = [];
    const slowMoving = [];
    const overstock = [];
    let insufficient = 0;
    for (const m of meds) {
      const unbatched = Math.max(0, m.instock - (batched.get(m.id) ?? 0));
      const stock = (saleable.get(m.id) ?? 0) + unbatched;
      const lc = last.get(m.id);
      const supplier = m.supplier ?? (lc ? { id: lc.supplierId, name: lc.supplierName, leadTimeDays: lc.leadTimeDays } : null);
      const unitCost = lc?.cost != null ? n(lc.cost) : n(m.tradePrice);
      const ageDays = (now.getTime() - m.createdAt.getTime()) / DAY;
      const daily = series.get(m.id) ?? new Array(WINDOW).fill(0);
      const yr = ly.get(m.id);
      const f = forecast({
        daily, ageDays, saleable: stock, onOrder: ordered.get(m.id) ?? 0,
        leadTimeDays: supplier?.leadTimeDays ?? DEFAULT_LEAD, safetyDays, coverDays,
        reorderLevel: m.reorderLevel, reorderQty: m.reorderQty, minOrderQty: m.minOrderQty,
        lastYearNext30: ageDays >= 400 && yr ? Number(yr.next30) : null,
        lastYearAvg30: ageDays >= 400 && yr ? Number(yr.year) / 12 : null,
      });
      if (f.confidence === 'insufficient') insufficient += 1;
      const sold90 = daily.reduce((s, x) => s + x, 0);
      const name = `${m.productName}${m.strength ? ` ${m.strength}` : ''}`;
      if (m.instock > 0 && sold90 === 0 && ageDays >= 90) deadStock.push({ medicineId: m.id, name, instock: m.instock, costValue: r2(m.instock * unitCost) });
      else if (f.daysOfCover != null && f.daysOfCover > 180) slowMoving.push({ medicineId: m.id, name, instock: stock, ratePerDay: f.ratePerDay, daysOfCover: f.daysOfCover, costValue: r2(stock * unitCost) });
      else if (f.daysOfCover != null && f.daysOfCover > coverDays * 3) overstock.push({ medicineId: m.id, name, instock: stock, ratePerDay: f.ratePerDay, daysOfCover: f.daysOfCover, costValue: r2(stock * unitCost) });
      if (!f.needsOrder) continue;
      lines.push({
        medicineId: m.id, name, category: m.category, supplier: supplier ? { id: supplier.id, name: supplier.name } : null,
        leadTimeDays: supplier?.leadTimeDays ?? DEFAULT_LEAD, leadTimeKnown: supplier?.leadTimeDays != null,
        saleable: stock, onOrder: ordered.get(m.id) ?? 0, sold90, ...f, unitCost: r2(unitCost), lineCost: r2(f.suggestedQty * unitCost),
        stockOutInDays: f.ratePerDay ? Math.floor(stock / f.ratePerDay) : null,
      });
    }

    // Most urgent first; mark what the budget covers
    lines.sort((a, b) => (a.stockOutInDays ?? 9999) - (b.stockOutInDays ?? 9999) || b.lineCost - a.lineCost);
    let spent = 0;
    const ranked = lines.map((l) => {
      const within = budget == null || spent + l.lineCost <= budget;
      if (within) spent += l.lineCost;
      return { ...l, withinBudget: within };
    });
    const groups = new Map<string, { supplier: { id: string; name: string } | null; lines: typeof ranked; total: number }>();
    for (const l of ranked) {
      const k = l.supplier?.id ?? 'none';
      const g = groups.get(k) ?? { supplier: l.supplier, lines: [], total: 0 };
      g.lines.push(l); g.total = r2(g.total + (l.withinBudget ? l.lineCost : 0));
      groups.set(k, g);
    }
    const byCost = (a: { costValue: number }, b: { costValue: number }) => b.costValue - a.costValue;
    return {
        settings: { budget, safetyDays, coverDays, defaultLeadTimeDays: DEFAULT_LEAD, historyWindowDays: WINDOW },
        totals: { lines: ranked.length, totalCost: r2(ranked.reduce((s, l) => s + l.lineCost, 0)), withinBudgetCost: r2(spent), atRiskOfStockOut: ranked.filter((l) => (l.stockOutInDays ?? 99) <= 7).length, insufficientHistory: insufficient },
        groups: [...groups.values()],
        deadStock: deadStock.sort(byCost).slice(0, 200),
        slowMoving: slowMoving.sort(byCost).slice(0, 200),
        overstock: overstock.sort(byCost).slice(0, 200),
        note: 'Suggested quantities are forecasts from your sales history, not orders. Review and approve them to create draft purchase orders.',
    };
}
