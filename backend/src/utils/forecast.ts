/**
 * Purchase-planning maths, kept free of database code so it can be unit tested.
 *
 * Demand rate = blend of the last 30 and last 90 days (recent weighs more),
 * scaled by last year's seasonal ratio when a full year of history exists.
 * Too little history gives no forecast at all — only the reorder level the
 * pharmacy set, if any — because a guessed number is worse than none.
 */
export interface ForecastInput {
  /** Units sold per day, oldest first, for the last `window` days (index window-1 = yesterday/today) */
  daily: number[];
  /** Days since the product was first stocked or sold (caps how much history is meaningful) */
  ageDays: number;
  /** Optional: units sold in the same 30-day window a year ago, and the average 30 days last year */
  lastYearNext30?: number | null;
  lastYearAvg30?: number | null;
  saleable: number;
  onOrder: number;
  leadTimeDays: number;
  safetyDays: number;
  coverDays: number;
  reorderLevel?: number | null;
  reorderQty?: number | null;
  minOrderQty?: number | null;
}

export type Confidence = 'high' | 'medium' | 'low' | 'insufficient';

export interface ForecastResult {
  ratePerDay: number | null;
  confidence: Confidence;
  warnings: string[];
  seasonalFactor: number | null;
  reorderPoint: number | null;
  targetStock: number | null;
  daysOfCover: number | null;
  needsOrder: boolean;
  suggestedQty: number;
  basis: 'forecast' | 'reorder-level' | 'none';
}

const round2 = (n: number) => Math.round(n * 100) / 100;

export function forecast(i: ForecastInput): ForecastResult {
  const window = i.daily.length;
  const history = Math.min(window, Math.max(0, Math.floor(i.ageDays)));
  const recent = i.daily.slice(-Math.min(30, history || 1));
  const longer = i.daily.slice(-Math.max(1, history));
  const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
  const salesDays = longer.filter((x) => x > 0).length;
  const warnings: string[] = [];

  let confidence: Confidence;
  if (history < 14 || salesDays < 3) confidence = 'insufficient';
  else if (history >= 60 && salesDays >= 20) confidence = 'high';
  else if (history >= 30 && salesDays >= 6) confidence = 'medium';
  else confidence = 'low';

  if (history < 14) warnings.push(`Only ${history} days of history`);
  else if (salesDays < 3) warnings.push(`Sold on only ${salesDays} days`);

  let rate: number | null = null;
  let seasonal: number | null = null;
  if (confidence !== 'insufficient') {
    const r30 = sum(recent) / recent.length;
    const r90 = sum(longer) / longer.length;
    rate = history >= 45 ? 0.6 * r30 + 0.4 * r90 : r30;
    if (r90 > 0 && (r30 / r90 > 1.5 || r30 / r90 < 0.5)) warnings.push(`Demand changed sharply: ${round2(r30)}/day lately vs ${round2(r90)}/day before`);
    if (i.lastYearNext30 != null && i.lastYearAvg30 && i.lastYearAvg30 > 0) {
      seasonal = Math.min(2, Math.max(0.5, i.lastYearNext30 / i.lastYearAvg30));
      rate *= seasonal;
      if (Math.abs(seasonal - 1) > 0.2) warnings.push(`Seasonal adjustment ×${round2(seasonal)} from last year`);
    }
  }

  let reorderPoint: number | null = null;
  let target: number | null = null;
  let needs = false;
  let qty = 0;
  let basis: ForecastResult['basis'] = 'none';

  if (rate != null && rate > 0) {
    basis = 'forecast';
    reorderPoint = Math.ceil(rate * (i.leadTimeDays + i.safetyDays));
    target = Math.ceil(rate * (i.leadTimeDays + i.safetyDays + i.coverDays));
    if (i.reorderLevel != null) reorderPoint = Math.max(reorderPoint, i.reorderLevel);
    needs = i.saleable + i.onOrder <= reorderPoint;
    if (needs) qty = Math.max(0, target - i.saleable - i.onOrder);
  } else if (i.reorderLevel != null) {
    // No reliable rate: honour the pharmacy's own reorder level and quantity
    basis = 'reorder-level';
    reorderPoint = i.reorderLevel;
    needs = i.saleable + i.onOrder <= i.reorderLevel;
    if (needs) qty = Math.max(i.reorderQty ?? 0, i.reorderLevel * 2 - i.saleable - i.onOrder, 1);
  }

  if (qty > 0 && i.minOrderQty && i.minOrderQty > 1) qty = Math.ceil(qty / i.minOrderQty) * i.minOrderQty;

  return {
    ratePerDay: rate == null ? null : round2(rate),
    confidence,
    warnings,
    seasonalFactor: seasonal == null ? null : round2(seasonal),
    reorderPoint,
    targetStock: target,
    daysOfCover: rate && rate > 0 ? Math.floor(i.saleable / rate) : null,
    needsOrder: needs && qty > 0,
    suggestedQty: needs ? qty : 0,
    basis,
  };
}
