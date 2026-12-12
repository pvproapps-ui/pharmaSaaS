import { prisma } from '../lib/prisma';
import { APP_TZ } from '../config';

const n = (v: unknown) => Number(v ?? 0);
export const r2 = (v: number) => Math.round(v * 100) / 100;

/** Today's business date (YYYY-MM-DD) in the app time zone */
export const businessDate = (at = new Date()) => at.toLocaleDateString('en-CA', { timeZone: APP_TZ });

/** Start and end instants of a business date, in the app time zone */
export function dayBounds(date: string): { from: Date; to: Date } {
  // Offset of the app time zone on that date, e.g. "+05:30"
  const probe = new Date(`${date}T12:00:00Z`);
  const tzName = new Intl.DateTimeFormat('en-US', { timeZone: APP_TZ, timeZoneName: 'longOffset' })
    .formatToParts(probe).find((p) => p.type === 'timeZoneName')?.value ?? 'GMT';
  const offset = tzName === 'GMT' ? 'Z' : tzName.replace('GMT', '');
  const from = new Date(`${date}T00:00:00${offset}`);
  return { from, to: new Date(from.getTime() + 864e5 - 1) };
}

export const isDate = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v));

export interface ModeLine { sales: number; collections: number; refunds: number; expenses: number; supplierPaid: number; net: number }

export interface MoneyFlow {
  byMode: Record<string, ModeLine>;
  /** Invoices billed in the period (cancelled ones excluded) */
  invoices: number;
  salesValue: number;
  /** Billed on credit — not money received, so not part of the balance */
  creditGiven: number;
  receipts: number;
  refunds: number;
  expenses: number;
  supplierPaid: number;
  net: number;
}

/**
 * Money that came in and went out between two instants, by payment mode.
 *
 *  in : taken at the counter when billing (Sale.paidAtSale) + credit dues collected (SalePayment)
 *  out: refunds on returns and cancelled bills, expenses, payments made to suppliers
 *
 * Purchases themselves are not money out — only what was actually paid to the
 * supplier (SupplierPayment) is. With `userId`, only that person's transactions
 * count (a cashier's till); supplier payments are not tracked per user, so they
 * are left out of a till.
 */
export async function moneyFlow(branchId: string, from: Date, to: Date, userId?: string): Promise<MoneyFlow> {
  const between = { gte: from, lte: to };
  const who = userId ? { entryId: userId } : {};
  const [sales, salesValue, collections, returns, cancels, expenses, supplier, splitSold, splitCancelled] = await Promise.all([
    prisma.sale.groupBy({ by: ['paymentMode'], where: { branchId, createdAt: between, ...(userId ? { entryId: userId } : {}) }, _sum: { paidAtSale: true } }),
    prisma.sale.aggregate({ where: { branchId, createdAt: between, status: { not: 'CANCELLED' }, ...(userId ? { entryId: userId } : {}) }, _sum: { totalAmount: true, paidAtSale: true }, _count: true }),
    prisma.salePayment.groupBy({ by: ['mode'], where: { branchId, collectedAt: between, ...(userId ? { collectedBy: userId } : {}) }, _sum: { amount: true } }),
    prisma.saleReturn.groupBy({ by: ['refundMode'], where: { branchId, returnDate: between, ...(userId ? { entryId: userId } : {}) }, _sum: { refundAmount: true } }),
    prisma.sale.groupBy({ by: ['paymentMode'], where: { branchId, status: 'CANCELLED', cancelledAt: between, ...(userId ? { cancelledById: userId } : {}) }, _sum: { paidAmount: true } }),
    // A till counts expenses by when they were entered (cash left the drawer then); the
    // expense date is a calendar day (midnight), which would fall before the shift opened
    prisma.expense.groupBy({ by: ['mode'], where: { branchId, ...(userId ? { entryId: userId, createdAt: between } : { date: between }) }, _sum: { amount: true } }),
    userId ? Promise.resolve([]) : prisma.supplierPayment.groupBy({ by: ['type'], where: { date: between, supplier: { branchId } }, _sum: { paidAmount: true } }),
    // Split bills: the parts paid in each mode
    prisma.saleTender.groupBy({ by: ['mode'], where: { sale: { branchId, createdAt: between, paymentMode: 'MIXED', ...who } }, _sum: { amount: true } }),
    prisma.saleTender.groupBy({ by: ['mode'], where: { sale: { branchId, paymentMode: 'MIXED', status: 'CANCELLED', cancelledAt: between, ...(userId ? { cancelledById: userId } : {}) } }, _sum: { amount: true } }),
  ]);

  const byMode: Record<string, ModeLine> = {};
  const line = (mode: string | null) => {
    const m = mode || 'CASH';
    return (byMode[m] ??= { sales: 0, collections: 0, refunds: 0, expenses: 0, supplierPaid: 0, net: 0 });
  };
  for (const s of sales) if (n(s._sum.paidAtSale)) line(s.paymentMode).sales += n(s._sum.paidAtSale);
  for (const c of collections) line(c.mode).collections += n(c._sum.amount);
  for (const r of returns) if (n(r._sum.refundAmount)) line(r.refundMode).refunds += n(r._sum.refundAmount);
  for (const c of cancels) if (n(c._sum.paidAmount)) line(c.paymentMode).refunds += n(c._sum.paidAmount);
  for (const e of expenses) line(e.mode).expenses += n(e._sum.amount);
  for (const p of supplier as { type: string; _sum: { paidAmount: unknown } }[]) line(p.type).supplierPaid += n(p._sum.paidAmount);

  // Move split bills out of "MIXED" into the modes they were actually paid in.
  // Bills split before tenders were recorded have none and stay under MIXED.
  const spread = (parts: { mode: string; _sum: { amount: unknown } }[], key: 'sales' | 'refunds') => {
    const mixed = byMode.MIXED;
    if (!mixed || !parts.length) return;
    const total = parts.reduce((s, p) => s + n(p._sum.amount), 0);
    // A cancelled split bill refunds what is still paid on it, which returns may have reduced
    const scale = total > 0 ? Math.min(1, mixed[key] / total) : 0;
    for (const p of parts) {
      const amt = n(p._sum.amount) * scale;
      mixed[key] -= amt;
      line(p.mode)[key] += amt;
    }
  };
  spread(splitSold, 'sales');
  spread(splitCancelled, 'refunds');
  if (byMode.MIXED && Object.values(byMode.MIXED).every((v) => Math.abs(v) < 0.005)) delete byMode.MIXED;

  const t = { receipts: 0, refunds: 0, expenses: 0, supplierPaid: 0 };
  for (const l of Object.values(byMode)) {
    (Object.keys(l) as (keyof ModeLine)[]).forEach((k) => { l[k] = r2(l[k]); });
    l.net = r2(l.sales + l.collections - l.refunds - l.expenses - l.supplierPaid);
    t.receipts += l.sales + l.collections;
    t.refunds += l.refunds;
    t.expenses += l.expenses;
    t.supplierPaid += l.supplierPaid;
  }
  const value = n(salesValue._sum.totalAmount);
  return {
    byMode,
    invoices: salesValue._count,
    salesValue: r2(value),
    creditGiven: r2(Math.max(0, value - n(salesValue._sum.paidAtSale))),
    receipts: r2(t.receipts),
    refunds: r2(t.refunds),
    expenses: r2(t.expenses),
    supplierPaid: r2(t.supplierPaid),
    net: r2(t.receipts - t.refunds - t.expenses - t.supplierPaid),
  };
}
