/**
 * Turns the words of a supplier invoice (from a PDF text layer, OCR, or a
 * spreadsheet) into purchase lines — without any AI service.
 *
 * Supplier invoices differ in layout but share the same facts. The parser
 *  1. finds the item table by its header words ("Product/Item/Particulars",
 *     "Batch", "Exp", "Qty", "Rate/PTR", "MRP", "Amount"…), whatever their order,
 *  2. splits each item row into columns by the header positions,
 *  3. reads the numbers by arithmetic rather than position alone:
 *     qty × rate = taxable value, taxable + GST = line total. This also puts
 *     back decimal points that OCR drops ("784" → 78.4) and fills a misread
 *     amount, and anything it could not confirm is reported for checking.
 */
import type { ReadBill } from './billReader';

export interface Word { text: string; x0: number; x1: number; y0: number; y1: number }
export interface Line { words: Word[]; y: number; height: number }

type Col = 'name' | 'hsn' | 'batch' | 'exp' | 'qty' | 'free' | 'mrp' | 'rate' | 'disc' | 'amount' | 'pack' | 'sr' | 'gst';
const HEADER_WORDS: [RegExp, Col][] = [
  [/^(productvalue|itemvalue|goodsvalue)$/, 'amount'],
  [/^(disqty|schqty|freeqty|fqty|bonusqty)$/, 'free'],
  [/^(tradeprice|purchaseprice|ptr|netrate)$/, 'rate'],
  [/^(gst|gst%|tax%|gstrate|igst%)$/, 'gst'],
  [/^(product|item|items|particulars?|description|medicine|itemname|productname|goods|nameofproduct|sku|skucode)/, 'name'],
  [/^hsn/, 'hsn'],
  [/^batch|^bno$|^batchno/, 'batch'],
  [/^exp|^expiry|^expdt|^expdate/, 'exp'],
  [/^(qty|quantity|qnty|tot|totqty|totalqty|billqty)$/, 'qty'],
  [/^(free|fqty|freeqty|bonus|sch)$/, 'free'],
  [/^mrp$/, 'mrp'],
  [/^(rate|ptr|price|prate|purrate|pts|unitprice)$/, 'rate'],
  [/^(disc|dis|discount|cd|td|cdisc|scheme|schdisc)%?$/, 'disc'],
  [/^(amount|total|netamt|netamount|value|totalamount)$/, 'amount'],
  [/^(pack|packing|unit|uom|pkg)$/, 'pack'],
  [/^(sr|sno|srno|sl|slno)$/, 'sr'],
];
const STOP_LINE = /(sub\s*total|grand\s*total|amt\s*before|amount\s*in\s*words|amt\s*in\s*words|bank\s*details|terms\s*(&|and)\s*cond|net\s*amount|taxable\s*amt\s*:|total\s*qty|total\s*items|total\s*invoice\s*val|gst\s*summary|^note\s*:)/i;
const GST_RATES = new Set([0, 0.25, 1.5, 2.5, 3, 5, 6, 9, 12, 14, 18, 28]);
/** Whole-line GST rates (the set above also holds CGST/SGST halves) */
const LINE_GST = [0, 5, 12, 18, 28, 3];

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]/g, '');
const r2 = (n: number) => Math.round(n * 100) / 100;
const near = (a: number, b: number, tol = 0.012, floor = 0.06) => Math.abs(a - b) <= Math.max(floor, Math.abs(b) * tol);
const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

/**
 * Bills with MFG and DIS% columns before the product name: "FRANC 0.0 GLYCIPHAGE TAB",
 * "SUN P 0.0 NEXITO PLUS TAB" → "GLYCIPHAGE TAB". A short company code followed by a
 * discount-like number (0, 00, 0.0, 5.00) at the start of a name is never part of it.
 */
/** Bill line name → product words: MFG prefix, old MRP "(76.40)" / "(0.00)" and item codes ("0275") dropped */
export function cleanBillName(name: string): string {
  return stripMfgPrefix(name.replace(/\(\s*\d+(\.\d+)?\s*(\)|$)/g, ' ').replace(/(^|\s)0\d{3}(?=\s|$)/g, ' ').replace(/[{}\[\]~|]+/g, ' ').replace(/\s+/g, ' ').trim());
}

export function stripMfgPrefix(name: string): string {
  const t = name.trim();
  const m = t.match(/^(?:[a-z][a-z0-9.&]{1,7}|[a-z]{2,6}\s[a-z])\s+(?:0|00|0\.0|0\.00|\d{1,2}\.\d{1,2})\s+(?=[a-z(])/i);
  return m && t.length - m[0].length >= 3 ? t.slice(m[0].length).trim() : t;
}

/** "03-2026", "3/26", "AUG-27", "08.2027", "2027-08" → "2027-08" */
export function parseExpiry(s: string): string | null {
  const t = s.trim().toUpperCase().replace(/[|)(\]\[]/g, '');
  // "2.50" is a GST rate, not Feb-2050: a dot only counts with a four-digit year
  let m = t.match(/^(0?[1-9]|1[0-2])[-/](\d{2}|\d{4})$/) ?? t.match(/^(0?[1-9]|1[0-2])\.(\d{4})$/);
  if (m) return `${m[2].length === 2 ? `20${m[2]}` : m[2]}-${m[1].padStart(2, '0')}`;
  m = t.match(/^([A-Z]{3})[-/. ]?(\d{2}|\d{4})$/);
  if (m && MONTHS[m[1].toLowerCase()]) return `${m[2].length === 2 ? `20${m[2]}` : m[2]}-${String(MONTHS[m[1].toLowerCase()]).padStart(2, '0')}`;
  m = t.match(/^(20\d{2})[-/.](0?[1-9]|1[0-2])(?:[-/.](0?[1-9]|[12]\d|3[01]))?$/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}`;
  // Full date printed as expiry (dd-mm-yyyy): month and year matter
  m = t.match(/^\d{1,2}[-/.](0?[1-9]|1[0-2])[-/.](\d{2}|\d{4})$/);
  if (m) return `${m[2].length === 2 ? `20${m[2]}` : m[2]}-${m[1].padStart(2, '0')}`;
  return null;
}

/** "28-04-2024", "28/04/24", "28.04.2024", "28-Apr-2024" → "2024-04-28" */
export function parseDate(s: string): string | null {
  const t = s.trim();
  let m = t.match(/(?<!\d)(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})(?!\d)/);
  if (m) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    const mo = Number(m[2]), d = Number(m[1]);
    if (mo >= 1 && mo <= 12 && d >= 1 && d <= 31) return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  }
  m = t.match(/(\d{1,2})[-/. ]([A-Za-z]{3})[a-z]*[-/. ,]+(\d{4}|\d{2})/);
  if (m && MONTHS[m[2].toLowerCase()]) {
    const y = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${y}-${String(MONTHS[m[2].toLowerCase()]).padStart(2, '0')}-${String(Number(m[1])).padStart(2, '0')}`;
  }
  return null;
}

/** A number as printed, plus the values it could be if OCR dropped the decimal point */
function numberOptions(raw: string): number[] {
  const t = raw.replace(/[,₹]/g, '').replace(/^[(\[|]+|[)\]|]+$/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(t)) return [];
  const v = Number(t);
  const opts = [v];
  if (!t.includes('.') && t.length >= 2) opts.push(v / 10, v / 100);
  return opts;
}
const isNum = (s: string) => numberOptions(s).length > 0;
const isPack = (s: string) => /^\(?\d+\s*[x×*]\s*\d+\)?$/i.test(s.replace(/\s/g, '')) || /^\d+(\.\d+)?\s*(ml|mi|m|mg|gm|g|kg|l|s|'s|tab|tabs|cap|caps|strip|pc|pcs|nos)$/i.test(s.replace(/\s/g, ''));

/** Group words into lines (words of one row share a vertical centre) */
export function toLines(words: Word[]): Line[] {
  const sorted = [...words].filter((w) => w.text.trim()).sort((a, b) => (a.y0 + a.y1) / 2 - (b.y0 + b.y1) / 2);
  const lines: Line[] = [];
  for (const w of sorted) {
    const cy = (w.y0 + w.y1) / 2;
    const h = Math.max(1, w.y1 - w.y0);
    // Smaller of the two heights: one oversized OCR box must not glue two printed rows together
    const line = lines.find((l) => Math.abs(l.y - cy) <= Math.min(l.height, h) * 0.6);
    if (line) { line.words.push(w); line.y = (line.y * (line.words.length - 1) + cy) / line.words.length; line.height = Math.max(line.height, h); }
    else lines.push({ words: [w], y: cy, height: h });
  }
  lines.forEach((l) => l.words.sort((a, b) => a.x0 - b.x0));
  return lines.sort((a, b) => a.y - b.y);
}
const lineText = (l: Line) => l.words.map((w) => w.text).join(' ');

interface Anchor { col: Col; x: number; x0: number }

/** The item-table header: the line (plus the one under it) with the most column words */
export function findHeader(lines: Line[]): { index: number; anchors: Anchor[] } | null {
  let best: { index: number; anchors: Anchor[]; score: number } | null = null;
  lines.forEach((l, i) => {
    const anchors: Anchor[] = [];
    // Headings printed on two lines ("Trade / Price", "Dis / Qty", "Product / Value"): the word right under
    const below = lines[i + 1] && lines[i + 1].y - l.y <= l.height * 2.5 ? lines[i + 1].words.filter((w) => /[a-z%]/i.test(w.text)) : [];
    const under = (w: Word) => below.find((b) => (b.x0 + b.x1) / 2 >= w.x0 - 4 && (b.x0 + b.x1) / 2 <= w.x1 + 4);
    // Header words can be split ("Product Details", "Batch No.", "Exp Dt"): look at each word and at word pairs
    l.words.forEach((w, j) => {
      const one = norm(w.text);
      if (!/[a-z0-9]/i.test(w.text)) return;
      const u = under(w);
      const stacked = u ? norm(w.text + u.text) : '';
      const two = j + 1 < l.words.length ? norm(w.text + l.words[j + 1].text) : '';
      const hit = (t: string, allowAmount = true) => HEADER_WORDS.find(([re, col]) => t && re.test(t) && (allowAmount || col !== 'amount'))?.[1];
      // A stacked heading counts only when it is a heading in its own right ("Dis"+"Qty" = free, "Dis"+"%" = discount)
      const col = (stacked && HEADER_WORDS.some(([re]) => re.test(stacked) && re.source.includes(stacked.replace('%', ''))) ? hit(stacked) : undefined) ?? hit(one) ?? hit(two, false);
      if (col && !anchors.some((a) => a.col === col)) anchors.push({ col, x: (w.x0 + w.x1) / 2, x0: w.x0 });
    });
    const kinds = new Set(anchors.map((a) => a.col));
    const score = kinds.size + (kinds.has('name') ? 1 : 0) + (kinds.has('batch') ? 1 : 0);
    if (kinds.size >= 3 && (!best || score > best.score)) best = { index: i, anchors, score };
  });
  return best ? { index: (best as { index: number }).index, anchors: (best as { anchors: Anchor[] }).anchors } : null;
}

/** A heading line with at least two column words ("HSN … Batch …"): where the rows begin */
function looseHeader(lines: Line[]): number | null {
  const k = lines.findIndex((l) => new Set(l.words.map((w) => headingOf(w.text)).filter(Boolean)).size >= 2);
  return k >= 0 ? k : null;
}

interface ParsedItem { item: ReadBill['items'][number]; problems: string[] }

/** "11000/91.10" → "11000", "91.10" (a dated "08/27" is left alone: the right side needs a decimal) */
function splitGlued(w: Word): Word[] {
  const t = w.text.replace(/^[|[(]+|[|\])]+$/g, '');
  const m = t.match(/^(\d{2,}(?:\.\d+)?)[/({[|!\]]+(\d{2,}(?:\.\d+)?)$/);
  if (!m || parseExpiry(t) || (!m[2].includes('.') && !(m[1].length >= 4 && m[2].length >= 4))) return [w];
  const mid = w.x0 + ((w.x1 - w.x0) * m[1].length) / w.text.length;
  return [{ ...w, text: m[1], x1: mid }, { ...w, text: m[2], x0: mid }];
}

// HSN chapters a pharmacy buys under: medicines, cosmetics/toothpaste, soaps, food, devices…
const HSN_START = /^(30|33|34|38|39|40|48|90|96|21|22|17|19|04|28|29|56|63)/;

/**
 * A name read without column positions can carry the HSN ("… 3306 1020", printed
 * on two lines) and an SKU code ("YGSGER1 - SENSODYNE 40G"): take them out.
 */
function cleanName(nameWords: string[], findHsn = true): { name: string; hsn: string | null } {
  const out: string[] = [];
  let hsn: string | null = null;
  for (let k = 0; k < nameWords.length; k++) {
    if (!findHsn) { out.push(nameWords[k]); continue; }
    const t = nameWords[k].replace(/^[[(]+|[)\]]+$/g, '');
    const next = (nameWords[k + 1] ?? '').replace(/^[[(]+|[)\]]+$/g, '');
    if (!hsn && /^\d{4}$/.test(t) && HSN_START.test(t) && /^\d{2,4}$/.test(next)) { hsn = t + next; k++; continue; }
    if (!hsn && (/^\d{6}$|^\d{8}$/.test(t) && HSN_START.test(t))) { hsn = t; continue; }
    if (!hsn && /^\d{4}$/.test(t) && HSN_START.test(t) && k === nameWords.length - 1 && out.length) { hsn = t; continue; }
    out.push(nameWords[k]);
  }
  // Leading supplier code: letters with a digit, then a dash ("YGSGER1 -", "ABC123-")
  // (OCR may break the code in two: "YG GSGGR1 #1 -")
  const dash = out.findIndex((w) => /^[-–—:]+$/.test(w));
  if (dash > 0 && dash <= 3 && out.length > dash + 1 && out.slice(0, dash).some((w) => /\d/.test(w)) && out.slice(0, dash).every((w) => /^[A-Z0-9¥#\])|[]+$/i.test(w) && !/^[a-z]+$/.test(w))) out.splice(0, dash + 1);
  while (out.length > 1 && /^[-–—:]+$/.test(out[0])) out.shift();
  // OCR can read one word twice ("Senso Senso", "40G 40G")
  const dedup = out.filter((w, k) => k === 0 || w.toLowerCase() !== out[k - 1].toLowerCase());
  return { name: dedup.join(' ').replace(/\s+[-–—]\s*$/, '').replace(/\s+/g, ' ').trim(), hsn };
}

/**
 * Read one item row. Name and batch come from the header columns when known;
 * the numbers are worked out by arithmetic so a misread or missing decimal
 * point is corrected and flagged.
 */
export function parseRow(l: Line, anchors: Anchor[] | null): ParsedItem | null {
  // OCR reads a grid line between two cells as "/", "(", "{"…: "200.00/165.63" is two numbers
  const words = l.words.flatMap(splitGlued).map((w) => ({ ...w, text: w.text.replace(/[|]/g, '').trim() })).filter((w) => w.text);
  if (words.length < 3) return null;
  const problems: string[] = [];
  // Column boundaries: number columns split halfway between headings (values may be
  // centred or right-aligned); the product-name column is wide and runs right up to
  // the next heading, so "Kali arsenicosum 200" keeps its potency in the name.
  const sortedAnchors = [...(anchors ?? [])].sort((a, b) => a.x - b.x);
  const bounds = sortedAnchors.slice(0, -1).map((a, k) => (a.col === 'name' ? sortedAnchors[k + 1].x0 - 1 : (a.x + sortedAnchors[k + 1].x) / 2));
  const colOf = (w: Word): Col | null => {
    if (!sortedAnchors.length) return null;
    const cx = (w.x0 + w.x1) / 2;
    let k = 0;
    while (k < bounds.length && cx >= bounds[k]) k++;
    return sortedAnchors[k].col;
  };

  // Expiry is the most recognisable cell in a pharmacy invoice row
  const expIdx = words.findIndex((w) => parseExpiry(w.text));
  let i = 0;
  if (/^\d{1,3}\.?$/.test(words[0].text) && words.length > 4 && !['qty', 'free', 'pack'].includes(colOf(words[0]) ?? '')) i = 1;          // serial number
  let hsn: string | null = null;
  if (words[i] && /^\d{4,8}$/.test(words[i].text)) { hsn = words[i].text; i += 1; }

  // Name, batch: by column when the header told us where they are
  let nameWords: string[] = [];
  let batchWords: string[] = [];
  const useCols = !!(anchors?.some((a) => a.col === 'batch') && anchors.some((a) => a.col === 'name'));
  // Where name/batch end: the expiry, else the first cell in a quantity/money column
  // (with columns, "Kali arsenicosum 200" keeps its potency in the name)
  let end = expIdx > 0 ? expIdx : -1;
  if (end < 0 && useCols) {
    // No expiry on the row: name/batch end at the first quantity/money column — or, when the
    // header lost those headings, at a short whole number or pack size after the batch
    let seenBatch = false;
    for (let k = i; k < words.length; k++) {
      const c = colOf(words[k]) ?? 'name';
      if (!['name', 'batch', 'hsn', 'sr'].includes(c)) { end = k; break; }
      if (c === 'batch') {
        if (seenBatch && (/^\d{1,3}$/.test(words[k].text) || isPack(words[k].text))) { end = k; break; }
        seenBatch = true;
      }
    }
  }
  if (end < 0 && !useCols) end = words.findIndex((w, k) => k > i && isNum(w.text) && !/[a-z]/i.test(w.text));
  // With columns every cell is placed by its heading: batch may come after the expiry,
  // qty / discount / GST before the name (layouts differ)
  const used = new Set<number>();
  if (useCols) {
    for (let k = i; k < words.length; k++) {
      const c = colOf(words[k]);
      if (k === expIdx) { used.add(k); continue; }
      if (c === 'batch' && !parseExpiry(words[k].text) && !(batchWords.length && /^[(\[]?\d{1,3}[)\]]?$/.test(words[k].text))) { batchWords.push(words[k].text); used.add(k); }
      // HSN printed on two lines: "3306" over "1020"
      else if (c === 'hsn' && /^\d{2,8}$/.test(words[k].text)) { if (!hsn || hsn.length === 4) hsn = hsn ? hsn + words[k].text : words[k].text; used.add(k); }
      else if (c === 'pack' || c === 'sr' || c === 'exp') used.add(k);
      else if (c === 'name' && k < (end > 0 ? end : words.length)) { nameWords.push(words[k].text); used.add(k); }
    }
  } else {
    // No usable header: the token right before the expiry is the batch
    const stop = end > 0 ? end : words.length;
    nameWords = words.slice(i, Math.max(i, stop - 1)).map((w) => w.text);
    batchWords = stop - 1 >= i ? [words[stop - 1].text] : [];
  }
  let name = nameWords.join(' ').replace(/\s+/g, ' ').trim();
  { const c = cleanName(nameWords, !useCols); name = c.name; hsn ??= c.hsn; }
  if (!name || !/[a-z]{2}/i.test(name)) return null;

  // Everything after the expiry (or after the name/batch) is quantities and money
  const tail = useCols ? words.filter((_, k) => !used.has(k) && k >= i) : words.slice(expIdx > 0 ? expIdx + 1 : (end > 0 ? end : words.length));
  const expiry = expIdx > 0 ? parseExpiry(words[expIdx].text) : null;
  // Pack ("10s", "10ml", "60ML", "1x10"): the Pack column, else a pack-shaped cell
  const packWord = (anchors?.some((a) => a.col === 'pack') ? words.find((w) => colOf(w) === 'pack' && isPack(w.text)) : undefined) ?? words.find((w, k) => k >= i && isPack(w.text) && !/^\d+(\.\d+)?\s*(mg|g|gm|kg)$/i.test(w.text));
  const pack = packWord ? packWord.text.replace(/[\s']+/g, '') : null;
  const tokens = tail.filter((w) => !isPack(w.text));
  const nums = tokens.map((w) => ({ w, opts: numberOptions(w.text), col: colOf(w) })).filter((t) => t.opts.length || /^[a-z]\d+$/i.test(t.w.text));
  if (!nums.length) return null;

  // Columns we can only know from the header
  const byCol = (c: Col) => nums.find((n) => n.col === c && n.opts.length);
  const mrpTok = byCol('mrp');
  const freeTok = byCol('free');
  const discTok = nums.find((n) => n.col === 'disc' && n.opts.length && n.opts[0] >= 0 && n.opts[0] < 60);
  const gstTok = nums.find((n) => n.col === 'gst' && n.opts.some((o) => GST_RATES.has(o)));

  // Quantity: the qty column, else the whole number that makes qty × rate = value
  // (bills with Cases / Units / Total columns print "0 3 3" — the first is not the qty)
  const qtyCol = byCol('qty');
  const ints = nums.filter((n) => n.opts.length && Number.isInteger(n.opts[0]) && n !== mrpTok && n !== freeTok && n !== discTok && n !== gstTok);
  const candidates = qtyCol ? [qtyCol] : [...ints.slice(0, 4).filter((n) => n.opts[0] > 0), ...ints.slice(0, 1)];
  if (!candidates.length) return null;
  const restFor = (q: typeof nums[number]) => nums.filter((n) => n !== q && n !== mrpTok && n !== freeTok && n !== discTok && n !== gstTok);
  let disc = discTok ? discTok.opts[0] : 0;

  // Rate and taxable value: the first pair with qty × rate × (1 − disc) = value.
  // When the header shows a Rate column, the rate must come from it (two equal
  // GST rates must not pass for "rate × 1 = value").
  // The printed line total is the referee: value × (1 + some GST rate) must equal it
  const fitsTotal = (rest: typeof nums, value: number) => {
    const lastTok = rest[rest.length - 1];
    return !lastTok || lastTok.opts.some((o) => LINE_GST.some((g) => near(value * (1 + g / 100), o, 0.002, 0.02)));
  };
  const findPair = (qty: number, rest: typeof nums, needTotal: boolean) => {
    const rateColIdx = rest.findIndex((n) => n.col === 'rate' && n.opts.length);
    for (let a = rateColIdx >= 0 ? rateColIdx : 0; a < (rateColIdx >= 0 ? rateColIdx + 1 : rest.length); a++) {
      for (const ra of rest[a].opts) {
        if (ra <= 0) continue;
        for (let b = a + 1; b < rest.length; b++) {
          for (const va of rest[b].opts) {
            if (near(qty * ra * (1 - disc / 100), va, 0.004) && (!needTotal || b === rest.length - 1 || fitsTotal(rest, va))) return { rate: ra, taxable: va, rateIdx: a, valIdx: b };
            // "Product value" printed before the discount column is applied
            if (disc > 0 && near(qty * ra, va, 0.004) && b === rest.length - 1) return { rate: ra, taxable: r2(qty * ra * (1 - disc / 100)), rateIdx: a, valIdx: b, gross: true };
          }
        }
      }
    }
    return null as { rate: number; taxable: number; rateIdx: number; valIdx: number; gross?: boolean } | null;
  };
  let qtyTok = candidates[0];
  let pair: ReturnType<typeof findPair> = null;
  for (const c of candidates) { pair = findPair(c.opts[0], restFor(c), true); if (pair) { qtyTok = c; break; } }
  if (!pair) {
    // (a discount read from a misplaced photo column is set aside while trying)
    const colDisc = disc;
    disc = 0;
    // A scheme / cash discount between gross and taxable: qty × rate = gross, gross − d% = taxable, taxable + GST = total
    for (const c of candidates) {
      const rest = restFor(c);
      const g = findPair(c.opts[0], rest, false);
      if (!g) continue;
      for (let k = g.valIdx + 1; k < rest.length - 1 && !pair; k++) {
        const t = rest[k].opts.find((o) => o < g.taxable && o >= g.taxable * 0.5 && fitsTotal(rest, o));
        if (t != null) { disc = r2((1 - t / g.taxable) * 100); pair = { ...g, taxable: t, valIdx: k }; }
      }
      if (pair) { qtyTok = c; break; }
    }
    if (!pair) disc = colDisc;
  }
  const qty = qtyTok.opts[0];
  const rest = restFor(qtyTok);
  const totalFits = (value: number) => fitsTotal(rest, value);
  let rate: number | null = pair?.rate ?? null, taxable: number | null = pair?.taxable ?? null;
  let rateIdx = pair?.rateIdx ?? -1, valIdx = pair?.valIdx ?? -1;
  const rateTok = byCol('rate');
  if (rate == null && rateTok) {
    // Value cell unreadable: trust the rate column and compute the value
    rate = rateTok.opts[0]; taxable = r2(qty * rate * (1 - disc / 100)); rateIdx = rest.indexOf(rateTok); valIdx = rateIdx;
    // Many bills print no taxable value; only worth a note when the total doesn't confirm it either
    if (!totalFits(taxable)) problems.push('taxable value unreadable — worked out from qty × rate');
  }
  if (rate == null) {
    // Value cell unreadable: the rate is the number that makes qty × rate (+ GST) the printed total
    for (let a = 0; a < rest.length - 1 && rate == null; a++) {
      for (const ra of rest[a].opts) {
        // No taxable-value column (or it is unreadable): the printed total confirms the rate
        if (ra > 0 && totalFits(qty * ra * (1 - disc / 100))) { rate = ra; taxable = r2(qty * ra * (1 - disc / 100)); rateIdx = a; valIdx = a; break; }
      }
    }
  }
  if (rate == null) {
    // Rate cell unreadable (glued to the MRP): the value confirmed by the line total, divided by qty
    for (let b = 0; b < rest.length - 1 && rate == null; b++) {
      const v = rest[b].opts.find((o) => o > 0 && totalFits(o) && Math.abs(r2(o / qty) * qty - o) < 0.02);
      if (v != null) { rate = r2(v / qty); taxable = v; rateIdx = b; valIdx = b; }
    }
  }
  if (rate == null) {
    // Last resort: qty × rate = value without a readable total, else the first non-zero number after qty
    const loosePair = findPair(qty, rest, false);
    const first = rest.find((n) => n.opts.length && n.opts[0] > 0);
    if (!loosePair && !first) return null;
    if (loosePair) ({ rate, taxable, rateIdx, valIdx } = loosePair);
    else { rate = first!.opts[0]; taxable = r2(qty * rate * (1 - disc / 100)); rateIdx = rest.indexOf(first!); valIdx = rateIdx; }
    problems.push('rate could not be confirmed against the amount — check it');
  }
  if (rest[rateIdx] && !rest[rateIdx].w.text.includes('.') && rate !== rest[rateIdx].opts[0]) problems.push(`rate read as ${rest[rateIdx].w.text}, corrected to ${rate}`);

  // GST: a rate pair after the value (CGST % = SGST %), or a single IGST %
  const after = rest.slice(valIdx + 1);
  let gst: number | null = gstTok ? gstTok.opts.find((o) => GST_RATES.has(o))! : null;
  const pctAt = after.map((n) => n.opts.find((o) => GST_RATES.has(o)) ?? null);
  for (let k = 0; k < after.length && gst == null; k++) {
    const p = pctAt[k];
    if (p == null || p === 0) continue;
    const pair = pctAt.slice(k + 1, k + 4).findIndex((q) => q === p);
    if (pair >= 0) gst = p * 2;
  }
  if (gst == null) {
    const single = pctAt.find((p) => p != null && p > 0 && p >= 5);
    if (single != null) gst = single;
  }

  // Line total: the last amount; it must equal value + GST (decimal repaired if needed)
  const last = after[after.length - 1] ?? rest[rest.length - 1];
  if (gst == null && after.length && taxable) {
    // % cells unreadable: the GST rate that turns the value into the printed total
    const g = LINE_GST.filter((x) => x > 0).find((x) => last.opts.some((o) => near(taxable! * (1 + x / 100), o, 0.002, 0.02)));
    if (g != null) gst = g;
  }
  let amount: number | null = null;
  if (taxable != null && (pair?.gross || (!after.length && gst != null && valIdx === rest.length - 1))) {
    // The last cell is the value before discount/GST (no line-total column): the total is worked out
    amount = r2(taxable * (1 + (gst ?? 0) / 100));
  } else if (last && taxable != null) {
    const expect = taxable * (1 + (gst ?? 0) / 100);
    amount = last.opts.find((o) => near(o, expect, 0.02)) ?? last.opts.find((o) => near(o, taxable!, 0.01)) ?? null;
    if (amount == null) {
      // Keep what is printed when it is readable; the mismatch is reported for checking
      const printed = last.w.text.includes('.') ? last.opts[0] : null;
      amount = printed ?? r2(expect);
      problems.push(printed != null
        ? `printed total ${printed} ≠ value ${r2(taxable)} + ${gst ?? 0}% GST (${r2(expect)}) — check the bill`
        : `line total "${last.w.text}" unreadable — worked out as ${amount}`);
    }
  }
  if (gst == null) problems.push('GST % not found');

  // MRP: its own column, else a number before the rate that is higher than the rate
  let mrp: number | null = mrpTok ? mrpTok.opts[0] : null;
  if (mrp == null) {
    // OCR drops the decimal point ("11000" for 110.00): the MRP is the reading just above the rate
    const before = rest.slice(0, rateIdx).find((n) => n.opts[0] > (rate ?? 0));
    if (before) mrp = before.w.text.includes('.') ? before.opts[0] : before.opts.filter((o) => o >= (rate ?? 0)).sort((a, b) => a - b)[0] ?? before.opts[0];
  }
  // A free quantity is a small whole number; anything else is a misread cell
  const free = freeTok && Number.isInteger(freeTok.opts[0]) && freeTok.opts[0] <= Math.max(50, qty * 2) ? freeTok.opts[0] : 0;
  const batch = batchWords.join(' ').trim() || null;
  if (!batch) problems.push('batch number not found');
  if (!expiry) problems.push('expiry not found');

  return {
    item: {
      name, pack, hsn, batchNo: batch, expiry, qty, freeQty: free, mrp, rate: r2(rate),
      discountPercent: disc, gstPercent: gst, amount: amount != null ? r2(amount) : null,
    },
    problems,
  };
}

const GSTIN = /\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z])\b/;

const headingOf = (t: string) => HEADER_WORDS.find(([re]) => re.test(norm(t)))?.[1];

/**
 * Some suppliers print two copies side by side on one page (office copy | party
 * copy). The table heading then repeats across the line: cut the page where the
 * second set of headings starts, so each copy is read on its own.
 */
function splitCopies(lines: Line[]): Line[][] | null {
  const h = findHeader(lines);
  if (!h) return null;
  const words = lines[h.index].words;
  const seen = new Set<Col>();
  let cut: number | null = null;
  for (let j = 0; j < words.length; j++) {
    const col = headingOf(words[j].text);
    if (!col) continue;
    if (seen.has(col) && ['name', 'batch', 'qty', 'mrp', 'hsn'].includes(col) && seen.size >= 3) { cut = j > 0 ? (words[j - 1].x1 + words[j].x0) / 2 : words[j].x0 - 1; break; }
    seen.add(col);
  }
  if (cut == null) return null;
  const side = (left: boolean) => lines
    .map((l) => ({ ...l, words: l.words.filter((w) => ((w.x0 + w.x1) / 2 < cut!) === left) }))
    .filter((l) => l.words.length);
  const parts = [side(true), side(false)];
  // Both sides must be bills: each has its own item-table heading
  return parts.every((p) => (findHeader(p)?.anchors.length ?? 0) >= 3) ? parts : null;
}

const MONEYISH = (t: string) => numberOptions(t).length > 0 && !parseExpiry(t);

/**
 * A row printed on two lines — batch over "(expiry)", HSN "3306" over "1020",
 * or the name under the numbers — is read by OCR as two lines. Fold such a
 * fragment (an expiry, or a few words with a digit) into the nearest item row.
 */
function mergeFragments(lines: Line[], start: number): Line[] {
  const out = lines.slice(0, start);
  const body = lines.slice(start).filter((l) => !(l.words.length === 1 && l.words[0].text.replace(/[^A-Za-z0-9]/g, '').length <= 2));
  const isItem = (l: Line) => l.words.filter((w) => MONEYISH(w.text.replace(/[|]/g, ''))).length >= 4;
  const isFragment = (l: Line) => !isItem(l) && !STOP_LINE.test(lineText(l)) && (l.words.some((w) => parseExpiry(w.text)) || (l.words.length <= 4 && /\d/.test(lineText(l))));
  const merged = new Set<Line>();
  for (let k = 0; k < body.length; k++) {
    if (STOP_LINE.test(lineText(body[k]))) break;
    if (!isFragment(body[k])) continue;
    const near = body
      .filter((l) => l !== body[k] && isItem(l) && Math.abs(l.y - body[k].y) <= Math.max(l.height, body[k].height) * 1.9)
      .sort((a, b) => Math.abs(a.y - body[k].y) - Math.abs(b.y - body[k].y))[0];
    if (!near) continue;
    near.words.push(...body[k].words.map((w) => ({ ...w, y0: w.y0, y1: w.y1 })));
    merged.add(body[k]);
  }
  for (const l of body) {
    if (merged.has(l)) continue;
    // Order cells left to right; cells stacked in one column (batch over expiry) top to bottom
    const byX = [...l.words].sort((a, b) => a.x0 - b.x0);
    const cols: Word[][] = [];
    for (const w of byX) {
      const c = cols[cols.length - 1];
      const right = c ? Math.max(...c.map((x) => x.x1)) : -Infinity;
      if (c && w.x0 < right - Math.min(w.x1 - w.x0, 8) * 0.5 && c.some((x) => Math.abs((x.y0 + x.y1) / 2 - (w.y0 + w.y1) / 2) > Math.min(x.y1 - x.y0, w.y1 - w.y0) * 0.6)) c.push(w);
      else cols.push([w]);
    }
    out.push({ ...l, words: cols.flatMap((c) => c.sort((a, b) => a.y0 - b.y0)) });
  }
  return out;
}

const COMPANY = /\b(private\s+limited|pvt\.?\s*ltd|limited|ltd|enterprises?|agenc(y|ies)|distributors?|pharma(ceuticals?)?|traders|marketing|corporation|associates|& ?co\b|healthcare|life\s*sciences|wholesale|drugs?|drug\s*house)\b/i;
const BUYER = /\b(stores?|chemists?\s*(&|and)\s*druggists|medical\s*(&|and)\s*general)\b/i;

/** "Bill From :- SRI S R ENTERPRISES Bill To :- 531727" → "SRI S R ENTERPRISES"; "For X PRIVATE LIMITED" (signature) wins */
function findSupplier(lines: Line[]): string | null {
  const clean = (t: string) => t.replace(/^.*?\b(bill\s*from|from|supplier|seller|for)\s*[:\-~=]*\s*/i, '').replace(/\s*\b(bill\s*to|ship\s*to|buyer|customer|cust\s*code|party)\b.*$/i, '')
    .split(/\s+/).map((w) => w.replace(/[^A-Za-z0-9&.,()'-]/g, '')).filter((x) => x.length >= 2 || /^(&|[A-Z])$/.test(x)).join(' ').replace(/^[^A-Za-z]+|[^A-Za-z.)]+$/g, '').trim();
  const texts = lines.map(lineText);
  // The signature line names the seller: "For VENKATA SAI AGENCIES DRUGS PRIVATE LIMITED"
  const sig = texts.map((t) => t.match(/\bfor\s+([A-Z][A-Za-z0-9&.,()' -]{3,80})/)?.[1]).find((t) => t && COMPANY.test(t) && !BUYER.test(t));
  if (sig) return clean(sig.replace(/\b(limited|ltd\.?)\b.*$/i, '$1'));
  const top = lines.slice(0, Math.max(6, Math.ceil(lines.length / 3)));
  // "Bill From" / company-like name in the top third (not the buyer's shop)
  const from = top.find((l) => /bill\s*from|^from\b/i.test(lineText(l)) && clean(lineText(l)).length >= 4)
    ?? top.find((l) => COMPANY.test(clean(lineText(l))) && !BUYER.test(lineText(l).replace(/\s*\b(bill\s*to|ship\s*to)\b.*$/i, '')));
  if (from) {
    const c = clean(lineText(from));
    const m = c.match(new RegExp(`^(.*${COMPANY.source})`, 'i'));
    return (m ? m[1] : c) || null;
  }
  return null;
}

/** Parse a whole invoice page set (lines in reading order) */
export function parseInvoice(lines: Line[], source: 'pdf' | 'ocr' | 'sheet', split = true): ReadBill & { lineProblems: { line: number; problems: string[] }[] } {
  const copies = split && source !== 'sheet' ? splitCopies(lines) : null;
  if (copies) {
    // Read both copies; keep the fuller one (often only the party copy prints rate and value)
    const [a, b] = copies.map((c) => parseInvoice(c, source, false));
    const score = (r: typeof a) => r.items.length * 10 - r.lineProblems.reduce((n, p) => n + p.problems.length, 0);
    const [best, other] = score(b) >= score(a) ? [b, a] : [a, b];
    return {
      ...best,
      supplierName: best.supplierName ?? other.supplierName, supplierGstin: best.supplierGstin ?? other.supplierGstin,
      invoiceNo: best.invoiceNo ?? other.invoiceNo, invoiceDate: best.invoiceDate ?? other.invoiceDate, billTotal: best.billTotal ?? other.billTotal,
      billDiscount: best.billDiscount ?? other.billDiscount, roundOff: best.roundOff ?? other.roundOff,
    };
  }
  let header = findHeader(lines);
  // From a photo, a heading line with few readable words gives wrong column positions:
  // use it only to know where the item rows begin
  const loose = !header ? looseHeader(lines) : null;
  const anchors = header && (source !== 'ocr' || new Set(header.anchors.map((a) => a.col)).size >= 5) ? header.anchors : null;
  if (source === 'ocr') lines = mergeFragments(lines, (header?.index ?? loose ?? -1) + 1);
  if (header) header = findHeader(lines) ?? header;
  const text = lines.map(lineText);
  const all = text.join('\n');

  // Header facts
  const upper = all.toUpperCase().replace(/\s+/g, ' ');
  // OCR reads the fixed 14th character "Z" as "2"
  const gstin = upper.match(GSTIN)?.[1] ?? (source === 'ocr' ? upper.match(/\b(\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z])2([0-9A-Z])\b/)?.slice(1, 3).join('Z') : null) ?? null;
  // OCR may read "Inwoice", "lnvoice", "Invoce"…
  const INV = /(i[nm]\w{0,2}o?i?c\w?|inv|bill)[.\s]*(no\b\.?|number|#)/i;
  // The first "Invoice No" followed by something with a digit in it
  const invoiceNo = text.filter((t) => INV.test(t))
    .map((t) => t.replace(new RegExp(`.*?${INV.source}\\s*[:.\\-©*]?\\s*`, 'i'), '').trim().split(/\s+/)[0]?.replace(/[^A-Za-z0-9/\-]/g, '') ?? '')
    .find((v) => /\d/.test(v))
    // Unlabelled (label lost by OCR): the usual series/financial-year form "HAL/26-27/13312", "SB-26-151459"
    || all.match(/\b([A-Z]{1,6}[/-]\d{2}-\d{2}[/-]\d{2,8})\b/)?.[1] || null;
  const dateLine = text.find((t) => /(invoice|bill|inv)\.?\s*(date|dt)/i.test(t) && parseDate(t)) ?? text.find((t) => /\bdate/i.test(t) && !/due\s*date/i.test(t) && parseDate(t)) ?? text.find((t) => parseDate(t) && !/due/i.test(t)) ?? '';
  const invoiceDate = parseDate(dateLine);
  const totalLines = [...text].reverse().filter((t) => /(net\s*amount|grand\s*total|net\s*payable|invoice\s*(total|value|amount)|bill\s*amount|net\s*amt|total\s*amount|net\s*receivable)/i.test(t) && /[1-9]/.test(t));
  const totalReadings = totalLines.map((t) => t.replace(/,/g, '').match(/\d+(\.\d+)?/g)?.pop()).filter((x): x is string => !!x && Number(x) > 0);
  let billTotal: number | null = totalReadings.length ? Number(totalReadings[0]) : null;
  // Invoice-level discount and round off in the totals ("Less Disc : 66.55", "Rounding : 0.29", "Round Off (-) 0.40")
  const footNum = (re: RegExp) => {
    for (const t of [...text].reverse()) {
      const m = t.replace(/,/g, '').match(re);
      if (m) { const v = Number(m[m.length - 1].replace(/\s/g, '')); if (!isNaN(v)) return /\(\s*-\s*\)/.test(m[0]) ? -Math.abs(v) : v; }
    }
    return null;
  };
  const discRaw = footNum(/\b(?:less\s*dis(?:c(?:ount)?)?|cash\s*dis(?:c(?:ount)?)?|inv(?:oice)?\.?\s*dis(?:c(?:ount)?)?|spl\.?\s*dis(?:c(?:ount)?)?|special\s*dis(?:c(?:ount)?)?|bill\s*dis(?:c(?:ount)?)?|trade\s*dis(?:c(?:ount)?)?)\b\.?\s*(?:amt|amount)?\s*[:=\-]?\s*(?:rs\.?|₹)?\s*(\d+\.\d{1,2})/i);
  const billDiscount = discRaw != null && discRaw > 0 ? discRaw : null;
  const roundRaw = footNum(/\bround(?:ing|ed)?\s*(?:off|of)?\b\s*[:=]?\s*(?:\(\s*[-+]\s*\))?\s*(-?\s*\d+\.\d{1,2})/i);
  const roundOff = roundRaw != null && Math.abs(roundRaw) < 10 ? roundRaw : null;
  // Supplier name: the biggest text in the top third that isn't a caption
  const topLimit = lines.length ? lines[0].y + (lines[lines.length - 1].y - lines[0].y) / 3 : 0;
  const nameLine = lines
    .filter((l) => l.y <= topLimit && /[a-z]{3}/i.test(lineText(l)) && (source !== 'ocr' || (lineText(l).match(/[A-Za-z]{3,}/g)?.length ?? 0) >= 2) && !/(tax\s*invoice|gstin|invoice|original|duplicate|e-?mail|ph\b|phone|road|^to\b)/i.test(lineText(l)) && !BUYER.test(lineText(l)) && !(source === 'ocr' && /\d/.test(lineText(l))))
    .sort((a, b) => b.height - a.height)[0];
  // Drop OCR specks (logos, stray marks) around the name
  const supplierName = findSupplier(lines) ?? (nameLine
    ? nameLine.words.map((w) => w.text.replace(/[^A-Za-z0-9&.,()'-]/g, '')).filter((x) => x.length >= 2 || /^&$/.test(x)).join(' ').replace(/^[^A-Za-z]+|[^A-Za-z.)]+$/g, '').trim() || null
    : null);

  // Item rows: after the header, until a totals line
  const start = header ? header.index + 1 : loose != null ? loose + 1 : 0;
  // Horizontal extent of the product column, to recognise a wrapped name line
  const sortedA = anchors ? [...anchors].sort((a, b) => a.x - b.x) : [];
  const ni = sortedA.findIndex((a) => a.col === 'name');
  const nameSpan: [number, number] | null = ni >= 0 ? [ni > 0 ? (sortedA[ni - 1].x + sortedA[ni].x0) / 2 : -Infinity, ni + 1 < sortedA.length ? sortedA[ni + 1].x0 : Infinity] : null;
  const readRows = (cols: Anchor[] | null) => {
    const items: ReadBill['items'] = [];
    const lineProblems: { line: number; problems: string[] }[] = [];
    for (let k = start; k < lines.length; k++) {
      const t = text[k];
      if ((header || loose != null) && STOP_LINE.test(t)) break;
      // Second header row ("% Amt % Amt") or column captions
      if (header && k <= header.index + 2 && !lines[k].words.some((w) => parseExpiry(w.text)) && !/\d{2,}/.test(t.replace(/%/g, ''))) continue;
      const row = parseRow(lines[k], cols);
      if (!row) {
        // A long product name wrapped onto a second line: text only, right under the item
        const prev = items[items.length - 1];
        const gap = k > 0 ? lines[k].y - lines[k - 1].y : Infinity;
        const inNameColumn = nameSpan ? lines[k].words.every((w) => (w.x0 + w.x1) / 2 >= nameSpan[0] && (w.x0 + w.x1) / 2 < nameSpan[1]) : /^[A-Za-z][A-Za-z0-9 .,'()&+-]*$/.test(t);
        if (prev && gap <= lines[k].height * 2.2 && inNameColumn && /[A-Za-z]/.test(t) && t.length <= 40) prev.name = `${prev.name} ${t}`.trim();
        continue;
      }
      items.push(row.item);
      if (row.problems.length) lineProblems.push({ line: items.length, problems: row.problems });
    }
    return { items, lineProblems };
  };
  const rowScore = (r: ReturnType<typeof readRows>) => r.items.length * 10 - r.lineProblems.reduce((n, p) => n + p.problems.length, 0) * 3;
  let rows = readRows(anchors);
  // From a photo, heading positions can be off: keep the reading that checks out better
  if (source === 'ocr' && header) {
    const free = readRows(null);
    if (rowScore(free) > rowScore(rows)) rows = free;
  }
  const { items, lineProblems } = rows;
  if (source === 'ocr' && items.length) {
    // A photo can drop the decimal point of the total: take the reading nearest to what the lines add up to
    const sum = items.reduce((n, it) => n + (it.amount ?? 0), 0);
    const opts = totalReadings.flatMap((t) => numberOptions(t));
    const close = opts.filter((o) => Math.abs(o - sum) <= sum * 0.03).sort((a, b) => Math.abs(a - sum) - Math.abs(b - sum))[0];
    if (close != null) billTotal = close;
  }

  const notes = [
    source === 'ocr' ? 'Read from a photo/scan with free OCR — compare every line with the bill before saving.' : null,
    !header ? 'Item table header not recognised; columns were guessed from the row layout.' : null,
    ...lineProblems.map((p) => `Line ${p.line}: ${p.problems.join('; ')}`),
  ].filter(Boolean).join(' ');

  return {
    supplierName, supplierGstin: gstin, invoiceNo, invoiceDate, billTotal, billDiscount, roundOff,
    items, notes: notes || null, lineProblems,
  };
}
