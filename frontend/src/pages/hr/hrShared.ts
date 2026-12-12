export const ATTENDANCE: Record<string, { label: string; short: string; cls: string }> = {
  PRESENT: { label: 'Present', short: 'P', cls: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/30 dark:text-emerald-400' },
  ABSENT: { label: 'Absent', short: 'A', cls: 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' },
  HALF_DAY: { label: 'Half day', short: '½', cls: 'bg-amber-100 text-amber-700 dark:bg-amber-900/30 dark:text-amber-400' },
  PAID_LEAVE: { label: 'Paid leave', short: 'PL', cls: 'bg-sky-100 text-sky-700 dark:bg-sky-900/30 dark:text-sky-400' },
  UNPAID_LEAVE: { label: 'Unpaid leave', short: 'UL', cls: 'bg-orange-100 text-orange-700 dark:bg-orange-900/30 dark:text-orange-400' },
  HOLIDAY: { label: 'Holiday', short: 'H', cls: 'bg-violet-100 text-violet-700 dark:bg-violet-900/30 dark:text-violet-400' },
  WEEK_OFF: { label: 'Weekly off', short: 'WO', cls: 'bg-muted text-muted-foreground' },
};
export const ATTENDANCE_KEYS = Object.keys(ATTENDANCE);

export const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const PAY_MODES = [
  { value: 'BANK', label: 'Bank transfer' }, { value: 'CASH', label: 'Cash' }, { value: 'UPI', label: 'UPI' }, { value: 'CHEQUE', label: 'Cheque' },
];

const pad = (n: number) => String(n).padStart(2, '0');
export const todayStr = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const thisMonth = () => todayStr().slice(0, 7);
export const prevMonth = () => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() - 1); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`; };
export const monthLabel = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
export const timeOf = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' }) : '—');
export const daysOf = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => `${month}-${pad(i + 1)}`);
};

export interface PayLine { label: string; amount: number }
export interface Payslip {
  id: string; userId: string; month: string; status: 'DRAFT' | 'FINALIZED' | 'PAID';
  daysInMonth: number; paidDays: number; lopDays: number;
  attendance: { present: number; absent: number; halfDay: number; paidLeave: number; unpaidLeave: number; holiday: number; weekOff: number; unmarked: number; notJoined: number; unmarkedAs: 'PRESENT' | 'ABSENT' };
  earnings: PayLine[]; deductions: PayLine[]; grossEarnings: number; totalDeductions: number; netPay: number;
  snapshot: { name: string; empId: string; role: string; designation: string | null; dateOfJoining: string | null; bankName: string | null; bankAccountNo: string | null; ifsc: string | null; pan: string | null; uan: string | null; esiNo: string | null; branchName: string | null };
  paidAt: string | null; paymentMode: string | null; paymentRef: string | null; finalizedAt: string | null;
  user?: { name: string; empId: string };
}
