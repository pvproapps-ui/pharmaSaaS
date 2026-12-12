import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId } from '../utils/branch.utils';

const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const DAY = 86400000;

/**
 * GET /suppliers/:id/performance — from this branch's own purchase records:
 * spend, order fill rate, actual vs promised delivery time, returns, and the
 * products they supply with the last price paid. No outside data.
 */
export const supplierPerformance = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const sup = await prisma.supplier.findFirst({ where: { id: req.params.id, branchId }, include: { ledger: true } });
    if (!sup) return next(new AppError(404, 'Supplier not found'));
    const since = new Date(Date.now() - 365 * DAY);
    const [purchases, pos, returns, products] = await Promise.all([
      prisma.purchase.aggregate({ where: { branchId, supplierId: sup.id, purchaseDate: { gte: since } }, _sum: { grandTotal: true }, _count: true }),
      prisma.purchaseOrder.findMany({ where: { branchId, supplierId: sup.id, createdAt: { gte: since }, status: { not: 'DRAFT' } }, include: { items: true } }),
      prisma.purchaseReturn.findMany({ where: { supplierId: sup.id, returnDate: { gte: since }, purchase: { branchId } }, include: { details: true } }),
      prisma.supplierProduct.findMany({ where: { supplierId: sup.id }, orderBy: { updatedAt: 'desc' }, take: 100 }),
    ]);
    const received = pos.filter((p) => ['RECEIVED', 'PARTIAL'].includes(p.status));
    const ordered = received.reduce((s, p) => s + p.items.reduce((a, i) => a + i.qty, 0), 0);
    const got = received.reduce((s, p) => s + p.items.reduce((a, i) => a + Math.min(i.qty, i.receivedQty), 0), 0);
    // Delivery time: order created → the purchase that received it
    const linked = received.filter((p) => p.purchaseId);
    const purchasesById = new Map((await prisma.purchase.findMany({ where: { id: { in: linked.map((p) => p.purchaseId!) } }, select: { id: true, createdAt: true } })).map((p) => [p.id, p.createdAt]));
    const days = linked.map((p) => (purchasesById.get(p.purchaseId!)!.getTime() - p.createdAt.getTime()) / DAY).filter((d) => d >= 0);
    const onTime = received.filter((p) => p.expectedDate && p.purchaseId && purchasesById.get(p.purchaseId)! <= new Date(p.expectedDate.getTime() + DAY)).length;
    const withExpected = received.filter((p) => p.expectedDate && p.purchaseId).length;
    const meds = await prisma.medicine.findMany({ where: { id: { in: products.map((p) => p.medicineId) } }, select: { id: true, productName: true, strength: true } });
    const medOf = new Map(meds.map((m) => [m.id, m]));
    return res.json({
      success: true,
      data: {
        supplier: { id: sup.id, name: sup.name, leadTimeDays: sup.leadTimeDays, returnPolicyDays: sup.returnPolicyDays, due: n(sup.ledger?.totalDue) },
        last12Months: {
          purchases: purchases._count, spend: r2(n(purchases._sum.grandTotal)),
          ordersReceived: received.length, fillRatePercent: ordered ? r2(got / ordered * 100) : null,
          openOrders: pos.filter((p) => ['SENT', 'PARTIAL'].includes(p.status)).length,
          avgDeliveryDays: days.length ? r2(days.reduce((s, d) => s + d, 0) / days.length) : null,
          onTimePercent: withExpected ? r2(onTime / withExpected * 100) : null,
          returns: returns.length, unitsReturned: returns.reduce((s, r) => s + r.details.reduce((a, d) => a + d.returnQty, 0), 0),
        },
        products: products.map((p) => ({ medicineId: p.medicineId, name: medOf.get(p.medicineId) ? `${medOf.get(p.medicineId)!.productName}${medOf.get(p.medicineId)!.strength ? ` ${medOf.get(p.medicineId)!.strength}` : ''}` : '—', supplierCode: p.supplierCode, lastPrice: p.lastPrice == null ? null : n(p.lastPrice), updatedAt: p.updatedAt })),
        basis: 'From your own purchase orders, purchases and returns with this supplier in the last 12 months.',
      },
    });
  } catch (err) {
    return next(err);
  }
};

/** GET /medicines/:id/price-history — every purchase of this medicine: who, when, price, discount, landed cost */
export const priceHistory = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const med = await prisma.medicine.findFirst({ where: { id: req.params.id, branchId }, select: { id: true, productName: true, mrp: true } });
    if (!med) return next(new AppError(404, 'Medicine not found'));
    const rows = await prisma.purchaseHistory.findMany({
      where: { medicineId: med.id, purchase: { branchId } },
      include: { purchase: { select: { invoiceNo: true, purchaseDate: true, supplier: { select: { id: true, name: true } } } } },
      orderBy: { purchase: { purchaseDate: 'desc' } }, take: 100,
    });
    const history = rows.map((h) => {
      const net = n(h.supplierPrice) * (1 - n(h.discount) / 100);
      return {
        date: h.purchase.purchaseDate, invoiceNo: h.purchase.invoiceNo, supplier: h.purchase.supplier, qty: h.qty, batchNo: h.batchNo,
        rate: n(h.supplierPrice), discountPercent: n(h.discount), netUnit: r2(net), gstRate: n(h.gstRate), landedUnit: h.qty ? r2(n(h.totalAmount) / h.qty) : null,
        marginAtMrpPercent: n(med.mrp) > 0 ? r2((n(med.mrp) / (1 + n(h.gstRate) / 100) - net) / (n(med.mrp) / (1 + n(h.gstRate) / 100)) * 100) : null,
      };
    });
    // Compare suppliers on their most recent price
    const latest = new Map<string, (typeof history)[number]>();
    for (const h of history) if (!latest.has(h.supplier.id)) latest.set(h.supplier.id, h);
    const comparison = [...latest.values()].sort((a, b) => a.netUnit - b.netUnit).map((h, i) => ({ ...h, cheapest: i === 0 }));
    return res.json({ success: true, data: { medicine: { ...med, mrp: n(med.mrp) }, history, comparison, basis: 'Net = rate after discount, before GST (GST is claimed back as input credit). Prices are from your own past purchases, not live supplier quotes.' } });
  } catch (err) {
    return next(err);
  }
};
