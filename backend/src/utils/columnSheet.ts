import type { Line } from './invoiceParser';
import { parseExpiry, parseDate, cleanBillName } from './invoiceParser';
import type { ReadBill } from './billReader';

/**
 * Distributor billing software exports invoices as CSV / Excel with a header
 * row naming every column (ProdName, BatchNo, Qty, Free, Rate, Mrp, Expiry,
 * IGstPer, HsnCode, FeedNo, NetAmt…), one row per product, the invoice fields
 * repeated on each row. Such files are read by column name, exactly — no
 * guessing columns from their position.
 */

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]/g, '');

// Header names seen in distributor exports, normalised (lower case, letters/digits only)
const ITEM_COLS = {
  name: ['prodname', 'productname', 'itemname', 'product', 'item', 'itemdescription', 'description', 'particulars', 'medicinename'],
  pack: ['packing', 'pack', 'packsize', 'unit', 'uom'],
  batchNo: ['batchno', 'batch', 'batchnumber', 'bno'],
  expiry: ['expiry', 'exp', 'expdate', 'expirydate'],
  qty: ['qty', 'quantity', 'billqty', 'billedqty'],
  freeQty: ['free', 'freeqty', 'schqty', 'freequantity'],
  rate: ['rate', 'ptr', 'purchaserate', 'prate', 'purrate'],
  mrp: ['mrp'],
  discountPercent: ['idisper', 'disper%', 'disc%', 'discount%', 'itemdisc%', 'discper'],
  gstPercent: ['igstper', 'gstper', 'gst%', 'gst', 'taxper', 'tax%', 'gstrate'],
  hsn: ['hsncode', 'hsn', 'hsnsac'],
  amount: ['provalue', 'amount', 'value', 'grossamount', 'taxablevalue'],
  manufacturer: ['mfgname', 'manufacturer', 'mfr', 'comname', 'company', 'mfg'],
} as const;

/** "DR.REDDYS**(RETOZ  ACE PROXYVON)" → "DR.REDDYS", "PFIZER ( CITRALKA ) ALPHA DIV" → "PFIZER ALPHA DIV" */
const cleanMfg = (s: string) => s.replace(/\*+/g, ' ').replace(/\([^)]*\)?/g, ' ').replace(/\s+/g, ' ').trim() || null;

/** A bill line as read from an export: also says who makes it */
export type SheetLine = ReadBill['items'][number] & { manufacturer?: string | null };

const BILL_COLS = {
  invoiceNo: ['feedno', 'invoiceno', 'invno', 'billno', 'billnumber', 'invoicenumber'],
  invoiceDate: ['feeddate', 'invoicedate', 'invdate', 'billdate'],
  supplierName: ['suppliername', 'supplier', 'distributor', 'distributorname', 'firmname', 'companyname'],
  supplierGstin: ['suppliergstin', 'gstin', 'gstno', 'suppliergstno'],
  billTotal: ['netamt', 'netamount', 'nettotal', 'grandtotal', 'billamount', 'invoiceamount', 'invoicetotal'],
  roundOff: ['rounding', 'roundoff', 'round'],
  billDiscountAmt: ['sumdis', 'cashdisc', 'cashdiscount', 'billdiscount', 'lessdisc'],
  billDiscountPct: ['disper'],
  subTotal: ['subtotal', 'grosstotal'],
} as const;

type Cols<T> = { [K in keyof T]?: number };

function locate<T extends Record<string, readonly string[]>>(header: string[], spec: T): Cols<T> {
  const out: Cols<T> = {};
  for (const key of Object.keys(spec) as (keyof T)[]) {
    const i = header.findIndex((h) => (spec[key] as readonly string[]).includes(h));
    if (i >= 0) out[key] = i;
  }
  return out;
}

const num = (s: string | undefined) => {
  if (s == null || !String(s).trim()) return null;
  const v = Number(String(s).replace(/,/g, '').trim());
  return Number.isFinite(v) ? v : null;
};

/** Rebuild the sheet's rows (cells by column) from the lines the sheet reader makes */
function rowsOf(lines: Line[]): string[][] {
  return lines.map((l) => {
    const row: string[] = [];
    for (const w of l.words) row[Math.round(w.x0 / 100) - 1] = w.text;
    return Array.from(row, (c) => c ?? '');
  });
}

/** Read a column-headed invoice export; null when the sheet is not one */
export function readColumnSheet(lines: Line[]): ReadBill | null {
  const rows = rowsOf(lines);
  // A data export starts with the header row, naming at least a product, quantity and rate
  // column. Sheets laid out like a printed bill (details above the table) go to the layout reader.
  const hi = 0;
  const top = locate((rows[0] ?? []).map(norm), ITEM_COLS);
  if (top.name == null || top.qty == null || top.rate == null) return null;
  const header = rows[hi].map(norm);
  const c = locate(header, ITEM_COLS);
  const b = locate(header, BILL_COLS);
  const cell = (r: string[], i: number | undefined) => (i == null ? '' : (r[i] ?? '').trim());

  const notes: string[] = [];
  const items: SheetLine[] = [];
  const body = rows.slice(hi + 1).filter((r) => cell(r, c.name) && num(cell(r, c.qty)) != null);
  body.forEach((r, k) => {
    const qty = num(cell(r, c.qty)) ?? 0;
    const rate = num(cell(r, c.rate)) ?? 0;
    const expRaw = cell(r, c.expiry);
    const expiry = expRaw ? parseExpiry(expRaw) : null;
    if (expRaw && !expiry) notes.push(`Line ${k + 1}: expiry "${expRaw}" not understood`);
    items.push({
      name: cleanBillName(cell(r, c.name)),
      pack: cell(r, c.pack) || null,
      hsn: cell(r, c.hsn) || null,
      batchNo: cell(r, c.batchNo) || null,
      expiry,
      qty,
      freeQty: num(cell(r, c.freeQty)) ?? 0,
      mrp: num(cell(r, c.mrp)),
      rate,
      discountPercent: num(cell(r, c.discountPercent)) ?? 0,
      gstPercent: num(cell(r, c.gstPercent)),
      amount: num(cell(r, c.amount)),
      manufacturer: cleanMfg(cell(r, c.manufacturer)),
    });
  });
  if (!items.length) return null;

  // Invoice fields repeat on every row: take them from the first product row
  const first = body[0];
  const dateRaw = cell(first, b.invoiceDate);
  const discAmt = num(cell(first, b.billDiscountAmt));
  const discPct = num(cell(first, b.billDiscountPct));
  const subTotal = num(cell(first, b.subTotal));
  const billDiscount = discAmt && discAmt > 0 ? discAmt
    : discPct && discPct > 0 && subTotal ? Math.round(subTotal * discPct) / 100 : null;
  const roundOff = num(cell(first, b.roundOff));

  return {
    supplierName: cell(first, b.supplierName) || null,
    supplierGstin: cell(first, b.supplierGstin) || null,
    invoiceNo: cell(first, b.invoiceNo) || null,
    invoiceDate: dateRaw ? parseDate(dateRaw) : null,
    items,
    billTotal: num(cell(first, b.billTotal)),
    billDiscount,
    roundOff: roundOff ? roundOff : null,
    notes: notes.length ? notes.join('; ') : null,
  };
}
