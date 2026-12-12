import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import bwipjs from 'bwip-js';
import { recordMovement } from '../utils/stock.ledger';
import { getBranchId } from '../utils/branch.utils';
import { writeAuditLog } from '../utils/audit.utils';


export const getMedicines = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { search, form, supplierId, status, schedule, activeOnly, productType, compositionId, page = '1', limit = '20', sortBy = 'productName', order = 'asc' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (search) {
      where.OR = [
        { productName: { contains: String(search), mode: 'insensitive' } },
        { genericName: { contains: String(search), mode: 'insensitive' } },
        // "amoxicillin 500" finds every brand of that composition
        { AND: String(search).trim().split(/\s+/).slice(0, 6).map((w) => ({ composition: { name: { contains: w, mode: 'insensitive' } } })) },
        { productId: { contains: String(search), mode: 'insensitive' } },
        { barcode: String(search).trim() },
      ];
    }
    if (form) where.form = form;
    if (productType === 'GENERIC' || productType === 'BRANDED' || productType === 'GENERAL') where.productType = productType;
    if (productType === 'NONE') where.productType = null;
    if (compositionId) where.compositionId = String(compositionId);
    if (supplierId) where.supplierId = supplierId;
    if (schedule) where.schedule = schedule;
    if (activeOnly === 'true') where.isActive = true;
    if (status === 'inactive') where.isActive = false;
    if (status === 'low') where.instock = { lte: prisma.medicine.fields.shortStock };
    if (status === 'out') where.instock = 0;
    if (status === 'expired') where.expireDate = { lt: new Date() };
    if (status === 'expiring') where.expireDate = { lte: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), gte: new Date() };

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [medicines, total] = await Promise.all([
      prisma.medicine.findMany({
        where,
        include: { supplier: { select: { id: true, name: true } }, rack: true, composition: { select: { id: true, name: true } } },
        orderBy: { [String(sortBy)]: order },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.medicine.count({ where }),
    ]);

    return res.json({
      success: true,
      data: medicines,
      meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)), totalPages: Math.ceil(total / parseInt(String(limit))) },
    });
  } catch (err) {
    return next(err);
  }
};

export const getMedicineById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const medicine = await prisma.medicine.findFirst({
      where: { id: req.params.id, branchId },
      include: { supplier: true, rack: true },
    });
    if (!medicine) return next(new AppError(404, 'Medicine not found'));
    return res.json({ success: true, data: medicine });
  } catch (err) {
    return next(err);
  }
};

/** Reject supplier/rack ids that belong to another branch */
const assertOwnRefs = async (branchId: string, supplierId?: string | null, rackId?: string | null) => {
  if (supplierId && !(await prisma.supplier.findFirst({ where: { id: supplierId, branchId } }))) {
    throw new AppError(400, 'Supplier not found in this branch');
  }
  if (rackId && !(await prisma.rack.findFirst({ where: { id: rackId, branchId } }))) {
    throw new AppError(400, 'Rack not found in this branch');
  }
};

const toBool = (v: unknown) => v === true || v === 'true';

/** A barcode identifies one product per branch */
const assertBarcodeFree = async (branchId: string, barcode?: string | null, exceptId?: string) => {
  if (!barcode) return;
  const clash = await prisma.medicine.findFirst({ where: { branchId, barcode, ...(exceptId ? { id: { not: exceptId } } : {}) }, select: { productName: true } });
  if (clash) throw new AppError(409, `Barcode ${barcode} is already used by ${clash.productName}`);
};

/** GET /medicines/barcode/:code — exact barcode (or product ID) lookup for scanners */
export const findByBarcode = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const code = String(req.params.code).trim();
    const medicine = await prisma.medicine.findFirst({
      where: { branchId, OR: [{ barcode: code }, { productId: code }] },
      include: { supplier: { select: { id: true, name: true } }, rack: true },
    });
    if (!medicine) return next(new AppError(404, `No medicine with barcode ${code}`));
    return res.json({ success: true, data: medicine });
  } catch (err) {
    return next(err);
  }
};

export const createMedicine = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { productId, supplierId, rackId, batchNo, productName, genericName, strength, form, boxSize,
      tradePrice, mrp, boxPrice, productDetails, sideEffect, expireDate, instock, wDiscount,
      shortStock, favourite, discount, hsnCode, gstRate, manufacturer, category, schedule, reorderLevel, reorderQty, minOrderQty, barcode, compositionId, productType } = req.body;
    const comp = await compositionFields(compositionId);

    await assertOwnRefs(branchId, supplierId, rackId);
    await assertBarcodeFree(branchId, barcode);

    // Plan limit on catalogue size
    const sub = await prisma.branchSubscription.findFirst({
      where: { branchId, status: { in: ['ACTIVE', 'GRACE'] } },
      orderBy: { createdAt: 'desc' },
      include: { plan: { select: { maxMedicines: true, name: true } } },
    });
    if (sub?.plan.maxMedicines && await prisma.medicine.count({ where: { branchId } }) >= sub.plan.maxMedicines) {
      return next(new AppError(403, `Your ${sub.plan.name} plan allows ${sub.plan.maxMedicines} medicines. Upgrade the plan to add more.`));
    }

    const openingQty = Number(instock) || 0;
    const expiry = expireDate ? new Date(expireDate) : null;

    const medicine = await prisma.$transaction(async (tx) => {
      const med = await tx.medicine.create({
        data: {
          productId: productId || `MED-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
          branchId,
          supplierId: supplierId || null,
          rackId: rackId || null,
          batchNo: batchNo || null,
          productName, genericName: comp?.genericName ?? genericName, strength: strength || comp?.strength, form,
          compositionId: comp?.compositionId ?? null,
          productType: productType || null,
          boxSize: boxSize ?? null,
          tradePrice, mrp,
          boxPrice: boxPrice ?? null,
          productDetails, sideEffect,
          expireDate: expiry,
          instock: openingQty,
          wDiscount: wDiscount ?? null,
          shortStock: shortStock ?? 10,
          favourite: toBool(favourite),
          discount: discount ?? null,
          hsnCode: hsnCode || null,
          gstRate: gstRate ?? null,
          manufacturer: manufacturer || null,
          category: category || null,
          schedule: schedule || 'OTC',
          barcode: barcode || null,
          reorderLevel: reorderLevel ?? null,
          reorderQty: reorderQty ?? null,
          minOrderQty: minOrderQty ?? null,
          productImage: req.file ? req.file.filename : null,
        },
      });

      // Opening stock must live in a batch so FIFO, expiry and stock totals agree
      if (openingQty > 0) {
        const b = await tx.medicineBatch.create({
          data: {
            medicineId: med.id,
            branchId,
            batchNo: batchNo || 'OPENING',
            expiryDate: expiry ?? new Date(Date.now() + 365 * 24 * 60 * 60 * 1000),
            qty: openingQty,
            purchasePrice: tradePrice,
            mrp,
          },
        });
        await recordMovement(tx, {
          branchId, medicineId: med.id, batchId: b.id, type: 'OPENING', qty: openingQty, unitCost: Number(tradePrice),
          refType: 'Medicine', refId: med.id, reason: 'Opening stock', userId: req.user!.userId,
        });
      }
      return med;
    });

    await writeAuditLog({ req, action: 'CREATE', entity: 'Medicine', entityId: medicine.id, description: `Medicine created: ${productName} (opening stock ${openingQty})` });
    return res.status(201).json({ success: true, data: medicine });
  } catch (err) {
    return next(err);
  }
};

export const updateMedicine = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.medicine.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Medicine not found'));

    const b = req.body;
    await assertOwnRefs(branchId, b.supplierId, b.rackId);
    await assertBarcodeFree(branchId, b.barcode, existing.id);

    // Stock is changed only through purchases, sales, returns and stock adjustments
    const medicine = await prisma.medicine.update({
      where: { id: existing.id },
      data: {
        productId: b.productId ?? undefined,
        supplierId: b.supplierId === undefined ? undefined : b.supplierId || null,
        rackId: b.rackId === undefined ? undefined : b.rackId || null,
        batchNo: b.batchNo,
        productName: b.productName ?? undefined,
        ...(b.compositionId !== undefined ? await compositionFields(b.compositionId).then((c) => ({ compositionId: c?.compositionId ?? null, ...(c ? { genericName: c.genericName, strength: b.strength || c.strength } : {}) })) : {}),
        ...(b.compositionId ? {} : { genericName: b.genericName, strength: b.strength }),
        productType: b.productType === undefined ? undefined : b.productType || null,
        form: b.form,
        boxSize: b.boxSize,
        tradePrice: b.tradePrice ?? undefined,
        mrp: b.mrp ?? undefined,
        boxPrice: b.boxPrice,
        productDetails: b.productDetails,
        sideEffect: b.sideEffect,
        expireDate: b.expireDate === undefined ? undefined : b.expireDate ? new Date(b.expireDate) : null,
        wDiscount: b.wDiscount,
        shortStock: b.shortStock ?? undefined,
        favourite: b.favourite === undefined ? undefined : toBool(b.favourite),
        discount: b.discount,
        hsnCode: b.hsnCode,
        gstRate: b.gstRate,
        manufacturer: b.manufacturer,
        category: b.category,
        schedule: b.schedule ?? undefined,
        barcode: b.barcode === undefined ? undefined : b.barcode || null,
        reorderLevel: b.reorderLevel,
        reorderQty: b.reorderQty,
        minOrderQty: b.minOrderQty,
        isActive: typeof b.isActive === 'boolean' ? b.isActive : undefined,
        productImage: req.file ? req.file.filename : undefined,
      },
    });

    await writeAuditLog({ req, action: 'UPDATE', entity: 'Medicine', entityId: medicine.id, description: `Medicine updated: ${medicine.productName}`,
      oldValues: { mrp: existing.mrp, tradePrice: existing.tradePrice, gstRate: existing.gstRate }, newValues: { mrp: medicine.mrp, tradePrice: medicine.tradePrice, gstRate: medicine.gstRate } });
    return res.json({ success: true, data: medicine });
  } catch (err) {
    return next(err);
  }
};

export const deleteMedicine = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.medicine.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Medicine not found'));

    const used = await prisma.saleDetail.count({ where: { medicineId: existing.id } })
      + await prisma.purchaseHistory.count({ where: { medicineId: existing.id } });
    if (used > 0) {
      return next(new AppError(409, `${existing.productName} has sales or purchase history and cannot be deleted.`));
    }
    await prisma.medicine.delete({ where: { id: existing.id } });
    await writeAuditLog({ req, action: 'DELETE', entity: 'Medicine', entityId: existing.id, description: `Medicine deleted: ${existing.productName}` });
    return res.json({ success: true, message: 'Medicine deleted' });
  } catch (err) {
    return next(err);
  }
};

export const generateBarcode = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    // No auth required — barcode images are not sensitive and browsers can't send auth headers
    const medicine = await prisma.medicine.findUnique({ where: { id: req.params.id } });
    if (!medicine) return next(new AppError(404, 'Medicine not found'));

    const png = await bwipjs.toBuffer({
      bcid: 'code128',
      text: medicine.productId,
      scale: 3,
      height: 10,
      includetext: true,
      textxalign: 'center',
    });

    res.set('Content-Type', 'image/png');
    return res.send(png);
  } catch (err) {
    return next(err);
  }
};

export const getStockSummary = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const [total, inStock, outOfStock, shortStock, expired, expiringSoon] = await Promise.all([
      prisma.medicine.count({ where: { branchId } }),
      prisma.medicine.count({ where: { branchId, instock: { gt: 10 } } }),
      prisma.medicine.count({ where: { branchId, instock: 0 } }),
      prisma.medicine.count({ where: { branchId, instock: { gt: 0, lte: 10 } } }),
      prisma.medicine.count({ where: { branchId, expireDate: { lt: new Date() } } }),
      prisma.medicine.count({
        where: { branchId, expireDate: { lte: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), gte: new Date() } },
      }),
    ]);
    return res.json({ success: true, data: { total, inStock, outOfStock, shortStock, expired, expiringSoon } });
  } catch (err) {
    return next(err);
  }
};

/** Normalise a salt/strength for comparison: "Paracetamol IP" ≈ "paracetamol", "650 mg" ≈ "650mg" */
/** Generic name / strength text kept in step with the chosen composition */
async function compositionFields(compositionId?: string | null) {
  if (!compositionId) return null;
  const c = await prisma.composition.findUnique({ where: { id: compositionId }, include: { parts: { include: { molecule: true }, orderBy: { sort: 'asc' } } } });
  if (!c) throw new AppError(400, 'Composition not found');
  return { compositionId: c.id, genericName: c.parts.map((p) => p.molecule.name).join(' + '), strength: c.parts.map((p) => p.strength).filter(Boolean).join(' + ') || null };
}

const saltKey = (s?: string | null) => (s ?? '').toLowerCase().replace(/\b(ip|bp|usp)\b/g, '').replace(/[^a-z0-9+]/g, '');

/**
 * GET /medicines/:id/substitutes — in-stock products with the same salt (generic
 * name) and strength, best margin first, so staff can offer an alternative when
 * the asked-for brand is out of stock.
 */
export const getSubstitutes = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const med = await prisma.medicine.findFirst({ where: { id: req.params.id, branchId } });
    if (!med) return next(new AppError(404, 'Medicine not found'));
    const note = 'Same composition and form. A pharmacist must check before substituting, and prescription medicines need the prescriber’s consent.';
    const pick = { id: true, productName: true, genericName: true, strength: true, form: true, mrp: true, tradePrice: true, instock: true, schedule: true, manufacturer: true, expireDate: true, productType: true, composition: { select: { name: true } } } as const;
    const priced = (c: { mrp: unknown; tradePrice: unknown }) => {
      const mrp = Number(c.mrp); const cost = Number(c.tradePrice);
      return { mrp, tradePrice: cost, marginPercent: mrp > 0 ? Math.round(((mrp - cost) / mrp) * 1000) / 10 : 0, cheaperBy: Math.round((Number(med.mrp) - mrp) * 100) / 100 };
    };
    if (med.compositionId) {
      // Exact: same universal composition (salts + strengths) and same dosage form
      const same = await prisma.medicine.findMany({
        where: { branchId, isActive: true, id: { not: med.id }, instock: { gt: 0 }, compositionId: med.compositionId, ...(med.form ? { OR: [{ form: { equals: med.form, mode: 'insensitive' } }, { form: null }] } : {}) },
        select: pick,
      });
      return res.json({ success: true, data: same.map((c) => ({ ...c, ...priced(c) })).sort((a, b) => b.marginPercent - a.marginPercent), meta: { basis: 'composition', note } });
    }
    if (!med.genericName?.trim()) return res.json({ success: true, data: [], meta: { reason: 'Set the composition (generic / salt name) of this medicine to see substitutes', note } });

    const salt = saltKey(med.genericName);
    // Strength may live in its own field or in the product name ("Dolo 650")
    const strength = saltKey(med.strength) || (med.productName.match(/\b\d+(\.\d+)?\s*(mg|mcg|g|ml|iu)?\b/i)?.[0] ?? '').replace(/\D/g, '');

    const candidates = await prisma.medicine.findMany({
      where: { branchId, isActive: true, id: { not: med.id }, instock: { gt: 0 }, genericName: { not: null } },
      select: pick,
    });

    const data = candidates
      .filter((c) => saltKey(c.genericName) === salt)
      .filter((c) => {
        if (!strength) return true;
        const cs = saltKey(c.strength) || (c.productName.match(/\b\d+(\.\d+)?\s*(mg|mcg|g|ml|iu)?\b/i)?.[0] ?? '').replace(/\D/g, '');
        return !cs || cs.replace(/\D/g, '') === strength.replace(/\D/g, '');
      })
      .filter((c) => !med.form || !c.form || c.form === med.form)
      .map((c) => ({ ...c, ...priced(c) }))
      .sort((a, b) => b.marginPercent - a.marginPercent);

    return res.json({ success: true, data, meta: { basis: 'salt-name', note } });
  } catch (err) {
    return next(err);
  }
};
