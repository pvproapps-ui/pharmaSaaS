import { MovementType, Prisma } from '@prisma/client';
import { AppError } from '../middleware/error.middleware';

type Tx = Prisma.TransactionClient;

export interface Movement {
  branchId: string;
  medicineId: string;
  batchId?: string | null;
  type: MovementType;
  /** Signed: positive = stock in, negative = stock out */
  qty: number;
  unitCost?: number | null;
  refType?: string;
  refId?: string;
  refNo?: string | null;
  reason?: string | null;
  userId?: string | null;
  at?: Date;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/**
 * Write one inventory-ledger row. Call it inside the same transaction, right
 * after the stock change it describes, so `balanceAfter` is that change's result.
 */
export async function recordMovement(tx: Tx, m: Movement) {
  if (!m.qty) return null;
  const med = await tx.medicine.findUnique({ where: { id: m.medicineId }, select: { instock: true } });
  const cost = m.unitCost != null && Number.isFinite(m.unitCost) ? r2(m.unitCost) : null;
  return tx.stockMovement.create({
    data: {
      branchId: m.branchId,
      medicineId: m.medicineId,
      batchId: m.batchId ?? null,
      type: m.type,
      qty: m.qty,
      balanceAfter: med?.instock ?? null,
      unitCost: cost,
      value: cost != null ? r2(cost * m.qty) : null,
      refType: m.refType ?? null,
      refId: m.refId ?? null,
      refNo: m.refNo ?? null,
      reason: m.reason ?? null,
      userId: m.userId ?? null,
      ...(m.at ? { createdAt: m.at } : {}),
    },
  });
}

/**
 * Lock rows for the rest of the transaction (SELECT … FOR UPDATE) so two
 * requests acting on the same document run one after the other.
 */
export async function lockRow(tx: Tx, table: 'sales' | 'purchases' | 'medicine_batches' | 'stock_transfers' | 'stock_counts', id: string) {
  await tx.$queryRawUnsafe(`SELECT 1 FROM "${table}" WHERE "id" = $1 FOR UPDATE`, id);
}

/** Batch statuses whose stock must never be sold */
export const UNSELLABLE_BATCH = ['QUARANTINED', 'RECALLED', 'RETURN_PENDING'] as const;

type MoveRef = Pick<Movement, 'type' | 'refType' | 'refId' | 'refNo' | 'reason' | 'userId'>;
export interface Chunk { batchId: string | null; batchNo: string | null; qty: number; unitCost: number; movementId: string | null }

/**
 * Put stock into a batch (existing, or a new one) and the medicine total, and
 * write the ledger row. Used by adjustments, counts and transfers.
 */
export async function addStock(tx: Tx, opts: MoveRef & {
  branchId: string; medicineId: string; qty: number;
  batchId?: string | null;
  newBatch?: { batchNo: string; expiryDate: Date; purchasePrice: number; mrp: number; purchaseId?: string | null };
  /** true = only the medicine total (stock that is not tracked in a batch) */
  unbatched?: boolean;
}): Promise<Chunk> {
  if (opts.qty <= 0) throw new AppError(400, 'Quantity must be positive');
  let batch: { id: string; batchNo: string; purchasePrice: unknown } | null = null;
  if (opts.batchId) {
    batch = await tx.medicineBatch.findFirst({ where: { id: opts.batchId, medicineId: opts.medicineId, branchId: opts.branchId } });
    if (!batch) throw new AppError(400, 'Batch not found for this medicine');
    await tx.medicineBatch.update({ where: { id: batch.id }, data: { qty: { increment: opts.qty }, isActive: true } });
  } else if (opts.newBatch) {
    batch = await tx.medicineBatch.create({
      data: { medicineId: opts.medicineId, branchId: opts.branchId, qty: opts.qty, isActive: true, ...opts.newBatch },
    });
  } else if (!opts.unbatched) {
    throw new AppError(400, 'Choose a batch or give batch details');
  }
  const med = await tx.medicine.update({ where: { id: opts.medicineId }, data: { instock: { increment: opts.qty } }, select: { tradePrice: true } });
  const unitCost = batch ? Number(batch.purchasePrice) : Number(med.tradePrice);
  const mv = await recordMovement(tx, { ...opts, batchId: batch?.id ?? null, qty: opts.qty, unitCost });
  return { batchId: batch?.id ?? null, batchNo: batch?.batchNo ?? null, qty: opts.qty, unitCost, movementId: mv?.id ?? null };
}

/**
 * Take stock out: a chosen batch, or earliest-expiring batches first, then any
 * stock not in a batch. Every decrement is conditional, so a parallel sale can
 * never drive a batch or the medicine total below zero.
 */
export async function removeStock(tx: Tx, opts: MoveRef & {
  branchId: string; medicineId: string; qty: number; batchId?: string | null;
  /** Restrict to the chosen batch only (no fallback to other stock) */
  strictBatch?: boolean;
  /** Only unexpired, ACTIVE batches (transfers); unbatched stock still counts */
  sellableOnly?: boolean;
  /** Only the stock that is not in any batch (stock counts) */
  unbatchedOnly?: boolean;
}): Promise<Chunk[]> {
  if (opts.qty <= 0) throw new AppError(400, 'Quantity must be positive');
  const med = await tx.medicine.findFirst({ where: { id: opts.medicineId, branchId: opts.branchId } });
  if (!med) throw new AppError(404, 'Medicine not found');
  const sellable = opts.sellableOnly ? { status: 'ACTIVE' as const, expiryDate: { gte: new Date() } } : {};
  const batches = opts.unbatchedOnly ? []
    : opts.batchId
      ? await tx.medicineBatch.findMany({ where: { id: opts.batchId, medicineId: med.id, branchId: opts.branchId, ...sellable } })
      : await tx.medicineBatch.findMany({ where: { medicineId: med.id, branchId: opts.branchId, qty: { gt: 0 }, ...sellable }, orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }] });
  if (opts.batchId && !batches.length) throw new AppError(400, opts.sellableOnly ? 'That batch is expired, blocked or not in this branch' : 'Batch not found for this medicine');

  const chunks: Chunk[] = [];
  const takeMedicine = async (take: number) => {
    const m = await tx.medicine.updateMany({ where: { id: med.id, instock: { gte: take } }, data: { instock: { decrement: take } } });
    if (m.count === 0) throw new AppError(409, `Not enough stock of ${med.productName} — it may have changed, please retry`);
  };
  let left = opts.qty;
  for (const b of batches) {
    if (left <= 0) break;
    const take = Math.min(left, b.qty);
    if (take <= 0) continue;
    const u = await tx.medicineBatch.updateMany({ where: { id: b.id, qty: { gte: take } }, data: { qty: { decrement: take } } });
    if (u.count === 0) throw new AppError(409, `Stock of ${med.productName} changed — please retry`);
    await tx.medicineBatch.updateMany({ where: { id: b.id, qty: { lte: 0 } }, data: { isActive: false } });
    await takeMedicine(take);
    const mv = await recordMovement(tx, { ...opts, medicineId: med.id, batchId: b.id, qty: -take, unitCost: Number(b.purchasePrice) });
    chunks.push({ batchId: b.id, batchNo: b.batchNo, qty: take, unitCost: Number(b.purchasePrice), movementId: mv?.id ?? null });
    left -= take;
  }
  if (left > 0) {
    if (opts.batchId && opts.strictBatch !== false) {
      throw new AppError(400, `Only ${opts.qty - left} of ${med.productName} left in this batch`);
    }
    // Stock recorded before batch tracking existed
    const batched = await tx.medicineBatch.aggregate({ where: { medicineId: med.id, branchId: opts.branchId, qty: { gt: 0 } }, _sum: { qty: true } });
    const fresh = await tx.medicine.findUnique({ where: { id: med.id }, select: { instock: true } });
    const unbatched = (fresh?.instock ?? 0) - (batched._sum.qty ?? 0);
    if (unbatched < left) {
      throw new AppError(400, `Cannot remove ${opts.qty} of ${med.productName} — only ${opts.qty - left + Math.max(0, unbatched)} available`);
    }
    await takeMedicine(left);
    const mv = await recordMovement(tx, { ...opts, medicineId: med.id, batchId: null, qty: -left, unitCost: Number(med.tradePrice) });
    chunks.push({ batchId: null, batchNo: null, qty: left, unitCost: Number(med.tradePrice), movementId: mv?.id ?? null });
  }
  return chunks;
}

/** Point ledger rows written before their source document existed at that document */
export async function linkMovements(tx: Tx, ids: (string | null)[], refId: string, refNo?: string | null) {
  const list = ids.filter((x): x is string => !!x);
  if (list.length) await tx.stockMovement.updateMany({ where: { id: { in: list } }, data: { refId, ...(refNo ? { refNo } : {}) } });
}
