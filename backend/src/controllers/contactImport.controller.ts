import { Response, NextFunction } from 'express';
import ExcelJS from 'exceljs';
import { Readable } from 'stream';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId } from '../utils/branch.utils';
import { writeAuditLog } from '../utils/audit.utils';
import { cellText } from './import.controller';

/**
 * Supplier and customer import from CSV/XLSX for pharmacies moving from another
 * system. ?dryRun=true checks every row and writes nothing. Rows that fail are
 * listed with the reason — never silently dropped — and duplicates are skipped.
 */
type Kind = 'suppliers' | 'customers';
const FIELDS: Record<Kind, Record<string, string>> = {
  suppliers: { name: 'name', suppliername: 'name', phone: 'phone', mobile: 'phone', contact: 'phone', email: 'email', gstin: 'gstNumber', gst: 'gstNumber', gstnumber: 'gstNumber', address: 'address', leadtimedays: 'leadTimeDays', leadtime: 'leadTimeDays', returndays: 'returnPolicyDays', expiryreturndays: 'returnPolicyDays' },
  customers: { name: 'name', customername: 'name', phone: 'contact', mobile: 'contact', contact: 'contact', email: 'email', address: 'address', gstin: 'gstNumber', gst: 'gstNumber', type: 'type', openingdue: 'openingDue', due: 'openingDue', balance: 'openingDue', whatsappconsent: 'whatsappOptIn', whatsapp: 'whatsappOptIn' },
};
const digits = (s?: string) => (s ?? '').replace(/\D/g, '').replace(/^0+/, '').slice(-10);
const yes = (s?: string) => /^(y|yes|true|1|agreed)$/i.test((s ?? '').trim());

async function readRows(file: Express.Multer.File, kind: Kind) {
  const wb = new ExcelJS.Workbook();
  const ws = /\.csv$/i.test(file.originalname) ? await wb.csv.read(Readable.from(file.buffer)) : (await wb.xlsx.load(file.buffer as unknown as ArrayBuffer), wb.worksheets[0]);
  if (!ws) throw new AppError(400, 'The file has no worksheet');
  const map = new Map<number, string>();
  ws.getRow(1).eachCell((c, col) => { const k = FIELDS[kind][cellText(c.value).toLowerCase().replace(/[^a-z]/g, '')]; if (k) map.set(col, k); });
  if (![...map.values()].includes('name')) throw new AppError(400, 'Missing column: Name');
  const rows: { line: number; d: Record<string, string> }[] = [];
  ws.eachRow((row, line) => {
    if (line === 1) return;
    const d: Record<string, string> = {};
    map.forEach((k, col) => { d[k] = cellText(row.getCell(col).value); });
    if (Object.values(d).some(Boolean)) rows.push({ line, d });
  });
  if (rows.length > 5000) throw new AppError(400, 'Import at most 5,000 rows at a time');
  return rows;
}

/** POST /suppliers/import and /customers/import (multipart field "file", ?dryRun=true) */
export const importContacts = (kind: Kind) => async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    if (!req.file) return next(new AppError(400, 'Attach a .csv or .xlsx file'));
    const dryRun = req.query.dryRun === 'true';
    const rows = await readRows(req.file, kind);
    const skipped: { line: number; name: string; reason: string }[] = [];
    const ok: { line: number; d: Record<string, string> }[] = [];

    const existing = kind === 'suppliers'
      ? (await prisma.supplier.findMany({ where: { branchId }, select: { name: true, gstNumber: true } })).map((s) => [s.name.toLowerCase().trim(), (s.gstNumber ?? '').toUpperCase()])
      : (await prisma.customer.findMany({ where: { branchId }, select: { name: true, contact: true } })).map((c) => [c.name.toLowerCase().trim(), digits(c.contact ?? '')]);
    const names = new Set(existing.map((e) => e[0]));
    const keys = new Set(existing.map((e) => e[1]).filter(Boolean));

    for (const { line, d } of rows) {
      const name = (d.name ?? '').trim();
      const fail = (reason: string) => skipped.push({ line, name: name || '(blank)', reason });
      if (!name) { fail('Name is empty'); continue; }
      if (d.email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(d.email)) { fail('Email is not valid'); continue; }
      if (d.gstNumber && !/^[0-9]{2}[A-Z0-9]{13}$/i.test(d.gstNumber.trim())) { fail('GSTIN must be 15 characters'); continue; }
      if (kind === 'suppliers') {
        const g = (d.gstNumber ?? '').toUpperCase().trim();
        if ((g && keys.has(g)) || names.has(name.toLowerCase())) { fail('Supplier already exists'); continue; }
        const badNumber = ['leadTimeDays', 'returnPolicyDays'].find((f) => d[f] && !(Number(d[f]) >= 0));
        if (badNumber) { fail(`${badNumber === 'leadTimeDays' ? 'Lead time' : 'Return days'} must be a number`); continue; }
        if (g) keys.add(g);
      } else {
        const p = digits(d.contact);
        if (d.contact && p.length !== 10) { fail('Phone must have 10 digits'); continue; }
        // A person is identified by phone; same name with a different phone is a different customer
        if (p ? keys.has(p) : names.has(name.toLowerCase())) { fail('Customer already exists'); continue; }
        if (d.openingDue && !(Number(d.openingDue) >= 0)) { fail('Opening due must be 0 or more'); continue; }
        if (d.type && !/^(regular|wholesale)$/i.test(d.type)) { fail('Type must be Regular or Wholesale'); continue; }
        if (p) keys.add(p);
      }
      names.add(name.toLowerCase());
      ok.push({ line, d });
    }

    if (dryRun) return res.json({ success: true, data: { dryRun: true, wouldCreate: ok.length, skipped, total: rows.length, preview: ok.slice(0, 50).map((r) => ({ line: r.line, ...r.d })) } });

    let created = 0;
    for (const { d } of ok) {
      const stamp = `${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
      if (kind === 'suppliers') {
        await prisma.$transaction(async (tx) => {
          const s = await tx.supplier.create({ data: {
            supplierId: `SUP-${stamp}`, branchId, name: d.name.trim(), phone: d.phone || null, email: d.email || null, address: d.address || null,
            gstNumber: d.gstNumber ? d.gstNumber.toUpperCase().trim() : null,
            leadTimeDays: d.leadTimeDays ? Math.floor(Number(d.leadTimeDays)) : null, returnPolicyDays: d.returnPolicyDays ? Math.floor(Number(d.returnPolicyDays)) : null,
          } });
          await tx.supplierLedger.create({ data: { supplierId: s.id } });
        });
      } else {
        const due = Math.round((Number(d.openingDue) || 0) * 100) / 100;
        await prisma.$transaction(async (tx) => {
          const c = await tx.customer.create({ data: {
            customerId: `CUS-${stamp}`, branchId, name: d.name.trim(), contact: d.contact || null, email: d.email || null, address: d.address || null,
            gstNumber: d.gstNumber ? d.gstNumber.toUpperCase().trim() : null, stateCode: d.gstNumber ? d.gstNumber.slice(0, 2) : null,
            type: /^wholesale$/i.test(d.type ?? '') ? 'WHOLESALE' : 'REGULAR',
            ...(yes(d.whatsappOptIn) ? { whatsappOptIn: true, consentUpdatedAt: new Date(), consentSource: `Imported from ${req.file!.originalname}` } : {}),
            note: due > 0 ? 'Opening balance brought forward at import' : null,
          } });
          // Credit carried over from the old system
          await tx.customerLedger.create({ data: { customerId: c.id, totalBalance: due, totalDue: due } });
        });
      }
      created += 1;
    }
    await writeAuditLog({ req, action: 'IMPORT', entity: kind === 'suppliers' ? 'Supplier' : 'Customer', description: `Imported ${created} ${kind} from ${req.file.originalname} (${skipped.length} skipped)` });
    return res.json({ success: true, data: { created, skipped, total: rows.length } });
  } catch (err) {
    return next(err);
  }
};
