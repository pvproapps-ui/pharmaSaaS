import { Response, NextFunction } from 'express';
import ExcelJS from 'exceljs';
import { Readable } from 'stream';
import { Prisma, ProductType, DrugSchedule } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { getBranchId } from '../utils/branch.utils';
import { findOrCreateComposition, parseCompositionText, suggestComposition, PartIn } from '../utils/composition';
import { cellText } from './import.controller';
import { searchNational, fetchNationalMedicine, importNational, NATIONAL_ATTRIBUTION } from '../utils/nationalDrugs';

/**
 * Universal catalogue shared by every pharmacy:
 *  - molecules (salts) and compositions (salts + strengths) — picked from a list,
 *    so brands with the same composition are recognised as substitutes
 *  - the Product Master — brands a pharmacy can add to its own list in one click
 * Each pharmacy's prices and stock stay its own.
 */
const n = (v: unknown) => (v == null ? null : Number(v));
const isMaster = (req: AuthRequest) => req.user?.role === 'MASTER_ADMIN';
const words = (s: string) => s.trim().split(/\s+/).filter(Boolean).slice(0, 6);
const compInclude = { parts: { include: { molecule: { select: { id: true, name: true } } }, orderBy: { sort: 'asc' as const } } };

/** GET /catalog/molecules?search= */
export const listMolecules = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const q = String(req.query.search ?? '').trim();
    const rows = await prisma.molecule.findMany({
      where: q ? { OR: [{ name: { contains: q, mode: 'insensitive' } }, { synonyms: { has: q.toLowerCase() } }] } : {},
      orderBy: { name: 'asc' }, take: Math.min(100, Number(req.query.limit) || 30),
      select: { id: true, name: true, verified: true },
    });
    return res.json({ success: true, data: rows });
  } catch (err) {
    return next(err);
  }
};

/** GET /catalog/compositions?search=amox clav — every word must appear */
export const listCompositions = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const q = String(req.query.search ?? '').trim();
    const rows = await prisma.composition.findMany({
      where: q ? { AND: words(q).map((w) => ({ name: { contains: w, mode: 'insensitive' as const } })) } : {},
      orderBy: { name: 'asc' }, take: Math.min(100, Number(req.query.limit) || 30),
      include: { ...compInclude, _count: { select: { masterProducts: true } } },
    });
    return res.json({ success: true, data: rows });
  } catch (err) {
    return next(err);
  }
};

/** POST /catalog/compositions { parts: [{ moleculeId? | name, strength }] } — finds the existing one or adds it */
export const createComposition = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const parts = (Array.isArray(req.body?.parts) ? req.body.parts : parseCompositionText(req.body?.text)) as PartIn[];
    const c = await findOrCreateComposition(prisma, parts, { branchId: req.user?.branchId, verified: isMaster(req) });
    return res.status(201).json({ success: true, data: c });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /catalog/products?search&compositionId&type&form&page — the Product Master.
 * Search covers brand, composition, manufacturer and barcode. For pharmacy users
 * each row says whether it is already in their list.
 */
export const listMasterProducts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const q = String(req.query.search ?? '').trim();
    const limit = Math.min(200, Math.max(1, Number(req.query.limit) || 50));
    const page = Math.max(1, Number(req.query.page) || 1);
    const where: Prisma.MasterProductWhereInput = {
      isActive: true,
      ...(req.query.compositionId ? { compositionId: String(req.query.compositionId) } : {}),
      ...(req.query.type ? { productType: String(req.query.type) as ProductType } : {}),
      ...(req.query.form ? { form: { equals: String(req.query.form), mode: 'insensitive' } } : {}),
      ...(q ? {
        AND: words(q).map((w) => ({
          OR: [
            { brandName: { contains: w, mode: 'insensitive' as const } },
            { composition: { name: { contains: w, mode: 'insensitive' as const } } },
            { manufacturer: { contains: w, mode: 'insensitive' as const } },
            { barcode: w },
          ],
        })),
      } : {}),
    };
    const [rows, total] = await Promise.all([
      prisma.masterProduct.findMany({ where, include: { composition: { select: { id: true, name: true } } }, orderBy: { brandName: 'asc' }, skip: (page - 1) * limit, take: limit }),
      prisma.masterProduct.count({ where }),
    ]);
    let mine = new Map<string, string>();
    if (!isMaster(req) && req.user?.branchId) {
      const meds = await prisma.medicine.findMany({ where: { branchId: req.user.branchId, masterProductId: { in: rows.map((r) => r.id) } }, select: { id: true, masterProductId: true } });
      mine = new Map(meds.map((m) => [m.masterProductId!, m.id]));
    }
    return res.json({
      success: true,
      data: rows.map((r) => ({ ...r, mrp: n(r.mrp), ptr: n(r.ptr), gstRate: n(r.gstRate), inMyList: mine.has(r.id), myMedicineId: mine.get(r.id) ?? null })),
      meta: { total, page, limit, totalPages: Math.max(1, Math.ceil(total / limit)) },
    });
  } catch (err) {
    return next(err);
  }
};

interface ProductIn {
  brandName: string; composition?: string | null; compositionId?: string | null; parts?: PartIn[] | null; form?: string | null; packSize?: string | null;
  manufacturer?: string | null; productType?: string | null; schedule?: string | null; hsnCode?: string | null; gstRate?: number | string | null;
  mrp?: number | string | null; ptr?: number | string | null; barcode?: string | null;
}
const TYPES: Record<string, ProductType> = { generic: 'GENERIC', branded: 'BRANDED', brand: 'BRANDED', innovator: 'BRANDED', ethical: 'BRANDED', general: 'GENERAL', 'general products': 'GENERAL', fmcg: 'GENERAL', otc: 'GENERAL', surgical: 'GENERAL', cosmetic: 'GENERAL' };
const SCHEDULES = ['OTC', 'G', 'H', 'H1', 'X', 'NARCOTIC'];

async function productData(p: ProductIn, master: boolean) {
  const brandName = String(p.brandName ?? '').trim();
  if (brandName.length < 2) throw new AppError(400, 'Brand / product name is required');
  let compositionId = p.compositionId || null;
  if (!compositionId && (p.parts?.length || p.composition)) {
    compositionId = (await findOrCreateComposition(prisma, p.parts?.length ? p.parts : parseCompositionText(p.composition), { verified: master })).id;
  }
  const type = p.productType ? (TYPES[String(p.productType).toLowerCase()] ?? (['GENERIC', 'BRANDED', 'GENERAL'].includes(String(p.productType)) ? (p.productType as ProductType) : null)) : null;
  const schedule = (p.schedule || 'OTC').toUpperCase();
  if (!SCHEDULES.includes(schedule)) throw new AppError(400, `Unknown schedule "${p.schedule}"`);
  const num = (v: unknown, label: string) => {
    if (v == null || v === '') return null;
    const x = Number(v);
    if (!(x >= 0)) throw new AppError(400, `${label} must be a number`);
    return x;
  };
  return {
    brandName, compositionId, form: p.form?.trim() || null, packSize: p.packSize?.trim() || null, manufacturer: p.manufacturer?.trim() || null,
    productType: type, schedule: schedule as DrugSchedule, hsnCode: p.hsnCode?.trim() || null, gstRate: num(p.gstRate, 'GST %'),
    mrp: num(p.mrp, 'MRP'), ptr: num(p.ptr, 'PTR'), barcode: p.barcode?.replace(/\s/g, '') || null,
  };
}

/** POST /catalog/products (master admin) */
export const createMasterProduct = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const data = await productData(req.body ?? {}, true);
    const dup = await prisma.masterProduct.findFirst({ where: { brandName: { equals: data.brandName, mode: 'insensitive' }, compositionId: data.compositionId, form: data.form, packSize: data.packSize, isActive: true } });
    if (dup) return next(new AppError(409, `${data.brandName} with this composition, form and pack is already in the master`));
    const p = await prisma.masterProduct.create({ data, include: { composition: true } });
    await writeAuditLog({ req, action: 'CREATE', entity: 'MasterProduct', entityId: p.id, description: `Master product added: ${p.brandName}` });
    return res.status(201).json({ success: true, data: p });
  } catch (err) {
    return next(err);
  }
};

/** PUT /catalog/products/:id (master admin) */
export const updateMasterProduct = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const cur = await prisma.masterProduct.findUnique({ where: { id: req.params.id } });
    if (!cur) return next(new AppError(404, 'Product not found'));
    const data = await productData({ ...cur, gstRate: n(cur.gstRate), mrp: n(cur.mrp), ptr: n(cur.ptr), ...req.body }, true);
    const p = await prisma.masterProduct.update({ where: { id: cur.id }, data: { ...data, ...(req.body?.isActive !== undefined ? { isActive: !!req.body.isActive } : {}) }, include: { composition: true } });
    await writeAuditLog({ req, action: 'UPDATE', entity: 'MasterProduct', entityId: p.id, description: `Master product updated: ${p.brandName}` });
    return res.json({ success: true, data: p });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /catalog/products/import?dryRun=true (master admin) — CSV/XLSX with
 * Brand, Composition ("Amoxicillin 500mg + Clavulanic Acid 125mg"), Form, Pack,
 * Manufacturer, Type (Generic/Branded), Schedule, HSN, GST %, MRP, PTR, Barcode.
 */
export const importMasterProducts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!req.file) return next(new AppError(400, 'Attach a .csv or .xlsx file'));
    const dryRun = req.query.dryRun === 'true';
    const wb = new ExcelJS.Workbook();
    const ws = /\.csv$/i.test(req.file.originalname) ? await wb.csv.read(Readable.from(req.file.buffer)) : (await wb.xlsx.load(req.file.buffer as unknown as ArrayBuffer), wb.worksheets[0]);
    if (!ws) return next(new AppError(400, 'The file has no worksheet'));
    const ALIAS: Record<string, keyof ProductIn> = {
      brand: 'brandName', brandname: 'brandName', product: 'brandName', productname: 'brandName', name: 'brandName', medicine: 'brandName',
      composition: 'composition', salt: 'composition', generic: 'composition', genericname: 'composition', molecule: 'composition', content: 'composition',
      form: 'form', dosageform: 'form', pack: 'packSize', packsize: 'packSize', packing: 'packSize', manufacturer: 'manufacturer', company: 'manufacturer', mfr: 'manufacturer',
      type: 'productType', producttype: 'productType', category: 'productType', schedule: 'schedule', hsn: 'hsnCode', hsncode: 'hsnCode', gst: 'gstRate', gstrate: 'gstRate',
      mrp: 'mrp', ptr: 'ptr', rate: 'ptr', barcode: 'barcode', ean: 'barcode',
    };
    const cols = new Map<number, keyof ProductIn>();
    ws.getRow(1).eachCell((c, i) => { const k = ALIAS[cellText(c.value).toLowerCase().replace(/[^a-z]/g, '')]; if (k) cols.set(i, k); });
    if (![...cols.values()].includes('brandName')) return next(new AppError(400, 'Missing column: Brand'));
    const rows: { line: number; d: ProductIn }[] = [];
    ws.eachRow((row, line) => {
      if (line === 1) return;
      const d = {} as Record<string, string>;
      cols.forEach((k, i) => { d[k] = cellText(row.getCell(i).value); });
      if (Object.values(d).some(Boolean)) rows.push({ line, d: d as unknown as ProductIn });
    });
    if (rows.length > 20000) return next(new AppError(400, 'Import at most 20,000 rows at a time'));
    const skipped: { line: number; name: string; reason: string }[] = [];
    let created = 0;
    const seen = new Set<string>();
    for (const { line, d } of rows) {
      try {
        if (dryRun) {
          if (!d.brandName?.trim()) throw new AppError(400, 'Brand is empty');
          if (d.composition && !parseCompositionText(d.composition).length) throw new AppError(400, 'Composition not readable');
          const k = `${d.brandName.toLowerCase()}|${(d.composition ?? '').toLowerCase()}|${(d.form ?? '').toLowerCase()}|${(d.packSize ?? '').toLowerCase()}`;
          if (seen.has(k)) throw new AppError(400, 'Repeated in the file');
          seen.add(k);
          created += 1;
          continue;
        }
        const data = await productData(d, true);
        const dup = await prisma.masterProduct.findFirst({ where: { brandName: { equals: data.brandName, mode: 'insensitive' }, compositionId: data.compositionId, form: data.form, packSize: data.packSize, isActive: true } });
        if (dup) throw new AppError(409, 'Already in the master');
        await prisma.masterProduct.create({ data });
        created += 1;
      } catch (e) {
        skipped.push({ line, name: d.brandName || '(blank)', reason: (e as Error).message });
      }
    }
    if (!dryRun) await writeAuditLog({ req, action: 'IMPORT', entity: 'MasterProduct', description: `Product Master import: ${created} added, ${skipped.length} skipped (${req.file.originalname})` });
    return res.json({ success: true, data: { dryRun, ...(dryRun ? { wouldCreate: created } : { created }), skipped, total: rows.length } });
  } catch (err) {
    return next(err);
  }
};

/** Create this pharmacy's own medicine from a master product (no stock until purchased) */
export async function adoptMasterProduct(tx: Prisma.TransactionClient, branchId: string, productId: string) {
  const mp = await tx.masterProduct.findFirst({ where: { id: productId, isActive: true }, include: { composition: { include: compInclude } } });
  if (!mp) throw new AppError(404, 'Product not found in the master');
  const existing = await tx.medicine.findFirst({ where: { branchId, masterProductId: mp.id } });
  if (existing) return { medicine: existing, created: false };
  const parts = mp.composition?.parts ?? [];
  const medicine = await tx.medicine.create({
    data: {
      productId: `MED-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
      branchId, masterProductId: mp.id, compositionId: mp.compositionId, productType: mp.productType,
      productName: mp.brandName,
      genericName: mp.composition ? parts.map((p) => p.molecule.name).join(' + ') : null,
      strength: parts.length ? parts.map((p) => p.strength).filter(Boolean).join(' + ') || null : null,
      form: mp.form, manufacturer: mp.manufacturer, schedule: mp.schedule, hsnCode: mp.hsnCode, gstRate: mp.gstRate,
      barcode: mp.barcode,
      // Indicative prices until the first purchase sets the real ones
      tradePrice: mp.ptr ?? 0, mrp: mp.mrp ?? 0, instock: 0,
      productDetails: mp.packSize ? `Pack: ${mp.packSize}` : null,
    },
  });
  return { medicine, created: true };
}

/** POST /catalog/adopt { productIds } — add master products to this pharmacy's list */
export const adoptProducts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const ids = Array.isArray(req.body?.productIds) ? (req.body.productIds as string[]).slice(0, 500) : [];
    if (!ids.length) return next(new AppError(400, 'Select products to add'));
    const sub = await prisma.branchSubscription.findFirst({ where: { branchId }, orderBy: { endDate: 'desc' }, include: { plan: { select: { maxMedicines: true, name: true } } } });
    let room = sub?.plan.maxMedicines ? sub.plan.maxMedicines - await prisma.medicine.count({ where: { branchId } }) : Infinity;
    const added: { productId: string; medicineId: string }[] = [];
    const skipped: { productId: string; reason: string; medicineId?: string }[] = [];
    for (const id of ids) {
      try {
        const r = await prisma.$transaction(async (tx) => {
          if (room <= 0) throw new AppError(403, `Your ${sub?.plan.name} plan medicine limit is reached`);
          return adoptMasterProduct(tx, branchId, String(id));
        });
        if (r.created) { added.push({ productId: String(id), medicineId: r.medicine.id }); room -= 1; }
        else skipped.push({ productId: String(id), reason: 'Already in your list', medicineId: r.medicine.id });
      } catch (e) {
        skipped.push({ productId: String(id), reason: (e as Error).message });
      }
    }
    if (added.length) await writeAuditLog({ req, action: 'CREATE', entity: 'Medicine', description: `${added.length} medicines added from the Product Master` });
    return res.json({ success: true, data: { added, skipped } });
  } catch (err) {
    return next(err);
  }
};

/** GET /catalog/unlinked — this pharmacy's medicines without a composition, with a suggestion where the salt names are known */
export const unlinkedMedicines = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const meds = await prisma.medicine.findMany({
      where: { branchId, compositionId: null, isActive: true },
      select: { id: true, productName: true, genericName: true, strength: true, form: true, instock: true },
      orderBy: { productName: 'asc' }, take: 300,
    });
    const data = await Promise.all(meds.map(async (m) => {
      const parts = parseCompositionText(m.genericName, m.strength);
      const s = await suggestComposition(prisma, parts);
      return { ...m, suggestion: s ? { text: parts.map((p) => `${p.name}${p.strength ? ` ${p.strength}` : ''}`).join(' + '), known: s.known, compositionId: s.known ? s.existing?.id ?? null : null, parts } : null };
    }));
    const total = await prisma.medicine.count({ where: { branchId, compositionId: null, isActive: true } });
    return res.json({ success: true, data, meta: { total } });
  } catch (err) {
    return next(err);
  }
};

/** POST /catalog/link { links: [{ medicineId, compositionId? | parts? }] } — set compositions on own medicines */
export const linkMedicines = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const links = (Array.isArray(req.body?.links) ? req.body.links : []).slice(0, 300) as { medicineId: string; compositionId?: string; parts?: PartIn[] }[];
    let linked = 0;
    const failed: { medicineId: string; reason: string }[] = [];
    for (const l of links) {
      try {
        const med = await prisma.medicine.findFirst({ where: { id: l.medicineId, branchId } });
        if (!med) throw new AppError(404, 'Medicine not found');
        const comp = l.compositionId
          ? await prisma.composition.findUnique({ where: { id: l.compositionId }, include: compInclude })
          : await findOrCreateComposition(prisma, l.parts ?? [], { branchId });
        if (!comp) throw new AppError(404, 'Composition not found');
        await prisma.medicine.update({
          where: { id: med.id },
          data: { compositionId: comp.id, genericName: comp.parts.map((p) => p.molecule.name).join(' + '), strength: comp.parts.map((p) => p.strength).filter(Boolean).join(' + ') || med.strength },
        });
        linked += 1;
      } catch (e) {
        failed.push({ medicineId: l.medicineId, reason: (e as Error).message });
      }
    }
    return res.json({ success: true, data: { linked, failed } });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /catalog/national?search=&offset= — search the national drug codes (NRCeS).
 * Each row says whether it is already in the Product Master / this pharmacy's list.
 */
export const searchNationalDrugs = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { total, results } = await searchNational(String(req.query.search ?? ''), 25, Number(req.query.offset) || 0);
    const masters = await prisma.masterProduct.findMany({ where: { snomedId: { in: results.map((r) => r.medicineSctid) } }, select: { id: true, snomedId: true } });
    const masterOf = new Map(masters.map((m) => [m.snomedId!, m.id]));
    let mine = new Set<string>();
    if (!isMaster(req) && req.user?.branchId && masters.length) {
      const meds = await prisma.medicine.findMany({ where: { branchId: req.user.branchId, masterProductId: { in: masters.map((m) => m.id) } }, select: { masterProductId: true } });
      mine = new Set(meds.map((m) => m.masterProductId!));
    }
    return res.json({
      success: true,
      data: results.map((r) => ({ ...r, masterProductId: masterOf.get(r.medicineSctid) ?? null, inMyList: mine.has(masterOf.get(r.medicineSctid) ?? '') })),
      meta: { total, attribution: NATIONAL_ATTRIBUTION },
    });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /catalog/national/import { sctIds, addToMyList? } — copy national medicines
 * into the Product Master (re-read from the source by code) and, for a pharmacy,
 * optionally straight into its own list.
 */
export const importNationalDrugs = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const ids = (Array.isArray(req.body?.sctIds) ? req.body.sctIds : []).map(String).slice(0, 50);
    if (!ids.length) return next(new AppError(400, 'Select medicines to add'));
    const hits = [];
    const failed: { sctid: string; reason: string }[] = [];
    for (const id of ids) {
      try { hits.push(await fetchNationalMedicine(id)); } catch (e) { failed.push({ sctid: id, reason: (e as Error).message }); }
    }
    const r = await importNational(prisma, hits);
    let adopted: { productId: string; medicineId: string }[] = [];
    let mine: { productId: string; medicineId: string }[] = [];
    if (req.body?.addToMyList && !isMaster(req)) {
      const branchId = getBranchId(req);
      const sub = await prisma.branchSubscription.findFirst({ where: { branchId }, orderBy: { endDate: 'desc' }, include: { plan: { select: { maxMedicines: true } } } });
      let room = sub?.plan.maxMedicines ? sub.plan.maxMedicines - await prisma.medicine.count({ where: { branchId } }) : Infinity;
      for (const p of [...r.added, ...r.existing]) {
        if (room <= 0) { failed.push({ sctid: '', reason: 'Plan medicine limit reached' }); break; }
        const a = await prisma.$transaction((tx) => adoptMasterProduct(tx, branchId, p.productId));
        if (a.created) room -= 1;
        if (a.created) adopted = [...adopted, { productId: p.productId, medicineId: a.medicine.id }];
        // Already in this pharmacy's list: still hand back its id (bill lines pick it straight away)
        else mine = [...mine, { productId: p.productId, medicineId: a.medicine.id }];
      }
    }
    if (r.added.length) await writeAuditLog({ req, action: 'IMPORT', entity: 'MasterProduct', description: `${r.added.length} medicines added to the Product Master from the national drug codes` });
    return res.json({ success: true, data: { added: r.added.length, alreadyInMaster: r.existing.length, addedToMyList: adopted.length, failed, attribution: NATIONAL_ATTRIBUTION,
      medicines: [...adopted, ...mine].map((m) => ({ ...m, sctid: [...r.added, ...r.existing].find((x) => x.productId === m.productId)?.sctid ?? null })) } });
  } catch (err) {
    return next(err);
  }
};
