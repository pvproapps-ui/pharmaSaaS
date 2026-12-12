import { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../middleware/error.middleware';
import { recordMovement, UNSELLABLE_BATCH } from './stock.ledger';
import { readSlabs, pickSlab, slabCategory, CATEGORY_LABELS, SLAB_CATEGORIES, SlabCategory } from './discountSlabs';

type Db = PrismaClient | Prisma.TransactionClient;

export interface SaleInputItem {
  medicineId: string;
  batchId?: string | null;
  qty: number;
  discount?: number | null;
}

/** One priced line — a cart item is split into several when it spans batches */
export interface PricedLine {
  medicineId: string;
  productName: string;
  batchId: string | null;
  batchNo: string | null;
  expiryDate: Date | null;
  qty: number;
  rate: number;          // MRP per unit (tax inclusive)
  discount: number;      // line discount %
  totalDiscount: number; // line + share of bill discount, in money
  totalPrice: number;    // amount charged for the line (tax inclusive)
  taxable: number;
  gstRate: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  hsnCode: string | null;
  suppRate: number;      // unit cost, for profit reporting
  /** Discount slab category (own type, else supplier's) */
  category: SlabCategory | null;
}

/** What the automatic category slabs added to a bill */
export interface AutoDiscount {
  /** Money given beyond the cashier's own line discounts */
  total: number;
  categories: { category: SlabCategory; label: string; gross: number; percent: number; roundTo: number; amount: number }[];
}

export interface SaleQuote {
  lines: PricedLine[];
  /** Medicines on Schedule H/H1/X/narcotic that need prescription details */
  scheduledItems: { medicineId: string; productName: string; schedule: string }[];
  interState: boolean;
  subtotal: number;
  totalDiscount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  autoDiscount: AutoDiscount;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Drug schedules that need prescription details at billing */
export const PRESCRIPTION_SCHEDULES = ['H', 'H1', 'X', 'NARCOTIC'];

/**
 * Price a cart on the server. MRP is tax-inclusive (Indian retail law), so GST
 * is extracted from the selling price rather than added on top. Stock is
 * allocated earliest-expiry-first across batches unless a batch is chosen.
 * Legacy stock that was never put into a batch is sold as an unbatched line.
 */
export async function quoteSale(
  db: Db,
  branchId: string,
  items: SaleInputItem[],
  extraDiscount = 0,
  opts: { customerId?: string | null } = {},
): Promise<SaleQuote> {
  const now = new Date();
  const settings = await db.branchSettings.findUnique({ where: { branchId }, select: { enableGst: true, gstType: true, autoDiscountEnabled: true, discountSlabs: true } });
  const gstOn = !!settings?.enableGst;
  // IGST applies to inter-state supply: a customer registered in another state,
  // or a branch configured to bill everything as IGST
  let interState = settings?.gstType === 'IGST';
  if (opts.customerId) {
    const [customer, branch] = await Promise.all([
      db.customer.findFirst({ where: { id: opts.customerId, branchId }, select: { stateCode: true } }),
      db.branch.findUnique({ where: { id: branchId }, select: { stateCode: true } }),
    ]);
    if (customer?.stateCode && branch?.stateCode) interState = customer.stateCode !== branch.stateCode;
  }
  const scheduledItems: SaleQuote['scheduledItems'] = [];

  // Merge duplicate cart rows for the same medicine+batch
  const merged = new Map<string, SaleInputItem>();
  for (const it of items) {
    const key = `${it.medicineId}|${it.batchId ?? ''}`;
    const prev = merged.get(key);
    merged.set(key, prev ? { ...prev, qty: prev.qty + it.qty } : { ...it });
  }

  const lines: PricedLine[] = [];
  for (const item of merged.values()) {
    const med = await db.medicine.findFirst({ where: { id: item.medicineId, branchId }, include: { supplier: { select: { productType: true } } } });
    if (!med) throw new AppError(400, 'Medicine not found in this branch');
    if (!med.isActive) throw new AppError(400, `${med.productName} is marked inactive and cannot be sold`);
    if (PRESCRIPTION_SCHEDULES.includes(med.schedule)) {
      scheduledItems.push({ medicineId: med.id, productName: med.productName, schedule: med.schedule });
    }
    const discount = Math.min(100, Math.max(0, Number(item.discount ?? 0)));
    const category = slabCategory(med.productType, med.supplier?.productType);
    const gstRate = gstOn ? Number(med.gstRate ?? 0) : 0;
    const medMrp = Number(med.mrp);

    const allocations: { batch: { id: string; batchNo: string; expiryDate: Date; mrp: unknown; purchasePrice: unknown } | null; qty: number }[] = [];

    if (item.batchId) {
      const batch = await db.medicineBatch.findFirst({ where: { id: item.batchId, medicineId: med.id, branchId } });
      if (!batch) throw new AppError(400, `Batch not found for ${med.productName}`);
      if (batch.expiryDate < now) throw new AppError(400, `Cannot sell expired stock: ${med.productName} batch ${batch.batchNo}`);
      if ((UNSELLABLE_BATCH as readonly string[]).includes(batch.status)) {
        throw new AppError(400, `${med.productName} batch ${batch.batchNo} is ${batch.status.toLowerCase().replace('_', ' ')} and cannot be sold`);
      }
      if (batch.qty < item.qty) throw new AppError(400, `Only ${batch.qty} left in batch ${batch.batchNo} of ${med.productName}`);
      allocations.push({ batch, qty: item.qty });
    } else {
      const batches = await db.medicineBatch.findMany({
        where: { medicineId: med.id, branchId, isActive: true, status: 'ACTIVE', qty: { gt: 0 }, expiryDate: { gte: now } },
        orderBy: [{ expiryDate: 'asc' }, { createdAt: 'asc' }],
      });
      let remaining = item.qty;
      for (const b of batches) {
        if (remaining <= 0) break;
        const take = Math.min(b.qty, remaining);
        allocations.push({ batch: b, qty: take });
        remaining -= take;
      }
      if (remaining > 0) {
        // Stock recorded before batch tracking existed
        const allBatched = await db.medicineBatch.aggregate({ where: { medicineId: med.id, branchId, qty: { gt: 0 } }, _sum: { qty: true } });
        const unbatched = med.instock - (allBatched._sum.qty ?? 0);
        if (unbatched < remaining) {
          throw new AppError(400, `Insufficient stock for ${med.productName}: requested ${item.qty}, sellable ${item.qty - remaining + Math.max(0, unbatched)}`);
        }
        if (med.expireDate && med.expireDate < now) throw new AppError(400, `Cannot sell expired medicine: ${med.productName}`);
        allocations.push({ batch: null, qty: remaining });
      }
    }

    for (const a of allocations) {
      const rate = a.batch && Number(a.batch.mrp) > 0 ? Number(a.batch.mrp) : medMrp;
      const gross = rate * a.qty;
      const lineDisc = gross * discount / 100;
      lines.push({
        medicineId: med.id,
        productName: med.productName,
        batchId: a.batch?.id ?? null,
        batchNo: a.batch?.batchNo ?? null,
        expiryDate: a.batch?.expiryDate ?? med.expireDate ?? null,
        qty: a.qty,
        rate: r2(rate),
        discount,
        totalDiscount: lineDisc,
        totalPrice: gross - lineDisc,
        taxable: 0, gstRate, cgstAmount: 0, sgstAmount: 0, igstAmount: 0,
        hsnCode: med.hsnCode ?? null,
        suppRate: r2(a.batch && Number(a.batch.purchasePrice) > 0 ? Number(a.batch.purchasePrice) : Number(med.tradePrice)),
        category,
      });
    }
  }

  const autoDiscount = settings?.autoDiscountEnabled ? applyCategorySlabs(lines, settings.discountSlabs) : { total: 0, categories: [] };

  const subtotal = lines.reduce((s, l) => s + l.rate * l.qty, 0);
  const netBeforeExtra = lines.reduce((s, l) => s + l.totalPrice, 0);
  const extra = Math.min(Math.max(0, extraDiscount), netBeforeExtra);

  // Spread the bill-level discount across lines so GST is extracted correctly
  let extraLeft = r2(extra);
  lines.forEach((l, i) => {
    const share = i === lines.length - 1 ? extraLeft : r2(netBeforeExtra > 0 ? extra * l.totalPrice / netBeforeExtra : 0);
    extraLeft = r2(extraLeft - share);
    l.totalPrice = r2(l.totalPrice - share);
    l.totalDiscount = r2(l.totalDiscount + share);
    l.taxable = r2(l.totalPrice / (1 + l.gstRate / 100));
    const tax = r2(l.totalPrice - l.taxable);
    if (interState) l.igstAmount = tax;
    else { l.cgstAmount = r2(tax / 2); l.sgstAmount = r2(tax - l.cgstAmount); }
  });

  const sum = (f: (l: PricedLine) => number) => r2(lines.reduce((s, l) => s + f(l), 0));
  return {
    lines,
    scheduledItems,
    interState,
    subtotal: r2(subtotal),
    totalDiscount: sum((l) => l.totalDiscount),
    taxableAmount: sum((l) => l.taxable),
    cgstAmount: sum((l) => l.cgstAmount),
    sgstAmount: sum((l) => l.sgstAmount),
    igstAmount: sum((l) => l.igstAmount),
    totalAmount: sum((l) => l.totalPrice),
    autoDiscount,
  };
}

/**
 * Give each category on the bill the discount its slab sets. The slab is picked
 * by the category's MRP total; a line keeps the cashier's discount when that is
 * already higher (the two never stack). A round-off slab trims the category's
 * amount down to the nearest multiple (₹93 → ₹90), spread over its lines.
 */
function applyCategorySlabs(lines: PricedLine[], stored: unknown): AutoDiscount {
  const slabs = readSlabs(stored);
  const out: AutoDiscount = { total: 0, categories: [] };
  for (const category of SLAB_CATEGORIES) {
    const catLines = lines.filter((l) => l.category === category);
    if (!catLines.length) continue;
    const gross = r2(catLines.reduce((s, l) => s + l.rate * l.qty, 0));
    const slab = pickSlab(slabs[category], gross);
    if (!slab) continue;
    let amount = 0;
    if (slab.percent > 0) {
      for (const l of catLines) {
        if (slab.percent <= l.discount) continue;
        const lineGross = l.rate * l.qty;
        const before = l.totalDiscount;
        l.discount = slab.percent;
        l.totalDiscount = lineGross * slab.percent / 100;
        l.totalPrice = lineGross - l.totalDiscount;
        amount += l.totalDiscount - before;
      }
    }
    const roundTo = slab.roundTo ?? 0;
    if (roundTo > 0) {
      const net = r2(catLines.reduce((s, l) => s + l.totalPrice, 0));
      const off = r2(net - Math.floor(net / roundTo + 1e-9) * roundTo);
      if (off > 0) {
        let left = off;
        catLines.forEach((l, i) => {
          const share = i === catLines.length - 1 ? left : r2(net > 0 ? off * l.totalPrice / net : 0);
          left = r2(left - share);
          l.totalPrice -= share;
          l.totalDiscount += share;
        });
        amount += off;
      }
    }
    amount = r2(amount);
    if (amount > 0) out.categories.push({ category, label: CATEGORY_LABELS[category], gross, percent: slab.percent, roundTo, amount });
    out.total = r2(out.total + amount);
  }
  return out;
}

/**
 * Atomically take stock for priced lines. Conditional updates make concurrent
 * sales of the last units fail cleanly instead of driving stock negative.
 */
export async function deductStock(
  tx: Prisma.TransactionClient,
  lines: PricedLine[],
  ctx: { branchId: string; saleId: string; invoiceNo: string; userId: string; at?: Date },
) {
  for (const l of lines) {
    if (l.batchId) {
      const b = await tx.medicineBatch.updateMany({ where: { id: l.batchId, qty: { gte: l.qty } }, data: { qty: { decrement: l.qty } } });
      if (b.count === 0) throw new AppError(409, `Stock for ${l.productName} changed while billing — please retry`);
      await tx.medicineBatch.updateMany({ where: { id: l.batchId, qty: { lte: 0 } }, data: { isActive: false } });
    }
    const m = await tx.medicine.updateMany({
      where: { id: l.medicineId, instock: { gte: l.qty } },
      data: { instock: { decrement: l.qty }, saleQty: { increment: l.qty } },
    });
    if (m.count === 0) throw new AppError(409, `Stock for ${l.productName} changed while billing — please retry`);
    await recordMovement(tx, {
      branchId: ctx.branchId, medicineId: l.medicineId, batchId: l.batchId, type: 'SALE', qty: -l.qty, unitCost: l.suppRate,
      refType: 'Sale', refId: ctx.saleId, refNo: ctx.invoiceNo, userId: ctx.userId, at: ctx.at,
    });
  }
}
