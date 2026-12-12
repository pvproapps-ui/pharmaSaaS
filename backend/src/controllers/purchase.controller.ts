import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { nextInvoiceNo } from '../utils/invoice.utils';
import { getBranchId, dateRange } from '../utils/branch.utils';
import { receiveAgainstOrder } from './purchaseOrder.controller';
import { lockRow, recordMovement } from '../utils/stock.ledger';


export const getPurchases = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { search, supplierId, from, to, page = '1', limit = '20' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (search) {
      where.OR = [
        { invoiceNo: { contains: String(search), mode: 'insensitive' } },
        { supplier: { name: { contains: String(search), mode: 'insensitive' } } },
      ];
    }
    if (supplierId) where.supplierId = supplierId;
    if (from || to) {
      where.purchaseDate = {};
      if (from) (where.purchaseDate as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.purchaseDate as Record<string, unknown>).lte = dateRange(undefined, to)!.lte;
    }

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [purchases, total] = await Promise.all([
      prisma.purchase.findMany({
        where,
        include: {
          supplier: { select: { id: true, name: true } },
          user: { select: { id: true, name: true } },
          histories: { include: { medicine: { select: { id: true, productName: true } } } },
        },
        orderBy: { purchaseDate: 'desc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.purchase.count({ where }),
    ]);

    return res.json({ success: true, data: purchases, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)), totalPages: Math.max(1, Math.ceil(total / parseInt(String(limit)))) } });
  } catch (err) {
    return next(err);
  }
};

export const getPurchaseById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const purchase = await prisma.purchase.findFirst({
      where: { id: req.params.id, branchId },
      include: {
        supplier: true,
        user: { select: { id: true, name: true } },
        // Lines in the order they were entered (ids are time-ordered)
        histories: { include: { medicine: true }, orderBy: { id: 'asc' } },
        batches: true,
        account: { include: { payments: { include: { bank: true } } } },
        returns: { select: { id: true, returnId: true, returnDate: true, totalDeduction: true } },
      },
    });
    if (!purchase) return next(new AppError(404, 'Purchase not found'));
    // The scanned supplier bill it was made from, to check the lines against
    const scan = await prisma.billScan.findFirst({ where: { purchaseId: purchase.id, branchId }, select: { id: true } });
    return res.json({ success: true, data: { ...purchase, billScanId: scan?.id ?? null } });
  } catch (err) {
    return next(err);
  }
};

const r2 = (n: number) => Math.round(n * 100) / 100;

/** "2027-12" (month/year as printed on bills) → last day of that month; a full date is kept */
function monthEnd(s: string): Date {
  const m = s.match(/^(\d{4})-(\d{2})$/);
  return m ? new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)) : new Date(s);
}
const validGstin = (g?: string | null) => {
  const t = (g ?? '').toUpperCase().replace(/\s/g, '');
  return /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(t) ? t : null;
};

/** Items as sent → lines priced as the bill prints them (line discount, invoice discount shared by value, GST per rate) */
type PurchaseItemIn = { medicineId: string; qty: number; freeQty?: number | null; packSize?: string | null; supplierPrice: number; mrp?: number; discount?: number | null; expireDate?: string | null; batchNo?: string | null; hsnCode?: string | null; gstRate?: number | null; supplierItemName?: string | null; supplierCode?: string | null };
function priceLines(items: PurchaseItemIn[], billDiscount: unknown, roundOff: unknown, nameOf: (medicineId: string) => string) {
  // Line totals are recomputed here; purchase prices are taken as tax-exclusive
  const lines = items.map((i) => {
    const qty = Number(i.qty);
    // Free / scheme packs come into stock at no charge: they lower the cost of every unit received
    const free = Math.max(0, Number(i.freeQty) || 0);
    // Stock is kept in whole packs: a half pack billed comes with a half pack free ("4.5 + 0.5")
    const receivedExact = Math.round((qty + free) * 100) / 100;
    const received = Math.round(receivedExact);
    const price = Number(i.supplierPrice);
    const disc = Math.min(100, Math.max(0, Number(i.discount) || 0));
    const net = r2(qty * price * (1 - disc / 100));
    const gstRate = Number(i.gstRate) || 0;
    const tax = r2(net * gstRate / 100);
    const cgst = r2(tax / 2);
    // Costing policy: a unit costs what was paid for it after discount, excluding GST (claimed back as input credit)
    const unitCost = received > 0 ? Math.round(net / received * 10000) / 10000 : price;
    return { ...i, qty, free, received, receivedExact, price, disc, net, unitCost, gstRate, cgst, sgst: r2(tax - cgst), total: r2(net + tax), discountAmt: r2(qty * price * disc / 100), billShare: 0, taxable: net };
  });
  // Invoice discount ("Less Disc" on the bill total): shared over the lines by value, before GST
  const sumNet = r2(lines.reduce((t, l) => t + l.net, 0));
  const billDisc = Math.min(sumNet, Math.max(0, r2(Number(billDiscount) || 0)));
  const round = r2(Number(roundOff) || 0);
  if (Math.abs(round) > 10) throw (new AppError(400, `Round off ${round} is too large — it is the paise the bill rounds to (usually under ₹1)`));
  let leftDisc = billDisc;
  lines.forEach((l, k) => {
    l.billShare = k === lines.length - 1 ? r2(leftDisc) : sumNet > 0 ? r2(billDisc * l.net / sumNet) : 0;
    leftDisc = r2(leftDisc - l.billShare);
    l.taxable = r2(l.net - l.billShare);
  });
  // GST per rate, as bills print it (CGST and SGST each on the rate's total value), then spread over its lines
  for (const rate of [...new Set(lines.map((l) => l.gstRate))]) {
    const group = lines.filter((l) => l.gstRate === rate);
    const value = r2(group.reduce((t, l) => t + l.taxable, 0));
    const half = r2(value * rate / 200);
    let leftC = half, leftS = half;
    group.forEach((l, k) => {
      const last = k === group.length - 1;
      l.cgst = last ? r2(leftC) : value > 0 ? r2(half * l.taxable / value) : 0;
      l.sgst = last ? r2(leftS) : l.cgst;
      leftC = r2(leftC - l.cgst); leftS = r2(leftS - l.sgst);
      l.total = r2(l.taxable + l.cgst + l.sgst);
      // A unit costs what was paid for it after both discounts, excluding GST (input credit)
      l.unitCost = l.received > 0 ? Math.round(l.taxable / l.received * 10000) / 10000 : l.price;
    });
  }
  const broken = lines.find((l) => Math.abs(l.receivedExact - l.received) > 0.001);
  if (broken) {
    const name = nameOf(String(broken.medicineId));
    throw (new AppError(400, `${name}: ${broken.qty} billed + ${broken.free} free = ${broken.receivedExact} packs — stock is kept in whole packs. Enter the free quantity from the bill (a half pack billed usually comes with a half pack free).`));
  }
  const grandTotal = r2(lines.reduce((s2, l) => s2 + l.total, 0) + round);
  if (grandTotal <= 0) throw new AppError(400, 'Purchase total must be greater than zero');
  return { lines, billDisc, round, grandTotal };
}

export const createPurchase = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { supplierId: givenSupplierId, newSupplier, invoiceNo, purchaseDate, details, items, purchaseOrderId, billScanId, billDiscount, roundOff } = req.body;

    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { code: true } });
    if (!branch) return next(new AppError(404, 'Branch not found'));

    let supplier = givenSupplierId ? await prisma.supplier.findFirst({ where: { id: givenSupplierId, branchId } }) : null;
    if (givenSupplierId && !supplier) return next(new AppError(400, 'Supplier not found in this branch'));
    // A supplier read from the bill: reuse one already on file (same GSTIN or name), else it is created with the purchase
    const newSup = !supplier && newSupplier ? { ...newSupplier, gstNumber: validGstin(newSupplier.gstNumber) } : null;
    if (newSup) {
      supplier = await prisma.supplier.findFirst({
        where: { branchId, OR: [...(newSup.gstNumber ? [{ gstNumber: { equals: newSup.gstNumber, mode: 'insensitive' as const } }] : []), { name: { equals: newSup.name.trim(), mode: 'insensitive' as const } }] },
      });
    }
    if (!supplier && !newSup) return next(new AppError(400, 'Supplier required'));

    const medIds = [...new Set((items as { medicineId: string }[]).map((i) => i.medicineId))];
    const meds = await prisma.medicine.findMany({ where: { id: { in: medIds }, branchId } });
    if (meds.length !== medIds.length) return next(new AppError(400, 'One or more medicines are not in this branch'));
    const medById = new Map(meds.map((m) => [m.id, m]));

    if (supplier && invoiceNo && await prisma.purchase.findFirst({ where: { branchId, supplierId: supplier.id, invoiceNo } })) {
      return next(new AppError(409, `Supplier invoice ${invoiceNo} has already been entered for ${supplier.name}`));
    }

    const { lines, billDisc, round, grandTotal } = priceLines(items as PurchaseItemIn[], billDiscount, roundOff, (id) => medById.get(id)?.productName ?? 'A line');

    const { purchase, supplierName } = await prisma.$transaction(async (tx) => {
      const sup = supplier ?? await tx.supplier.create({
        data: {
          supplierId: `SUP-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`, branchId, name: newSup!.name.trim(),
          gstNumber: newSup!.gstNumber, phone: newSup!.phone || null, address: newSup!.address || null, note: 'Added from a scanned supplier bill',
          ledger: { create: {} },
        },
      });
      const supplierId = sup.id;
      const purchaseInvoiceNo = invoiceNo || await nextInvoiceNo(tx as never, branchId, branch.code, 'PUR');
      const internalNo = await nextInvoiceNo(tx as never, branchId, branch.code, 'PUR');

      const p = await tx.purchase.create({
        data: {
          purchaseId: internalNo,
          branchId,
          supplierId,
          invoiceNo: purchaseInvoiceNo,
          purchaseDate: purchaseDate ? new Date(purchaseDate) : new Date(),
          details,
          totalDiscount: r2(lines.reduce((s2, l) => s2 + l.discountAmt, 0)),
          billDiscount: billDisc,
          roundOff: round,
          cgstAmount: r2(lines.reduce((s2, l) => s2 + l.cgst, 0)),
          sgstAmount: r2(lines.reduce((s2, l) => s2 + l.sgst, 0)),
          grandTotal,
          entryId: req.user!.userId,
        },
      });

      for (const l of lines) {
        const med = medById.get(String(l.medicineId))!;
        const mrp = Number(l.mrp) > 0 ? Number(l.mrp) : Number(med.mrp);
        const expiry = l.expireDate ? monthEnd(String(l.expireDate)) : null;
        if (expiry && expiry < new Date()) throw new AppError(400, `${med.productName}: expiry date is in the past`);

        // Every received unit lives in a batch so stock, FIFO and expiry agree
        const batch = await tx.medicineBatch.create({
          data: {
            medicineId: med.id,
            branchId,
            purchaseId: p.id,
            batchNo: String(l.batchNo || `${internalNo.split('/').pop()}-${med.productId}`),
            expiryDate: expiry ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
            qty: l.received,
            purchasePrice: r2(l.unitCost),
            mrp,
            isActive: true,
          },
        });

        await tx.purchaseHistory.create({
          data: {
            purchaseId: p.id,
            medicineId: med.id,
            supplierId,
            batchId: batch.id,
            batchNo: batch.batchNo,
            qty: l.qty,
            freeQty: l.free,
            supplierPrice: l.price,
            discount: l.disc || null,
            billDiscount: l.billShare,
            expireDate: expiry,
            hsnCode: (l.hsnCode as string) || med.hsnCode || null,
            gstRate: l.gstRate || null,
            cgstAmount: l.cgst || null,
            sgstAmount: l.sgst || null,
            totalAmount: l.total,
          },
        });

        await tx.medicine.update({
          where: { id: med.id },
          data: {
            instock: { increment: l.received },
            ...(l.packSize && !med.packSize ? { packSize: String(l.packSize).slice(0, 30) } : {}),
            tradePrice: l.price,
            mrp,
            expireDate: expiry ?? undefined,
            batchNo: batch.batchNo,
            hsnCode: (l.hsnCode as string) || undefined,
            gstRate: l.gstRate || undefined,
            supplierId: med.supplierId ?? supplierId,
          },
        });
        await recordMovement(tx, {
          branchId, medicineId: med.id, batchId: batch.id, type: 'PURCHASE', qty: l.received, unitCost: l.unitCost,
          refType: 'Purchase', refId: p.id, refNo: purchaseInvoiceNo, reason: `From ${sup.name}${l.free ? ` (incl. ${l.free} free)` : ''}`, userId: req.user!.userId,
        });
        // Remember this supplier's name/code for the product and its latest price
        const billName = l.supplierItemName ? String(l.supplierItemName).toLowerCase().replace(/[^a-z0-9]/g, '') : undefined;
        await tx.supplierProduct.upsert({
          where: { supplierId_medicineId: { supplierId, medicineId: med.id } },
          update: { lastPrice: l.price, ...(billName ? { billName } : {}), ...(l.supplierCode ? { supplierCode: String(l.supplierCode) } : {}) },
          create: { branchId, supplierId, medicineId: med.id, lastPrice: l.price, billName: billName ?? null, supplierCode: l.supplierCode ? String(l.supplierCode) : null },
        });
      }
      if (billScanId) {
        const linked = await tx.billScan.updateMany({ where: { id: String(billScanId), branchId, purchaseId: null }, data: { purchaseId: p.id, status: 'POSTED' } });
        if (!linked.count) throw new AppError(400, 'This scanned bill was already posted or does not belong to this branch');
      }

      await tx.supplierAccount.create({
        data: { supplierId, purchaseId: p.id, totalAmount: grandTotal, dueAmount: grandTotal, date: new Date() },
      });

      if (purchaseOrderId) {
        // Order quantities are whole packs: a half pack billed counts as the packs that arrived
        await receiveAgainstOrder(tx, branchId, purchaseOrderId, p.id, lines.map((l) => ({ medicineId: l.medicineId, qty: Number.isInteger(l.qty) ? l.qty : l.received })));
      }
      await tx.supplierLedger.upsert({
        where: { supplierId },
        update: { totalAmount: { increment: grandTotal }, totalDue: { increment: grandTotal } },
        create: { supplierId, totalAmount: grandTotal, totalDue: grandTotal },
      });

      return { purchase: p, supplierName: sup.name };
    });

    await writeAuditLog({
      req, action: 'CREATE', entity: 'Purchase', entityId: purchase.id,
      description: `Purchase created: ${purchase.invoiceNo} from ${supplierName}${supplier ? '' : ' (new supplier from the bill)'}, Total: ${grandTotal}`,
    });

    return res.status(201).json({ success: true, data: purchase });
  } catch (err) {
    return next(err);
  }
};

/**
 * Correct a saved purchase invoice: lines are matched to what was saved (historyId), and
 * stock, batches, the supplier's account and ledger move by the difference only. Stock
 * already sold from a batch cannot be taken back, and a purchase with a return is closed.
 */
export const updatePurchase = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { supplierId: newSupplierId, invoiceNo, purchaseDate, details, items, billDiscount, roundOff } = req.body;
    type EditItem = PurchaseItemIn & { historyId?: string | null };

    const medIds = [...new Set((items as EditItem[]).map((i) => i.medicineId))];
    const meds = await prisma.medicine.findMany({ where: { id: { in: medIds }, branchId } });
    if (meds.length !== medIds.length) return next(new AppError(400, 'One or more medicines are not in this branch'));
    const medById = new Map(meds.map((m) => [m.id, m]));
    const { lines, billDisc, round, grandTotal } = priceLines(items as EditItem[], billDiscount, roundOff, (id) => medById.get(id)?.productName ?? 'A line');

    const result = await prisma.$transaction(async (tx) => {
      const owned = await tx.purchase.findFirst({ where: { id: req.params.id, branchId }, select: { id: true } });
      if (!owned) throw new AppError(404, 'Purchase not found');
      await lockRow(tx, 'purchases', owned.id);
      const p = await tx.purchase.findFirst({
        where: { id: owned.id },
        include: { histories: true, returns: { select: { id: true } }, account: { include: { payments: { select: { id: true } } } }, supplier: true },
      });
      if (!p) throw new AppError(404, 'Purchase not found');
      if (p.returns.length) throw new AppError(400, 'Goods from this invoice were returned to the supplier — it can no longer be edited');

      // Supplier: may be changed only while nothing has been paid against this invoice
      let supplier = p.supplier;
      if (newSupplierId && newSupplierId !== p.supplierId) {
        if (p.account?.payments.length) throw new AppError(400, 'A payment was made against this invoice — the supplier cannot be changed');
        const s = await tx.supplier.findFirst({ where: { id: String(newSupplierId), branchId } });
        if (!s) throw new AppError(400, 'Supplier not found in this branch');
        supplier = s;
      }
      const newInvoiceNo = invoiceNo != null && String(invoiceNo).trim() ? String(invoiceNo).trim() : p.invoiceNo;
      if ((newInvoiceNo !== p.invoiceNo || supplier.id !== p.supplierId)
        && await tx.purchase.findFirst({ where: { branchId, supplierId: supplier.id, invoiceNo: newInvoiceNo, NOT: { id: p.id } } })) {
        throw new AppError(409, `Supplier invoice ${newInvoiceNo} has already been entered for ${supplier.name}`);
      }
      const paid = Number(p.account?.paidAmount ?? 0);
      if (grandTotal < paid - 0.005) throw new AppError(400, `${r2(paid)} has already been paid against this invoice — the new total ${grandTotal} cannot be below it`);

      const oldById = new Map(p.histories.map((h) => [h.id, h]));
      const kept = new Set<string>();
      const orderDelta = new Map<string, number>();
      const addOrderDelta = (medicineId: string, d: number) => orderDelta.set(medicineId, (orderDelta.get(medicineId) ?? 0) + d);
      const oldReceived = (h: { qty: number; freeQty: number | null }) => Math.round(h.qty + (h.freeQty ?? 0));
      const internal = p.purchaseId.split('/').pop();
      const linkedPo = await tx.purchaseOrder.findFirst({ where: { purchaseId: p.id, branchId }, include: { items: true } });

      /** Move stock of one batch by delta, refusing to take back stock already sold or moved out */
      const moveBatch = async (batchId: string | null, medicineId: string, delta: number, unitCost: number, why: string) => {
        if (!delta) return;
        const med = medById.get(medicineId) ?? await tx.medicine.findUnique({ where: { id: medicineId } });
        if (batchId) {
          await lockRow(tx, 'medicine_batches', batchId);
          const b = await tx.medicineBatch.findUnique({ where: { id: batchId } });
          if (b) {
            if (b.qty + delta < 0) throw new AppError(400, `${med?.productName ?? 'A line'} (batch ${b.batchNo}): only ${b.qty} of it is still in stock — the rest was sold or moved, so it cannot be reduced by ${-delta}`);
            await tx.medicineBatch.update({ where: { id: b.id }, data: { qty: { increment: delta }, isActive: b.qty + delta > 0 } });
          }
        }
        const m = await tx.medicine.findUnique({ where: { id: medicineId }, select: { instock: true } });
        if ((m?.instock ?? 0) + delta < 0) throw new AppError(400, `${med?.productName ?? 'A line'}: only ${m?.instock ?? 0} in stock — cannot reduce by ${-delta}`);
        await tx.medicine.update({ where: { id: medicineId }, data: { instock: { increment: delta } } });
        await recordMovement(tx, {
          branchId, medicineId, batchId, type: 'ADJUSTMENT', qty: delta, unitCost,
          refType: 'Purchase', refId: p.id, refNo: newInvoiceNo, reason: `Purchase invoice corrected: ${why}`, userId: req.user!.userId,
        });
        if (linkedPo) addOrderDelta(medicineId, delta);
      };

      for (const l of lines as (typeof lines[number] & { historyId?: string | null })[]) {
        const med = medById.get(String(l.medicineId))!;
        const mrp = Number(l.mrp) > 0 ? Number(l.mrp) : Number(med.mrp);
        const expiry = l.expireDate ? monthEnd(String(l.expireDate)) : null;
        const old = l.historyId ? oldById.get(String(l.historyId)) : undefined;
        if (l.historyId && !old) throw new AppError(400, 'A line does not belong to this invoice — reload the page and try again');
        const lineData = {
          medicineId: med.id, supplierId: supplier.id, qty: l.qty, freeQty: l.free, supplierPrice: l.price, discount: l.disc || null, billDiscount: l.billShare,
          expireDate: expiry, hsnCode: (l.hsnCode as string) || med.hsnCode || null, gstRate: l.gstRate || null,
          cgstAmount: l.cgst || null, sgstAmount: l.sgst || null, totalAmount: l.total,
        };

        if (old && old.medicineId === med.id) {
          kept.add(old.id);
          const delta = l.received - oldReceived(old);
          if (old.batchId) {
            const b = await tx.medicineBatch.findUnique({ where: { id: old.batchId } });
            if (b) {
              if (expiry && expiry < new Date() && +expiry !== +(b.expiryDate)) throw new AppError(400, `${med.productName}: expiry date is in the past`);
              await tx.medicineBatch.update({
                where: { id: b.id },
                data: { batchNo: String(l.batchNo || b.batchNo), ...(expiry ? { expiryDate: expiry } : {}), purchasePrice: r2(l.unitCost), mrp },
              });
            }
          }
          await moveBatch(old.batchId, med.id, delta, l.unitCost, `${old.qty}+${old.freeQty ?? 0} → ${l.qty}+${l.free}`);
          await tx.purchaseHistory.update({ where: { id: old.id }, data: { ...lineData, ...(l.batchNo ? { batchNo: String(l.batchNo) } : {}) } });
        } else {
          // A line added (or its product changed): a new batch, as when the purchase was saved
          if (expiry && expiry < new Date()) throw new AppError(400, `${med.productName}: expiry date is in the past`);
          const batch = await tx.medicineBatch.create({
            data: {
              medicineId: med.id, branchId, purchaseId: p.id, batchNo: String(l.batchNo || `${internal}-${med.productId}`),
              expiryDate: expiry ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000), qty: 0, purchasePrice: r2(l.unitCost), mrp, isActive: false,
            },
          });
          await tx.purchaseHistory.create({ data: { ...lineData, purchaseId: p.id, batchId: batch.id, batchNo: batch.batchNo } });
          await moveBatch(batch.id, med.id, l.received, l.unitCost, 'line added');
        }
        await tx.medicine.update({
          where: { id: med.id },
          data: {
            tradePrice: l.price, mrp, ...(expiry ? { expireDate: expiry } : {}),
            ...(l.packSize && !med.packSize ? { packSize: String(l.packSize).slice(0, 30) } : {}),
            hsnCode: (l.hsnCode as string) || undefined, gstRate: l.gstRate || undefined,
          },
        });
        await tx.supplierProduct.upsert({
          where: { supplierId_medicineId: { supplierId: supplier.id, medicineId: med.id } },
          update: { lastPrice: l.price },
          create: { branchId, supplierId: supplier.id, medicineId: med.id, lastPrice: l.price },
        });
      }
      // Lines taken off the invoice: their stock goes back out
      for (const h of p.histories) {
        if (kept.has(h.id)) continue;
        await moveBatch(h.batchId, h.medicineId, -oldReceived(h), Number(h.supplierPrice), 'line removed');
        await tx.purchaseHistory.delete({ where: { id: h.id } });
      }

      // Goods received against an order: keep the order's received quantities in step
      if (linkedPo && orderDelta.size) {
        const po = linkedPo;
        {
          for (const [medicineId, d] of orderDelta) {
            const item = po.items.find((i) => i.medicineId === medicineId);
            if (item) await tx.purchaseOrderItem.update({ where: { id: item.id }, data: { receivedQty: Math.max(0, item.receivedQty + d) } });
          }
          const its = await tx.purchaseOrderItem.findMany({ where: { purchaseOrderId: po.id } });
          if (['PARTIAL', 'RECEIVED'].includes(po.status)) {
            const anyIn = its.some((i) => i.receivedQty > 0);
            await tx.purchaseOrder.update({ where: { id: po.id }, data: { status: its.every((i) => i.receivedQty >= i.qty) ? 'RECEIVED' : anyIn ? 'PARTIAL' : po.status } });
          }
        }
      }

      const oldTotal = Number(p.grandTotal);
      const updated = await tx.purchase.update({
        where: { id: p.id },
        data: {
          supplierId: supplier.id, invoiceNo: newInvoiceNo, ...(purchaseDate ? { purchaseDate: new Date(purchaseDate) } : {}),
          ...(details !== undefined ? { details } : {}),
          totalDiscount: r2(lines.reduce((s2, l) => s2 + l.discountAmt, 0)), billDiscount: billDisc, roundOff: round,
          cgstAmount: r2(lines.reduce((s2, l) => s2 + l.cgst, 0)), sgstAmount: r2(lines.reduce((s2, l) => s2 + l.sgst, 0)), grandTotal,
        },
      });
      if (p.account) {
        await tx.supplierAccount.update({ where: { id: p.account.id }, data: { supplierId: supplier.id, totalAmount: grandTotal, dueAmount: r2(grandTotal - paid) } });
      }
      if (supplier.id !== p.supplierId) {
        await tx.supplierLedger.upsert({ where: { supplierId: p.supplierId }, update: { totalAmount: { decrement: oldTotal }, totalDue: { decrement: oldTotal } }, create: { supplierId: p.supplierId } });
        await tx.supplierLedger.upsert({ where: { supplierId: supplier.id }, update: { totalAmount: { increment: grandTotal }, totalDue: { increment: grandTotal } }, create: { supplierId: supplier.id, totalAmount: grandTotal, totalDue: grandTotal } });
      } else if (Math.abs(grandTotal - oldTotal) > 0.001) {
        const diff = r2(grandTotal - oldTotal);
        await tx.supplierLedger.upsert({ where: { supplierId: supplier.id }, update: { totalAmount: { increment: diff }, totalDue: { increment: diff } }, create: { supplierId: supplier.id, totalAmount: grandTotal, totalDue: grandTotal } });
      }
      return { purchase: updated, oldTotal, oldInvoice: p.invoiceNo, supplierName: supplier.name };
    });

    await writeAuditLog({
      req, action: 'UPDATE', entity: 'Purchase', entityId: result.purchase.id,
      description: `Purchase corrected: ${result.oldInvoice}${result.oldInvoice !== result.purchase.invoiceNo ? ` → ${result.purchase.invoiceNo}` : ''} from ${result.supplierName}, total ${result.oldTotal} → ${grandTotal}`,
    });
    return res.json({ success: true, data: result.purchase });
  } catch (err) {
    return next(err);
  }
};

export const purchaseReturn = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { purchaseId, items, totalDeduction } = req.body;

    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { code: true } });
    if (!branch) return next(new AppError(404, 'Branch not found'));

    const result = await prisma.$transaction(async (tx) => {
      const owned = await tx.purchase.findFirst({ where: { id: purchaseId, branchId }, select: { id: true } });
      if (!owned) throw new AppError(404, 'Purchase not found');
      await lockRow(tx, 'purchases', owned.id);
      const purchase = await tx.purchase.findFirst({
        where: { id: purchaseId, branchId },
        include: { histories: true, returns: { include: { details: true } }, account: true },
      });
      if (!purchase) throw new AppError(404, 'Purchase not found');
      const moveIds: string[] = [];

      const returnedBefore = new Map<string, number>();
      for (const r of purchase.returns) for (const d of r.details) {
        returnedBefore.set(d.medicineId, (returnedBefore.get(d.medicineId) ?? 0) + d.returnQty);
      }

      let credit = 0;
      const lines: { medicineId: string; qty: number; deduction: number }[] = [];
      for (const item of items as { medicineId: string; qty: number; deductionAmount?: number; batchId?: string | null }[]) {
        // A specific batch (e.g. an expired one) can be targeted; otherwise any received batch
        const hists = purchase.histories.filter((h) => h.medicineId === item.medicineId && (!item.batchId || h.batchId === item.batchId));
        if (!hists.length) throw new AppError(400, 'Item was not part of this purchase');
        const received = hists.reduce((s2, h) => s2 + h.qty + (h.freeQty ?? 0), 0);
        const already = returnedBefore.get(item.medicineId) ?? 0;
        if (item.qty > received - already) {
          throw new AppError(400, `Cannot return ${item.qty} — only ${received - already} of this item remain returnable`);
        }

        let left = item.qty;
        let value = 0;
        // Take one chunk off the medicine total and write its ledger row (keeps balanceAfter accurate)
        const takeChunk = async (take: number, batchId: string | null, cost: number) => {
          const m = await tx.medicine.updateMany({ where: { id: item.medicineId, instock: { gte: take } }, data: { instock: { decrement: take } } });
          if (m.count === 0) throw new AppError(400, 'Not enough stock on hand to return');
          const mv = await recordMovement(tx, {
            branchId, medicineId: item.medicineId, batchId, type: 'PURCHASE_RETURN', qty: -take, unitCost: cost,
            refType: 'PurchaseReturn', reason: `Returned to supplier (bill ${purchase.invoiceNo})`, userId: req.user!.userId,
          });
          if (mv) moveIds.push(mv.id);
        };
        for (const h of hists) {
          if (left <= 0) break;
          const unitCost = Number(h.totalAmount) / h.qty;
          if (h.batchId) {
            const b = await tx.medicineBatch.findUnique({ where: { id: h.batchId } });
            const take = Math.min(left, b?.qty ?? 0);
            if (take > 0) {
              // Conditional so a sale of the same units in parallel cannot drive the batch negative
              const u = await tx.medicineBatch.updateMany({ where: { id: h.batchId, qty: { gte: take } }, data: { qty: { decrement: take } } });
              if (u.count === 0) throw new AppError(409, 'Stock changed while processing the return — please retry');
              await tx.medicineBatch.updateMany({ where: { id: h.batchId, qty: { lte: 0 } }, data: { isActive: false } });
              await takeChunk(take, h.batchId, Number(b!.purchasePrice));
              value += unitCost * take;
              left -= take;
            }
          } else {
            const take = Math.min(left, h.qty);
            await takeChunk(take, null, Number(h.supplierPrice));
            value += unitCost * take;
            left -= take;
          }
        }
        if (left > 0) throw new AppError(400, 'Some of these units have already been sold and cannot be returned to the supplier');

        value = r2(value);
        const deduction = Math.min(value, Math.max(0, Number(item.deductionAmount) || 0));
        credit += value - deduction;
        lines.push({ medicineId: item.medicineId, qty: item.qty, deduction });
        returnedBefore.set(item.medicineId, already + item.qty);
      }
      // A bill-level deduction (what the supplier withholds) applies when no per-item ones were given
      const billDeduction = lines.every((l) => l.deduction === 0) ? Math.min(credit, Math.max(0, Number(totalDeduction) || 0)) : 0;
      if (billDeduction > 0 && lines.length) lines[0].deduction = r2(billDeduction);
      credit = r2(credit - billDeduction);

      const invoiceNo = await nextInvoiceNo(tx as never, branchId, branch.code, 'PRET');
      const ret = await tx.purchaseReturn.create({
        data: {
          returnId: invoiceNo,
          purchaseId: purchase.id,
          supplierId: purchase.supplierId,
          invoiceNo,
          returnDate: new Date(),
          totalDeduction: r2(lines.reduce((s2, l) => s2 + l.deduction, 0)),
          details: {
            create: lines.map((l) => ({
              purchaseId: purchase.id, supplierId: purchase.supplierId, medicineId: l.medicineId,
              returnQty: l.qty, deductionAmount: l.deduction,
            })),
          },
        },
      });

      await tx.stockMovement.updateMany({ where: { id: { in: moveIds } }, data: { refId: ret.id, refNo: invoiceNo } });

      // Debit note: reduce what we owe on this invoice and overall
      if (purchase.account) {
        await tx.supplierAccount.update({
          where: { id: purchase.account.id },
          data: { totalAmount: { decrement: credit }, dueAmount: { decrement: Math.min(credit, Number(purchase.account.dueAmount)) } },
        });
      }
      await tx.supplierLedger.updateMany({
        where: { supplierId: purchase.supplierId },
        data: { totalAmount: { decrement: credit }, totalDue: { decrement: credit } },
      });

      return { ret, purchase, credit };
    });

    await writeAuditLog({
      req, action: 'CREATE', entity: 'PurchaseReturn', entityId: result.ret.id,
      description: `Purchase return ${result.ret.invoiceNo} on ${result.purchase.invoiceNo}: supplier credit ${result.credit}`,
    });

    return res.status(201).json({ success: true, message: 'Purchase return processed', data: { returnNo: result.ret.invoiceNo, credit: result.credit } });
  } catch (err) {
    return next(err);
  }
};
