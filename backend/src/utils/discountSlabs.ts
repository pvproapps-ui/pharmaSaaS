import { ProductType } from '@prisma/client';

/**
 * Automatic bill discounts by product category. Each category on a bill is
 * totalled at MRP and that total picks one slab; the slab's % is given on every
 * line of that category. A slab can instead round the category's amount down
 * (e.g. ₹93 → ₹90) for small purchases of general products.
 */
export interface DiscountSlab {
  /** Category total at MRP from which this slab applies (inclusive) */
  from: number;
  /** Category total up to which it applies (exclusive); null = no upper limit */
  to: number | null;
  /** Discount % on the category's lines */
  percent: number;
  /** Round the category's amount down to a multiple of this many rupees (0 = off) */
  roundTo?: number;
}

export type SlabCategory = 'BRANDED' | 'GENERIC' | 'GENERAL';
export type DiscountSlabs = Record<SlabCategory, DiscountSlab[]>;

export const SLAB_CATEGORIES: SlabCategory[] = ['BRANDED', 'GENERIC', 'GENERAL'];

export const CATEGORY_LABELS: Record<SlabCategory, string> = {
  BRANDED: 'Ethical / Branded',
  GENERIC: 'Generic',
  GENERAL: 'General products',
};

// Ethical / branded: 10% from ₹100, then +1% for every ₹100 from ₹1,100, capped at 20% from ₹2,000
const brandedSteps: DiscountSlab[] = Array.from({ length: 9 }, (_, i) => ({ from: 1100 + i * 100, to: 1200 + i * 100, percent: 11 + i }));

export const DEFAULT_DISCOUNT_SLABS: DiscountSlabs = {
  BRANDED: [
    { from: 100, to: 1100, percent: 10 },
    ...brandedSteps,
    { from: 2000, to: null, percent: 20 },
  ],
  GENERIC: [
    { from: 0, to: 500, percent: 10 },
    { from: 500, to: 1000, percent: 15 },
    { from: 1000, to: 2000, percent: 20 },
    { from: 2000, to: null, percent: 25 },
  ],
  GENERAL: [
    { from: 0, to: 200, percent: 0, roundTo: 10 },
    { from: 200, to: 500, percent: 2 },
    { from: 500, to: 750, percent: 3 },
    { from: 750, to: null, percent: 5 },
  ],
};

const num = (v: unknown, min: number, max: number) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null;
};

/** Validate slabs sent from the settings screen; returns a clean, sorted copy */
export function sanitizeSlabs(raw: unknown): DiscountSlabs {
  if (!raw || typeof raw !== 'object') throw new Error('Discount slabs must be an object');
  const out = {} as DiscountSlabs;
  for (const cat of SLAB_CATEGORIES) {
    const list = (raw as Record<string, unknown>)[cat];
    if (list == null) { out[cat] = []; continue; }
    if (!Array.isArray(list) || list.length > 50) throw new Error(`${CATEGORY_LABELS[cat]}: slabs must be a list of at most 50`);
    const slabs = list.map((s, i) => {
      const o = (s ?? {}) as Record<string, unknown>;
      const from = num(o.from, 0, 1e9);
      const to = o.to === null || o.to === '' || o.to === undefined ? null : num(o.to, 0, 1e9);
      const percent = num(o.percent ?? 0, 0, 100);
      const roundTo = o.roundTo === undefined || o.roundTo === '' || o.roundTo === null ? 0 : num(o.roundTo, 0, 100);
      if (from == null || percent == null || roundTo == null || (o.to != null && o.to !== '' && to == null)) {
        throw new Error(`${CATEGORY_LABELS[cat]} slab ${i + 1}: enter numbers`);
      }
      if (to != null && to <= from) throw new Error(`${CATEGORY_LABELS[cat]} slab ${i + 1}: "to" must be more than "from"`);
      return { from, to, percent, ...(roundTo ? { roundTo } : {}) };
    }).sort((a, b) => a.from - b.from);
    for (let i = 1; i < slabs.length; i++) {
      const prevTo = slabs[i - 1].to;
      if (prevTo == null || prevTo > slabs[i].from) throw new Error(`${CATEGORY_LABELS[cat]}: slabs from ₹${slabs[i - 1].from} and ₹${slabs[i].from} overlap`);
    }
    out[cat] = slabs;
  }
  return out;
}

/** Slabs stored on the branch, falling back to the defaults for anything missing or unreadable */
export function readSlabs(stored: unknown): DiscountSlabs {
  if (!stored) return DEFAULT_DISCOUNT_SLABS;
  try { return sanitizeSlabs(stored); } catch { return DEFAULT_DISCOUNT_SLABS; }
}

export function pickSlab(slabs: DiscountSlab[], total: number): DiscountSlab | null {
  return slabs.find((s) => total >= s.from && (s.to == null || total < s.to)) ?? null;
}

/** A medicine's slab category: its own type, else the type its supplier deals in */
export function slabCategory(own: ProductType | null | undefined, supplier: ProductType | null | undefined): SlabCategory | null {
  return (own ?? supplier ?? null) as SlabCategory | null;
}
