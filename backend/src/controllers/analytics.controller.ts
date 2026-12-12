import { Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId, dateRange } from '../utils/branch.utils';

const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;

// Whitelisted SQL expressions only — the dimension name never reaches SQL as text
const DIMENSIONS: Record<string, { key: Prisma.Sql; label: Prisma.Sql }> = {
  product: { key: Prisma.raw(`m."id"`), label: Prisma.raw(`m."productName" || COALESCE(' ' || m."strength", '')`) },
  category: { key: Prisma.raw(`COALESCE(m."category", 'Uncategorised')`), label: Prisma.raw(`COALESCE(m."category", 'Uncategorised')`) },
  manufacturer: { key: Prisma.raw(`COALESCE(m."manufacturer", 'Unknown')`), label: Prisma.raw(`COALESCE(m."manufacturer", 'Unknown')`) },
  supplier: { key: Prisma.raw(`COALESCE(sp."id", msp."id", 'none')`), label: Prisma.raw(`COALESCE(sp."name", msp."name", 'No supplier on record')`) },
  // Generic vs branded (innovator) — margins usually differ
  type: { key: Prisma.raw(`COALESCE(m."productType"::text, 'NOT_SET')`), label: Prisma.raw(`CASE m."productType"::text WHEN 'GENERIC' THEN 'Generic' WHEN 'BRANDED' THEN 'Ethical / Branded' WHEN 'GENERAL' THEN 'General products' ELSE 'Type not set' END`) },
  composition: { key: Prisma.raw(`COALESCE(m."compositionId", 'none')`), label: Prisma.raw(`COALESCE((SELECT c."name" FROM compositions c WHERE c."id" = m."compositionId"), 'Composition not set')`) },
};

type Row = { key: string; label: string; qty: bigint | number; revenue: unknown; cogs: unknown; discount: unknown; invoices?: bigint };

/**
 * GET /reports/profitability?by=product|category|manufacturer|supplier&from&to
 * Revenue excludes GST; cost is the batch cost of each unit sold; returns are
 * taken off at the value and cost of the original invoice lines.
 */
export const getProfitability = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const by = String(req.query.by ?? 'product');
    if (!DIMENSIONS[by]) return next(new AppError(400, 'by must be product, category, manufacturer, supplier, type or composition'));
    return res.json({ success: true, data: await computeProfitability(branchId, by, dateRange(req.query.from, req.query.to)) });
  } catch (err) {
    return next(err);
  }
};

export async function computeProfitability(branchId: string, by: string, range?: { gte?: Date; lte?: Date }) {
    const dim = DIMENSIONS[by];
    if (!dim) throw new AppError(400, 'by must be product, category, manufacturer or supplier');
    const sFrom = range?.gte ? Prisma.sql`AND s."createdAt" >= ${range.gte}` : Prisma.empty;
    const sTo = range?.lte ? Prisma.sql`AND s."createdAt" <= ${range.lte}` : Prisma.empty;
    const rFrom = range?.gte ? Prisma.sql`AND r."returnDate" >= ${range.gte}` : Prisma.empty;
    const rTo = range?.lte ? Prisma.sql`AND r."returnDate" <= ${range.lte}` : Prisma.empty;

    const [sold, returned] = await Promise.all([
      prisma.$queryRaw<Row[]>`
        SELECT ${dim.key} AS key, ${dim.label} AS label,
               SUM(sd."qty") AS qty,
               SUM(sd."totalPrice" - COALESCE(sd."cgstAmount",0) - COALESCE(sd."sgstAmount",0) - COALESCE(sd."igstAmount",0)) AS revenue,
               SUM(COALESCE(sd."suppRate",0) * sd."qty") AS cogs,
               SUM(COALESCE(sd."totalDiscount",0)) AS discount,
               COUNT(DISTINCT s."id") AS invoices
        FROM sale_details sd
        JOIN sales s ON s."id" = sd."saleId"
        JOIN medicines m ON m."id" = sd."medicineId"
        LEFT JOIN medicine_batches b ON b."id" = sd."batchId"
        LEFT JOIN purchases p ON p."id" = b."purchaseId"
        LEFT JOIN suppliers sp ON sp."id" = p."supplierId"
        LEFT JOIN suppliers msp ON msp."id" = m."supplierId"
        WHERE s."branchId" = ${branchId} AND s."status" = 'COMPLETED' ${sFrom} ${sTo}
        GROUP BY 1, 2`,
      prisma.$queryRaw<Row[]>`
        SELECT ${dim.key} AS key, ${dim.label} AS label,
               SUM(rd."qty") AS qty,
               SUM(rd."total" * (1 - COALESCE(o.tax_share, 0))) AS revenue,
               SUM(rd."qty" * COALESCE(o.unit_cost, 0)) AS cogs,
               0 AS discount
        FROM sale_return_details rd
        JOIN sale_returns r ON r."id" = rd."returnId"
        JOIN medicines m ON m."id" = rd."medicineId"
        LEFT JOIN suppliers msp ON msp."id" = m."supplierId"
        JOIN LATERAL (
          SELECT SUM(COALESCE(sd."suppRate",0) * sd."qty") / NULLIF(SUM(sd."qty"),0) AS unit_cost,
                 SUM(COALESCE(sd."cgstAmount",0) + COALESCE(sd."sgstAmount",0) + COALESCE(sd."igstAmount",0)) / NULLIF(SUM(sd."totalPrice"),0) AS tax_share,
                 MIN(p."supplierId") AS supplier_id
          FROM sale_details sd
          LEFT JOIN medicine_batches b ON b."id" = sd."batchId"
          LEFT JOIN purchases p ON p."id" = b."purchaseId"
          WHERE sd."saleId" = r."saleId" AND sd."medicineId" = rd."medicineId"
        ) o ON TRUE
        LEFT JOIN suppliers sp ON sp."id" = o.supplier_id
        WHERE r."branchId" = ${branchId} ${rFrom} ${rTo}
        GROUP BY 1, 2`,
    ]);

    const rows = new Map<string, { key: string; label: string; qtySold: number; qtyReturned: number; revenue: number; cogs: number; discount: number; invoices: number }>();
    for (const s of sold) rows.set(s.key, { key: s.key, label: s.label, qtySold: Number(s.qty), qtyReturned: 0, revenue: n(s.revenue), cogs: n(s.cogs), discount: n(s.discount), invoices: Number(s.invoices ?? 0) });
    for (const r of returned) {
      const row = rows.get(r.key) ?? { key: r.key, label: r.label, qtySold: 0, qtyReturned: 0, revenue: 0, cogs: 0, discount: 0, invoices: 0 };
      row.qtyReturned += Number(r.qty); row.revenue -= n(r.revenue); row.cogs -= n(r.cogs);
      rows.set(r.key, row);
    }
    const data = [...rows.values()].map((x) => {
      const profit = x.revenue - x.cogs;
      return { ...x, revenue: r2(x.revenue), cogs: r2(x.cogs), discount: r2(x.discount), grossProfit: r2(profit), marginPercent: x.revenue > 0 ? r2(profit / x.revenue * 100) : null };
    }).sort((a, b) => b.grossProfit - a.grossProfit);
    const total = data.reduce((t, x) => ({ revenue: t.revenue + x.revenue, cogs: t.cogs + x.cogs, grossProfit: t.grossProfit + x.grossProfit }), { revenue: 0, cogs: 0, grossProfit: 0 });
    return {
        by, rows: data,
        total: { revenue: r2(total.revenue), cogs: r2(total.cogs), grossProfit: r2(total.grossProfit), marginPercent: total.revenue > 0 ? r2(total.grossProfit / total.revenue * 100) : null },
        basis: 'Revenue net of GST and returns; cost of goods from the batch each unit was sold from.',
    };
}

/**
 * GET /reports/payments?from&to — money in and out by payment mode, to match
 * against the cash drawer, UPI and card settlements and the bank statement.
 */
export const getPaymentReconciliation = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const range = dateRange(req.query.from, req.query.to);
    const [sales, collections, refunds, cancelled, expenses, supplierPaid] = await Promise.all([
      // Collected at billing = paid now + refunds made on it since (a return lowers paidAmount); refunds are listed separately
      prisma.$queryRaw<{ paymentMode: string; paid: unknown; due: unknown }[]>`
        SELECT s."paymentMode", SUM(s."paidAmount" + COALESCE(rr.ref, 0)) AS paid, SUM(s."dueAmount") AS due
        FROM sales s
        LEFT JOIN (SELECT "saleId", SUM(COALESCE("refundAmount", 0)) AS ref FROM sale_returns GROUP BY 1) rr ON rr."saleId" = s."id"
        WHERE s."branchId" = ${branchId}
          ${range?.gte ? Prisma.sql`AND s."createdAt" >= ${range.gte}` : Prisma.empty}
          ${range?.lte ? Prisma.sql`AND s."createdAt" <= ${range.lte}` : Prisma.empty}
        GROUP BY 1`,
      prisma.salePayment.groupBy({ by: ['mode'], where: { branchId, ...(range ? { collectedAt: range } : {}) }, _sum: { amount: true }, _count: true }),
      prisma.saleReturn.groupBy({ by: ['refundMode'], where: { branchId, refundAmount: { gt: 0 }, ...(range ? { returnDate: range } : {}) }, _sum: { refundAmount: true }, _count: true }),
      prisma.sale.groupBy({ by: ['paymentMode'], where: { branchId, status: 'CANCELLED', ...(range ? { cancelledAt: range } : {}) }, _sum: { paidAmount: true }, _count: true }),
      prisma.expense.groupBy({ by: ['mode'], where: { branchId, ...(range ? { date: range } : {}) }, _sum: { amount: true }, _count: true }),
      prisma.supplierPayment.groupBy({ by: ['type'], where: { supplier: { branchId }, ...(range ? { date: range } : {}) }, _sum: { paidAmount: true }, _count: true }),
    ]);
    const modes = new Map<string, { mode: string; salesReceived: number; creditCollected: number; refunded: number; cancelledRefunds: number; expenses: number; supplierPayments: number }>();
    const get = (mode: string | null) => {
      const k = (mode || 'UNKNOWN').toUpperCase();
      const v = modes.get(k) ?? { mode: k, salesReceived: 0, creditCollected: 0, refunded: 0, cancelledRefunds: 0, expenses: 0, supplierPayments: 0 };
      modes.set(k, v);
      return v;
    };
    for (const s of sales) get(s.paymentMode).salesReceived += n(s.paid);
    for (const c of collections) get(c.mode).creditCollected += n(c._sum.amount);
    for (const r of refunds) get(r.refundMode).refunded += n(r._sum.refundAmount);
    // A cancelled invoice's payment was handed back in the mode it came in
    for (const c of cancelled) get(c.paymentMode).cancelledRefunds += n(c._sum.paidAmount);
    for (const e of expenses) get(e.mode).expenses += n(e._sum.amount);
    for (const p of supplierPaid) get(p.type === 'BANK' ? 'BANK' : p.type).supplierPayments += n(p._sum.paidAmount);
    const rows = [...modes.values()].map((m) => ({
      ...Object.fromEntries(Object.entries(m).map(([k, v]) => [k, typeof v === 'number' ? r2(v) : v])),
      net: r2(m.salesReceived + m.creditCollected - m.refunded - m.cancelledRefunds - m.expenses - m.supplierPayments),
    }));
    const creditGiven = sales.reduce((s, x) => s + n(x.due), 0);
    return res.json({
      success: true,
      data: {
        rows, creditGiven: r2(creditGiven),
        notes: [
          'Sales received = amount collected at billing. Credit given is billed but not yet paid.',
          'Returns made before refund tracking was added have no refund amount and are not listed.',
        ],
      },
    });
  } catch (err) {
    return next(err);
  }
};
