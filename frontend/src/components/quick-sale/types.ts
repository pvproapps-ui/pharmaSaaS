export interface CatalogMatch {
  id: string;
  productName: string;
  strength?: string | null;
  genericName?: string | null;
  mrp: number | string;
  instock: number;
  schedule?: string;
  score?: number;
}

export interface ParsedLine {
  spokenText: string;
  query: string;
  qty: number;
  match: CatalogMatch | null;
  alternatives: CatalogMatch[];
}

/** One editable line before saving / while correcting a pending note */
export interface DraftLine {
  spokenText: string;
  qty: number;
  medicine: CatalogMatch | null;
  options: CatalogMatch[];
  matchScore?: number | null;
}

export const medLabel = (m: CatalogMatch) => `${m.productName}${m.strength ? ` ${m.strength}` : ''}`;
