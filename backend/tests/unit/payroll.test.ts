import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computePayslip, monthDates, SalaryStructure, DayStatus } from '../../src/utils/payroll';

const base = (over: Partial<SalaryStructure> = {}): SalaryStructure => ({
  basicSalary: 15000, hra: 3000, otherAllowance: 2000, pfEnabled: false, esiEnabled: false,
  professionalTax: 0, weeklyOff: null, dateOfJoining: null, ...over,
});
const days = (entries: [string, DayStatus][]) => new Map(entries);

test('month dates: 30 days in Nov, 29 in Feb 2028 (leap)', () => {
  assert.equal(monthDates('2026-11').length, 30);
  assert.equal(monthDates('2028-02').length, 29);
  assert.equal(monthDates('2026-11')[0], '2026-11-01');
});

test('full month, nothing marked, unmarked counted present → full pay', () => {
  const p = computePayslip('2026-11', base(), new Map());
  assert.equal(p.paidDays, 30);
  assert.equal(p.lopDays, 0);
  assert.equal(p.grossEarnings, 20000);
  assert.equal(p.netPay, 20000);
  assert.equal(p.attendance.unmarked, 30);
});

test('absent, half day and unpaid leave are loss of pay; paid leave and holidays are not', () => {
  const p = computePayslip('2026-11', base(), days([
    ['2026-11-03', 'ABSENT'], ['2026-11-04', 'HALF_DAY'], ['2026-11-05', 'UNPAID_LEAVE'],
    ['2026-11-06', 'PAID_LEAVE'], ['2026-11-07', 'HOLIDAY'],
  ]));
  assert.equal(p.lopDays, 2.5);
  assert.equal(p.paidDays, 27.5);
  // 15000 × 27.5/30 = 13750; 3000 → 2750; 2000 → 1833.33 → 1833
  assert.deepEqual(p.earnings.map((e) => e.amount), [13750, 2750, 1833]);
});

test('unmarked days as absent: only marked present / weekly offs are paid', () => {
  // Weekly off Sunday: Nov 2026 has 5 Sundays (1, 8, 15, 22, 29)
  const att = days([['2026-11-02', 'PRESENT'], ['2026-11-03', 'PRESENT']]);
  const p = computePayslip('2026-11', base({ weeklyOff: 0 }), att, [], [], 'ABSENT');
  assert.equal(p.attendance.weekOff, 5);
  assert.equal(p.paidDays, 7);
  assert.equal(p.attendance.unmarked, 23);
});

test('joined mid-month: days before joining are not paid', () => {
  const p = computePayslip('2026-11', base(), new Map(), [], [], 'PRESENT');
  const j = computePayslip('2026-11', base({ dateOfJoining: '2026-11-16' }), new Map());
  assert.equal(p.paidDays, 30);
  assert.equal(j.attendance.notJoined, 15);
  assert.equal(j.paidDays, 15);
  assert.equal(j.grossEarnings, 10000);
});

test('PF is 12% of earned basic capped at 15,000; ESI 0.75% rounded up within 21,000 gross; PT fixed', () => {
  const p = computePayslip('2026-11', base({ basicSalary: 18000, hra: 2000, otherAllowance: 0, pfEnabled: true, esiEnabled: true, professionalTax: 200 }), new Map());
  const d = Object.fromEntries(p.deductions.map((x) => [x.label, x.amount]));
  assert.equal(d['Provident fund (PF)'], 1800); // 12% of 15000, not 18000
  assert.equal(d['ESI'], 150);                  // 0.75% of 20000
  assert.equal(d['Professional tax'], 200);
  assert.equal(p.netPay, 20000 - 1800 - 150 - 200);
});

test('ESI stops above the 21,000 wage limit', () => {
  const p = computePayslip('2026-11', base({ basicSalary: 20000, hra: 2000, esiEnabled: true }), new Map());
  assert.ok(!p.deductions.some((d) => d.label === 'ESI'));
});

test('one-off earnings and deductions', () => {
  const p = computePayslip('2026-11', base(), new Map(), [
    { type: 'EARNING', label: 'Diwali bonus', amount: 1000 },
    { type: 'DEDUCTION', label: 'Late fine', amount: 150 },
  ]);
  assert.equal(p.grossEarnings, 21000);
  assert.equal(p.totalDeductions, 150);
  assert.equal(p.netPay, 20850);
});

test('advance recovery: instalment, capped by balance, oldest first, never below zero net', () => {
  const p = computePayslip('2026-11', base(), new Map(), [], [
    { id: 'a1', remaining: 1500, monthlyRecovery: 2000 },
    { id: 'a2', remaining: 10000, monthlyRecovery: 3000 },
  ]);
  assert.deepEqual(p.advanceRecoveries, [{ advanceId: 'a1', amount: 1500 }, { advanceId: 'a2', amount: 3000 }]);
  assert.equal(p.netPay, 20000 - 4500);

  const small = computePayslip('2026-11', base({ basicSalary: 3000, hra: 0, otherAllowance: 0 }), new Map(), [], [
    { id: 'a1', remaining: 10000, monthlyRecovery: 5000 },
  ]);
  assert.equal(small.advanceRecoveries[0].amount, 3000);
  assert.equal(small.netPay, 0);
});
