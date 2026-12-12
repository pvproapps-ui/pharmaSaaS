import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId } from '../utils/branch.utils';
import { nextInvoiceNo } from '../utils/invoice.utils';
import { writeAuditLog } from '../utils/audit.utils';

const OPEN = ['DRAFT', 'SENT', 'PARTIAL'] as const;
const poInclude = {
  supplier: { select: { id: true, name: true, phone: true, email: true } },
  createdBy: { select: { name: true } },
  items: { include: { medicine: { select: { id: true, productName: true, strength: true, form: true, instock: true, tradePrice: true, mrp: true, hsnCode: true, gstRate: true } } } },
};

export const getPurchaseOrders = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { status } = req.query;
    const orders = await prisma.purchaseOrder.findMany({
      where: { branchId, ...(status ? { status: status as never } : {}) },
      include: poInclude,
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return res.json({ success: true, data: orders });
  } catch (err) {
    return next(err);
  }
};

export const getPurchaseOrder = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const po = await prisma.purchaseOrder.findFirst({ where: { id: req.params.id, branchId }, include: poInclude });
    if (!po) return next(new AppError(404, 'Purchase order not found'));
    return res.json({ success: true, data: po });
  } catch (err) {
    return next(err);
  }
};

export const createPurchaseOrder = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { supplierId, expectedDate, notes, items } = req.body;

    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { code: true } });
    if (!branch) return next(new AppError(404, 'Branch not found'));
    if (!(await prisma.supplier.findFirst({ where: { id: supplierId, branchId } }))) {
      return next(new AppError(400, 'Supplier not found in this branch'));
    }
    const ids = [...new Set((items as { medicineId: string }[]).map((i) => i.medicineId))];
    if ((await prisma.medicine.count({ where: { id: { in: ids }, branchId } })) !== ids.length) {
      return next(new AppError(400, 'One or more medicines are not in this branch'));
    }

    const po = await prisma.$transaction(async (tx) => {
      const poNo = await nextInvoiceNo(tx as never, branchId, branch.code, 'PO');
      return tx.purchaseOrder.create({
        data: {
          branchId, supplierId, poNo,
          expectedDate: expectedDate ? new Date(expectedDate) : null,
          notes: notes || null,
          createdById: req.user!.userId,
          items: { create: (items as { medicineId: string; qty: number; estimatedPrice?: number | null }[]).map((i) => ({ medicineId: i.medicineId, qty: i.qty, estimatedPrice: i.estimatedPrice ?? null })) },
        },
        include: poInclude,
      });
    });
    await writeAuditLog({ req, action: 'CREATE', entity: 'PurchaseOrder', entityId: po.id, description: `Purchase order ${po.poNo} for ${po.supplier.name} (${po.items.length} items)` });
    return res.status(201).json({ success: true, data: po });
  } catch (err) {
    return next(err);
  }
};

export const updatePurchaseOrderStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const po = await prisma.purchaseOrder.findFirst({ where: { id: req.params.id, branchId } });
    if (!po) return next(new AppError(404, 'Purchase order not found'));
    const { status } = req.body;
    if (status === 'SENT' && po.status !== 'DRAFT') return next(new AppError(400, 'Only draft orders can be marked as sent'));
    if (status === 'CANCELLED' && !['DRAFT', 'SENT'].includes(po.status)) return next(new AppError(400, 'Only draft or sent orders can be cancelled'));
    const updated = await prisma.purchaseOrder.update({ where: { id: po.id }, data: { status }, include: poInclude });
    await writeAuditLog({ req, action: 'UPDATE', entity: 'PurchaseOrder', entityId: po.id, description: `Purchase order ${po.poNo} → ${status}` });
    return res.json({ success: true, data: updated });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /purchase-orders/suggestions — medicines at or below their reorder level,
 * with a suggested quantity from the last 30 days of sales, grouped by supplier.
 */
export const getReorderSuggestions = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

    const [meds, sold, onOrder] = await Promise.all([
      prisma.medicine.findMany({
        where: { branchId, isActive: true },
        select: { id: true, productName: true, strength: true, form: true, instock: true, shortStock: true, reorderLevel: true, reorderQty: true, tradePrice: true, supplierId: true, supplier: { select: { id: true, name: true } } },
      }),
      prisma.saleDetail.groupBy({
        by: ['medicineId'],
        where: { sale: { branchId, status: 'COMPLETED', createdAt: { gte: since } } },
        _sum: { qty: true },
      }),
      prisma.purchaseOrderItem.groupBy({
        by: ['medicineId'],
        where: { purchaseOrder: { branchId, status: { in: [...OPEN] } } },
        _sum: { qty: true, receivedQty: true },
      }),
    ]);
    const soldMap = new Map(sold.map((s) => [s.medicineId, s._sum.qty ?? 0]));
    const orderMap = new Map(onOrder.map((o) => [o.medicineId, (o._sum.qty ?? 0) - (o._sum.receivedQty ?? 0)]));

    const items = meds
      .filter((m) => m.instock <= (m.reorderLevel ?? m.shortStock))
      .map((m) => {
        const sold30 = soldMap.get(m.id) ?? 0;
        const pending = orderMap.get(m.id) ?? 0;
        const target = m.reorderQty ?? Math.max(m.shortStock * 2, Math.ceil(sold30 * 1.5));
        const suggestedQty = Math.max(0, target - m.instock - pending);
        return { ...m, sold30, onOrder: pending, suggestedQty, tradePrice: Number(m.tradePrice) };
      })
      .filter((m) => m.suggestedQty > 0)
      .sort((a, b) => b.sold30 - a.sold30);

    const bySupplier = new Map<string, { supplier: { id: string; name: string } | null; items: typeof items }>();
    for (const it of items) {
      const key = it.supplier?.id ?? 'none';
      if (!bySupplier.has(key)) bySupplier.set(key, { supplier: it.supplier, items: [] });
      bySupplier.get(key)!.items.push(it);
    }
    return res.json({ success: true, data: [...bySupplier.values()] });
  } catch (err) {
    return next(err);
  }
};

/** Called inside createPurchase when goods are received against an order */
export async function receiveAgainstOrder(
  tx: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  branchId: string,
  purchaseOrderId: string,
  purchaseId: string,
  received: { medicineId: string; qty: number }[],
) {
  const po = await tx.purchaseOrder.findFirst({ where: { id: purchaseOrderId, branchId }, include: { items: true } });
  if (!po) throw new AppError(400, 'Purchase order not found');
  if (!OPEN.includes(po.status as typeof OPEN[number])) throw new AppError(400, `Purchase order ${po.poNo} is ${po.status.toLowerCase()}`);

  for (const r of received) {
    const item = po.items.find((i) => i.medicineId === r.medicineId);
    if (item) await tx.purchaseOrderItem.update({ where: { id: item.id }, data: { receivedQty: { increment: r.qty } } });
  }
  const items = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId } });
  const complete = items.every((i) => i.receivedQty >= i.qty);
  await tx.purchaseOrder.update({ where: { id: purchaseOrderId }, data: { status: complete ? 'RECEIVED' : 'PARTIAL', purchaseId } });
}
