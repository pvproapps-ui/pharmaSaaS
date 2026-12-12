import { Response, NextFunction } from 'express';
import { BatchStatus, MovementType, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { getBranchId, dateRange } from '../utils/branch.utils';
import { nextInvoiceNo } from '../utils/invoice.utils';
import { addStock, linkMovements, lockRow, removeStock } from '../utils/stock.ledger';

const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const page = (req: AuthRequest, max = 200) => {
  const limit = Math.min(max, Math.max(1, parseInt(String(req.query.limit ?? '50')) || 50));
  const p = Math.max(1, parseInt(String(req.query.page ?? '1')) || 1);
  return { limit, page: p, skip: (p - 1) * limit };
};

// ─── Ledger ──────────────────────────────────────────────────────────────────

/** GET /inventory/movements — the stock ledger, newest first */
export const getMovements = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { medicineId, batchId, type, from, to } = req.query;
    const range = dateRange(from, to);
    const where: Prisma.StockMovementWhereInput = {
      branchId,
      ...(medicineId ? { medicineId: String(medicineId) } : {}),
      ...(batchId ? { batchId: String(batchId) } : {}),
      ...(type ? { type: String(type) as MovementType } : {}),
      ...(range ? { createdAt: range } : {}),
    };
    const pg = page(req);
    const [rows, total] = await Promise.all([
      prisma.stockMovement.findMany({
        where, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip: pg.skip, take: pg.limit,
        include: { medicine: { select: { productName: true, strength: true } }, batch: { select: { batchNo: true, expiryDate: true } } },
      }),
      prisma.stockMovement.count({ where }),
    ]);
    const userIds = [...new Set(rows.map((r) => r.userId).filter(Boolean))] as string[];
    const users = await prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true } });
    const nameOf = new Map(users.map((u) => [u.id, u.name]));
    return res.json({
      success: true,
      data: rows.map((r) => ({ ...r, unitCost: r.unitCost == null ? null : n(r.unitCost), value: r.value == null ? null : n(r.value), userName: r.userId ? nameOf.get(r.userId) ?? null : null })),
      meta: { total, page: pg.page, limit: pg.limit, totalPages: Math.max(1, Math.ceil(total / pg.limit)) },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /inventory/reconcile — medicines whose ledger does not add up to the
 * stock on hand, and batches whose recorded quantity disagrees with the sum of
 * their batch rows. An empty list means the books balance.
 */
export const reconcile = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const medicines = await prisma.$queryRaw<{ id: string; productName: string; instock: number; ledger: bigint | null }[]>`
      SELECT m."id", m."productName", m."instock", COALESCE(SUM(sm."qty"), 0) AS ledger
      FROM medicines m LEFT JOIN stock_movements sm ON sm."medicineId" = m."id"
      WHERE m."branchId" = ${branchId}
      GROUP BY m."id" HAVING m."instock" <> COALESCE(SUM(sm."qty"), 0)`;
    const batches = await prisma.$queryRaw<{ id: string; batchNo: string; qty: number; ledger: bigint | null }[]>`
      SELECT b."id", b."batchNo", b."qty", COALESCE(SUM(sm."qty"), 0) AS ledger
      FROM medicine_batches b LEFT JOIN stock_movements sm ON sm."batchId" = b."id"
      WHERE b."branchId" = ${branchId}
      GROUP BY b."id" HAVING b."qty" <> COALESCE(SUM(sm."qty"), 0)`;
    return res.json({
      success: true,
      data: {
        balanced: medicines.length === 0 && batches.length === 0,
        medicines: medicines.map((m) => ({ ...m, ledger: Number(m.ledger ?? 0), difference: m.instock - Number(m.ledger ?? 0) })),
        batches: batches.map((b) => ({ ...b, ledger: Number(b.ledger ?? 0), difference: b.qty - Number(b.ledger ?? 0) })),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/** GET /inventory/valuation — stock value at cost (batch cost, legacy stock at trade price) */
export const getValuation = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const now = new Date();
    const [batched, meds] = await Promise.all([
      prisma.medicineBatch.findMany({ where: { branchId, qty: { gt: 0 } }, select: { medicineId: true, qty: true, purchasePrice: true, mrp: true, status: true, expiryDate: true } }),
      prisma.medicine.findMany({ where: { branchId }, select: { id: true, instock: true, tradePrice: true, mrp: true, category: true } }),
    ]);
    const batchedQty = new Map<string, number>();
    let cost = 0, retail = 0, blocked = 0, expired = 0;
    for (const b of batched) {
      batchedQty.set(b.medicineId, (batchedQty.get(b.medicineId) ?? 0) + b.qty);
      const v = b.qty * n(b.purchasePrice);
      cost += v; retail += b.qty * n(b.mrp);
      if (b.status !== 'ACTIVE') blocked += v;
      else if (b.expiryDate < now) expired += v;
    }
    let unbatchedValue = 0;
    for (const m of meds) {
      const extra = m.instock - (batchedQty.get(m.id) ?? 0);
      if (extra > 0) { unbatchedValue += extra * n(m.tradePrice); retail += extra * n(m.mrp); }
    }
    cost += unbatchedValue;
    return res.json({
      success: true,
      data: {
        costValue: r2(cost), retailValue: r2(retail), saleableCostValue: r2(cost - blocked - expired),
        blockedCostValue: r2(blocked), expiredCostValue: r2(expired), unbatchedCostValue: r2(unbatchedValue),
        policy: 'Batch purchase cost (after discount, excluding GST); stock not in a batch at the medicine trade price.',
      },
    });
  } catch (err) {
    return next(err);
  }
};

// ─── Batch status: quarantine / recall / supplier return ────────────────────

/** PATCH /batches/:id/status { status, reason } */
export const setBatchStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const status = String(req.body.status) as BatchStatus;
    const reason = String(req.body.reason ?? '').trim();
    if (!Object.values(BatchStatus).includes(status)) return next(new AppError(400, 'Unknown batch status'));
    if (status !== 'ACTIVE' && reason.length < 3) return next(new AppError(400, 'Give a reason (e.g. recall notice number)'));
    const b = await prisma.medicineBatch.findFirst({ where: { id: req.params.id, branchId }, include: { medicine: { select: { productName: true } } } });
    if (!b) return next(new AppError(404, 'Batch not found'));
    // Releasing a recalled batch back to sale is an exceptional action
    if (b.status === 'RECALLED' && status === 'ACTIVE' && !['MASTER_ADMIN', 'BRANCH_ADMIN'].includes(req.user!.role)) {
      return next(new AppError(403, 'Only the branch admin can release a recalled batch'));
    }
    const updated = await prisma.medicineBatch.update({
      where: { id: b.id },
      data: { status, statusReason: reason || null, statusChangedAt: new Date() },
    });
    await writeAuditLog({
      req, action: 'UPDATE', entity: 'MedicineBatch', entityId: b.id,
      oldValues: { status: b.status }, newValues: { status },
      description: `${b.medicine.productName} batch ${b.batchNo}: ${b.status} → ${status}${reason ? ` (${reason})` : ''}`,
    });
    return res.json({ success: true, data: updated });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /batches/recall { batchNo, medicineId?, reason } — block every batch with
 * this number (a regulator or manufacturer recall names a batch number).
 */
export const recallByBatchNo = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const batchNo = String(req.body.batchNo ?? '').trim();
    const reason = String(req.body.reason ?? '').trim();
    if (!batchNo || reason.length < 3) return next(new AppError(400, 'Batch number and reason are required'));
    const where: Prisma.MedicineBatchWhereInput = { branchId, batchNo: { equals: batchNo, mode: 'insensitive' }, ...(req.body.medicineId ? { medicineId: String(req.body.medicineId) } : {}) };
    const found = await prisma.medicineBatch.findMany({ where, select: { id: true, qty: true } });
    if (!found.length) return next(new AppError(404, `No batch ${batchNo} in this branch`));
    await prisma.medicineBatch.updateMany({ where, data: { status: 'RECALLED', statusReason: reason, statusChangedAt: new Date() } });
    // Units already sold from it, so customers can be contacted
    const sold = await prisma.saleDetail.findMany({
      where: { batchId: { in: found.map((f) => f.id) }, sale: { status: 'COMPLETED' } },
      select: { qty: true, sale: { select: { id: true, invoiceNo: true, createdAt: true, patientName: true, patientContact: true, customer: { select: { name: true, contact: true } } } } },
    });
    await writeAuditLog({ req, action: 'UPDATE', entity: 'MedicineBatch', description: `Recall: batch ${batchNo} blocked (${found.length} batch rows, ${found.reduce((s, f) => s + f.qty, 0)} units on hand). ${reason}` });
    return res.json({ success: true, data: { batches: found.length, unitsOnHand: found.reduce((s, f) => s + f.qty, 0), soldTo: sold } });
  } catch (err) {
    return next(err);
  }
};

// ─── Physical stock counts ───────────────────────────────────────────────────

const countInclude = {
  items: { orderBy: { id: 'asc' as const } },
} satisfies Prisma.StockCountInclude;

/** GET /stock-counts */
export const listCounts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const rows = await prisma.stockCount.findMany({ where: { branchId }, orderBy: { createdAt: 'desc' }, take: 100, include: { _count: { select: { items: true } } } });
    return res.json({ success: true, data: rows });
  } catch (err) {
    return next(err);
  }
};

/** GET /stock-counts/:id — with medicine names and the current system quantity */
export const getCount = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const c = await prisma.stockCount.findFirst({ where: { id: req.params.id, branchId }, include: countInclude });
    if (!c) return next(new AppError(404, 'Stock count not found'));
    const meds = await prisma.medicine.findMany({ where: { id: { in: [...new Set(c.items.map((i) => i.medicineId))] } }, select: { id: true, productName: true, strength: true, barcode: true, rack: { select: { rowName: true, colName: true } } } });
    const batches = await prisma.medicineBatch.findMany({ where: { id: { in: c.items.map((i) => i.batchId).filter(Boolean) as string[] } }, select: { id: true, batchNo: true, expiryDate: true } });
    const medOf = new Map(meds.map((m) => [m.id, m]));
    const batchOf = new Map(batches.map((b) => [b.id, b]));
    return res.json({
      success: true,
      data: { ...c, items: c.items.map((i) => ({ ...i, medicine: medOf.get(i.medicineId) ?? null, batch: i.batchId ? batchOf.get(i.batchId) ?? null : null })) },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /stock-counts { medicineIds?, category?, rackId?, notes } — snapshot
 * the system quantity of every batch (and any stock not in a batch) to count.
 */
export const createCount = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { medicineIds, category, rackId, notes } = req.body ?? {};
    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { code: true } });
    if (!branch) return next(new AppError(404, 'Branch not found'));
    const meds = await prisma.medicine.findMany({
      where: {
        branchId, isActive: true,
        ...(Array.isArray(medicineIds) && medicineIds.length ? { id: { in: medicineIds.map(String) } } : {}),
        ...(category ? { category: String(category) } : {}),
        ...(rackId ? { rackId: String(rackId) } : {}),
      },
      select: { id: true, instock: true, batches: { where: { qty: { gt: 0 } }, select: { id: true, qty: true } } },
      orderBy: { productName: 'asc' },
    });
    if (!meds.length) return next(new AppError(400, 'No medicines match — nothing to count'));
    if (meds.length > 5000) return next(new AppError(400, 'Count at most 5,000 medicines at a time — filter by category or rack'));

    const items: Prisma.StockCountItemCreateManyCountInput[] = [];
    for (const m of meds) {
      let batched = 0;
      for (const b of m.batches) { items.push({ medicineId: m.id, batchId: b.id, systemQty: b.qty }); batched += b.qty; }
      const loose = m.instock - batched;
      if (loose !== 0 || !m.batches.length) items.push({ medicineId: m.id, batchId: null, systemQty: loose });
    }
    const count = await prisma.$transaction(async (tx) => {
      const countNo = await nextInvoiceNo(tx as never, branchId, branch.code, 'CNT');
      return tx.stockCount.create({ data: { branchId, countNo, notes: notes || null, createdById: req.user!.userId, items: { createMany: { data: items } } } });
    });
    await writeAuditLog({ req, action: 'CREATE', entity: 'StockCount', entityId: count.id, description: `Stock count ${count.countNo} started (${meds.length} medicines)` });
    return res.status(201).json({ success: true, data: count });
  } catch (err) {
    return next(err);
  }
};

/** PUT /stock-counts/:id/items { items: [{ id, countedQty }] } — save counted quantities (can be done in parts) */
export const saveCountItems = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const c = await prisma.stockCount.findFirst({ where: { id: req.params.id, branchId }, select: { id: true, status: true } });
    if (!c) return next(new AppError(404, 'Stock count not found'));
    if (c.status !== 'OPEN') return next(new AppError(400, 'This count is closed'));
    const list = (Array.isArray(req.body?.items) ? req.body.items : []) as { id: string; countedQty: number | null }[];
    for (const it of list) {
      const q = it.countedQty == null || (it.countedQty as unknown) === '' ? null : Number(it.countedQty);
      if (q != null && (!Number.isInteger(q) || q < 0)) return next(new AppError(400, 'Counted quantity must be a whole number, 0 or more'));
    }
    await prisma.$transaction(list.map((it) => prisma.stockCountItem.updateMany({
      where: { id: String(it.id), countId: c.id },
      data: { countedQty: it.countedQty == null || (it.countedQty as unknown) === '' ? null : Number(it.countedQty) },
    })));
    return res.json({ success: true, message: `Saved ${list.length} lines` });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /stock-counts/:id/post — apply the differences. The variance is taken
 * against the quantity at posting time (sales may have happened while counting),
 * so only lines that were actually counted change stock.
 */
export const postCount = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const result = await prisma.$transaction(async (tx) => {
      const owned = await tx.stockCount.findFirst({ where: { id: req.params.id, branchId }, select: { id: true } });
      if (!owned) throw new AppError(404, 'Stock count not found');
      await lockRow(tx, 'stock_counts', owned.id);
      const c = await tx.stockCount.findUnique({ where: { id: owned.id }, include: { items: true } });
      if (!c || c.status !== 'OPEN') throw new AppError(400, 'This count is already closed');
      const ref = { type: 'COUNT' as const, refType: 'StockCount', refId: c.id, refNo: c.countNo, reason: `Stock count ${c.countNo}`, userId: req.user!.userId };
      let up = 0, down = 0, value = 0, lines = 0;
      for (const it of c.items) {
        if (it.countedQty == null) continue;
        let current: number;
        if (it.batchId) {
          current = (await tx.medicineBatch.findUnique({ where: { id: it.batchId }, select: { qty: true } }))?.qty ?? 0;
        } else {
          const [m, b] = await Promise.all([
            tx.medicine.findUnique({ where: { id: it.medicineId }, select: { instock: true } }),
            tx.medicineBatch.aggregate({ where: { medicineId: it.medicineId, branchId, qty: { gt: 0 } }, _sum: { qty: true } }),
          ]);
          current = (m?.instock ?? 0) - (b._sum.qty ?? 0);
        }
        const variance = it.countedQty - current;
        await tx.stockCountItem.update({ where: { id: it.id }, data: { variance, systemQty: current } });
        if (variance === 0) continue;
        lines += 1;
        if (variance > 0) {
          const ch = await addStock(tx, { ...ref, branchId, medicineId: it.medicineId, qty: variance, batchId: it.batchId, unbatched: !it.batchId });
          up += variance; value += variance * ch.unitCost;
        } else {
          const chunks = await removeStock(tx, { ...ref, branchId, medicineId: it.medicineId, qty: -variance, batchId: it.batchId, unbatchedOnly: !it.batchId });
          down += -variance; value -= chunks.reduce((s, ch) => s + ch.qty * ch.unitCost, 0);
        }
      }
      await tx.stockCount.update({ where: { id: c.id }, data: { status: 'POSTED', postedAt: new Date(), postedById: req.user!.userId } });
      return { countNo: c.countNo, lines, unitsAdded: up, unitsRemoved: down, valueChange: r2(value) };
    });
    await writeAuditLog({ req, action: 'ADJUST', entity: 'StockCount', entityId: req.params.id, description: `Stock count ${result.countNo} posted: ${result.lines} lines changed, +${result.unitsAdded}/−${result.unitsRemoved} units, value ${result.valueChange}` });
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
};

/** POST /stock-counts/:id/cancel */
export const cancelCount = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const u = await prisma.stockCount.updateMany({ where: { id: req.params.id, branchId, status: 'OPEN' }, data: { status: 'CANCELLED' } });
    if (!u.count) return next(new AppError(400, 'Only an open count can be cancelled'));
    return res.json({ success: true, message: 'Count cancelled — stock unchanged' });
  } catch (err) {
    return next(err);
  }
};

// ─── Inter-branch transfers ──────────────────────────────────────────────────

/** Branches this branch may send stock to: the other branches of its organisation */
export const transferTargets = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const me = await prisma.branch.findUnique({ where: { id: branchId }, select: { organizationId: true } });
    const rows = me?.organizationId
      ? await prisma.branch.findMany({ where: { organizationId: me.organizationId, id: { not: branchId }, isActive: true }, select: { id: true, name: true, code: true } })
      : [];
    return res.json({ success: true, data: rows });
  } catch (err) {
    return next(err);
  }
};

const transferInclude = {
  items: true,
  fromBranch: { select: { id: true, name: true, code: true } },
  toBranch: { select: { id: true, name: true, code: true } },
} satisfies Prisma.StockTransferInclude;

/** GET /transfers?direction=in|out */
export const listTransfers = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const dir = String(req.query.direction ?? '');
    const where: Prisma.StockTransferWhereInput = dir === 'in' ? { toBranchId: branchId } : dir === 'out' ? { fromBranchId: branchId } : { OR: [{ toBranchId: branchId }, { fromBranchId: branchId }] };
    const rows = await prisma.stockTransfer.findMany({ where, include: transferInclude, orderBy: { dispatchedAt: 'desc' }, take: 200 });
    const medIds = [...new Set(rows.flatMap((r) => r.items.map((i) => i.medicineId)))];
    const meds = await prisma.medicine.findMany({ where: { id: { in: medIds } }, select: { id: true, productName: true, strength: true } });
    const medOf = new Map(meds.map((m) => [m.id, m]));
    return res.json({ success: true, data: rows.map((r) => ({ ...r, items: r.items.map((i) => ({ ...i, unitCost: n(i.unitCost), mrp: n(i.mrp), medicine: medOf.get(i.medicineId) ?? null })) })) });
  } catch (err) {
    return next(err);
  }
};

/** POST /transfers { toBranchId, items: [{ medicineId, batchId?, qty }], notes } — stock leaves this branch now */
export const createTransfer = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { toBranchId, items, notes } = req.body ?? {};
    if (!toBranchId || toBranchId === branchId) return next(new AppError(400, 'Choose another branch to send stock to'));
    if (!Array.isArray(items) || !items.length) return next(new AppError(400, 'Add at least one item'));
    const [from, to] = await Promise.all([
      prisma.branch.findUnique({ where: { id: branchId }, select: { code: true, organizationId: true } }),
      prisma.branch.findUnique({ where: { id: String(toBranchId) }, select: { organizationId: true, isActive: true, name: true } }),
    ]);
    // Only between branches of one owner — never to another pharmacy
    if (!from?.organizationId || !to || to.organizationId !== from.organizationId || !to.isActive) {
      return next(new AppError(403, 'Stock can only be transferred to an active branch of your own organisation'));
    }
    const transfer = await prisma.$transaction(async (tx) => {
      const transferNo = await nextInvoiceNo(tx as never, branchId, from.code, 'TRF');
      const t = await tx.stockTransfer.create({ data: { transferNo, fromBranchId: branchId, toBranchId: String(toBranchId), notes: notes || null, createdById: req.user!.userId } });
      for (const it of items as { medicineId: string; batchId?: string | null; qty: number }[]) {
        const qty = Number(it.qty);
        if (!Number.isInteger(qty) || qty <= 0) throw new AppError(400, 'Quantities must be whole numbers above 0');
        const med = await tx.medicine.findFirst({ where: { id: String(it.medicineId), branchId }, select: { id: true, mrp: true, expireDate: true } });
        if (!med) throw new AppError(400, 'Medicine not found in this branch');
        // Expired or blocked stock is never transferred
        const chunks = await removeStock(tx, {
          branchId, medicineId: med.id, qty, batchId: it.batchId || null, sellableOnly: true,
          type: 'TRANSFER_OUT', refType: 'StockTransfer', refId: t.id, refNo: transferNo, reason: `Sent to ${to.name}`, userId: req.user!.userId,
        });
        for (const ch of chunks) {
          const b = ch.batchId ? await tx.medicineBatch.findUnique({ where: { id: ch.batchId }, select: { expiryDate: true, mrp: true } }) : null;
          await tx.stockTransferItem.create({
            data: { transferId: t.id, medicineId: med.id, batchId: ch.batchId, batchNo: ch.batchNo, expiryDate: b?.expiryDate ?? med.expireDate, qty: ch.qty, unitCost: ch.unitCost, mrp: b ? b.mrp : med.mrp },
          });
        }
      }
      return t;
    });
    await writeAuditLog({ req, action: 'CREATE', entity: 'StockTransfer', entityId: transfer.id, description: `Transfer ${transfer.transferNo} dispatched to ${to.name}` });
    return res.status(201).json({ success: true, data: transfer });
  } catch (err) {
    return next(err);
  }
};

/** Find the same product in the receiving branch, or create it there */
async function matchOrCreateMedicine(tx: Prisma.TransactionClient, sourceId: string, toBranchId: string) {
  const src = await tx.medicine.findUnique({ where: { id: sourceId } });
  if (!src) throw new AppError(400, 'Source medicine no longer exists');
  if (src.barcode) {
    const byCode = await tx.medicine.findFirst({ where: { branchId: toBranchId, barcode: src.barcode } });
    if (byCode) return byCode;
  }
  // Same name, strength and form only — clinically different products are never merged
  const byName = await tx.medicine.findFirst({
    where: {
      branchId: toBranchId,
      productName: { equals: src.productName, mode: 'insensitive' },
      strength: src.strength ? { equals: src.strength, mode: 'insensitive' } : null,
      form: src.form ? { equals: src.form, mode: 'insensitive' } : null,
    },
  });
  if (byName) return byName;
  return tx.medicine.create({
    data: {
      productId: `MED-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      branchId: toBranchId, productName: src.productName, barcode: src.barcode, genericName: src.genericName,
      strength: src.strength, form: src.form, boxSize: src.boxSize, tradePrice: src.tradePrice, mrp: src.mrp,
      hsnCode: src.hsnCode, gstRate: src.gstRate, manufacturer: src.manufacturer, category: src.category,
      schedule: src.schedule, shortStock: src.shortStock, instock: 0,
    },
  });
}

/** POST /transfers/:id/receive — the receiving branch confirms arrival; stock enters its batches */
export const receiveTransfer = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const result = await prisma.$transaction(async (tx) => {
      const owned = await tx.stockTransfer.findFirst({ where: { id: req.params.id, toBranchId: branchId }, select: { id: true } });
      if (!owned) throw new AppError(404, 'Transfer not found for this branch');
      await lockRow(tx, 'stock_transfers', owned.id);
      const t = await tx.stockTransfer.findUnique({ where: { id: owned.id }, include: { items: true, fromBranch: { select: { name: true } } } });
      if (!t || t.status !== 'DISPATCHED') throw new AppError(400, `This transfer is already ${t?.status.toLowerCase()}`);
      for (const it of t.items) {
        const med = await matchOrCreateMedicine(tx, it.medicineId, branchId);
        await addStock(tx, {
          branchId, medicineId: med.id, qty: it.qty,
          newBatch: { batchNo: it.batchNo || `TRF-${t.transferNo.split('/').pop()}`, expiryDate: it.expiryDate ?? new Date(Date.now() + 365 * 86400000), purchasePrice: n(it.unitCost), mrp: n(it.mrp) },
          type: 'TRANSFER_IN', refType: 'StockTransfer', refId: t.id, refNo: t.transferNo, reason: `Received from ${t.fromBranch.name}`, userId: req.user!.userId,
        });
        await tx.stockTransferItem.update({ where: { id: it.id }, data: { receivedMedicineId: med.id } });
      }
      return tx.stockTransfer.update({ where: { id: t.id }, data: { status: 'RECEIVED', receivedAt: new Date(), receivedById: req.user!.userId } });
    });
    await writeAuditLog({ req, action: 'UPDATE', entity: 'StockTransfer', entityId: result.id, description: `Transfer ${result.transferNo} received` });
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
};

/** POST /transfers/:id/cancel — sender takes back a transfer that has not been received */
export const cancelTransfer = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const result = await prisma.$transaction(async (tx) => {
      const owned = await tx.stockTransfer.findFirst({ where: { id: req.params.id, fromBranchId: branchId }, select: { id: true } });
      if (!owned) throw new AppError(404, 'Transfer not found for this branch');
      await lockRow(tx, 'stock_transfers', owned.id);
      const t = await tx.stockTransfer.findUnique({ where: { id: owned.id }, include: { items: true } });
      if (!t || t.status !== 'DISPATCHED') throw new AppError(400, 'Only a transfer that has not been received can be cancelled');
      const ids: (string | null)[] = [];
      for (const it of t.items) {
        const exists = it.batchId ? await tx.medicineBatch.findUnique({ where: { id: it.batchId }, select: { id: true } }) : null;
        const ch = await addStock(tx, {
          branchId, medicineId: it.medicineId, qty: it.qty, batchId: exists?.id ?? null, unbatched: !it.batchId,
          newBatch: !exists && it.batchId ? { batchNo: it.batchNo || 'TRF-BACK', expiryDate: it.expiryDate ?? new Date(Date.now() + 365 * 86400000), purchasePrice: n(it.unitCost), mrp: n(it.mrp) } : undefined,
          type: 'TRANSFER_IN', refType: 'StockTransfer', reason: `Transfer ${t.transferNo} cancelled`, userId: req.user!.userId,
        });
        ids.push(ch.movementId);
      }
      await linkMovements(tx, ids, t.id, t.transferNo);
      return tx.stockTransfer.update({ where: { id: t.id }, data: { status: 'CANCELLED', cancelledAt: new Date() } });
    });
    await writeAuditLog({ req, action: 'UPDATE', entity: 'StockTransfer', entityId: result.id, description: `Transfer ${result.transferNo} cancelled; stock returned` });
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
};
