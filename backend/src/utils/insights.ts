import { InsightSeverity, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { buildPurchasePlan } from '../controllers/planning.controller';

/**
 * Explainable business findings. Each rule is plain arithmetic over recorded
 * data with the numbers kept as evidence — no generative AI is involved, so an
 * insight can always be checked by hand.
 */
export interface Finding {
  kind: string;
  severity: InsightSeverity;
  title: string;
  recommendation: string;
  evidence: Record<string, unknown>;
  fingerprint: string;
}

const DAY = 86400000;
const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const pct = (a: number, b: number) => (b > 0 ? r2((a / b) * 100) : 0);
const norm = (s?: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');

export async function detectFindings(branchId: string): Promise<Finding[]> {
  const now = Date.now();
  const d30 = new Date(now - 30 * DAY);
  const d60 = new Date(now - 60 * DAY);
  const out: Finding[] = [];

  // 1–2. Stock-out risk and money stuck in dead stock (from the purchase plan)
  const plan = await buildPurchasePlan(branchId);
  for (const l of plan.groups.flatMap((g) => g.lines)) {
    if (l.stockOutInDays == null || l.onOrder > 0) continue;
    if (l.stockOutInDays <= l.leadTimeDays + 2) {
      out.push({
        kind: 'STOCKOUT_RISK', severity: l.stockOutInDays <= 2 ? 'HIGH' : 'MEDIUM',
        title: `${l.name} may run out in ${l.stockOutInDays} day(s)`,
        recommendation: `Order about ${l.suggestedQty} from ${l.supplier?.name ?? 'your supplier'} (lead time ${l.leadTimeDays} days).`,
        evidence: { saleable: l.saleable, salesPerDay: l.ratePerDay, leadTimeDays: l.leadTimeDays, confidence: l.confidence, sold90: l.sold90 },
        fingerprint: `STOCKOUT:${l.medicineId}`,
      });
    }
  }
  const dead = plan.deadStock.filter((d) => d.costValue >= 1000);
  if (dead.length) {
    const value = r2(dead.reduce((s, d) => s + d.costValue, 0));
    out.push({
      kind: 'DEAD_STOCK', severity: value >= 25000 ? 'HIGH' : value >= 5000 ? 'MEDIUM' : 'LOW',
      title: `₹${value.toLocaleString('en-IN')} tied up in ${dead.length} products with no sale in 90 days`,
      recommendation: 'Return what suppliers will take back, stop reordering these, and move them to the front of the shelf.',
      evidence: { items: dead.slice(0, 15), totalCost: value },
      fingerprint: 'DEAD_STOCK',
    });
  }

  // 3. Expiry: unsold stock that will expire within 30 days
  const soon = await prisma.medicineBatch.findMany({
    where: { branchId, qty: { gt: 0 }, status: 'ACTIVE', expiryDate: { gte: new Date(now), lte: new Date(now + 30 * DAY) } },
    include: { medicine: { select: { productName: true, strength: true } } },
  });
  for (const b of soon) {
    const value = b.qty * n(b.purchasePrice);
    if (value < 300) continue;
    out.push({
      kind: 'EXPIRY', severity: value >= 3000 ? 'HIGH' : 'MEDIUM',
      title: `${b.medicine.productName}${b.medicine.strength ? ` ${b.medicine.strength}` : ''} batch ${b.batchNo}: ${b.qty} units expire ${b.expiryDate.toISOString().slice(0, 10)}`,
      recommendation: 'Sell these first, return them to the supplier while the return window is open, or send them to a branch that sells them.',
      evidence: { batchId: b.id, qty: b.qty, costValue: r2(value), expiryDate: b.expiryDate },
      fingerprint: `EXPIRY:${b.id}`,
    });
  }

  // 4. Purchase price jumps between the last two purchases of a product
  const priceRows = await prisma.$queryRaw<{ medicineId: string; name: string; last: unknown; prev: unknown; lastBill: string; prevBill: string; supplier: string }[]>`
    WITH ranked AS (
      SELECT ph."medicineId", m."productName" AS name, ph."supplierPrice" AS price, p."invoiceNo", sp."name" AS supplier,
             ROW_NUMBER() OVER (PARTITION BY ph."medicineId" ORDER BY p."purchaseDate" DESC, p."createdAt" DESC) AS rn
      FROM purchase_histories ph
      JOIN purchases p ON p."id" = ph."purchaseId"
      JOIN medicines m ON m."id" = ph."medicineId"
      JOIN suppliers sp ON sp."id" = p."supplierId"
      WHERE p."branchId" = ${branchId} AND p."purchaseDate" >= ${new Date(now - 180 * DAY)}
    )
    SELECT a."medicineId", a.name, a.price AS last, b.price AS prev, a."invoiceNo" AS "lastBill", b."invoiceNo" AS "prevBill", a.supplier
    FROM ranked a JOIN ranked b ON a."medicineId" = b."medicineId" AND a.rn = 1 AND b.rn = 2
    WHERE b.price > 0 AND ABS(a.price - b.price) / b.price >= 0.15`;
  for (const p of priceRows) {
    const change = pct(n(p.last) - n(p.prev), n(p.prev));
    out.push({
      kind: 'PRICE_CHANGE', severity: Math.abs(change) >= 30 ? 'MEDIUM' : 'LOW',
      title: `${p.name}: purchase price ${change > 0 ? 'up' : 'down'} ${Math.abs(change)}% (₹${n(p.prev)} → ₹${n(p.last)})`,
      recommendation: change > 0 ? 'Check the bill with the supplier, compare other suppliers, and review the selling price/margin.' : 'Price fell — consider buying more while it lasts.',
      evidence: { previous: n(p.prev), latest: n(p.last), previousBill: p.prevBill, latestBill: p.lastBill, supplier: p.supplier },
      fingerprint: `PRICE:${p.medicineId}:${p.lastBill}`,
    });
  }

  // 5. Staff giving much more discount than usual (last 30 days)
  const disc = await prisma.$queryRaw<{ userId: string; name: string; invoices: bigint; discount: unknown; gross: unknown }[]>`
    SELECT s."entryId" AS "userId", u."name", COUNT(DISTINCT s."id") AS invoices,
           SUM(COALESCE(sd."totalDiscount", 0)) AS discount, SUM(sd."rate" * sd."qty") AS gross
    FROM sales s JOIN sale_details sd ON sd."saleId" = s."id" JOIN users u ON u."id" = s."entryId"
    WHERE s."branchId" = ${branchId} AND s."status" = 'COMPLETED' AND s."createdAt" >= ${d30}
    GROUP BY 1, 2`;
  const allDisc = disc.reduce((s, x) => s + n(x.discount), 0);
  const allGross = disc.reduce((s, x) => s + n(x.gross), 0);
  const avg = pct(allDisc, allGross);
  for (const d of disc) {
    const rate = pct(n(d.discount), n(d.gross));
    if (Number(d.invoices) >= 5 && rate >= 10 && rate >= avg * 2) {
      out.push({
        kind: 'HIGH_DISCOUNT', severity: rate >= 20 ? 'HIGH' : 'MEDIUM',
        title: `${d.name} gave ${rate}% discount in the last 30 days (branch average ${avg}%)`,
        recommendation: 'Review their discounted invoices (Reports → Discounts via Ask PharmaSmart, or Sales). A discount limit for salesmen can be set in Settings.',
        evidence: { invoices: Number(d.invoices), discount: r2(n(d.discount)), gross: r2(n(d.gross)), branchAveragePercent: avg },
        fingerprint: `DISCOUNT:${d.userId}`,
      });
    }
  }

  // 6. Gross margin falling: last 30 days vs the 30 before
  const margin = await prisma.$queryRaw<{ recent: boolean; revenue: unknown; cost: unknown }[]>`
    SELECT s."createdAt" >= ${d30} AS recent,
           SUM(sd."totalPrice" - COALESCE(sd."cgstAmount",0) - COALESCE(sd."sgstAmount",0) - COALESCE(sd."igstAmount",0)) AS revenue,
           SUM(COALESCE(sd."suppRate",0) * sd."qty") AS cost
    FROM sales s JOIN sale_details sd ON sd."saleId" = s."id"
    WHERE s."branchId" = ${branchId} AND s."status" = 'COMPLETED' AND s."createdAt" >= ${d60}
    GROUP BY 1`;
  const cur = margin.find((m) => m.recent);
  const prev = margin.find((m) => !m.recent);
  if (cur && prev && n(cur.revenue) >= 5000 && n(prev.revenue) >= 5000) {
    const mNow = pct(n(cur.revenue) - n(cur.cost), n(cur.revenue));
    const mPrev = pct(n(prev.revenue) - n(prev.cost), n(prev.revenue));
    if (mPrev - mNow >= 5) {
      out.push({
        kind: 'MARGIN_DROP', severity: mPrev - mNow >= 10 ? 'HIGH' : 'MEDIUM',
        title: `Gross margin fell from ${mPrev}% to ${mNow}% (last 30 days vs the 30 before)`,
        recommendation: 'Open Reports → Profitability, sort by lowest margin, and check discounts and recent purchase price rises.',
        evidence: { marginNow: mNow, marginBefore: mPrev, revenueNow: r2(n(cur.revenue)), revenueBefore: r2(n(prev.revenue)) },
        fingerprint: 'MARGIN_DROP',
      });
    }
  }

  // 7. Possible duplicate products (same name + strength + form)
  const meds = await prisma.medicine.findMany({ where: { branchId, isActive: true }, select: { id: true, productName: true, strength: true, form: true, instock: true } });
  const groups = new Map<string, typeof meds>();
  for (const m of meds) {
    const k = `${norm(m.productName)}|${norm(m.strength)}|${norm(m.form)}`;
    groups.set(k, [...(groups.get(k) ?? []), m]);
  }
  for (const [k, g] of groups) {
    if (g.length < 2) continue;
    out.push({
      kind: 'DUPLICATE_PRODUCT', severity: 'LOW',
      title: `${g[0].productName}${g[0].strength ? ` ${g[0].strength}` : ''} appears ${g.length} times in the medicine list`,
      recommendation: 'If they are the same product, stop using the extra entries (mark inactive) so stock and reorders stay on one record. Do not merge different strengths or forms.',
      evidence: { items: g.map((m) => ({ id: m.id, name: m.productName, strength: m.strength, form: m.form, instock: m.instock })) },
      fingerprint: `DUP:${k}`,
    });
  }

  // 8. Unusual stock removals and cancelled invoices
  const losses = await prisma.$queryRaw<{ recent: boolean; value: unknown; rows: bigint }[]>`
    SELECT "createdAt" >= ${d30} AS recent, SUM(-COALESCE("value", 0)) AS value, COUNT(*) AS rows
    FROM stock_movements
    WHERE "branchId" = ${branchId} AND "type" IN ('ADJUSTMENT', 'COUNT', 'WRITE_OFF') AND "qty" < 0 AND "createdAt" >= ${d60}
    GROUP BY 1`;
  const lNow = n(losses.find((l) => l.recent)?.value);
  const lPrev = n(losses.find((l) => !l.recent)?.value);
  if (lNow >= 1000 && lNow >= 2 * Math.max(lPrev, 1)) {
    out.push({
      kind: 'ADJUSTMENT_SPIKE', severity: lNow >= 10000 ? 'HIGH' : 'MEDIUM',
      title: `Stock removed by adjustments/write-offs: ₹${r2(lNow)} in 30 days (₹${r2(lPrev)} the 30 days before)`,
      recommendation: 'Check the Stock Ledger (filter: Adjustment, Write-off, Stock count) for who removed what and why.',
      evidence: { last30: r2(lNow), previous30: r2(lPrev) },
      fingerprint: 'ADJUSTMENT_SPIKE',
    });
  }
  const voids = await prisma.$queryRaw<{ userId: string; name: string; cancelled: bigint; total: bigint }[]>`
    SELECT s."entryId" AS "userId", u."name", COUNT(*) FILTER (WHERE s."status" = 'CANCELLED') AS cancelled, COUNT(*) AS total
    FROM sales s JOIN users u ON u."id" = s."entryId"
    WHERE s."branchId" = ${branchId} AND s."createdAt" >= ${d30}
    GROUP BY 1, 2`;
  for (const v of voids) {
    const c = Number(v.cancelled), tot = Number(v.total);
    if (c >= 3 && c / tot >= 0.1) {
      out.push({
        kind: 'VOID_SPIKE', severity: c / tot >= 0.2 ? 'HIGH' : 'MEDIUM',
        title: `${v.name}: ${c} of ${tot} invoices cancelled in 30 days`,
        recommendation: 'Look at the cancel reasons in the Audit Log; repeated cancellations can hide cash going missing.',
        evidence: { cancelled: c, invoices: tot },
        fingerprint: `VOIDS:${v.userId}`,
      });
    }
  }

  // 9. Supplier short deliveries: orders partly received for over a week
  const shortPOs = await prisma.purchaseOrder.findMany({
    where: { branchId, status: 'PARTIAL', updatedAt: { lte: new Date(now - 7 * DAY) } },
    include: { supplier: { select: { name: true } }, items: true },
  });
  for (const po of shortPOs) {
    const missing = po.items.reduce((s, i) => s + Math.max(0, i.qty - i.receivedQty), 0);
    out.push({
      kind: 'DELIVERY_SHORT', severity: 'LOW',
      title: `${po.supplier.name} still owes ${missing} units on ${po.poNo}`,
      recommendation: 'Chase the supplier or close the order and reorder elsewhere.',
      evidence: { poNo: po.poNo, missingUnits: missing, lastUpdate: po.updatedAt },
      fingerprint: `PO_SHORT:${po.id}`,
    });
  }

  return out;
}

/**
 * Store findings: new ones open, repeated ones refresh their evidence, and open
 * ones that no longer apply close themselves. Dismissed ones stay dismissed.
 */
export async function refreshInsights(branchId: string) {
  const findings = await detectFindings(branchId);
  const seen = new Set<string>();
  let created = 0;
  for (const f of findings) {
    seen.add(f.fingerprint);
    const existing = await prisma.insight.findUnique({ where: { branchId_fingerprint: { branchId, fingerprint: f.fingerprint } } });
    if (!existing) {
      await prisma.insight.create({ data: { branchId, ...f, evidence: f.evidence as Prisma.InputJsonValue } });
      created += 1;
    } else if (existing.status === 'OPEN' || existing.status === 'REVIEWED') {
      await prisma.insight.update({ where: { id: existing.id }, data: { title: f.title, severity: f.severity, recommendation: f.recommendation, evidence: f.evidence as Prisma.InputJsonValue, lastSeenAt: new Date() } });
    } else if (existing.status === 'RESOLVED') {
      // Came back after being fixed: reopen
      await prisma.insight.update({ where: { id: existing.id }, data: { ...f, evidence: f.evidence as Prisma.InputJsonValue, status: 'OPEN', note: 'Detected again', lastSeenAt: new Date() } });
    }
  }
  const cleared = await prisma.insight.updateMany({
    where: { branchId, status: { in: ['OPEN', 'REVIEWED'] }, fingerprint: { notIn: [...seen] } },
    data: { status: 'RESOLVED', note: 'No longer detected', reviewedAt: new Date() },
  });
  return { findings: findings.length, created, autoResolved: cleared.count };
}
