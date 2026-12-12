/**
 * Turns a spoken/typed counter note such as
 *   "Dolo 650 10 qty sold and Crocin advance two strips"
 * into line items matched against the branch's medicines.
 *
 * Deterministic (no external AI service): number words → digits, quantity
 * detection that keeps numbers belonging to the name ("Dolo 650"), and fuzzy
 * token matching that tolerates speech-recognition misspellings ("dollo").
 */

export interface CatalogItem {
  id: string;
  productName: string;
  genericName: string | null;
  strength: string | null;
  form: string | null;
  mrp: unknown;
  instock: number;
  schedule: string;
}

export interface ParsedLine {
  spokenText: string;
  query: string;
  qty: number;
  match: (CatalogItem & { score: number }) | null;
  alternatives: (CatalogItem & { score: number })[];
}

const SPLIT = /\s*(?:,|;|&|\+|\band then\b|\band also\b|\band\b|\balso\b|\bplus\b|\bthen\b|\bnext\b)\s*/i;

const UNITS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19,
  a: 1, an: 1, single: 1, couple: 2, dozen: 12,
};
const TENS: Record<string, number> = { twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90 };

/** "twenty five" → "25", "hundred" → "100"; leaves other words alone */
export function wordsToDigits(text: string): string {
  const words = text.split(/\s+/);
  const out: string[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i].toLowerCase();
    const next1 = (words[i + 1] || '').toLowerCase();
    // Strengths are often read in pairs: "six fifty" = 650, "five hundred" handled below
    if (w in UNITS && UNITS[w] >= 1 && UNITS[w] <= 9 && w !== 'a' && w !== 'an' && next1 in TENS) {
      const next2 = (words[i + 2] || '').toLowerCase();
      const unit2 = next2 in UNITS && UNITS[next2] > 0 && UNITS[next2] < 10 && next2 !== 'a' && next2 !== 'an' ? UNITS[next2] : 0;
      out.push(String(UNITS[w] * 100 + TENS[next1] + unit2));
      i += unit2 ? 2 : 1;
      continue;
    }
    if (w in TENS) {
      const next = (words[i + 1] || '').toLowerCase();
      if (next in UNITS && UNITS[next] < 10 && UNITS[next] > 0) { out.push(String(TENS[w] + UNITS[next])); i++; continue; }
      out.push(String(TENS[w])); continue;
    }
    if (w === 'hundred') { const prev = Number(out[out.length - 1]); if (!isNaN(prev) && prev < 10) out[out.length - 1] = String(prev * 100); else out.push('100'); continue; }
    // "a"/"an" only count as 1 directly before a unit word ("a strip")
    if ((w === 'a' || w === 'an') && !/^(strip|box|bottle|pack|tablet|tab|piece)/i.test(words[i + 1] || '')) { out.push(words[i]); continue; }
    if (w in UNITS) { out.push(String(UNITS[w])); continue; }
    out.push(words[i]);
  }
  return out.join(' ');
}

const QTY_WORDS = '(?:qty|quantity|quantities|nos?|numbers?|pcs|pieces?|units?|strips?|tabs?|tablets?|caps?|capsules?|bottles?|boxes?|box|packs?|packets?|vials?|tubes?|sachets?)';
const FILLER = /\b(sold|sale|sell|selling|given|gave|give|to|customer|for|of|x|times|please|item|items|medicine)\b/gi;

// "500mg" → "500 mg" so spoken strengths match catalogue strengths
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9\s]/g, ' ').replace(/(\d)([a-z])/g, '$1 $2').replace(/\s+/g, ' ').trim();

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/** Similarity of two words, 0..1; prefixes count ("para" ~ "paracetamol") */
function wordSim(a: string, b: string): number {
  if (a === b) return 1;
  if (/^\d+$/.test(a) || /^\d+$/.test(b)) return a === b ? 1 : 0;
  if (a.length >= 3 && b.startsWith(a)) return 0.9;
  if (b.length >= 3 && a.startsWith(b)) return 0.85;
  const d = levenshtein(a, b);
  return Math.max(0, 1 - d / Math.max(a.length, b.length));
}

/** How well the spoken words describe a medicine, 0..1 */
export function matchScore(query: string, item: CatalogItem): number {
  const q = norm(query).split(' ').filter(Boolean);
  if (!q.length) return 0;
  const nameTokens = norm(`${item.productName} ${item.strength ?? ''}`).split(' ').filter(Boolean);
  const genericTokens = norm(item.genericName ?? '').split(' ').filter(Boolean);
  const score = (tokens: string[]) => {
    if (!tokens.length) return 0;
    let total = 0;
    for (const w of q) total += Math.max(0, ...tokens.map((t) => wordSim(w, t)));
    const coverage = total / q.length;
    // Small bonus when the first spoken word matches the first word of the name (brand)
    const lead = wordSim(q[0], tokens[0]) >= 0.8 ? 0.08 : 0;
    // Penalise names with many words the speaker didn't say
    const unmatched = tokens.filter((t) => !q.some((w) => wordSim(w, t) >= 0.8)).length;
    return Math.min(1, coverage + lead - unmatched * 0.03);
  };
  return Math.max(score(nameTokens), score(genericTokens) * 0.92);
}

export function rank(query: string, catalog: CatalogItem[]) {
  return catalog
    .map((c) => ({ ...c, score: Math.round(matchScore(query, c) * 1000) / 1000 }))
    .filter((c) => c.score >= 0.45)
    .sort((a, b) => b.score - a.score || b.instock - a.instock);
}

/** Split off the quantity; numbers that are part of a product name stay in the query */
export function extractQty(segment: string, catalog: CatalogItem[]): { query: string; qty: number } {
  let text = wordsToDigits(norm(segment));

  // "10 qty", "5 strips", "qty 10", "quantity: 3"
  const after = new RegExp(`\\b(\\d+)\\s*${QTY_WORDS}\\b`, 'i');
  const before = new RegExp(`\\b(?:qty|quantity)\\s*(\\d+)\\b`, 'i');
  // "qty 4" wins over "500 qty" when both appear ("Vicks 500 qty 4")
  const m = text.match(before) || text.match(after);
  if (m) {
    text = text.replace(m[0], ' ');
    return { query: text.replace(FILLER, ' ').replace(/\s+/g, ' ').trim(), qty: Math.max(1, parseInt(m[1], 10)) };
  }

  text = text.replace(new RegExp(`\\b${QTY_WORDS}\\b`, 'gi'), ' ').replace(FILLER, ' ').replace(/\s+/g, ' ').trim();
  const nums = [...text.matchAll(/\b\d+\b/g)];
  if (!nums.length) return { query: text, qty: 1 };

  const last = nums[nums.length - 1];
  const withoutLast = (text.slice(0, last.index) + text.slice(last.index! + last[0].length)).replace(/\s+/g, ' ').trim();
  if (nums.length >= 2) return { query: withoutLast, qty: Math.max(1, parseInt(last[0], 10)) };

  // One number: is it part of the name ("Dolo 650") or the quantity ("Crocin 5")?
  const best = (q: string) => rank(q, catalog)[0]?.score ?? 0;
  const inName = catalog.some((c) => norm(`${c.productName} ${c.strength ?? ''}`).split(' ').includes(last[0]));
  if (inName && best(text) >= best(withoutLast) - 0.02) return { query: text, qty: 1 };
  return { query: withoutLast || text, qty: Math.max(1, parseInt(last[0], 10)) };
}

export function parseVoiceNote(transcript: string, catalog: CatalogItem[]): ParsedLine[] {
  const segments = transcript
    .split(SPLIT)
    .map((s) => s.trim())
    .filter((s) => norm(s).replace(FILLER, '').trim().length > 0);

  return segments.map((spokenText) => {
    const { query, qty } = extractQty(spokenText, catalog);
    const ranked = rank(query, catalog);
    // Confident match only when clearly ahead; otherwise let the admin pick
    const top = ranked[0];
    const confident = top && top.score >= 0.7 && (!ranked[1] || top.score - ranked[1].score >= 0.05 || top.score >= 0.95);
    return {
      spokenText,
      query,
      qty: Math.min(qty, 9999),
      match: confident ? top : null,
      alternatives: ranked.slice(confident ? 1 : 0, 6),
    };
  });
}
