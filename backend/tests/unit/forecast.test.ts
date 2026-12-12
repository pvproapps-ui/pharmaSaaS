import { test } from 'node:test';
import assert from 'node:assert/strict';
import { forecast, ForecastInput } from '../../src/utils/forecast';
import { returnEligibility } from '../../src/controllers/expiry.controller';

const base = (over: Partial<ForecastInput> = {}): ForecastInput => ({
  daily: new Array(90).fill(2), ageDays: 400, saleable: 10, onOrder: 0,
  leadTimeDays: 3, safetyDays: 7, coverDays: 30, ...over,
});

test('steady 2/day: reorder point covers lead + safety, target adds cover days', () => {
  const f = forecast(base());
  assert.equal(f.ratePerDay, 2);
  assert.equal(f.confidence, 'high');
  assert.equal(f.reorderPoint, 20);      // 2 × (3 + 7)
  assert.equal(f.targetStock, 80);       // 2 × (3 + 7 + 30)
  assert.equal(f.needsOrder, true);      // 10 on hand ≤ 20
  assert.equal(f.suggestedQty, 70);      // 80 − 10
  assert.equal(f.daysOfCover, 5);
  assert.equal(f.basis, 'forecast');
});

test('stock already on order is not ordered again', () => {
  const f = forecast(base({ onOrder: 5 }));
  assert.equal(f.suggestedQty, 65);       // 80 − 10 on hand − 5 on order
  assert.equal(forecast(base({ onOrder: 40 })).needsOrder, false); // 10 + 40 > reorder point
});

test('quantity rounds up to the minimum order / pack', () => {
  assert.equal(forecast(base({ minOrderQty: 30 })).suggestedQty, 90);
});

test('recent demand weighs more than the 90-day average', () => {
  const daily = [...new Array(60).fill(1), ...new Array(30).fill(4)];
  const f = forecast(base({ daily }));
  // 0.6 × 4 + 0.4 × 2 = 3.2
  assert.equal(f.ratePerDay, 3.2);
  assert.ok(f.warnings.some((w) => /changed sharply/.test(w)));
});

test('too little history: no forecast number, only the warning', () => {
  const f = forecast(base({ ageDays: 10 }));
  assert.equal(f.confidence, 'insufficient');
  assert.equal(f.ratePerDay, null);
  assert.equal(f.suggestedQty, 0);
  assert.equal(f.basis, 'none');
  assert.ok(f.warnings[0].includes('10 days'));
});

test('rarely sold item falls back to the pharmacy reorder level', () => {
  const daily = new Array(90).fill(0); daily[10] = 1;
  const f = forecast(base({ daily, saleable: 2, reorderLevel: 5, reorderQty: 20 }));
  assert.equal(f.confidence, 'insufficient');
  assert.equal(f.basis, 'reorder-level');
  assert.equal(f.suggestedQty, 20);
});

test('seasonality only with a year of history, clamped to ×0.5–×2', () => {
  const f = forecast(base({ lastYearNext30: 300, lastYearAvg30: 60 }));
  assert.equal(f.seasonalFactor, 2);
  assert.equal(f.ratePerDay, 4);
});

test('supplier return window', () => {
  const now = new Date('2026-10-11');
  assert.equal(returnEligibility(new Date('2026-09-01'), 60, now).status, 'eligible');
  assert.equal(returnEligibility(new Date('2026-07-01'), 60, now).status, 'lapsed');
  assert.equal(returnEligibility(new Date('2026-07-01'), null, now).status, 'unknown');
});
