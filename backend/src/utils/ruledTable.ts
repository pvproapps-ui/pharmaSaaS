import type { ReadBill } from './billReader';
import { parseExpiry, Word } from './invoiceParser';

/**
 * Item tables in phone photos of printed bills, read column by column.
 *
 * A curled or tilted page bends each printed row, so words of one row end up at
 * different heights and whole-page OCR mixes the rows. Columns stay put: the
 * printed vertical rules (and wide blank gutters) mark where each column is, a
 * narrow strip per column reads cleanly, and the cells keep their top-to-bottom
 * order. Rows are then lined up across columns, and qty × rate = amount (with the
 * P.T.R column as a second rate) decides the numbers when a cell is unreadable —
 * e.g. a quantity ticked over with a pen.
 */

export type ColKind = 'name' | 'pack' | 'hsn' | 'exp' | 'batch' | 'qty' | 'free' | 'rate' | 'ptr' | 'amount' | 'mrp' | 'gst' | 'disc' | 'ignore';
/** A text line in a strip; words carry page x positions when known */
export interface Cell { text: string; y: number; words?: { text: string; x0: number; x1: number }[] }
export interface Strip { x0: number; x1: number; cells: Cell[] }
export interface Column { kind: ColKind; x0: number; x1: number; headerY: number | null; cells: Cell[]; raw?: Cell[] }
type Item = ReadBill['items'][number];

const n = (s: string) => s.toLowerCase().replace(/[^a-z0-9%]/g, '');

/** Column headings as OCR tends to read them on photos ("AMOUNT" → "“MOUNT", "QTY" → "Ory") */
const HEAD: [RegExp, ColKind][] = [
  [/^(old|oldmrp|oldmr|oldnrp|oldm)/, 'ignore'],
  [/^(mfg|mfr|mfgr|company|comp|mfgname)$/, 'ignore'],
  [/^(ptr|pir|p1r|ptrs)$/, 'ptr'],
  [/^(product|item|particular|description|medicine|nameofproduct|productname|itemname)/, 'name'],
  [/^(pack|packing|pkg|uom|unit|pck)/, 'pack'],
  [/^(hsn|hsncode|hsnsac)/, 'hsn'],
  [/^(exp|expiry|expdt|expdate|expiry)/, 'exp'],
  [/^(batch|batchno|bno|batno)/, 'batch'],
  [/^(qty|qly|oty|ory|qtv|quantity|qnty|billqty)$/, 'qty'],
  [/^(free|frei|fre|fqty|freeqty|sch|bonus)$/, 'free'],
  [/^(rate|rat|prate|purrate|price|netrate)$/, 'rate'],
  [/^(amount|mount|amoun|amt|amout|value|netamt|total)$/, 'amount'],
  [/^(mrp|m\.?r\.?p|mlr|mlrp|nrp|vlrp|mr)$/, 'mrp'],
  [/^(gst|gst%|gstrate|gstrate%|igst|igst%|tax|tax%|[35g][s5][t1l]%?)$/, 'gst'],
  [/^(dis|disc|dis%|disc%|discount|cd)%?$/, 'disc'],
];
export const headingKind = (text: string): ColKind | null => {
  const t = n(text);
  if (!t || t.length > 14) return null;
  return HEAD.find(([re]) => re.test(t))?.[1] ?? null;
};

const LINE_GST = [0, 5, 12, 18, 28, 3, 40];
const r2 = (v: number) => Math.round(v * 100) / 100;

/** Money/quantity cell → number ("_ 106.66" → 106.66, "1,042.59" → 1042.59) */
export function cellNumber(raw: string): number | null {
  const t = raw.replace(/[,₹]/g, '').replace(/(\d):(\d)/g, '$1.$2').replace(/(\d)\.(?=\D*$)/, '$1').replace(/^[^0-9]+/, '').replace(/[^0-9.]+$/, '');
  if (!/^\d+(\.\d+)?$/.test(t)) return null;
  return Number(t);
}

/** "08.46" can't be a printed amount: OCR dropped or misread the first digit — try 1–9 */
function amountOptions(raw: string): { v: number; repaired: boolean }[] {
  const t = raw.replace(/[,₹]/g, '').replace(/^[^0-9]+/, '').replace(/[^0-9.]+$/, '');
  const v = cellNumber(raw);
  if (v == null) return [];
  const out = [{ v, repaired: false }];
  if (/^0\d/.test(t)) for (let d = 1; d <= 9; d++) out.push({ v: Number(`${d}${t.slice(1)}`), repaired: true });
  return out;
}

const near = (a: number, b: number, tol = 0.006) => Math.abs(a - b) <= Math.max(0.03, Math.abs(b) * tol);

/** What a column holds, from its cells, when its heading wasn't read */
export function guessKind(cells: Cell[]): ColKind | null {
  const v = cells.map((c) => c.text.trim()).filter(Boolean);
  if (v.length < 2) return null;
  const share = (f: (s: string) => boolean) => v.filter(f).length / v.length;
  if (share((s) => !!parseExpiry(s.replace(/\s/g, ''))) >= 0.6) return 'exp';
  if (share((s) => /^\d{4,8}$/.test(s.replace(/\s/g, ''))) >= 0.6) return 'hsn';
  // GST rates, the decimal point sometimes lost ("50" for 5.0)
  const gstLike = (s: string) => { const v = cellNumber(s); return v != null && (LINE_GST.includes(v) || (!s.includes('.') && LINE_GST.includes(v / 10))); };
  if (share(gstLike) >= 0.6 && share((s) => (cellNumber(s) ?? 99) < 41) >= 0.8) return 'gst';
  if (share((s) => /^\d+\s*(s|'s|ml|m|mi|gm|g|tab|caps?)$/i.test(s.replace(/[.,]/g, '').trim()) || /^\d+\s*[x×]\s*\d+$/i.test(s)) >= 0.5) return 'pack';
  if (share((s) => /[a-z]{3,}/i.test(s) && s.split(/\s+/).length >= 2) >= 0.6) return 'name';
  if (share((s) => /^(?=.*\d)(?=.*[a-z])[a-z0-9\-/]{4,15}$/i.test(s.replace(/\s/g, ''))) >= 0.6) return 'batch';
  return null;
}

/**
 * Columns from the printed vertical rules (and wide blank gutters between rules).
 * `ink` is a dark-mark map of the page (1 = ink), rows y0..y1 the item area.
 */
export function columnBounds(ink: Uint8Array, W: number, H: number, y0: number, y1: number, lineInk: Uint8Array): number[] {
  const top = Math.max(0, Math.floor(y0)), bot = Math.min(H, Math.ceil(y1));
  if (bot - top < 40) return [];
  // Vertical rules: straight, nearly vertical, covering most of the band
  const found: { x: number; cov: number }[] = [];
  for (let a = -4; a <= 4.001; a += 0.25) {
    const t = Math.tan((a * Math.PI) / 180);
    for (let x = 0; x < W; x += 1) {
      let hit = 0, cnt = 0, gaps = 0, miss = 0, run = 0, longest = 0;
      for (let y = top; y < bot; y += 3) {
        const xx = Math.round(x + (y - top) * t);
        if (xx < 1 || xx >= W - 1) continue;
        cnt++;
        const k = y * W + xx;
        if (lineInk[k] || lineInk[k - 1] || lineInk[k + 1]) { hit++; run++; longest = Math.max(longest, run); if (miss >= 3) gaps++; miss = 0; } else { miss++; run = 0; }
      }
      // A rule is one stroke: few breaks (a pen tick), or one long unbroken stretch before a
      // curl takes it off the straight line. Digits stacked row on row break at every row gap.
      if (cnt > 10 && hit / cnt >= 0.45 && (gaps <= 4 || longest >= cnt * 0.3)) found.push({ x: Math.round(x + ((bot - top) / 2) * t), cov: hit / cnt });
    }
  }
  found.sort((p, q) => q.cov - p.cov);
  const rules: number[] = [];
  for (const f of found) if (!rules.some((r) => Math.abs(r - f.x) < W * 0.009)) rules.push(f.x);
  rules.sort((p, q) => p - q);
  // Wide blank gutters (columns printed without a rule between them)
  const proj = new Uint32Array(W);
  for (let y = top; y < bot; y++) for (let x = 0; x < W; x++) proj[x] += ink[y * W + x];
  const lim = (bot - top) * 0.01, minGap = Math.round(W * 0.013);
  const gutters: number[] = [];
  let s = -1;
  for (let x = 0; x <= W; x++) {
    const blank = x < W && proj[x] <= lim;
    if (blank && s < 0) s = x;
    if (!blank && s >= 0) { if (x - s >= minGap) gutters.push(Math.round((s + x) / 2)); s = -1; }
  }
  const all = [...rules];
  for (const g of gutters) if (!all.some((r) => Math.abs(r - g) < W * 0.02)) all.push(g);
  return all.sort((p, q) => p - q);
}

/** Cells of one strip: drop what's above its heading and what's below the table (a big gap after the rows) */
/**
 * A strip whose heading line holds several headings ("MFG DIS% PRODUCT NAME", "M.R.P GST%")
 * spans several printed columns with no rule between them: split it at the headings.
 */
export function splitStrip(strip: Strip, minHeaderY: number): Strip[] {
  for (const c of strip.cells) {
    if (c.y < minHeaderY - 5 || !c.words?.length) continue;
    const heads = c.words.filter((w) => headingKind(w.text));
    // "PRODUCT NAME", "BATCH NO", "HSN CODE": a second word of one heading is not a new column
    const starts = heads.filter((w, i) => i === 0 || headingKind(w.text) !== headingKind(heads[i - 1].text) && !(headingKind(heads[i - 1].text) === 'name' && /^name$/i.test(w.text)));
    if (starts.length < 2) continue;
    const cuts = starts.slice(1).map((w, i) => Math.round((starts[i].x1 + w.x0) / 2));
    const edges = [strip.x0, ...cuts, strip.x1];
    // Left-aligned text (names) starts at its heading; numbers are right-aligned under theirs
    return edges.slice(0, -1).map((x0, i) => {
      const x1 = edges[i + 1];
      const cells = strip.cells.map((cell) => {
        if (!cell.words?.length) return cell;
        const ws = cell.words.filter((w) => (w.x0 + w.x1) / 2 >= x0 && (w.x0 + w.x1) / 2 < x1);
        return { ...cell, text: ws.map((w) => w.text).join(' '), words: ws };
      }).filter((cell) => cell.text.trim());
      return { x0, x1, cells };
    });
  }
  return splitByGap(strip);
}

/**
 * Two number columns in one strip with no rule or readable heading between them
 * ("43.07 5.0" — MRP and GST): split at the blank gap the numbers on every line share.
 */
export function splitByGap(strip: Strip): Strip[] {
  const lines = strip.cells.filter((c) => (c.words?.filter((w) => /\d/.test(w.text)).length ?? 0) >= 2);
  if (lines.length < 2 || lines.length < strip.cells.filter((c) => /\d/.test(c.text)).length * 0.5) return [strip];
  const w = Math.ceil(strip.x1 - strip.x0) + 1;
  const used = new Uint16Array(w);
  for (const c of strip.cells) for (const wd of c.words ?? []) for (let x = Math.max(0, Math.floor(wd.x0 - strip.x0)); x <= Math.min(w - 1, Math.ceil(wd.x1 - strip.x0)); x++) used[x]++;
  // The widest blank run with numbers on both sides on most two-number lines
  let best: { at: number; width: number } | null = null, s0 = -1;
  for (let x = 0; x <= w; x++) {
    const blank = x < w && used[x] === 0;
    if (blank && s0 < 0) s0 = x;
    if (!blank && s0 >= 0) {
      const at = strip.x0 + (s0 + x) / 2;
      const both = lines.filter((c) => c.words!.some((wd) => wd.x1 < at && /\d/.test(wd.text)) && c.words!.some((wd) => wd.x0 > at && /\d/.test(wd.text))).length;
      if (s0 > 0 && x < w && x - s0 >= 6 && both >= lines.length * 0.6 && (!best || x - s0 > best.width)) best = { at, width: x - s0 };
      s0 = -1;
    }
  }
  if (!best) return [strip];
  const cut = best.at;
  const side = (left: boolean): Strip => ({
    x0: left ? strip.x0 : cut, x1: left ? cut : strip.x1,
    cells: strip.cells.map((c) => {
      if (!c.words?.length) return c;
      const ws = c.words.filter((wd) => ((wd.x0 + wd.x1) / 2 < cut) === left);
      return { ...c, text: ws.map((wd) => wd.text).join(' '), words: ws };
    }).filter((c) => c.text.trim()),
  });
  return [side(true), side(false)];
}

export function stripColumn(strip: Strip, minHeaderY: number): Column {
  const cells = strip.cells.filter((c) => c.text.replace(/[^a-z0-9]/gi, '').length > 0);
  let kind: ColKind | null = null;
  let headerY: number | null = null;
  // The heading: a whole-line match beats one word of a line ("I MFG 1" is the MFG heading with
  // specks around it); between equals, the one nearest the rows (text above the table can look like a heading)
  let strength = 0;
  for (const c of cells) {
    if (c.y < minHeaderY - 5) continue;
    const words = c.text.split(/\s+/).filter((w) => w.replace(/[^a-z]/gi, '').length >= 2);
    const whole = headingKind(c.text) ?? headingKind(words.slice(0, 2).join(''));
    const one = words.map(headingKind).find((x) => x);
    const k = whole ?? one, st = whole ? 2 : one ? 1 : 0;
    if (k && st >= strength) { kind = k; headerY = c.y; strength = st; }
    // Rows have begun: a value line after a heading
    if (headerY != null && c.y > headerY && !k && /\d/.test(c.text)) break;
  }
  let body = cells.filter((c) => (headerY != null ? c.y > headerY + 5 : c.y >= minHeaderY));
  // Rows are evenly spaced; the table ends at the first gap of more than ~2.6 rows
  // (spacing from cells with real text: pen-mark specks between rows would make it look tiny)
  const solid = body.filter((c) => c.text.replace(/[^a-z0-9]/gi, '').length >= 2);
  if (solid.length >= 3) {
    const gaps = solid.slice(1).map((c, i) => c.y - solid[i].y).sort((a, b) => a - b);
    const pitch = gaps[Math.floor(gaps.length / 2)];
    const endAt = solid.find((c, i) => i > 0 && c.y - solid[i - 1].y > pitch * 2.6);
    if (endAt) body = body.filter((c) => c.y < endAt.y);
  }
  return { kind: kind ?? guessKind(body) ?? 'ignore', x0: strip.x0, x1: strip.x1, headerY, cells: body };
}

/**
 * Line up a column's cells with the reference rows: the best scale + shift (RANSAC
 * over pairs), so a column lifted or stretched by the page curl still lands on the
 * right rows. Returns the row index of each cell (or −1).
 */
export function alignToRows(cells: Cell[], rows: number[]): number[] {
  return alignFit(cells, rows).idx;
}

/**
 * As alignToRows, returning the fit too. Ties (cells on consecutive rows fit one row up
 * as well as in place) go to the offset nearest `prior` — neighbouring columns curl together.
 */
export function alignFit(cells: Cell[], rows: number[], prior = 0): { idx: number[]; b: number } {
  if (!cells.length || !rows.length) return { idx: cells.map(() => -1), b: prior };
  if (cells.length === rows.length) {
    // Same count and same order: one-to-one, unless that would stretch the column oddly
    const a = rows.length > 1 ? (cells[cells.length - 1].y - cells[0].y) / (rows[rows.length - 1] - rows[0]) : 1;
    if (a > 0.75 && a < 1.33) return { idx: cells.map((_, i) => i), b: cells[Math.floor(cells.length / 2)].y - rows[Math.floor(rows.length / 2)] };
  }
  const pitch = rows.length > 1 ? (rows[rows.length - 1] - rows[0]) / (rows.length - 1) : 40;
  // Offset of the column at its middle row: neighbouring columns never drift a whole row apart
  const mid = rows[Math.floor(rows.length / 2)];
  let best = { score: -1, resid: Infinity, a: 1, b: cells[0].y - rows[0], off: Infinity };
  const tryFit = (a: number, b: number) => {
    let score = 0, resid = 0;
    for (const c of cells) {
      const d = Math.min(...rows.map((r) => Math.abs(c.y - (a * r + b))));
      if (d <= pitch * a * 0.35) { score++; resid += d; }
    }
    const off = a * mid + b - mid;
    // Most cells on rows; then the offset nearest the neighbours'; between near-equal offsets, the closer fit
    const dOff = Math.abs(off - prior) - Math.abs(best.off - prior);
    const better = score > best.score || (score === best.score && (dOff < -pitch * 0.3 || (Math.abs(dOff) <= pitch * 0.3 && resid < best.resid)));
    if (better) best = { score, resid, a, b, off };
  };
  for (let i = 0; i < cells.length; i++) for (let k = 0; k < rows.length; k++) {
    tryFit(1, cells[i].y - rows[k]);
    for (let j = i + 1; j < cells.length; j++) for (let l = k + 1; l < rows.length; l++) {
      const a = (cells[j].y - cells[i].y) / (rows[l] - rows[k]);
      if (a > 0.75 && a < 1.33) tryFit(a, cells[i].y - a * rows[k]);
    }
  }
  const taken = new Map<number, { cell: number; d: number }>();
  const out = cells.map(() => -1);
  cells.forEach((c, i) => {
    let k = -1, dk = Infinity;
    rows.forEach((r, j) => { const d = Math.abs(c.y - (best.a * r + best.b)); if (d < dk) { dk = d; k = j; } });
    if (k < 0 || dk > pitch * best.a * 0.45) return;
    const prev = taken.get(k);
    if (prev && prev.d <= dk) return;
    if (prev) out[prev.cell] = -1;
    taken.set(k, { cell: i, d: dk });
    out[i] = k;
  });
  return { idx: out, b: best.off };
}

/** OCR slips in product names: "S00MG" → "500MG", "IGM" → "1GM", "TAR" → "TAB" */
export function cleanName(s: string): string {
  const base = s.replace(/[~—–_"“”'`|\\]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/^([0-9.%()\[\]]+\s+)+/, '').toUpperCase();
  return base.split(' ').map((t) => {
    // Strength: digits read as S / O / I / l before a unit
    const m = t.match(/^([0-9SOIl]+(?:\.[0-9SOIl]+)?)(MG|MCG|GM|G|ML|IU|%)$/);
    // Letters-only strengths ("SOOMG", "IGM") only before a clear unit, never a bare G ("SIG")
    if (m && (/[0-9]/.test(m[1]) || m[2] !== 'G')) {
      const digits = m[1].replace(/S/g, '5').replace(/O/g, '0').replace(/[Il]/g, '1');
      if (/^\d+(\.\d+)?$/.test(digits)) return digits + m[2];
    }
    if (/^(TAR|TAD|TA8|TAH|IAB|TAP|TAS)$/.test(t)) return 'TAB';
    if (/^(CAF|CAR)$/.test(t)) return 'CAP';
    return t;
  }).join(' ');
}
/** "Is" / "ls" → "1s" (OCR reads 1 as I or l), "10m" → "10ml", "60MI," → "60ML" */
export function cleanPack(s: string): string | null {
  let t = s.replace(/[.,;:'"`|]/g, '').replace(/\s+/g, '');
  if (/^[Il|]s$/i.test(t)) t = '1s';
  // "ISS" → "15S", "I0s" → "10s": digits of a pack count read as letters
  const pm = t.match(/^([0-9IlSO]{1,3})(s|S|ml|mL|ML)$/);
  if (pm && /[IlSO]/.test(pm[1])) t = pm[1].replace(/[Il]/g, '1').replace(/S/g, '5').replace(/O/g, '0') + pm[2];
  t = t.replace(/^[Il](?=\d)/, '1').replace(/^(\d+)[Il]$/, '$1l').replace(/m[Il1]$/i, (m) => `${m[0]}L`).replace(/^(\d+)m$/i, '$1ml');
  if (/^0+(\D|$)/.test(t)) return null;
  return /^\d+(\.\d+)?(s|ml|mL|ML|g|gm|GM|tab|TAB|cap|CAP|S)$/i.test(t) || /^\d+[x×]\d+$/i.test(t) ? t : null;
}
const cleanBatch = (s: string) => {
  const t = s.replace(/['`"“”|,;:!]/g, '').replace(/\s+/g, '').replace(/^[^A-Z0-9]+|[^A-Z0-9]+$/gi, '').toUpperCase();
  return /^[A-Z0-9\-/]{3,20}$/.test(t) && /\d/.test(t) ? t : null;
};
const cleanHsn = (s: string) => {
  let t = s.replace(/\D/g, '');
  // A column rule read as "1" in front of an 8-digit code
  if (t.length === 9 && t[0] === '1') t = t.slice(1);
  return t.length >= 4 && t.length <= 8 ? t : null;
};
const cleanExp = (s: string) => {
  const t = s.replace(/[|'`\s!"“”]/g, '').replace(/^[^0-9A-Z]+|[^0-9A-Z]+$/gi, '');
  return parseExpiry(t) ?? parseExpiry(t.replace(/^(\d{2})(\d{4})$/, '$1/$2')) ?? null;
};

/** One row's cells → a bill line, with qty × rate = amount deciding unreadable numbers */
export function buildItem(get: (k: ColKind) => string | null): { item: Item; problems: string[]; confirmed: boolean } | null {
  const name = get('name') ? cleanName(get('name')!) : '';
  if (!/[A-Z]{3}/.test(name)) return null;
  if (!['rate', 'ptr', 'amount', 'mrp', 'qty'].some((k) => get(k as ColKind) && cellNumber(get(k as ColKind)!) != null)) return null;
  const problems: string[] = [];
  const rates = [get('rate'), get('ptr')].map((t) => (t ? cellNumber(t) : null)).filter((v): v is number => v != null && v > 0);
  const amounts = get('amount') ? amountOptions(get('amount')!) : [];
  const qtyRead = get('qty') ? cellNumber(get('qty')!) : null;
  let qty: number | null = null, rate: number | null = null, amount: number | null = null, confirmed = false;
  // 1) printed qty fits a rate and the amount
  if (qtyRead && qtyRead > 0) {
    for (const r of rates) for (const a of amounts) if (!confirmed && near(qtyRead * r, a.v)) { qty = qtyRead; rate = r; amount = a.v; confirmed = true; }
  }
  // 2) qty worked out from amount ÷ rate (whole or half packs), the unrepaired amount first
  if (!confirmed) {
    for (const a of [...amounts.filter((x) => !x.repaired), ...amounts.filter((x) => x.repaired)]) {
      for (const r of rates) {
        const q = a.v / r;
        const q2 = Math.round(q * 2) / 2;
        if (!confirmed && q2 >= 0.5 && q2 <= 100000 && near(q2 * r, a.v, 0.004)) { qty = q2; rate = r; amount = a.v; confirmed = true; }
      }
    }
    if (confirmed && qtyRead !== qty) problems.push(qtyRead == null ? `qty not readable — worked out as ${qty} from amount ÷ rate` : `qty read as ${qtyRead}, worked out as ${qty} from amount ÷ rate`);
  }
  if (!confirmed) {
    qty = qtyRead && qtyRead > 0 ? qtyRead : null;
    rate = rates[0] ?? null;
    amount = amounts[0]?.v ?? null;
    problems.push('qty, rate and amount could not be confirmed against each other — check them');
  }
  const freeTxt = get('free');
  const freeV = freeTxt && /^\s*\d+(\.\d+)?\s*$/.test(freeTxt) ? Number(freeTxt.trim()) : null;
  const free = freeV != null && freeV <= Math.max(50, (qty ?? 0) * 2) && Number.isInteger(freeV * 2) ? freeV : 0;
  if (freeTxt && freeV == null) problems.push('free qty not readable — check it');
  let gstV = get('gst') ? cellNumber(get('gst')!) : null;
  // "50" for 5.0, "120" for 12.0: the decimal point lost
  if (gstV != null && !LINE_GST.includes(gstV) && !get('gst')!.includes('.') && LINE_GST.includes(gstV / 10)) gstV = gstV / 10;
  const gst = gstV != null && LINE_GST.includes(gstV) ? gstV : null;
  // A money cell mixed with letters ("A O77") is a smudge, not a price
  let mrpV = get('mrp') && !/[a-z]/i.test(get('mrp')!) ? cellNumber(get('mrp')!) : null;
  // Decimal point lost ("3247" for 32.47): prices are printed with paise
  if (mrpV != null && rate && !get('mrp')!.includes('.') && mrpV > rate * 4 && mrpV / 100 >= rate && mrpV / 100 <= rate * 4) mrpV = r2(mrpV / 100);
  // An MRP below the purchase rate is a misread
  if (mrpV != null && rate != null && mrpV < rate) { problems.push(`MRP read as ${mrpV} (below the rate) — enter it from the bill`); mrpV = null; }
  const disc = get('disc') ? cellNumber(get('disc')!) : null;
  const expiry = get('exp') ? cleanExp(get('exp')!) : null;
  const batch = get('batch') ? cleanBatch(get('batch')!) : null;
  if (gst == null) problems.push('GST % not read — check it');
  if (!expiry) problems.push('expiry not found');
  if (!batch) problems.push('batch number not found');
  return {
    item: {
      name, pack: get('pack') ? cleanPack(get('pack')!) : null, hsn: get('hsn') ? cleanHsn(get('hsn')!) : null, batchNo: batch, expiry,
      qty: qty ?? 0, freeQty: free, mrp: mrpV, rate: rate ?? 0, discountPercent: disc != null && disc < 60 ? disc : 0, gstPercent: gst, amount,
    },
    problems,
    confirmed,
  };
}

/** Columns → bill lines. Rows come from the most complete of the well-read columns. */
export function rowsFromColumns(cols: Column[]): { items: Item[]; problems: { line: number; problems: string[] }[]; confirmed: number } {
  const byKind = new Map<ColKind, Column>();
  const letters = (c: Column) => c.cells.reduce((t, x) => t + (x.text.match(/[a-z]/gi)?.length ?? 0), 0) / Math.max(1, c.cells.length);
  // A column named by its printed heading beats one guessed from its cells; for names, the longer text
  // (the manufacturer column holds short words like "FRANC", "MANKI" — never the product)
  const better = (c: Column, prev: Column) => (!!c.headerY !== !!prev.headerY ? !!c.headerY
    : c.kind === 'name' ? letters(c) > letters(prev) : c.cells.length > prev.cells.length);
  // Only cells that can be what the column holds: pen strokes and specks must not become rows
  const valid = (kind: ColKind, t: string) => {
    switch (kind) {
      case 'name': return /[a-z]{3}/i.test(t);
      case 'exp': return !!cleanExp(t);
      case 'hsn': return !!cleanHsn(t);
      case 'batch': return !!cleanBatch(t);
      case 'pack': return !!cleanPack(t);
      // Prices: digits with paise and no letters ("43.01", "_ 106.66"); smudges like "A O77" don't count
      case 'mrp': case 'rate': case 'amount': case 'ptr': return !/[a-z]/i.test(t) && /\d/.test(t);
      default: return /\d/.test(t);
    }
  };
  cols = cols.map((c) => (c.kind === 'ignore' ? c : { ...c, raw: c.cells, cells: c.cells.filter((x) => valid(c.kind, x.text)) }));
  for (const c of cols) {
    if (c.kind === 'ignore' || !c.cells.length) continue;
    const prev = byKind.get(c.kind);
    if (!prev || better(c, prev)) byKind.set(c.kind, c);
  }
  const moneyLike = (c: Column) => c.cells.length >= 2 && c.cells.filter((x) => /\d+[.:]\d{2}\D*$/.test(x.text.trim())).length >= c.cells.length * 0.6;
  // Rate heading not read: the unnamed money column just left of the amount
  const amt = byKind.get('amount');
  if (amt && !byKind.has('rate')) {
    const left = cols.filter((c) => c.kind === 'ignore' && c.x1 <= amt.x0 + 10 && amt.x0 - c.x1 < 60 && moneyLike(c));
    if (left.length) byKind.set('rate', { ...left[left.length - 1], kind: 'rate' });
  }
  // An unnamed money column right of the amount (P.T.R printed after GST): a second reading of the rate
  const amountCol = byKind.get('amount');
  if (amountCol && !byKind.has('ptr')) {
    const extra = cols.find((c) => c.kind === 'ignore' && c.x0 > amountCol.x1 && c.cells.length >= 2
      && c.cells.filter((x) => /^\D*\d+\.\d{2}\D*$/.test(x.text.trim())).length >= c.cells.length * 0.6);
    if (extra) byKind.set('ptr', { ...extra, kind: 'ptr' });
  }
  if (!byKind.has('name')) return { items: [], problems: [], confirmed: 0 };
  // Rows from the fullest short-value column; names (which wrap and catch marks) only as the last choice
  const refKinds: ColKind[] = ['exp', 'hsn', 'batch', 'pack', 'name'];
  const ref = refKinds.map((k) => byKind.get(k)).filter((c): c is Column => !!c).sort((a, b) => b.cells.length - a.cells.length)[0];
  // Rows from the reference column, aligned to the nearest neighbour columns' own heights
  const rows = ref.cells.map((c) => c.y);
  const assign = new Map<ColKind, (string | null)[]>();
  // Fullest columns first; each later column leans on the offset of its nearest aligned neighbour
  const fitted: { x: number; b: number }[] = [{ x: (ref.x0 + ref.x1) / 2, b: 0 }];
  const order = [...byKind.entries()].sort((p, q) => q[1].cells.length - p[1].cells.length);
  const alignColumn = (kind: ColKind, col: Column): (string | null)[] => {
    const vals: (string | null)[] = rows.map(() => null);
    const cx = (col.x0 + col.x1) / 2;
    const prior = [...fitted].sort((p, q) => Math.abs(p.x - cx) - Math.abs(q.x - cx))[0].b;
    // One cell per row (misreads included): one-to-one, the misread cells simply come out empty
    const raw = col.raw ?? col.cells;
    const oneToOne = col !== ref && raw.length === rows.length && raw.length > 1
      && (raw[raw.length - 1].y - raw[0].y) / (rows[rows.length - 1] - rows[0]) > 0.75 && (raw[raw.length - 1].y - raw[0].y) / (rows[rows.length - 1] - rows[0]) < 1.33;
    if (col === ref) col.cells.forEach((c, i) => { vals[i] = c.text; });
    else if (oneToOne) {
      raw.forEach((c, i) => { vals[i] = valid(kind, c.text) ? c.text : null; });
      fitted.push({ x: cx, b: raw[Math.floor(raw.length / 2)].y - rows[Math.floor(rows.length / 2)] });
    }
    else {
      const fit = alignFit(col.cells, rows, prior);
      fit.idx.forEach((k, i) => { if (k >= 0) vals[k] = col.cells[i].text; });
      fitted.push({ x: cx, b: fit.b });
      // Few cells read and nothing to check them against: a value on the wrong row (an MRP, a
      // batch) is worse than an empty cell the user fills in
      if (['mrp', 'batch', 'hsn', 'exp', 'pack'].includes(kind) && vals.filter((v) => v != null).length < rows.length * 0.6) vals.fill(null);
    }
    return vals;
  };
  for (const [kind, col] of order) assign.set(kind, alignColumn(kind, col));
  if (process.env.RULED_TABLE_DEBUG === '2') {
    console.error(`[rows] ref=${ref.kind} ${rows.map(Math.round).join(',')}`);
    for (const [k, v] of assign) console.error(`[rows] ${k}: ${v.map((x) => x ?? '·').join(' | ')}`);
  }

  // Number columns whose headings weren't read (shaded heading rows): qty × rate = amount names
  // three of them; the price a little above the rate is the MRP; one small % on every row is Dis.
  const notes: string[] = [];
  if (!assign.has('amount') || !assign.has('rate')) {
    const numeric = cols.filter((c) => c.kind === 'ignore' && c.cells.filter((x) => cellNumber(x.text) != null).length >= Math.max(2, rows.length * 0.5));
    const cand = [
      ...numeric.map((c) => ({ col: c, vals: alignColumn('rate', { ...c, kind: 'rate', raw: c.cells, cells: c.cells.filter((x) => cellNumber(x.text) != null) }), known: null as ColKind | null })),
      ...(['qty', 'rate', 'amount'] as ColKind[]).filter((k) => assign.has(k)).map((k) => ({ col: byKind.get(k)!, vals: assign.get(k)!, known: k as ColKind | null })),
    ];
    const num = (v: string | null) => (v ? cellNumber(v) : null);
    let best: { q: number; r: number; a: number; score: number } | null = null;
    for (let q = 0; q < cand.length; q++) for (let r = 0; r < cand.length; r++) for (let a = 0; a < cand.length; a++) {
      if (q === r || r === a || q === a) continue;
      if ((cand[q].known && cand[q].known !== 'qty') || (cand[r].known && cand[r].known !== 'rate') || (cand[a].known && cand[a].known !== 'amount')) continue;
      let score = 0;
      rows.forEach((_, k) => { const Q = num(cand[q].vals[k]), R = num(cand[r].vals[k]), A = num(cand[a].vals[k]); if (Q && R && A && Q < A && near(Q * R, A)) score++; });
      if (score >= Math.max(2, rows.length * 0.4) && (!best || score > best.score)) best = { q, r, a, score };
    }
    if (best) {
      const used = new Set([best.q, best.r, best.a]);
      assign.set('qty', cand[best.q].vals); assign.set('rate', cand[best.r].vals); assign.set('amount', cand[best.a].vals);
      const rateNums = cand[best.r].vals.map(num);
      const rest = cand.filter((_, i) => !used.has(i) && !cand[i].known);
      // MRP: above the rate on most rows, not wildly (retail margin)
      const mrp = rest.map((c) => {
        const ratios = c.vals.map((v, k) => { const m = num(v), r = rateNums[k]; return m && r ? m / r : null; }).filter((x): x is number => x != null);
        const ok = ratios.filter((x) => x >= 1 && x <= 4).length;
        return { c, ok, med: ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)] ?? 0 };
      }).filter((x) => x.ok >= Math.max(2, rows.length * 0.5)).sort((a, b) => Math.abs(a.med - 1.3) - Math.abs(b.med - 1.3))[0];
      if (mrp && !assign.has('mrp')) assign.set('mrp', mrp.c.vals);
      // Dis.: the same small % on most rows; it only becomes a line discount when the amounts include it
      const dis = rest.filter((c) => c !== mrp?.c).find((c) => {
        const vs = c.vals.map(num).filter((v): v is number => v != null);
        return vs.length >= rows.length * 0.6 && vs.every((v) => v < 60) && vs.filter((v) => v === vs[0]).length >= vs.length * 0.7 && vs[0] > 0;
      });
      if (dis && !assign.has('disc')) {
        const d = num(dis.vals.find((v) => num(v) != null) ?? null)!;
        const q = assign.get('qty')!, r = assign.get('rate')!, a = assign.get('amount')!;
        const inAmount = rows.some((_, k) => { const Q = num(q[k]), R = num(r[k]), A = num(a[k]); return !!(Q && R && A && near(Q * R * (1 - d / 100), A)); });
        if (inAmount) assign.set('disc', dis.vals);
        else notes.push(`Dis. ${d}% is printed on the lines but not taken off the amounts — if the bill gives it, enter it as the invoice discount.`);
      }
    }
  }
  // MRP heading not read: the unnamed price column a little above the rate on most rows
  if (!assign.has('mrp') && assign.has('rate')) {
    const num = (v: string | null) => (v ? cellNumber(v) : null);
    const rateNums = assign.get('rate')!.map(num);
    const pick = cols.filter((c) => c.kind === 'ignore' && c.cells.filter((x) => cellNumber(x.text) != null).length >= Math.max(2, rows.length * 0.5)).map((c) => {
      const vals = alignColumn('mrp', { ...c, kind: 'mrp', raw: c.cells, cells: c.cells.filter((x) => !/[a-z]/i.test(x.text) && cellNumber(x.text) != null) });
      const ratios = vals.map((v, k) => { const m = num(v), r = rateNums[k]; return m && r ? m / r : null; }).filter((x): x is number => x != null);
      return { vals, ok: ratios.filter((x) => x >= 1.05 && x <= 3).length, med: ratios.sort((a, b) => a - b)[Math.floor(ratios.length / 2)] ?? 0 };
    }).filter((x) => x.ok >= Math.max(2, rows.length * 0.5)).sort((a, b) => Math.abs(a.med - 1.3) - Math.abs(b.med - 1.3))[0];
    if (pick) assign.set('mrp', pick.vals);
  }
  // Qty / free printed with one decimal ("1.0"): a cell read without its point ("10") is 1.0
  for (const k of ['qty', 'free'] as ColKind[]) {
    const vs = assign.get(k);
    if (!vs) continue;
    const filled = vs.filter((v): v is string => !!v && /\d/.test(v));
    if (filled.length >= 2 && filled.filter((v) => /\d\.\d/.test(v)).length >= filled.length * 0.6) {
      assign.set(k, vs.map((v) => (v && /^\s*\d{2,3}\s*$/.test(v) ? `${v.trim().slice(0, -1)}.${v.trim().slice(-1)}` : v)));
    }
  }
  // Free: a column scribbled over with a pen reads as noise — then none of it is trusted
  const freeVals = assign.get('free') ?? [];
  const freeCells = freeVals.filter((t) => t != null && t.trim());
  const freeClean = freeCells.filter((t) => /^\s*\d+(\.\d)?\s*$/.test(t!)).length;
  const freeTrusted = !freeCells.length || freeClean >= freeCells.length * 0.75;
  if (!freeTrusted) assign.set('free', freeVals.map(() => null));
  // GST: one rate on most bills — an unreadable cell takes the rate most lines show
  const gsts = (assign.get('gst') ?? []).map((t) => (t ? cellNumber(t) : null)).filter((v): v is number => v != null && LINE_GST.includes(v));
  const gstMode = gsts.length ? [...gsts].sort((a, b) => gsts.filter((x) => x === b).length - gsts.filter((x) => x === a).length)[0] : null;
  const items: Item[] = [];
  const problems: { line: number; problems: string[] }[] = [];
  let confirmed = 0;
  rows.forEach((_, k) => {
    const built = buildItem((kind) => {
      const v = assign.get(kind)?.[k] ?? null;
      if (kind === 'gst' && gstMode != null && gsts.length >= 2 && !LINE_GST.includes(v ? cellNumber(v) ?? -1 : -1)) return String(gstMode);
      return v;
    });
    if (!built) return;
    items.push(built.item);
    if (built.confirmed) confirmed++;
    if (!freeTrusted) built.problems.push('free qty column not readable (pen marks?) — enter free qty from the bill');
    if (built.problems.length) problems.push({ line: items.length, problems: built.problems });
  });
  if (notes.length && items.length) problems.unshift({ line: 0, problems: notes });
  return { items, problems, confirmed };
}

/** Where the item table is: from the heading row to the first footer line */
export function tableBand(words: Word[], H: number): { top: number; bottom: number } | null {
  const heads = words.filter((w) => headingKind(w.text));
  // The product heading, else the middle one of the other headings read (HSN, EXPIRY, BATCH, RATE…)
  const cols = heads.filter((w) => !['gst', 'ignore'].includes(headingKind(w.text)!));
  const byY = [...cols].sort((a, b) => a.y0 - b.y0);
  const nameHead = heads.find((w) => headingKind(w.text) === 'name') ?? (cols.length >= 3 ? byY[Math.floor(byY.length / 2)] : undefined);
  if (!nameHead) return rowsBand(words, H);
  // Curl lifts one side: accept headings up to ~15 % of the page above/below the product heading
  const near_ = heads.filter((w) => Math.abs(w.y0 - nameHead.y0) <= H * 0.15);
  const top = Math.min(...near_.map((w) => w.y0)) - 10;
  const footer = words
    .filter((w) => w.y0 > nameHead.y1 + 40 && /^(note|taxable|cgst|sgst|subtotal|bank|terms|total|amount in words)/i.test(w.text.replace(/[^a-z ]/gi, '')))
    .sort((a, b) => a.y0 - b.y0)[0];
  const bottom = footer ? footer.y0 - 10 : Math.min(H, nameHead.y1 + H * 0.6);
  return bottom - top > 60 ? { top, bottom } : null;
}

/**
 * No heading read (shaded heading rows often aren't): the item rows mark the table — the
 * month/year expiries ("10/27", "6/28") of the rows, with room above for the heading.
 */
function rowsBand(words: Word[], H: number): { top: number; bottom: number } | null {
  const exps = words.filter((w) => /^\d{1,2}[/-]\d{2}(\d{2})?$/.test(w.text.replace(/[^0-9/-]/g, '')) && parseExpiry(w.text.replace(/[^0-9/-]/g, ''))
    && !/^\d{1,2}[/-]\d{1,2}[/-]/.test(w.text)).sort((a, b) => a.y0 - b.y0);
  if (exps.length < 2) return null;
  // The longest run of expiries at a steady pitch is the item table
  const gaps = exps.slice(1).map((w, i) => w.y0 - exps[i].y0).filter((g) => g > 5).sort((a, b) => a - b);
  const pitch = gaps[Math.floor(gaps.length / 2)] ?? 40;
  let best = { from: 0, to: 0 }, from = 0;
  for (let i = 1; i <= exps.length; i++) {
    if (i === exps.length || exps[i].y0 - exps[i - 1].y0 > pitch * 3) {
      if (i - 1 - from > best.to - best.from) best = { from, to: i - 1 };
      from = i;
    }
  }
  if (best.to - best.from < 1) return null;
  const top = Math.max(0, exps[best.from].y0 - pitch * 2.5), bottom = Math.min(H, exps[best.to].y1 + pitch * 1.5);
  return { top, bottom };
}

export const ruledTable = { headingKind, guessKind, columnBounds, splitStrip, splitByGap, stripColumn, alignToRows, buildItem, rowsFromColumns, tableBand, cleanPack };
