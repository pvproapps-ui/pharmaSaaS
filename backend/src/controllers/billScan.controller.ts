import { Response, NextFunction } from 'express';
import fs from 'fs/promises';
import path from 'path';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId } from '../utils/branch.utils';
import { writeAuditLog } from '../utils/audit.utils';
import { billReader, chooseBillReader, ReadBill } from '../utils/billReader';
import { rank } from '../utils/voiceNote.utils';
import { branchFeatures } from '../utils/entitlements';
import { searchNational, importNational, normDrug, correctBrandWords, productLabel } from '../utils/nationalDrugs';
import { adoptMasterProduct } from './catalog.controller';
import { cleanBillName } from '../utils/invoiceParser';

const norm = (s?: string | null) => (s ?? '').toLowerCase().replace(/[^a-z0-9]/g, '');
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Supplier bills are business records: kept outside the public uploads folder */
export const BILL_DIR = path.resolve(process.env.BILL_STORAGE_DIR || 'storage/bills');
const EXT: Record<string, string> = { 'text/csv': 'csv', 'application/vnd.ms-excel': 'xls', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx', 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

/** "2027-08" → last day of that month (medicines expire at month end) */
const expiryDate = (s?: string | null) => {
  if (!s) return null;
  const m = s.match(/^(\d{4})-(\d{2})(?:-(\d{2}))?$/);
  if (!m) return null;
  if (m[3]) return isNaN(new Date(`${m[1]}-${m[2]}-${m[3]}`).getTime()) ? null : `${m[1]}-${m[2]}-${m[3]}`;
  // Last day of the month, worked out in UTC so the server's timezone can't shift it a day
  const last = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
  return `${m[1]}-${m[2]}-${String(last).padStart(2, '0')}`;
};

/** Edit distance, for brand words misread by OCR ("GLYCIPHAGF") */
function editDistance(a: string, b: string): number {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  }
  return d[a.length][b.length];
}
// "TAB. DOLO 650" / "SYP CITRALKA": a form written first is not the brand
const LEADING_FORM = /^(tab|tabs|tablet|cap|caps|capsule|syp|syrup|susp|inj|injection|oint|ointment|cream|gel|drop|drops|lotion|powder|sachet|soap|shampoo)$/;
const brandWord = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').trim().split(/\s+/).find((w) => !LEADING_FORM.test(w)) ?? '';
/** The bill line and the product start with the same brand word (a letter or two off for longer words) */
function sameBrand(billName: string, productName: string): boolean {
  const a = brandWord(billName); const b = brandWord(productName);
  if (!a || !b) return false;
  if (a === b) return true;
  // "LUPITUS" for Lupituss, "GLYCIPHAGESR" for Glyciphage
  if (a.length >= 5 && b.length >= 5 && (a.startsWith(b) || b.startsWith(a))) return true;
  return Math.min(a.length, b.length) >= 5 && editDistance(a, b) <= (Math.min(a.length, b.length) >= 8 ? 2 : 1);
}

/** Dosage form named on a bill line, and how the national list words the same form */
const FORM_FAMILIES = {
  liquid: { bill: /\b(syp|syrup|susp|suspension|suspn|liquid|elixir|linctus|dry syp|ds syp)\b/i, national: /syrup|suspension|solution|elixir|linctus|liquid/i, form: 'Syrup' },
  tablet: { bill: /\b(tab|tabs|tablet|tablets)\b/i, national: /tablet/i, form: 'Tablet' },
  capsule: { bill: /\b(cap|caps|capsule|capsules)\b/i, national: /capsule/i, form: 'Capsule' },
  drops: { bill: /\b(drop|drops|dps)\b/i, national: /drops?\b/i, form: 'Drop' },
  cream: { bill: /\b(cream|crm)\b/i, national: /cream/i, form: 'Cream' },
  ointment: { bill: /\b(oint|ointment|gel)\b/i, national: /ointment|gel/i, form: 'Ointment' },
  injection: { bill: /\b(inj|injection|vial|amp)\b/i, national: /injection|infusion|vial|ampoule/i, form: 'Injection' },
  shampoo: { bill: /\bshampoo\b/i, national: /shampoo/i, form: 'Other' },
} as const;
type FormFamily = keyof typeof FORM_FAMILIES;
/** The one form a bill line names ("SYP", "TAB"…); null when none or several */
const billForm = (name: string): FormFamily | null => {
  const hits = (Object.keys(FORM_FAMILIES) as FormFamily[]).filter((f) => FORM_FAMILIES[f].bill.test(name));
  return hits.length === 1 ? hits[0] : null;
};
const formFromName = (name: string) => { const f = billForm(name); return f ? FORM_FAMILIES[f].form : null; };

/** Bill name → national search words: pack counts ("10s", "15'S", "1s") and box words dropped */
const nationalQuery = (name: string) => name.replace(/\(\s*\d+(\.\d+)?\s*(gm|g|ml|s|'s)\s*\)/gi, ' ').replace(/\b\d+\s*'?s\b/gi, ' ').replace(/\b\d+(\.\d+)?\s*ml\b/gi, ' ').replace(/\b(strip|strips|box|nos|pcs)\b/gi, ' ').replace(/[^a-z0-9.%/ +-]/gi, ' ').replace(/\s+/g, ' ').trim();
const firstWord = (s: string) => normDrug(s).trim().split(' ')[0] ?? '';

/** GET /purchases/scan-bill/status — is bill reading available? */
export const scanStatus = (_req: AuthRequest, res: Response) => {
  let enabled = false;
  try { enabled = billReader().configured(); } catch { /* unknown provider */ }
  return res.json({ success: true, data: { enabled } });
};

/** Checks on what was read; nothing is posted automatically, these guide the review */
function validateBill(bill: ReadBill, opts: { duplicateOf: string | null }) {
  const warnings: { level: 'error' | 'warning'; line?: number; message: string }[] = [];
  if (opts.duplicateOf) warnings.push({ level: 'error', message: `Invoice ${bill.invoiceNo} from this supplier is already entered (${opts.duplicateOf}).` });
  if (!bill.invoiceNo) warnings.push({ level: 'warning', message: 'No invoice number could be read.' });
  let computed = 0;
  bill.items.forEach((it, i) => {
    const line = i + 1;
    const net = it.qty * it.rate * (1 - (it.discountPercent || 0) / 100);
    const gross = net * (1 + (it.gstPercent ?? 0) / 100);
    computed += gross;
    if (it.amount != null && it.amount > 0 && Math.abs(gross - it.amount) > Math.max(1, it.amount * 0.02) && Math.abs(net - it.amount) > Math.max(1, it.amount * 0.02)) {
      warnings.push({ level: 'warning', line, message: `Line ${line} (${it.name}): qty × rate does not match the printed amount ${it.amount} (worked out ${r2(net)} before / ${r2(gross)} after GST).` });
    }
    if (it.qty <= 0) warnings.push({ level: 'error', line, message: `Line ${line} (${it.name}): quantity is ${it.qty}.` });
    if (it.mrp != null && it.rate > it.mrp) warnings.push({ level: 'warning', line, message: `Line ${line} (${it.name}): purchase rate ${it.rate} is above MRP ${it.mrp}.` });
    if (!it.batchNo) warnings.push({ level: 'warning', line, message: `Line ${line} (${it.name}): no batch number — needed for recalls.` });
    const exp = expiryDate(it.expiry);
    if (!exp) warnings.push({ level: 'warning', line, message: `Line ${line} (${it.name}): no expiry date read.` });
    else if (new Date(exp) < new Date()) warnings.push({ level: 'error', line, message: `Line ${line} (${it.name}): expiry ${exp} is already past.` });
    else if (new Date(exp).getTime() - Date.now() < 90 * 86400000) warnings.push({ level: 'warning', line, message: `Line ${line} (${it.name}): short expiry ${exp} (under 90 days).` });
  });
  // Invoice discount comes off the value before GST, then the bill's round off
  const netSum = bill.items.reduce((t, it) => t + it.qty * it.rate * (1 - (it.discountPercent || 0) / 100), 0);
  const disc = bill.billDiscount && netSum > 0 ? Math.min(bill.billDiscount, netSum) : 0;
  if (disc) computed = computed * (1 - disc / netSum);
  computed += bill.roundOff ?? 0;
  if (bill.billTotal != null && bill.billTotal > 0 && Math.abs(computed - bill.billTotal) > Math.max(2, bill.billTotal * 0.01)) {
    warnings.push({ level: 'warning', message: `Lines add up to ${r2(computed)}${disc ? ` after the invoice discount of ${disc}` : ''} but the bill total reads ${bill.billTotal} — check for missed lines, the invoice discount or round off.` });
  }
  return warnings;
}

/**
 * POST /purchases/scan-bill — read a supplier bill, keep the file, and return a
 * purchase draft matched to this branch's supplier and medicines with
 * validation warnings. Nothing is posted: the user reviews and saves.
 */
export const scanBill = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    if (!req.file) return next(new AppError(400, 'Attach a photo, PDF or Excel/CSV of the bill'));
    // The paid AI reader only for plans that include it; everyone gets the free reader
    const features = await branchFeatures(branchId);
    const provider = chooseBillReader(req.file, { aiAllowed: features === 'all' || features.has('ai_bill_reading') });

    // Keep the source document whatever happens next
    const scan = await prisma.billScan.create({ data: { branchId, userId: req.user!.userId, filePath: '', mimeType: req.file.mimetype, provider: provider.name, status: 'READING' } });
    const rel = path.join(branchId, `${scan.id}.${EXT[req.file.mimetype] ?? 'bin'}`);
    await fs.mkdir(path.join(BILL_DIR, branchId), { recursive: true });
    await fs.writeFile(path.join(BILL_DIR, rel), req.file.buffer);
    await prisma.billScan.update({ where: { id: scan.id }, data: { filePath: rel } });

    let bill: ReadBill;
    try {
      bill = await provider.read(req.file);
      await prisma.billScan.update({ where: { id: scan.id }, data: { provider: provider.name } });
    } catch (e) {
      // A failed read is recorded as failed — never as a purchase
      await prisma.billScan.update({ where: { id: scan.id }, data: { status: 'FAILED', error: (e as Error).message.slice(0, 500) } });
      throw e;
    }

    const [suppliers, catalog] = await Promise.all([
      prisma.supplier.findMany({ where: { branchId }, select: { id: true, name: true, gstNumber: true } }),
      prisma.medicine.findMany({
        where: { branchId, isActive: true },
        select: { id: true, productName: true, genericName: true, strength: true, form: true, mrp: true, instock: true, schedule: true, tradePrice: true, gstRate: true, hsnCode: true },
      }),
    ]);

    // Supplier: GSTIN is exact; otherwise a close name match
    const supplier = (bill.supplierGstin && suppliers.find((s) => norm(s.gstNumber) === norm(bill.supplierGstin)))
      || suppliers.find((s) => norm(s.name) && norm(bill.supplierName).includes(norm(s.name)))
      || suppliers.find((s) => norm(bill.supplierName) && norm(s.name).includes(norm(bill.supplierName)))
      // Not on the bill (a CSV export names only the buyer): the supplier picked on the purchase form
      || (!bill.supplierName && !bill.supplierGstin && req.body?.supplierId ? suppliers.find((s) => s.id === String(req.body.supplierId)) : undefined)
      || null;

    // How this supplier named our products on earlier bills
    const learned = supplier ? await prisma.supplierProduct.findMany({ where: { supplierId: supplier.id }, select: { medicineId: true, billName: true, supplierCode: true } }) : [];
    const catalogById = new Map(catalog.map((m) => [m.id, m]));

    // "FRANC 0.0 GLYCIPHAGE TAB": the MFG and DIS% columns read into the name
    bill.items.forEach((it) => { it.name = cleanBillName(it.name); });
    // The bill-to box names this pharmacy: never take it for the supplier
    const branchName = (await prisma.branch.findUnique({ where: { id: branchId }, select: { name: true } }))?.name ?? '';
    const words2 = (t: string) => t.toLowerCase().replace(/[^a-z ]/g, ' ').split(/\s+/).filter((w) => w.length > 2).slice(0, 2).join(' ');
    if (bill.supplierName && branchName && words2(bill.supplierName) && words2(bill.supplierName) === words2(branchName)) bill.supplierName = null;
    const items = bill.items.map((it) => {
      const known = learned.find((l) => l.billName && l.billName === norm(it.name));
      if (known && catalogById.has(known.medicineId)) {
        const m = catalogById.get(known.medicineId)!;
        return { ...it, expiry: expiryDate(it.expiry), match: { ...m, score: 1, mrp: Number(m.mrp), learned: true }, alternatives: [] };
      }
      // Strip pack-size noise ("15S", "10'S", "TAB") that isn't in catalogue names
      const query = it.name.replace(/\b\d+\s*'?s\b/gi, ' ').replace(/\b(tab|tabs|cap|caps|strip|strips)\b/gi, ' ');
      // Never a different brand: "ZEDEX PLUS SYP" is not RELENT PLUS SYP, however many words they share
      const ranked = rank(query, catalog).filter((c) => sameBrand(it.name, c.productName));
      const top = ranked[0];
      const confident = top && top.score >= 0.7 && (!ranked[1] || top.score - ranked[1].score >= 0.05 || top.score >= 0.95);
      return {
        ...it,
        expiry: expiryDate(it.expiry),
        match: confident ? { ...top, mrp: Number(top.mrp), learned: false } : null,
        alternatives: ranked.slice(confident ? 1 : 0, 5).map((a) => ({ ...a, mrp: Number(a.mrp) })),
      };
    });

    // Same brand in two strengths ("BANDY PLUS 12 TAB" and a bare "BANDY PLUS TAB" on one bill): once
    // the line naming a strength has taken its medicine, the bare line gets the one left over
    const taken = () => new Set(items.filter((i) => i.match).map((i) => i.match!.id));
    for (const it of items) {
      if (it.match || !it.alternatives.length) continue;
      const best = it.alternatives[0].score;
      if (best < 0.7) continue;
      const used = taken();
      const close = it.alternatives.filter((a) => a.score >= best - 0.05);
      const left = close.filter((a) => !used.has(a.id));
      if (close.length > 1 && left.length === 1) {
        Object.assign(it, { match: { ...left[0], learned: false }, alternatives: it.alternatives.filter((a) => a.id !== left[0].id) });
      }
    }

    // Lines not in this pharmacy's list: when exactly one medicine in the national drug list fits
    // every word of the bill name (same brand word), add it to the Product Master and this list
    const limitWarnings: { level: 'error' | 'warning'; line?: number; message: string }[] = [];
    const medSelect = { id: true, productName: true, genericName: true, strength: true, form: true, mrp: true, instock: true, schedule: true, tradePrice: true, gstRate: true, hsnCode: true } as const;
    const autoAdded: { line: number; billName: string; medicineName: string; source: 'national' | 'new' }[] = [];
    const unmatched = items.filter((it) => !it.match);
    if (unmatched.length) {
      const sub = await prisma.branchSubscription.findFirst({ where: { branchId }, orderBy: { endDate: 'desc' }, include: { plan: { select: { maxMedicines: true } } } });
      let room = sub?.plan.maxMedicines ? sub.plan.maxMedicines - await prisma.medicine.count({ where: { branchId } }) : Infinity;
      for (const it of unmatched) {
        const q0 = nationalQuery(it.name);
        if (q0.length < 3) continue;
        // Same brand word exactly ("Dolo", not "Dolopar"), and only one such medicine
        const unique = async (q: string) => {
          const found = await searchNational(q, 50).catch(() => null);
          if (!found || found.total > 50) return null;
          const qWords = normDrug(q).trim().split(' ');
          // A lone letter on the bill belongs to the brand ("MAXTRA P" is not Maxtra, "CLOBETAMIL G"
          // is not Clobetamil) — except a last letter, usually a cut-off "TAB"
          const loneLetters = qWords.slice(0, -1).filter((w) => /^[a-z]$/.test(w));
          const brandWords = (h: (typeof found.results)[number]) => normDrug(h.brandName).trim().split(' ');
          // A syrup line is never a tablet of the same brand
          const family = billForm(it.name);
          const results = family ? found.results.filter((h) => FORM_FAMILIES[family].national.test(h.medicineName)) : found.results;
          const exact = results.filter((h) => {
            const bw = brandWords(h);
            // every word of the brand is on the bill line ("Almox C" is not "ALMOX 250MG CAPS")
            return bw[0] === qWords[0] && bw.every((w) => qWords.includes(w)) && loneLetters.every((w) => bw.includes(w));
          });
          // A one-letter abbreviation of a brand word: "ZEDEX P" for Zedex Plus — each brand word is on
          // the bill or starts with a lone letter the bill shows, and every lone letter is used once
          const abbreviated = exact.length ? [] : results.filter((h) => {
            const bw = brandWords(h);
            if (bw[0] !== qWords[0]) return false;
            const letters = [...loneLetters];
            for (const w of bw.slice(1)) {
              if (qWords.includes(w)) continue;
              const k = letters.indexOf(w[0]);
              if (k < 0 || w.length < 2) return false;
              letters.splice(k, 1);
            }
            return letters.length === 0 && bw.length > 1;
          });
          const same = exact.length ? exact : abbreviated;
          if (same.length === 1) return same[0];
          // Several strengths: drop the ones another line of this bill already took
          const usedNames = new Set(items.filter((i) => i !== it && i.match).map((i) => i.match!.productName.toLowerCase()));
          const left = same.filter((h) => !usedNames.has(productLabel(h).toLowerCase()));
          return same.length > 1 && left.length === 1 ? left[0] : null;
        };
        // A photo misread ("GLYCIPHAGESR") gets one more try with the brand word corrected; a vitamin
        // code ("ULTRA D3", "NEUROBION B12") one more with the number dropped, as the list names it ("Ultra-D")
        const fixed = correctBrandWords(q0);
        const vitamin = q0.replace(/\b([a-z])\d{1,2}\b/gi, '$1');
        const hit = (await unique(q0)) ?? (fixed ? await unique(fixed) : null) ?? (vitamin !== q0 ? await unique(vitamin) : null);
        if (!hit) {
          // For the picker: brand and the words after it ("bandy plus", "glyciphage sr"), misreads corrected
          const words = (fixed ?? q0).toLowerCase().replace(/\b([a-z])\d{1,2}\b/g, '$1').split(' ');
          const hint = [words[0], ...words.slice(1).filter((w, i, a) => /^[a-z]+$/.test(w) && a.slice(0, i).every((x) => /^[a-z]+$/.test(x)))].slice(0, 2).join(' ');
          Object.assign(it, { searchHint: hint });
          continue;
        }
        try {
          const r = await importNational(prisma, [hit]);
          const productId = (r.added[0] ?? r.existing[0])?.productId;
          if (!productId) continue;
          const already = await prisma.medicine.findFirst({ where: { branchId, masterProductId: productId }, select: { id: true } });
          if (!already && room <= 0) { limitWarnings.push({ level: 'warning', message: `Plan medicine limit reached — “${it.name}” was not added automatically.` }); continue; }
          const a = await prisma.$transaction((tx) => adoptMasterProduct(tx, branchId, productId));
          if (a.created) room -= 1;
          const m = await prisma.medicine.findFirst({ where: { id: a.medicine.id, branchId, isActive: true }, select: medSelect });
          if (!m) continue;
          Object.assign(it, { match: { ...m, score: 1, mrp: Number(m.mrp), learned: false, autoAdded: a.created }, alternatives: [] });
          autoAdded.push({ line: items.indexOf(it) + 1, billName: it.name, medicineName: m.productName, source: 'national' });
        } catch { /* left for the user to pick */ }
      }
      // A spreadsheet export names every product exactly: whatever is still unknown becomes a new product
      // straight from the bill. Not for photos — a misread name would become a junk product. A line that
      // sits between two products already in the list is left for the user, so nothing is added twice.
      if (provider.name === 'local:sheet') {
        for (const it of items.filter((x) => !x.match)) {
          if (it.alternatives.some((a) => a.score >= 0.7)) continue;
          if (room <= 0) { limitWarnings.push({ level: 'warning', message: `Plan medicine limit reached — “${it.name}” was not added automatically.` }); continue; }
          const name = it.name.replace(/\(\s*\d+(\.\d+)?\s*(ml|gm|g|s)\s*\)/gi, ' ').replace(/[.\s]+$/, '').replace(/\s+/g, ' ').trim();
          if (name.length < 3) continue;
          try {
            const m = await prisma.$transaction(async (tx) => {
              const same = await tx.medicine.findFirst({ where: { branchId, isActive: true, productName: { equals: name, mode: 'insensitive' } }, select: medSelect });
              if (same) return { med: same, created: false };
              const med = await tx.medicine.create({
                data: {
                  productId: `MED-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`,
                  branchId, productName: name, form: formFromName(name), packSize: it.pack ? String(it.pack).slice(0, 30) : null,
                  tradePrice: it.rate || 0, mrp: it.mrp || 0, hsnCode: it.hsn || null, gstRate: it.gstPercent ?? null,
                  manufacturer: (it as { manufacturer?: string | null }).manufacturer?.slice(0, 120) || null,
                  supplierId: supplier?.id ?? null, instock: 0,
                },
                select: medSelect,
              });
              return { med, created: true };
            });
            if (m.created) room -= 1;
            Object.assign(it, { match: { ...m.med, score: 1, mrp: Number(m.med.mrp), learned: false, autoAdded: m.created }, alternatives: [] });
            autoAdded.push({ line: items.indexOf(it) + 1, billName: it.name, medicineName: m.med.productName, source: 'new' });
          } catch { /* left for the user to pick */ }
        }
      }
      const fromNational = autoAdded.filter((a) => a.source === 'national');
      const created = autoAdded.filter((a) => a.source === 'new');
      if (fromNational.length) await writeAuditLog({ req, action: 'IMPORT', entity: 'Medicine', description: `${fromNational.length} medicines added from the national drug list while reading a supplier bill: ${fromNational.map((x) => x.medicineName).join(', ')}` });
      if (created.length) await writeAuditLog({ req, action: 'CREATE', entity: 'Medicine', description: `${created.length} new medicines created from a supplier spreadsheet bill: ${created.map((x) => x.medicineName).join(', ')}` });
    }

    const dup = supplier && bill.invoiceNo ? await prisma.purchase.findFirst({ where: { branchId, supplierId: supplier.id, invoiceNo: bill.invoiceNo }, select: { purchaseId: true } }) : null;
    const warnings = [...validateBill(bill, { duplicateOf: dup?.purchaseId ?? null }), ...limitWarnings];
    items.forEach((it, i) => { if (!it.match) warnings.push({ level: 'warning', line: i + 1, message: `Line ${i + 1} (${it.name}): no confident match in your medicines — pick one or add it.` }); });

    await prisma.billScan.update({ where: { id: scan.id }, data: { status: 'READ', result: bill as unknown as Prisma.InputJsonValue, warnings: warnings as unknown as Prisma.InputJsonValue } });
    await writeAuditLog({ req, action: 'IMPORT', entity: 'BillScan', entityId: scan.id, description: `Supplier bill read: ${bill.invoiceNo ?? 'no invoice no.'} from ${bill.supplierName ?? 'unknown supplier'} (${items.length} lines, ${items.filter((i) => i.match).length} matched, ${warnings.length} warnings)` });

    return res.json({
      success: true,
      data: {
        scanId: scan.id,
        supplier: supplier ?? null,
        supplierName: bill.supplierName,
        supplierGstin: bill.supplierGstin,
        invoiceNo: bill.invoiceNo,
        invoiceDate: bill.invoiceDate,
        billTotal: bill.billTotal,
        billDiscount: bill.billDiscount ?? null,
        roundOff: bill.roundOff ?? null,
        notes: bill.notes,
        items,
        autoAdded,
        warnings,
        blocking: warnings.some((w) => w.level === 'error'),
        // How it was read: exact (PDF text / spreadsheet), OCR (check every line) or AI
        method: provider.name,
      },
    });
  } catch (err) {
    return next(err);
  }
};

/** GET /purchases/scans — recent scanned bills and what became of them */
export const listScans = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const rows = await prisma.billScan.findMany({ where: { branchId }, orderBy: { createdAt: 'desc' }, take: 100, select: { id: true, status: true, provider: true, error: true, purchaseId: true, createdAt: true, mimeType: true, result: true } });
    return res.json({
      success: true,
      data: rows.map(({ result, ...r }) => {
        const b = result as { invoiceNo?: string; supplierName?: string; items?: unknown[] } | null;
        return { ...r, invoiceNo: b?.invoiceNo ?? null, supplierName: b?.supplierName ?? null, lines: b?.items?.length ?? 0 };
      }),
    });
  } catch (err) {
    return next(err);
  }
};

/** GET /purchases/scans/:id/file — the original bill (signed-in users of this branch only) */
export const scanFile = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const s = await prisma.billScan.findFirst({ where: { id: req.params.id, branchId } });
    if (!s || !s.filePath) return next(new AppError(404, 'Bill not found'));
    const full = path.resolve(BILL_DIR, s.filePath);
    if (!full.startsWith(BILL_DIR + path.sep)) return next(new AppError(404, 'Bill not found'));
    res.setHeader('Content-Type', s.mimeType);
    res.setHeader('Content-Disposition', `inline; filename="bill-${s.id}.${EXT[s.mimeType] ?? 'bin'}"`);
    res.setHeader('Cache-Control', 'private, no-store');
    return res.send(await fs.readFile(full));
  } catch (err) {
    return next(err);
  }
};
