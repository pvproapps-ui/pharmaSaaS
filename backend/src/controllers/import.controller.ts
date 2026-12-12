import { Response, NextFunction } from 'express';
import ExcelJS from 'exceljs';
import { Readable } from 'stream';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { recordMovement } from '../utils/stock.ledger';
import { getBranchId } from '../utils/branch.utils';
import { writeAuditLog } from '../utils/audit.utils';

const COLUMNS = [
  { key: 'productName', header: 'Product Name *', width: 28 },
  { key: 'barcode', header: 'Barcode', width: 16 },
  { key: 'genericName', header: 'Generic Name', width: 24 },
  { key: 'strength', header: 'Strength', width: 12 },
  { key: 'form', header: 'Form', width: 12 },
  { key: 'category', header: 'Category', width: 16 },
  { key: 'manufacturer', header: 'Manufacturer', width: 20 },
  { key: 'hsnCode', header: 'HSN Code', width: 10 },
  { key: 'gstRate', header: 'GST %', width: 8 },
  { key: 'schedule', header: 'Schedule (OTC/G/H/H1/X/NARCOTIC)', width: 14 },
  { key: 'mrp', header: 'MRP *', width: 10 },
  { key: 'tradePrice', header: 'Purchase Price *', width: 14 },
  { key: 'openingStock', header: 'Opening Stock', width: 12 },
  { key: 'batchNo', header: 'Batch No', width: 12 },
  { key: 'expiryDate', header: 'Expiry (YYYY-MM-DD)', width: 16 },
  { key: 'shortStock', header: 'Low Stock Alert At', width: 12 },
  { key: 'reorderLevel', header: 'Reorder Level', width: 12 },
] as const;

type RowKey = typeof COLUMNS[number]['key'];
const SCHEDULES = ['OTC', 'G', 'H', 'H1', 'X', 'NARCOTIC'];
const MAX_ROWS = 5000;

/** GET /medicines/import/template — Excel template with headers and two sample rows */
export const importTemplate = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Medicines');
    ws.columns = COLUMNS.map((c) => ({ header: c.header, key: c.key, width: c.width }));
    ws.getRow(1).font = { bold: true };
    ws.addRow({ productName: 'Paracetamol 500mg Tab', genericName: 'Paracetamol', strength: '500mg', form: 'Tablet', category: 'Analgesic', manufacturer: 'ACME Pharma', hsnCode: '3004', gstRate: 12, schedule: 'OTC', mrp: 25, tradePrice: 15, openingStock: 200, batchNo: 'PCM2401', expiryDate: '2027-12-31', shortStock: 20, reorderLevel: 30 });
    ws.addRow({ productName: 'Amoxicillin 500mg Cap', genericName: 'Amoxicillin', strength: '500mg', form: 'Capsule', category: 'Antibiotic', manufacturer: 'ACME Pharma', hsnCode: '3004', gstRate: 12, schedule: 'H', mrp: 110, tradePrice: 70, openingStock: 50, batchNo: 'AMX2402', expiryDate: '2027-06-30', shortStock: 10, reorderLevel: 15 });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="medicine_import_template.xlsx"');
    await wb.xlsx.write(res);
    return res.end();
  } catch (err) {
    return next(err);
  }
};

export const cellText = (v: ExcelJS.CellValue): string => {
  if (v == null) return '';
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === 'object') {
    if ('result' in v) return cellText(v.result as ExcelJS.CellValue);
    if ('text' in v) return String(v.text);
    if ('richText' in v) return v.richText.map((t) => t.text).join('');
  }
  return String(v).trim();
};

/** Map a header cell to a column key, tolerating case, '*' and extra words */
const keyForHeader = (h: string): RowKey | undefined => {
  const norm = h.toLowerCase().replace(/[^a-z%]/g, '');
  const aliases: Record<string, RowKey> = {
    productname: 'productName', name: 'productName', medicine: 'productName', medicinename: 'productName',
    barcode: 'barcode', ean: 'barcode', eancode: 'barcode', upc: 'barcode',
    genericname: 'genericName', generic: 'genericName', strength: 'strength', form: 'form', category: 'category',
    manufacturer: 'manufacturer', company: 'manufacturer', hsncode: 'hsnCode', hsn: 'hsnCode',
    'gst%': 'gstRate', gst: 'gstRate', gstrate: 'gstRate', mrp: 'mrp',
    purchaseprice: 'tradePrice', tradeprice: 'tradePrice', cost: 'tradePrice', ptr: 'tradePrice',
    openingstock: 'openingStock', stock: 'openingStock', qty: 'openingStock', quantity: 'openingStock',
    batchno: 'batchNo', batch: 'batchNo', expiry: 'expiryDate', expirydate: 'expiryDate', expiryyyyymmdd: 'expiryDate',
    lowstockalertat: 'shortStock', shortstock: 'shortStock', reorderlevel: 'reorderLevel',
  };
  if (norm.startsWith('schedule')) return 'schedule';
  return aliases[norm];
};

/** POST /medicines/import — create medicines (and opening batches) from CSV/XLSX */
export const importMedicines = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    if (!req.file) return next(new AppError(400, 'Attach a .csv or .xlsx file'));

    const wb = new ExcelJS.Workbook();
    const ws = /\.csv$/i.test(req.file.originalname)
      ? await wb.csv.read(Readable.from(req.file.buffer))
      : (await wb.xlsx.load(req.file.buffer as unknown as ArrayBuffer), wb.worksheets[0]);
    if (!ws) return next(new AppError(400, 'The file has no worksheet'));

    const headerMap = new Map<number, RowKey>();
    ws.getRow(1).eachCell((cell, col) => {
      const k = keyForHeader(cellText(cell.value));
      if (k) headerMap.set(col, k);
    });
    const have = new Set(headerMap.values());
    for (const req2 of ['productName', 'mrp', 'tradePrice'] as RowKey[]) {
      if (!have.has(req2)) return next(new AppError(400, `Missing column: ${COLUMNS.find((c) => c.key === req2)!.header}`));
    }

    const rows: { line: number; data: Partial<Record<RowKey, string>> }[] = [];
    ws.eachRow((row, line) => {
      if (line === 1) return;
      const data: Partial<Record<RowKey, string>> = {};
      headerMap.forEach((k, col) => { data[k] = cellText(row.getCell(col).value); });
      if (Object.values(data).some((v) => v)) rows.push({ line, data });
    });
    if (rows.length > MAX_ROWS) return next(new AppError(400, `Import at most ${MAX_ROWS} rows at a time`));

    // Plan limit
    const sub = await prisma.branchSubscription.findFirst({
      where: { branchId, status: { in: ['ACTIVE', 'GRACE'] } }, orderBy: { createdAt: 'desc' },
      include: { plan: { select: { maxMedicines: true } } },
    });
    let room = sub?.plan.maxMedicines ? sub.plan.maxMedicines - await prisma.medicine.count({ where: { branchId } }) : Infinity;

    // Same name + strength + form = same product; a different strength or form is a different product
    const pkey = (name: string, strength?: string | null, form?: string | null) => `${name.toLowerCase().replace(/\s+/g, ' ').trim()}|${(strength ?? '').toLowerCase().replace(/\s+/g, '')}|${(form ?? '').toLowerCase().trim()}`;
    const existing = await prisma.medicine.findMany({ where: { branchId }, select: { productName: true, strength: true, form: true } });
    const seen = new Set(existing.map((m) => pkey(m.productName, m.strength, m.form)));
    const dryRun = req.query.dryRun === 'true' || req.body?.dryRun === 'true';
    const preview: { line: number; name: string; strength: string | null; form: string | null; openingStock: number; mrp: number }[] = [];
    const seenBarcodes = new Set((await prisma.medicine.findMany({ where: { branchId, barcode: { not: null } }, select: { barcode: true } })).map((m) => m.barcode!));

    const created: string[] = [];
    const skipped: { line: number; name: string; reason: string }[] = [];
    const now = new Date();

    for (const { line, data } of rows) {
      const name = data.productName?.trim() ?? '';
      const fail = (reason: string) => skipped.push({ line, name: name || '(blank)', reason });
      if (!name) { fail('Product name is empty'); continue; }
      const mrp = Number(data.mrp);
      const cost = Number(data.tradePrice);
      if (!(mrp > 0)) { fail('MRP must be a positive number'); continue; }
      if (!(cost >= 0) || data.tradePrice === '') { fail('Purchase price is missing'); continue; }
      if (cost > mrp) { fail('Purchase price is higher than MRP'); continue; }
      const gst = data.gstRate ? Number(data.gstRate) : null;
      if (gst != null && ![0, 5, 12, 18, 28].includes(gst)) { fail('GST % must be 0, 5, 12, 18 or 28'); continue; }
      const schedule = (data.schedule || 'OTC').toUpperCase();
      if (!SCHEDULES.includes(schedule)) { fail(`Unknown schedule "${data.schedule}"`); continue; }
      const stock = data.openingStock ? Math.floor(Number(data.openingStock)) : 0;
      if (!(stock >= 0)) { fail('Opening stock must be 0 or more'); continue; }
      const expiry = data.expiryDate ? new Date(data.expiryDate) : null;
      if (expiry && isNaN(expiry.getTime())) { fail('Expiry date is not a valid date (use YYYY-MM-DD)'); continue; }
      if (stock > 0 && !expiry) { fail('Expiry date is required when there is opening stock'); continue; }
      if (expiry && stock > 0 && expiry < now) { fail('Opening stock is already expired'); continue; }
      const key = pkey(name, data.strength, data.form);
      if (seen.has(key)) { fail('Already in your catalogue'); continue; }
      if (room <= 0) { fail('Plan medicine limit reached'); continue; }
      const barcode = data.barcode?.replace(/\s/g, '') || null;
      if (barcode && seenBarcodes.has(barcode)) { fail(`Barcode ${barcode} is already used`); continue; }

      if (dryRun) {
        // Validation only: report what would happen, write nothing
        preview.push({ line, name, strength: data.strength || null, form: data.form || null, openingStock: stock, mrp });
        seen.add(key);
        if (barcode) seenBarcodes.add(barcode);
        room -= 1;
        created.push(name);
        continue;
      }
      await prisma.$transaction(async (tx) => {
        const med = await tx.medicine.create({
          data: {
            productId: `MED-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
            branchId,
            productName: name,
            barcode,
            genericName: data.genericName || null,
            strength: data.strength || null,
            form: data.form || null,
            category: data.category || null,
            manufacturer: data.manufacturer || null,
            hsnCode: data.hsnCode || null,
            gstRate: gst,
            schedule: schedule as never,
            mrp, tradePrice: cost,
            instock: stock,
            batchNo: data.batchNo || null,
            expireDate: expiry,
            shortStock: data.shortStock ? Math.max(0, Math.floor(Number(data.shortStock))) || 10 : 10,
            reorderLevel: data.reorderLevel ? Math.max(0, Math.floor(Number(data.reorderLevel))) || null : null,
          },
        });
        if (stock > 0) {
          const b = await tx.medicineBatch.create({
            data: { medicineId: med.id, branchId, batchNo: data.batchNo || 'OPENING', expiryDate: expiry!, qty: stock, purchasePrice: cost, mrp },
          });
          await recordMovement(tx, {
            branchId, medicineId: med.id, batchId: b.id, type: 'IMPORT', qty: stock, unitCost: cost,
            refType: 'Import', refNo: req.file!.originalname, reason: 'Opening stock from import', userId: req.user!.userId,
          });
        }
      });
      seen.add(key);
      if (barcode) seenBarcodes.add(barcode);
      room -= 1;
      created.push(name);
    }

    if (dryRun) return res.json({ success: true, data: { dryRun: true, wouldCreate: created.length, skipped, total: rows.length, preview: preview.slice(0, 50) } });
    await writeAuditLog({ req, action: 'IMPORT', entity: 'Medicine', description: `Imported ${created.length} medicines from ${req.file.originalname} (${skipped.length} skipped)` });
    return res.json({ success: true, data: { created: created.length, skipped, total: rows.length } });
  } catch (err) {
    return next(err);
  }
};
