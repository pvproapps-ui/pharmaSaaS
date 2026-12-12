import { readColumnSheet } from './columnSheet';
import path from 'path';
import ExcelJS from 'exceljs';
import { Readable } from 'stream';
import { AppError } from '../middleware/error.middleware';
import { parseInvoice, toLines, Word, Line } from './invoiceParser';
import type { ReadBill } from './billReader';
import { ruledTable, Column } from './ruledTable';

/**
 * Free, on-server bill reading (no AI service):
 *  - PDFs from billing software: their text layer is read exactly (pdf.js)
 *  - photos and scanned PDFs: Tesseract OCR (bundled English data, nothing downloaded)
 *  - Excel/CSV exports: read cell by cell
 * then parsed by utils/invoiceParser.
 */

// pdf.js ships as an ES module; load it without the TypeScript → require() rewrite
const importESM = new Function('s', 'return import(s)') as (s: string) => Promise<unknown>;

type PdfJs = typeof import('pdfjs-dist');
let pdfjs: Promise<PdfJs> | null = null;
const loadPdfJs = () => (pdfjs ??= importESM('pdfjs-dist/legacy/build/pdf.mjs') as Promise<PdfJs>);

/** Text items with positions from every page; page n is stacked under page n−1 */
async function pdfWords(buffer: Buffer): Promise<{ words: Word[]; pages: number; textChars: number }> {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, isEvalSupported: false }).promise;
  const words: Word[] = [];
  let offset = 0;
  let textChars = 0;
  for (let p = 1; p <= Math.min(doc.numPages, 10); p++) {
    const page = await doc.getPage(p);
    const vp = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    for (const it of content.items as { str: string; transform: number[]; width: number; height: number }[]) {
      if (!it.str?.trim()) continue;
      textChars += it.str.trim().length;
      const x = it.transform[4];
      const h = Math.abs(it.transform[3]) || it.height || 8;
      const yTop = offset + (vp.height - it.transform[5]) - h;
      // One text item can hold several words: split, spreading the width by character count
      const parts = it.str.split(/(\s+)/);
      const per = it.str.length ? it.width / it.str.length : 0;
      let cx = x;
      for (const part of parts) {
        if (part.trim()) words.push({ text: part, x0: cx, x1: cx + part.length * per, y0: yTop, y1: yTop + h });
        cx += part.length * per;
      }
    }
    offset += vp.height + 40;
  }
  await doc.destroy();
  return { words, pages: doc.numPages, textChars };
}

/**
 * Scanned PDFs are photos wrapped in a PDF: take the largest embedded image of
 * each page (decoded by pdf.js itself — no native canvas, which can crash).
 */
async function pdfPageImages(buffer: Buffer): Promise<Buffer[]> {
  const lib = await loadPdfJs();
  const sharp = (await import('sharp')).default;
  const doc = await lib.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false }).promise;
  const out: Buffer[] = [];
  for (let p = 1; p <= Math.min(doc.numPages, 5); p++) {
    const page = await doc.getPage(p);
    const ops = await page.getOperatorList();
    let best: { width: number; height: number; data: Uint8ClampedArray; kind: number } | null = null;
    for (let k = 0; k < ops.fnArray.length; k++) {
      if (ops.fnArray[k] !== lib.OPS.paintImageXObject) continue;
      const name = ops.argsArray[k][0] as string;
      const img = await new Promise<{ width: number; height: number; data: Uint8ClampedArray; kind: number } | null>((resolve) => {
        const objs = name.startsWith('g_') ? page.commonObjs : page.objs;
        try { objs.get(name, (o: unknown) => resolve(o as never)); } catch { resolve(null); }
      });
      if (img?.data && (!best || img.width * img.height > best.width * best.height)) best = img;
    }
    if (!best) continue;
    // pdf.js image kinds: 1 = 1-bit grey, 2 = RGB, 3 = RGBA
    const channels = best.kind === 3 ? 4 : best.kind === 2 ? 3 : 0;
    if (!channels) continue;
    out.push(await sharp(Buffer.from(best.data.buffer, best.data.byteOffset, best.data.byteLength), { raw: { width: best.width, height: best.height, channels } }).png().toBuffer());
  }
  await doc.destroy();
  if (!out.length) throw new AppError(422, 'This PDF has no readable text or images — upload the original PDF or a photo');
  return out;
}

// One OCR worker for the whole server, used one bill at a time
type TWorker = Awaited<ReturnType<typeof import('tesseract.js')['createWorker']>>;
let worker: Promise<TWorker> | null = null;
let queue: Promise<unknown> = Promise.resolve();
async function getWorker() {
  worker ??= (async () => {
    const { createWorker } = await import('tesseract.js');
    const langPath = path.dirname(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'));
    const w = await createWorker('eng', 1, { langPath, cacheMethod: 'none', gzip: true });
    // Treat the page as one block and keep column spacing
    await w.setParameters({ tessedit_pageseg_mode: '6' as never, preserve_interword_spaces: '1', user_defined_dpi: '300' });
    return w;
  })().catch((e) => { worker = null; throw e; });
  return worker;
}

/** Stop the OCR engine (tests; the bill-reader child process keeps it warm) */
export async function shutdownOcr() {
  const w = worker;
  worker = null;
  if (w) await (await w).terminate();
}

/**
 * How far a phone photo is tilted: the angle at which the rows of ink line up
 * best (projection profile over −5°…5°). A 2° tilt is enough to mix table rows.
 */
export async function estimateSkew(image: Buffer): Promise<number> {
  const sharp = (await import('sharp')).default;
  const { data, info } = await sharp(image).rotate().grayscale().resize({ width: 1000 }).normalize().threshold(140).negate().raw().toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  const ink: number[] = [];
  for (let k = 0; k < data.length; k++) if (data[k] > 128) ink.push(k);
  let best = { angle: 0, score: -1 };
  const rows = new Float64Array(height * 2);
  for (let a = -5; a <= 5.001; a += 0.25) {
    const t = Math.tan((a * Math.PI) / 180);
    rows.fill(0);
    for (const k of ink) {
      const yy = Math.round(Math.floor(k / width) + ((k % width) - width / 2) * t) + (height >> 1);
      if (yy >= 0 && yy < rows.length) rows[yy]++;
    }
    let score = 0;
    for (let y = 1; y < rows.length; y++) score += (rows[y] - rows[y - 1]) ** 2;
    if (score > best.score) best = { angle: a, score };
  }
  return Math.round(best.angle * 100) / 100;
}

/**
 * OCR an image into positioned words: straightened, normalised to ~3000 px wide.
 * Page mode 4 (one column of rows) keeps table rows together; mode 6 (one block) is the fallback.
 */
export async function ocrWords(image: Buffer, yOffset = 0, psm: '4' | '6' = '4'): Promise<Word[]> {
  const sharp = (await import('sharp')).default;
  const upright = await sharp(image).rotate().png().toBuffer();
  const skew = await estimateSkew(upright).catch(() => 0);
  const straight = skew ? await sharp(upright).rotate(skew, { background: '#ffffff' }).png().toBuffer() : upright;
  const prepared = await sharp(straight).grayscale().resize({ width: 3000, withoutEnlargement: false }).normalize().linear(1.3, -30).png().toBuffer();
  const run = queue.then(async () => {
    const w = await getWorker();
    await w.setParameters({ tessedit_pageseg_mode: psm as never });
    const r = await w.recognize(prepared, {}, { blocks: true });
    const out: Word[] = [];
    for (const b of r.data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) for (const wd of l.words) {
      // Low-confidence specks are noise, but keep digits: arithmetic checks will catch a bad number
      if (!wd.text.trim() || (wd.confidence < 15 && !/\d/.test(wd.text))) continue;
      out.push({ text: wd.text, x0: wd.bbox.x0, x1: wd.bbox.x1, y0: wd.bbox.y0 + yOffset, y1: wd.bbox.y1 + yOffset });
    }
    return out;
  });
  queue = run.catch(() => undefined);
  return run;
}

/** Spreadsheet rows as lines: one "word" per cell, x = column position */
async function sheetLines(buffer: Buffer, filename: string): Promise<Line[]> {
  const wb = new ExcelJS.Workbook();
  const ws = /\.csv$/i.test(filename) ? await wb.csv.read(Readable.from(buffer)) : (await wb.xlsx.load(buffer as unknown as ArrayBuffer), wb.worksheets[0]);
  if (!ws) throw new AppError(400, 'The file has no worksheet');
  const lines: Line[] = [];
  ws.eachRow((row, r) => {
    const words: Word[] = [];
    row.eachCell((cell, c) => {
      const v = cell.value;
      const text = v instanceof Date ? `${String(v.getMonth() + 1).padStart(2, '0')}-${v.getFullYear()}` : v == null ? '' : typeof v === 'object' && 'result' in v ? String(v.result ?? '') : String(v);
      if (text.trim()) words.push({ text: text.trim(), x0: c * 100, x1: c * 100 + 90, y0: r * 20, y1: r * 20 + 10 });
    });
    if (words.length) lines.push({ words, y: r * 20 + 5, height: 10 });
  });
  return lines;
}

const SHEET_TYPES = ['text/csv', 'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'];
export const isSheet = (f: { mimetype: string; originalname?: string }) => SHEET_TYPES.includes(f.mimetype) || /\.(csv|xlsx)$/i.test(f.originalname ?? '');

export interface LocalRead { bill: ReadBill; method: 'pdf-text' | 'ocr' | 'sheet' }

/** Read a bill on this server. Spreadsheet cells are kept as cells, so a cell = a column. */
export async function readBillLocally(file: { buffer: Buffer; mimetype: string; originalname?: string }): Promise<LocalRead> {
  if (isSheet(file)) {
    const lines = await sheetLines(file.buffer, file.originalname ?? '');
    // Exports with a header row naming the columns are read by column name
    const byName = readColumnSheet(lines);
    if (byName) return { bill: byName, method: 'sheet' };
    return { bill: strip(parseInvoice(lines, 'sheet')), method: 'sheet' };
  }
  if (file.mimetype === 'application/pdf') {
    const { words, textChars } = await pdfWords(file.buffer);
    // A PDF made by billing software has a text layer; a scanned one has only images
    if (textChars >= 40) return { bill: strip(parseInvoice(toLines(words), 'pdf')), method: 'pdf-text' };
    const pages = await pdfPageImages(file.buffer);
    const read = await ocrBest(async (psm) => {
      const all: Word[] = [];
      let y = 0;
      for (const img of pages) { const w = await ocrWords(img, y, psm); all.push(...w); y = Math.max(y, ...w.map((x) => x.y1)) + 200; }
      return all;
    });
    // A one-page scan (often a phone photo saved as PDF) can also be read column by column
    return { bill: strip(pages.length === 1 ? await withColumnRead(pages[0], read) : read.bill), method: 'ocr' };
  }
  return { bill: strip(await withColumnRead(file.buffer, await ocrBest((psm) => ocrWords(file.buffer, 0, psm)))), method: 'ocr' };
}

const UNSURE = /could not be confirmed|unreadable|≠/;
/** Lines whose qty × rate = amount checked out */
const confirmedLines = (b: { items: unknown[]; lineProblems: { problems: string[] }[] }) => b.items.length - b.lineProblems.filter((p) => p.problems.some((x) => UNSURE.test(x))).length;

/** Read in row mode; when that leaves most lines unconfirmed, read again in block mode and keep the better */
async function ocrBest(read: (psm: '4' | '6') => Promise<Word[]>) {
  const quality = (b: ReturnType<typeof parseInvoice>) => b.items.length * 10 - b.lineProblems.reduce((n, p) => n + p.problems.length, 0) * 2;
  const w4 = await read('4');
  const first = parseInvoice(toLines(w4), 'ocr');
  const unsure = first.items.length - confirmedLines(first);
  if (first.items.length && unsure * 2 <= first.items.length) return { bill: first, words: w4 };
  const w6 = await read('6');
  const second = parseInvoice(toLines(w6), 'ocr');
  // Block mode reads headings and names better: the column reader uses its words
  return quality(second) > quality(first) ? { bill: second, words: w6 } : { bill: first, words: w6 };
}

/**
 * Photo of a printed bill read column by column (see ruledTable.ts): when it confirms
 * more lines than whole-page OCR, its lines replace the whole-page ones. Header
 * fields (supplier, invoice no., date, totals) stay from the whole-page read.
 */
async function withColumnRead(image: Buffer, page: { bill: ReturnType<typeof parseInvoice>; words: Word[] }) {
  const cols = await readTableByColumns(image, page.words).catch(() => null);
  if (!cols || !cols.items.length || cols.confirmed <= confirmedLines(page.bill)) return page.bill;
  const notes = [
    'Read from a photo column by column with free OCR — compare every line with the bill before saving.',
    ...cols.problems.map((p) => (p.line ? `Line ${p.line}: ${p.problems.join('; ')}` : p.problems.join(' '))),
  ].join(' ');
  return { ...page.bill, items: cols.items, lineProblems: cols.problems, notes };
}

/** Same straightening as ocrWords, so word positions and pixels line up */
async function straightGray(image: Buffer) {
  const sharp = (await import('sharp')).default;
  const upright = await sharp(image).rotate().png().toBuffer();
  const skew = await estimateSkew(upright).catch(() => 0);
  const straight = skew ? await sharp(upright).rotate(skew, { background: '#ffffff' }).png().toBuffer() : upright;
  return sharp(straight).grayscale().resize({ width: 3000, withoutEnlargement: false }).normalize().raw().toBuffer({ resolveWithObject: true });
}

export async function readTableByColumns(image: Buffer, words: Word[]) {
  const sharp = (await import('sharp')).default;
  const { data, info } = await straightGray(image);
  const W = info.width, H = info.height;
  const band = ruledTable.tableBand(words, H);
  if (!band) return null;
  // Dark marks (text and rules) and thin dark lines (rules: darker than both sides)
  const ink = new Uint8Array(W * H), lineInk = new Uint8Array(W * H);
  for (let y = Math.max(0, Math.floor(band.top)); y < Math.min(H, band.bottom); y++) {
    for (let x = 0; x < W; x++) {
      const v = data[y * W + x];
      if (v < 110) ink[y * W + x] = 1;
      // Printed rules are dark; a watermark or coloured paper only shows light edges
      if (x >= 6 && x < W - 6 && Math.max(data[y * W + x - 6], data[y * W + x + 6]) - v > 35) lineInk[y * W + x] = 1;
    }
  }
  const bounds = ruledTable.columnBounds(ink, W, H, band.top + (band.bottom - band.top) * 0.08, band.bottom, lineInk);
  if (bounds.length < 3) return null;
  const top = Math.max(0, Math.floor(band.top)), height = Math.min(H, Math.ceil(band.bottom)) - top;
  const page = await sharp(data, { raw: { width: W, height: H, channels: 1 } }).png().toBuffer();
  const cols: Column[] = [];
  for (let i = 0; i + 1 < bounds.length; i++) {
    const x0 = bounds[i] + 4, w = bounds[i + 1] - bounds[i] - 8;
    if (w < 25 || height < 40) continue;
    const strip = await sharp(page).extract({ left: x0, top, width: w, height }).resize({ width: w * 2 }).png().toBuffer();
    const cells = await ocrLines(strip);
    const whole = { x0, x1: x0 + w, cells: cells.map((c) => ({ text: c.text, y: c.y / 2 + top, words: c.words.map((x) => ({ text: x.text, x0: x.x0 / 2 + x0, x1: x.x1 / 2 + x0 })) })) };
    for (const part of ruledTable.splitStrip(whole, band.top)) cols.push(ruledTable.stripColumn(part, band.top));
  }
  if (process.env.RULED_TABLE_DEBUG) for (const c of cols) console.error(`[ruled] ${c.kind} ${Math.round(c.x0)}-${Math.round(c.x1)} :: ${c.cells.map((x) => (process.env.RULED_TABLE_DEBUG === "2" ? `${Math.round(x.y)}:` : "") + x.text).join(" | ")}`);
  return ruledTable.rowsFromColumns(cols);
}

/** OCR one image as a block of text lines (column strips) */
async function ocrLines(image: Buffer): Promise<{ text: string; y: number; words: { text: string; x0: number; x1: number }[] }[]> {
  const run = queue.then(async () => {
    const w = await getWorker();
    await w.setParameters({ tessedit_pageseg_mode: '6' as never });
    const r = await w.recognize(image, {}, { blocks: true });
    const out: { text: string; y: number; words: { text: string; x0: number; x1: number }[] }[] = [];
    for (const b of r.data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
      const text = l.text.trim();
      if (text) out.push({ text, y: (l.bbox.y0 + l.bbox.y1) / 2, words: l.words.filter((x) => x.text.trim()).map((x) => ({ text: x.text, x0: x.bbox.x0, x1: x.bbox.x1 })) });
    }
    return out;
  });
  queue = run.catch(() => undefined);
  return run;
}

const strip = ({ lineProblems: _lp, ...bill }: ReturnType<typeof parseInvoice>): ReadBill => bill;
