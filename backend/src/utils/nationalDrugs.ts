import fs from 'fs';
import { Prisma, PrismaClient } from '@prisma/client';
import { AppError } from '../middleware/error.middleware';
import { findOrCreateComposition, PartIn } from './composition';

type Db = PrismaClient | Prisma.TransactionClient;

/**
 * Common Drug Codes for India (NRCeS / C-DAC, Pune), served through the Drug
 * Information Service Bundle. Content: Creative Commons Attribution 4.0 (credit
 * required); SNOMED CT codes under the SNOMED CT Affiliate Licence extended to
 * users in India. https://nrces.in/download/files/doc/License.txt
 */
export const NATIONAL_ATTRIBUTION = 'Drug names and compositions: Common Drug Codes for India, NRCeS (C-DAC Pune), CC BY 4.0. Contains SNOMED CT® content used under licence.';
const BASE = () => (process.env.DRUG_DB_BASE || 'https://drugdb.in').replace(/\/$/, '');

export interface NationalHit {
  medicineSctid: string; medicineName: string; brandName: string; manufacturer: string | null;
  genericSctid: string | null; genericName: string | null; lastUpdated: string | null;
}

async function getJson<T>(path: string): Promise<T> {
  let r: Response;
  try {
    r = await fetch(`${BASE()}${path}`, { headers: { Accept: 'application/json', 'User-Agent': 'PharmaSmart/1.0 (pharmasmart.online)' }, signal: AbortSignal.timeout(15000) });
  } catch {
    throw new AppError(502, 'The national drug database is not reachable right now — try again in a minute');
  }
  if (!r.ok) throw new AppError(502, `The national drug database answered ${r.status}`);
  // The service answering with a web page (moved/changed API) must not surface as a 500
  const unavailable = 'The national drug database is not answering in the expected format right now — add the medicine by hand for now';
  if (!/json/i.test(r.headers.get('content-type') ?? '')) throw new AppError(502, unavailable);
  try {
    return (await r.json()) as T;
  } catch {
    throw new AppError(502, unavailable);
  }
}

/**
 * Local search file: DISB (run on this server) only looks medicines up by code,
 * so its medicine index is exported to a TSV (ops/disb/export.sh) and searched
 * here in memory. NATIONAL_INDEX_FILE unset → the remote /search is used instead.
 */
interface IndexRow { hit: NationalHit; brand: string; hay: string }
let index: { file: string; mtime: number; rows: IndexRow[] } | null = null;

/** Lower-case, words split on punctuation, "500 mg" → "500mg", "1gm" → "1g" */
export const normDrug = (s: string) => ` ${s.toLowerCase().replace(/[^a-z0-9.%/]+/g, ' ').replace(/(\d)\s+(mg|mcg|g|gm|ml|iu|%)\b/g, '$1$2').replace(/(\d)gm\b/g, '$1g').replace(/\s+/g, ' ').trim()} `;

export function loadIndex(file: string): IndexRow[] {
  const mtime = fs.statSync(file).mtimeMs;
  if (index && index.file === file && index.mtime === mtime) return index.rows;
  const lines = fs.readFileSync(file, 'utf8').split('\n');
  const head = lines[0].split('\t');
  const col = (n: string) => head.indexOf(n);
  const c = { id: col('medicineSctid'), name: col('medicineName'), brand: col('brand.brandName'), mfr: col('manufacturer.manufacturerName'), gid: col('generic.sctid'), gname: col('generic.genericName'), upd: col('lastUpdatedon') };
  if (c.id < 0 || c.name < 0) throw new AppError(500, 'National drug search file has an unexpected layout — re-run ops/disb/export.sh');
  const rows: IndexRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const f = lines[i].split('\t');
    if (!f[c.id] || !f[c.name]) continue;
    const hit: NationalHit = {
      medicineSctid: f[c.id], medicineName: f[c.name], brandName: f[c.brand] || f[c.name], manufacturer: f[c.mfr] || null,
      genericSctid: f[c.gid] || null, genericName: f[c.gname] || null, lastUpdated: f[c.upd] || null,
    };
    rows.push({ hit, brand: normDrug(hit.brandName), hay: normDrug(`${hit.brandName} ${hit.medicineName} ${hit.genericName ?? ''} ${hit.manufacturer ?? ''}`) });
  }
  index = { file, mtime, rows };
  return rows;
}

/** Short forms printed on supplier bills → words in the national names (each matches as a word prefix) */
const BILL_ABBR: Record<string, string[]> = {
  syp: ['syrup', 'suspension', 'solution'], syr: ['syrup', 'suspension', 'solution'], susp: ['suspension'], sus: ['suspension'],
  inj: ['injection', 'solution for injection', 'infusion'], cap: ['capsule'], caps: ['capsule'], tabs: ['tablet'], tab: ['tablet'],
  drp: ['drop', 'solution'], drops: ['drop', 'solution'], oint: ['ointment'], crm: ['cream'], sr: ['sr', 'prolonged', 'sustained'], er: ['er', 'prolonged', 'extended'],
};

function searchIndex(file: string, query: string, limit: number, offset: number) {
  const rows = loadIndex(file);
  const q = normDrug(query);
  const words = q.trim().split(' ').filter(Boolean);
  const alts = words.map((w) => (BILL_ABBR[w] ?? [w]).map((a) => ` ${a}`));
  const scored: { r: IndexRow; s: number }[] = [];
  for (const r of rows) {
    if (!alts.every((a) => a.some((x) => r.hay.includes(x)))) continue;
    // Brand that starts with the whole query first, then with its first word, then the rest
    const s = r.brand.startsWith(q.trimEnd()) ? 0 : r.brand.startsWith(` ${words[0]}`) ? 1 : 2;
    scored.push({ r, s });
  }
  scored.sort((a, b) => a.s - b.s || a.r.hit.medicineName.length - b.r.hit.medicineName.length || a.r.hit.medicineName.localeCompare(b.r.hit.medicineName));
  return { total: scored.length, results: scored.slice(offset, offset + limit).map((x) => x.r.hit) };
}

/** Brand first words of the local search file, for correcting OCR-read bill names */
let vocab: { file: string; mtime: number; words: Set<string>; byFirst: Map<string, string[]> } | null = null;
function brandVocab(file: string) {
  const rows = loadIndex(file);
  if (vocab && vocab.file === file && vocab.mtime === index?.mtime) return vocab;
  const words = new Set<string>();
  for (const r of rows) { const w = r.brand.trim().split(' ')[0]; if (w && w.length >= 3) words.add(w); }
  const byFirst = new Map<string, string[]>();
  for (const w of words) { const k = w[0]; if (!byFirst.has(k)) byFirst.set(k, []); byFirst.get(k)!.push(w); }
  vocab = { file, mtime: index!.mtime, words, byFirst };
  return vocab;
}
function editDistance(a: string, b: string, max: number) {
  if (Math.abs(a.length - b.length) > max) return max + 1;
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); rowMin = Math.min(rowMin, cur[j]); }
    if (rowMin > max) return max + 1;
    prev = cur;
  }
  return prev[b.length];
}

/**
 * A bill name whose brand word isn't a national brand (OCR slips): the same words with
 * the brand corrected — a glued suffix split off ("GLYCIPHAGESR" → "glyciphage sr") or the
 * one brand within one or two letters ("GLYCIPHAOE" → "glyciphage"). Null when nothing
 * safe is found, or when there is no local search file.
 */
export function correctBrandWords(q: string): string | null {
  const file = process.env.NATIONAL_INDEX_FILE;
  if (!file) return null;
  let v: ReturnType<typeof brandVocab>;
  try { v = brandVocab(file); } catch { return null; }
  const words = normDrug(q).trim().split(' ').filter(Boolean);
  const t = words[0];
  if (!t || t.length < 4 || v.words.has(t) || /\d/.test(t.slice(1))) return null;
  for (let k = t.length - 1; k >= 4; k--) {
    if (t.length - k <= 3 && v.words.has(t.slice(0, k))) return [t.slice(0, k), t.slice(k), ...words.slice(1)].join(' ');
  }
  const max = t.length >= 8 ? 2 : 1;
  let best: string | null = null, bestD = max + 1, ties = 0;
  for (const w of v.byFirst.get(t[0]) ?? []) {
    const d = editDistance(t, w, max);
    if (d < bestD) { bestD = d; best = w; ties = 1; } else if (d === bestD) ties++;
  }
  if (best && bestD <= max && ties === 1) return [best, ...words.slice(1)].join(' ');
  // First letter misread as a look-alike ("SANDY"/"3ANDY" for "BANDY"): the rest must match exactly
  const LOOK: Record<string, string> = { b: 's38', s: 'b358', '3': 'bs8', '8': 'bs3', '5': 'sb', o: '0dq', '0': 'od', d: 'o0', i: '1lt', l: 'i1t', '1': 'ilt', t: 'il1', g: 'c6', c: 'g', '6': 'g' };
  const alts = [...(LOOK[t[0]] ?? '')].map((c) => c + t.slice(1)).filter((w) => v.words.has(w));
  return alts.length === 1 ? [alts[0], ...words.slice(1)].join(' ') : null;
}

/** Brand search (name, generic or salt words) */
export async function searchNational(q: string, limit = 25, offset = 0): Promise<{ total: number; results: NationalHit[] }> {
  const query = q.trim();
  if (query.length < 3) return { total: 0, results: [] };
  const file = process.env.NATIONAL_INDEX_FILE;
  if (file) {
    try {
      return searchIndex(file, query, Math.min(50, limit), Math.min(1000, Math.max(0, offset)));
    } catch (e) {
      if (e instanceof AppError) throw e;
      throw new AppError(502, 'The national drug search file could not be read — ask the administrator to re-run ops/disb/export.sh');
    }
  }
  const d = await getJson<{ total?: number; results?: Record<string, string>[] }>(`/search?q=${encodeURIComponent(query)}&limit=${Math.min(50, limit)}&offset=${Math.min(1000, offset)}`);
  return {
    total: d.total ?? 0,
    results: (d.results ?? []).map((x) => ({
      medicineSctid: x.medicineSctid, medicineName: x.medicineName, brandName: x['brand.brandName'] ?? x.medicineName,
      manufacturer: x['manufacturer.manufacturerName'] ?? null, genericSctid: x['generic.sctid'] ?? null,
      genericName: x['generic.genericName'] ?? null, lastUpdated: x.lastUpdatedon ?? null,
    })),
  };
}

/** Dose form words → our Form list */
export function mapForm(doseForm?: string | null): string | null {
  const f = (doseForm ?? '').toLowerCase();
  if (!f) return null;
  const rules: [RegExp, string][] = [
    [/capsule/, 'Capsule'], [/tablet/, 'Tablet'], [/injection|infusion|vial|ampoule/, 'Injection'],
    [/syrup|suspension|oral solution|elixir|linctus|oral liquid/, 'Syrup'], [/drop/, 'Drop'], [/cream/, 'Cream'],
    [/ointment/, 'Ointment'], [/gel/, 'Ointment'], [/powder|granule|sachet/, 'Powder'], [/inhal|rotacap|respule|nebul/, 'Inhaler'],
    [/patch|transdermal/, 'Patch'],
  ];
  return rules.find(([re]) => re.test(f))?.[1] ?? 'Other';
}

const DOSE_TAIL = /\s+(?:conventional release|prolonged-release|modified-release|gastro-resistant|delayed-release|extended-release|orodispersible|dispersible|chewable|effervescent|film[- ]coated|sugar[- ]coated|oral|cutaneous|ophthalmic|otic|nasal|vaginal|rectal|topical|buccal|sublingual|powder for|solution for|suspension for)\b.*$/i;
const UNIT = /(\d+(?:\.\d+)?)\s*(mg|microgram|mcg|g|gram|ml|international unit|unit|%|mmol)\b(?:\s*\/\s*(\d+(?:\.\d+)?)\s*(ml|g|dose|actuation|vial|ampoule))?/i;

/**
 * "Amoxicillin 500 mg and clavulanic acid (as clavulanate potassium) 125 mg oral tablet"
 * → [Amoxicillin 500mg, Clavulanic Acid 125mg]. The strength-basis salt is used
 * (clavulanic acid, not "as clavulanate potassium"), as pharmacists write it.
 */
export function partsFromGenericName(name?: string | null): PartIn[] {
  if (!name) return [];
  const body = name.replace(/\bproduct containing (precisely )?/i, '').trim();
  const pieces = body.split(/\s+and\s+(?=[a-z])/i);
  const parts: PartIn[] = [];
  for (let raw of pieces) {
    raw = raw.replace(/\(as [^)]*\)/gi, ' ').replace(/\s+/g, ' ').trim();
    const m = raw.match(UNIT);
    if (!m) { parts.push({ name: raw.replace(DOSE_TAIL, '').trim(), strength: '' }); continue; }
    const salt = raw.slice(0, m.index).trim();
    const unit = m[2].toLowerCase().replace('microgram', 'mcg').replace('gram', 'g').replace('international unit', 'iu').replace(/^unit$/, 'iu');
    const per = m[3] ? `/${m[3] === '1' ? '' : m[3]}${m[4].toLowerCase()}` : '';
    if (salt) parts.push({ name: salt, strength: `${m[1]}${unit}${per}` });
  }
  return parts.filter((p) => (p.name ?? '').length >= 2);
}

const generics = new Map<string, Promise<{ doseForm: string | null; genericName: string | null }>>();
async function genericDetail(sctid: string) {
  if (!generics.has(sctid)) {
    generics.set(sctid, getJson<{ doseForm?: string; genericDescriptions?: { genericName: string }[] }[]>(`/dis/generic/${encodeURIComponent(sctid)}`)
      .then((d) => ({ doseForm: d[0]?.doseForm ?? null, genericName: d[0]?.genericDescriptions?.[0]?.genericName ?? null }))
      .catch((e) => { generics.delete(sctid); throw e; }));
  }
  return generics.get(sctid)!;
}

/** Composition for a national generic code: reuse by code, else by salts+strengths, and remember the code */
export async function compositionForGeneric(db: Db, genericSctid: string | null, genericName: string | null) {
  if (genericSctid) {
    const known = await db.composition.findUnique({ where: { snomedId: genericSctid } });
    if (known) return known;
  }
  const parts = partsFromGenericName(genericName);
  if (!parts.length) return null;
  const c = await findOrCreateComposition(db, parts, { verified: true });
  if (genericSctid && !c.snomedId) await db.composition.updateMany({ where: { id: c.id, snomedId: null }, data: { snomedId: genericSctid } });
  return c;
}

/**
 * "Augmentin (amoxicillin and clavulanate potassium) 500 mg + 125 mg oral tablet"
 * → "Augmentin 500mg + 125mg": brand plus strengths, as the counter calls it.
 */
export function productLabel(h: Pick<NationalHit, 'medicineName' | 'brandName'>): string {
  const label = h.medicineName.replace(/\([^)]*\)/g, ' ').replace(DOSE_TAIL, '').replace(/\s+/g, ' ').trim()
    .replace(/(\d)\s+(mg|mcg|g|ml|iu|unit|%)/gi, '$1$2').replace(/\bmicrogram\b/gi, 'mcg').replace(/\/1\s*/g, '/');
  return label.length >= 2 ? label : h.brandName;
}

/** Add national medicines to the Product Master (skips ones already there) */
export async function importNational(db: Db, hits: NationalHit[]) {
  const added: { sctid: string; productId: string }[] = [];
  const existing: { sctid: string; productId: string }[] = [];
  for (const h of hits) {
    const have = await db.masterProduct.findUnique({ where: { snomedId: h.medicineSctid } });
    if (have) { existing.push({ sctid: h.medicineSctid, productId: have.id }); continue; }
    const g = h.genericSctid ? await genericDetail(h.genericSctid).catch(() => ({ doseForm: null, genericName: null })) : { doseForm: null, genericName: null };
    const comp = await compositionForGeneric(db, h.genericSctid, h.genericName ?? g.genericName);
    const brand = productLabel(h);
    const p = await db.masterProduct.create({
      data: {
        brandName: brand, compositionId: comp?.id ?? null, form: mapForm(g.doseForm ?? h.medicineName), manufacturer: h.manufacturer,
        productType: 'BRANDED', snomedId: h.medicineSctid, source: 'nrces',
      },
    });
    added.push({ sctid: h.medicineSctid, productId: p.id });
  }
  return { added, existing };
}

/** One medicine by its national code — re-read from the source, never trusted from the browser */
export async function fetchNationalMedicine(sctid: string): Promise<NationalHit> {
  if (!/^\d{6,20}$/.test(sctid)) throw new AppError(400, 'Invalid drug code');
  const d = await getJson<{ medicineName: string; medicineSctid: string; brand?: { name?: string }; manufacturer?: { manufacturerName?: string }; generic?: { sctid?: string; genericName?: string }; lastUpdatedOn?: string }[]>(`/dis/medicine/${sctid}`);
  const m = d[0];
  if (!m) throw new AppError(404, 'Not found in the national drug database');
  return {
    medicineSctid: m.medicineSctid, medicineName: m.medicineName, brandName: m.brand?.name ?? m.medicineName,
    manufacturer: m.manufacturer?.manufacturerName ?? null, genericSctid: m.generic?.sctid ?? null, genericName: m.generic?.genericName ?? null,
    lastUpdated: m.lastUpdatedOn ?? null,
  };
}
