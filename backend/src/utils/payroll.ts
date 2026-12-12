/**
 * Monthly payslip calculation — pure, so it can be unit tested.
 *
 * Pay is pro-rated on calendar days: paid days = days in month − loss-of-pay days.
 *  LOP = absent + unpaid leave + ½ × half days + days before joining
 *        (+ unmarked working days when the payroll is run with unmarkedAs = 'ABSENT')
 * Weekly off, holidays and paid leave are paid.
 *
 * Statutory deductions (employee share), when enabled on the employee:
 *  PF  12% of earned basic, basic capped at the ₹15,000 wage ceiling
 *  ESI 0.75% of gross (rounded up), only while gross is within ₹21,000
 *  Professional tax: fixed monthly amount set per employee (it varies by state)
 * Advance recovery comes last and never takes net pay below zero.
 */

export const PF_RATE = 0.12;
export const PF_WAGE_CEILING = 15000;
export const ESI_RATE = 0.0075;
export const ESI_WAGE_LIMIT = 21000;

export type DayStatus = 'PRESENT' | 'ABSENT' | 'HALF_DAY' | 'PAID_LEAVE' | 'UNPAID_LEAVE' | 'HOLIDAY' | 'WEEK_OFF';

export interface SalaryStructure {
  basicSalary: number;
  hra: number;
  otherAllowance: number;
  pfEnabled: boolean;
  esiEnabled: boolean;
  professionalTax: number;
  /** 0 = Sunday … 6 = Saturday; null = no fixed weekly off */
  weeklyOff: number | null;
  /** YYYY-MM-DD */
  dateOfJoining: string | null;
}

export interface PayLine { label: string; amount: number }
export interface AdvanceDue { id: string; remaining: number; monthlyRecovery: number }
export interface Adjustment { type: 'EARNING' | 'DEDUCTION'; label: string; amount: number }

export interface AttendanceCounts {
  present: number; absent: number; halfDay: number; paidLeave: number; unpaidLeave: number;
  holiday: number; weekOff: number; unmarked: number; notJoined: number;
  unmarkedAs: 'PRESENT' | 'ABSENT';
}

export interface PayslipCalc {
  daysInMonth: number;
  paidDays: number;
  lopDays: number;
  attendance: AttendanceCounts;
  earnings: PayLine[];
  deductions: PayLine[];
  advanceRecoveries: { advanceId: string; amount: number }[];
  grossEarnings: number;
  totalDeductions: number;
  netPay: number;
}

const rupees = (v: number) => Math.round(v);
const r2 = (v: number) => Math.round(v * 100) / 100;

export const isMonth = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);

/** Every date of a month as YYYY-MM-DD */
export function monthDates(month: string): string[] {
  const [y, m] = month.split('-').map(Number);
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return Array.from({ length: days }, (_, i) => `${month}-${String(i + 1).padStart(2, '0')}`);
}

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export function computePayslip(
  month: string,
  s: SalaryStructure,
  attendance: Map<string, DayStatus>,
  adjustments: Adjustment[] = [],
  advances: AdvanceDue[] = [],
  unmarkedAs: 'PRESENT' | 'ABSENT' = 'PRESENT',
): PayslipCalc {
  const dates = monthDates(month);
  const c: AttendanceCounts = { present: 0, absent: 0, halfDay: 0, paidLeave: 0, unpaidLeave: 0, holiday: 0, weekOff: 0, unmarked: 0, notJoined: 0, unmarkedAs };
  for (const d of dates) {
    if (s.dateOfJoining && d < s.dateOfJoining) { c.notJoined++; continue; }
    const st = attendance.get(d) ?? (s.weeklyOff != null && weekday(d) === s.weeklyOff ? 'WEEK_OFF' : null);
    switch (st) {
      case 'PRESENT': c.present++; break;
      case 'ABSENT': c.absent++; break;
      case 'HALF_DAY': c.halfDay++; break;
      case 'PAID_LEAVE': c.paidLeave++; break;
      case 'UNPAID_LEAVE': c.unpaidLeave++; break;
      case 'HOLIDAY': c.holiday++; break;
      case 'WEEK_OFF': c.weekOff++; break;
      default: c.unmarked++;
    }
  }
  const lopDays = c.absent + c.unpaidLeave + c.halfDay * 0.5 + c.notJoined + (unmarkedAs === 'ABSENT' ? c.unmarked : 0);
  const daysInMonth = dates.length;
  const paidDays = Math.max(0, daysInMonth - lopDays);
  const factor = paidDays / daysInMonth;

  const earnings: PayLine[] = [];
  const basic = rupees(s.basicSalary * factor);
  earnings.push({ label: 'Basic', amount: basic });
  if (s.hra > 0) earnings.push({ label: 'HRA', amount: rupees(s.hra * factor) });
  if (s.otherAllowance > 0) earnings.push({ label: 'Other allowance', amount: rupees(s.otherAllowance * factor) });
  for (const a of adjustments) if (a.type === 'EARNING' && a.amount > 0) earnings.push({ label: a.label, amount: r2(a.amount) });
  const gross = r2(earnings.reduce((t, e) => t + e.amount, 0));

  const deductions: PayLine[] = [];
  if (s.pfEnabled && basic > 0) deductions.push({ label: 'Provident fund (PF)', amount: rupees(PF_RATE * Math.min(basic, PF_WAGE_CEILING)) });
  if (s.esiEnabled && gross > 0 && gross <= ESI_WAGE_LIMIT) deductions.push({ label: 'ESI', amount: Math.ceil(r2(gross * ESI_RATE)) });
  if (s.professionalTax > 0 && paidDays > 0) deductions.push({ label: 'Professional tax', amount: r2(s.professionalTax) });
  for (const a of adjustments) if (a.type === 'DEDUCTION' && a.amount > 0) deductions.push({ label: a.label, amount: r2(a.amount) });

  // Advance recovery: oldest first, never more than what is left of the pay
  const advanceRecoveries: { advanceId: string; amount: number }[] = [];
  let left = r2(gross - deductions.reduce((t, d) => t + d.amount, 0));
  for (const a of advances) {
    const amt = r2(Math.min(a.monthlyRecovery, a.remaining, Math.max(0, left)));
    if (amt <= 0) continue;
    advanceRecoveries.push({ advanceId: a.id, amount: amt });
    left = r2(left - amt);
  }
  const recovered = r2(advanceRecoveries.reduce((t, a) => t + a.amount, 0));
  if (recovered > 0) deductions.push({ label: 'Salary advance recovery', amount: recovered });

  const totalDeductions = r2(deductions.reduce((t, d) => t + d.amount, 0));
  return {
    daysInMonth, paidDays, lopDays, attendance: c, earnings, deductions, advanceRecoveries,
    grossEarnings: gross, totalDeductions, netPay: r2(gross - totalDeductions),
  };
}
