import Anthropic from '@anthropic-ai/sdk';
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import { z } from 'zod';
import { AppError } from '../middleware/error.middleware';

/**
 * Reads a distributor's purchase invoice (photo or PDF) with Claude and returns
 * structured line items. Needs ANTHROPIC_API_KEY (or another Anthropic
 * credential) on the server; BILL_READER_MODEL overrides the model.
 */

const BillItem = z.object({
  name: z.string().describe('Product name exactly as printed, including strength and pack, e.g. "DOLO 650 TAB 15S"'),
  pack: z.string().nullable().describe('Pack / unit as printed in the PACK column, e.g. "10s", "15S", "10ml", "60ML", "1s"'),
  hsn: z.string().nullable(),
  batchNo: z.string().nullable(),
  expiry: z.string().nullable().describe('Expiry as YYYY-MM (or YYYY-MM-DD if a day is printed)'),
  qty: z.number().describe('Billed quantity in the unit the bill uses (usually strips/packs)'),
  freeQty: z.number().describe('Free / scheme quantity, 0 if none'),
  mrp: z.number().nullable().describe('MRP per unit'),
  rate: z.number().describe('Purchase rate per unit before tax and discount (PTR)'),
  discountPercent: z.number().describe('Discount percent on the line, 0 if none'),
  gstPercent: z.number().nullable().describe('GST rate percent (CGST+SGST combined, or IGST)'),
  amount: z.number().nullable().describe('Line amount as printed'),
});

const BillSchema = z.object({
  supplierName: z.string().nullable(),
  supplierGstin: z.string().nullable(),
  invoiceNo: z.string().nullable(),
  invoiceDate: z.string().nullable().describe('YYYY-MM-DD'),
  items: z.array(BillItem),
  billTotal: z.number().nullable().describe('Grand total payable as printed'),
  billDiscount: z.number().nullable().describe('Discount on the whole invoice value, before GST ("Less Disc", "Cash Disc", "Spl Disc") as an amount; null if none'),
  roundOff: z.number().nullable().describe('Round off / rounding printed in the totals, with its sign (e.g. 0.29 or -0.40); null if none'),
  notes: z.string().nullable().describe('Anything unreadable or doubtful, in one or two short sentences'),
});

export type ReadBill = z.infer<typeof BillSchema>;

const PROMPT = `This is a purchase invoice from a pharmaceutical distributor to an Indian retail pharmacy.
Extract the supplier, invoice number and date, and every product line.

For each line:
- name: the product as printed, with strength and pack size.
- pack: the PACK / unit column as printed (10s, 15S, 10ml, 60ML…), null if there is none.
- qty and freeQty: billed quantity and free/scheme quantity in the unit the bill uses.
- rate: purchase rate (PTR) per unit before tax and discount; mrp: MRP per unit.
- expiry: convert formats like 08/27 or AUG-27 to 2027-08.
- gstPercent: total GST for the line (CGST + SGST, or IGST).
Skip subtotal, tax summary, round-off and footer rows as items — but read the invoice-level discount (billDiscount, an amount before GST) and the round off (roundOff, with its sign) from the totals.
Line qty may be a half pack (4.5); keep it as printed. If a value is not printed, use null (or 0 for freeQty and discountPercent).
Do not guess digits you cannot read; mention them in notes instead.`;

let client: Anthropic | null = null;
const getClient = () => (client ??= new Anthropic());

export const billReaderConfigured = () => !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN);

const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;

export async function readPurchaseBill(file: { buffer: Buffer; mimetype: string }): Promise<ReadBill> {
  if (!billReaderConfigured()) {
    throw new AppError(503, 'AI bill reading is not set up yet. Ask the administrator to add an Anthropic API key.');
  }

  const data = file.buffer.toString('base64');
  const source: Anthropic.Beta.BetaContentBlockParam = file.mimetype === 'application/pdf'
    ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data } }
    : { type: 'image', source: { type: 'base64', media_type: file.mimetype as (typeof IMAGE_TYPES)[number], data } };

  try {
    const response = await getClient().beta.messages.parse({
      model: process.env.BILL_READER_MODEL || 'claude-opus-5-5',
      max_tokens: 16000,
      // If the model declines, the API retries on a fallback model inside the same call
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      output_config: { effort: 'medium', format: betaZodOutputFormat(BillSchema) },
      messages: [{ role: 'user', content: [source, { type: 'text', text: PROMPT }] }],
    });

    if (response.stop_reason === 'refusal') throw new AppError(422, 'The bill could not be read. Try a clearer photo.');
    if (response.stop_reason === 'max_tokens') throw new AppError(422, 'This bill is too long to read in one go — photograph it page by page.');
    if (!response.parsed_output) throw new AppError(422, 'The bill could not be read. Try a clearer, well-lit photo.');
    return response.parsed_output;
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (err instanceof Anthropic.AuthenticationError) throw new AppError(503, 'AI bill reading is misconfigured (invalid API key).');
    if (err instanceof Anthropic.RateLimitError) throw new AppError(429, 'AI bill reading is busy — try again in a minute.');
    if (err instanceof Anthropic.BadRequestError) throw new AppError(422, 'This file could not be read. Upload a JPG/PNG photo or a PDF under 5 MB.');
    if (err instanceof Anthropic.APIError) throw new AppError(502, 'AI bill reading is temporarily unavailable.');
    throw err;
  }
}

/**
 * Bill-reading providers. The purchase module only talks to `chooseBillReader`,
 * so another OCR / document service can be added here without touching it.
 *  - local (free, on this server): Excel/CSV, PDF text layer, Tesseract OCR for photos/scans
 *  - anthropic (paid, optional): Claude reads photos better than OCR when a key is set
 * BILL_READER_PROVIDER=local forces the free reader even when a key exists.
 */
export interface BillReaderProvider {
  name: string;
  configured: () => boolean;
  read: (file: { buffer: Buffer; mimetype: string; originalname?: string }) => Promise<ReadBill>;
}

const anthropicReader: BillReaderProvider = { name: 'anthropic', configured: billReaderConfigured, read: readPurchaseBill };

export function chooseBillReader(file: { mimetype: string; originalname?: string }, opts: { aiAllowed?: boolean } = {}): BillReaderProvider {
  const pref = process.env.BILL_READER_PROVIDER || 'auto';
  const isPhoto = file.mimetype.startsWith('image/');
  const ai = billReaderConfigured() && opts.aiAllowed !== false;
  if ((pref === 'anthropic' && ai) || (pref === 'auto' && isPhoto && ai)) return anthropicReader;
  let method = 'local';
  return {
    get name() { return method; },
    configured: () => true,
    read: async (f) => {
      // Imported lazily so the API process never loads OCR itself
      const { readBillInWorker } = await import('./billWorkerClient');
      const r = await readBillInWorker(f);
      method = `local:${r.method}`;
      return r.bill;
    },
  };
}

/** Kept for callers that only ask "is bill reading available?" — the free reader always is */
export function billReader(): BillReaderProvider {
  return { name: 'auto', configured: () => true, read: (f) => chooseBillReader(f).read(f) };
}
