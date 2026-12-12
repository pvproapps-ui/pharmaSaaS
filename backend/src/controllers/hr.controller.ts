import { Response, NextFunction } from 'express';
import { Prisma, AttendanceStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { getBranchId } from '../utils/branch.utils';
import { businessDate, isDate } from '../utils/cashbook';
import { computePayslip, isMonth, DayStatus } from '../utils/payroll';

const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const ADMINS = ['MASTER_ADMIN', 'BRANCH_ADMIN'];
const STATUSES = Object.values(AttendanceStatus) as string[];
const PAY_MODES = ['CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE'];
const monthOf = (date: string) => date.slice(0, 7);
const lastDateOf = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return `${month}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
};

const userBrief = { id: true, empId: true, name: true, role: true, status: true } as const;

/** Employees of the branch HR covers (everyone except the platform master admin) */
const staffWhere = (branchId: string, activeOnly = false) => ({ branchId, role: { not: 'MASTER_ADMIN' as const }, ...(activeOnly ? { status: true } : {}) });

async function staffMember(branchId: string, userId: string) {
  const u = await prisma.user.findFirst({ where: { id: userId, ...staffWhere(branchId) }, select: userBrief });
  if (!u) throw new AppError(404, 'Employee not found in this branch');
  return u;
}

/** Payroll for this employee and month is locked once a payslip is finalized */
async function assertMonthOpen(userId: string, month: string) {
  const p = await prisma.payslip.findUnique({ where: { userId_month: { userId, month } } });
  if (p && p.status !== 'DRAFT') throw new AppError(400, `The ${month} payslip is already ${p.status.toLowerCase()} — revert it to draft to make changes`);
}

// ─── Self service (every employee) ──────────────────────────────────────────

/** GET /hr/me — my attendance this month, today's check-in, my payslips and advances */
export const myHr = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const me = req.user!.userId;
    const today = businessDate();
    const month = isMonth(req.query.month) ? req.query.month : monthOf(today);
    const [profile, attendance, payslips, advances, todayAttendance] = await Promise.all([
      prisma.employeeProfile.findUnique({ where: { userId: me }, select: { designation: true, dateOfJoining: true, weeklyOff: true } }),
      prisma.attendance.findMany({ where: { userId: me, date: { gte: `${month}-01`, lte: lastDateOf(month) } }, orderBy: { date: 'asc' } }),
      prisma.payslip.findMany({ where: { userId: me, branchId, status: { in: ['FINALIZED', 'PAID'] } }, orderBy: { month: 'desc' }, take: 24, select: { id: true, month: true, status: true, netPay: true, paidAt: true } }),
      prisma.salaryAdvance.findMany({ where: { userId: me, branchId }, orderBy: { createdAt: 'desc' }, take: 10 }),
      prisma.attendance.findUnique({ where: { userId_date: { userId: me, date: today } } }),
    ]);
    return res.json({
      success: true,
      data: {
        today, month, profile,
        todayAttendance,
        attendance,
        payslips: payslips.map((p) => ({ ...p, netPay: n(p.netPay) })),
        advances: advances.map((a) => ({ id: a.id, amount: n(a.amount), recovered: n(a.recovered), monthlyRecovery: n(a.monthlyRecovery), issuedOn: a.issuedOn, status: a.status, reason: a.reason })),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/** POST /hr/me/check-in */
export const checkIn = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const me = req.user!.userId;
    const date = businessDate();
    await assertMonthOpen(me, monthOf(date));
    const existing = await prisma.attendance.findUnique({ where: { userId_date: { userId: me, date } } });
    if (existing?.checkIn) return next(new AppError(400, 'You have already checked in today'));
    const a = existing
      ? await prisma.attendance.update({ where: { id: existing.id }, data: { checkIn: new Date() } })
      : await prisma.attendance.create({ data: { branchId, userId: me, date, status: 'PRESENT', checkIn: new Date(), markedById: me } });
    return res.status(201).json({ success: true, data: a });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return next(new AppError(400, 'You have already checked in today'));
    return next(err);
  }
};

/** POST /hr/me/check-out */
export const checkOut = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const me = req.user!.userId;
    const date = businessDate();
    const existing = await prisma.attendance.findUnique({ where: { userId_date: { userId: me, date } } });
    if (!existing?.checkIn) return next(new AppError(400, 'Check in first'));
    if (existing.checkOut) return next(new AppError(400, 'You have already checked out today'));
    const a = await prisma.attendance.update({ where: { id: existing.id }, data: { checkOut: new Date() } });
    return res.json({ success: true, data: a });
  } catch (err) {
    return next(err);
  }
};

/** GET /hr/payslips/:id — admins see any in the branch; employees only their own finalized/paid ones */
export const getPayslip = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const p = await prisma.payslip.findFirst({ where: { id: req.params.id, branchId } });
    const admin = ADMINS.includes(req.user!.role);
    if (!p || (!admin && (p.userId !== req.user!.userId || p.status === 'DRAFT'))) return next(new AppError(404, 'Payslip not found'));
    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { name: true, address: true, contact: true, email: true, gstNumber: true, logo: true, symbol: true } });
    return res.json({ success: true, data: { ...shapePayslip(p), branch } });
  } catch (err) {
    return next(err);
  }
};

// ─── Attendance (managers) ──────────────────────────────────────────────────

/** GET /hr/attendance?date=YYYY-MM-DD — everyone's status for a day */
export const dayAttendance = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const date = isDate(req.query.date) ? req.query.date : businessDate();
    const [staff, rows] = await Promise.all([
      prisma.user.findMany({ where: staffWhere(branchId, true), select: { ...userBrief, employeeProfile: { select: { designation: true, weeklyOff: true } } }, orderBy: { name: 'asc' } }),
      prisma.attendance.findMany({ where: { branchId, date } }),
    ]);
    const byUser = new Map(rows.map((r) => [r.userId, r]));
    const wd = new Date(`${date}T00:00:00Z`).getUTCDay();
    return res.json({
      success: true,
      data: {
        date,
        rows: staff.map((u) => ({
          user: { id: u.id, empId: u.empId, name: u.name, role: u.role, designation: u.employeeProfile?.designation ?? null },
          attendance: byUser.get(u.id) ?? null,
          isWeeklyOff: u.employeeProfile?.weeklyOff != null && u.employeeProfile.weeklyOff === wd,
        })),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/** GET /hr/attendance/month?month=YYYY-MM — register: employees × days */
export const monthAttendance = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const month = isMonth(req.query.month) ? req.query.month : monthOf(businessDate());
    const [staff, rows] = await Promise.all([
      prisma.user.findMany({ where: staffWhere(branchId, true), select: userBrief, orderBy: { name: 'asc' } }),
      prisma.attendance.findMany({ where: { branchId, date: { gte: `${month}-01`, lte: lastDateOf(month) } }, select: { userId: true, date: true, status: true } }),
    ]);
    const grid: Record<string, Record<string, string>> = {};
    for (const r of rows) (grid[r.userId] ??= {})[r.date] = r.status;
    return res.json({ success: true, data: { month, staff, grid } });
  } catch (err) {
    return next(err);
  }
};

/** PUT /hr/attendance { date, entries: [{ userId, status, notes? }] } — mark many at once */
export const markAttendance = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const date = req.body?.date;
    if (!isDate(date)) return next(new AppError(400, 'Give the date as YYYY-MM-DD'));
    if (date > businessDate()) return next(new AppError(400, 'Attendance cannot be marked for a future date'));
    const entries = Array.isArray(req.body?.entries) ? req.body.entries : [];
    if (!entries.length) return next(new AppError(400, 'Nothing to mark'));
    for (const e of entries) {
      if (!e?.userId || !STATUSES.includes(e.status)) return next(new AppError(400, `Invalid attendance status for ${e?.userId ?? 'an entry'}`));
    }
    const ids = [...new Set(entries.map((e: { userId: string }) => String(e.userId)))] as string[];
    const staff = await prisma.user.findMany({ where: { id: { in: ids }, ...staffWhere(branchId) }, select: { id: true, name: true } });
    if (staff.length !== ids.length) return next(new AppError(400, 'Some employees are not in this branch'));
    const locked = await prisma.payslip.findMany({ where: { userId: { in: ids }, month: monthOf(date), status: { not: 'DRAFT' } }, select: { userId: true } });
    if (locked.length) {
      const nm = new Map(staff.map((s) => [s.id, s.name]));
      return next(new AppError(400, `Payslips for ${monthOf(date)} are already finalized for: ${locked.map((l) => nm.get(l.userId)).join(', ')}`));
    }
    await prisma.$transaction(entries.map((e: { userId: string; status: AttendanceStatus; notes?: string }) =>
      prisma.attendance.upsert({
        where: { userId_date: { userId: e.userId, date } },
        update: { status: e.status, notes: e.notes ?? undefined, markedById: req.user!.userId },
        create: { branchId, userId: e.userId, date, status: e.status, notes: e.notes || null, markedById: req.user!.userId },
      })));
    await writeAuditLog({ req, action: 'UPDATE', entity: 'Attendance', description: `Attendance marked for ${entries.length} employee(s) on ${date}` });
    return res.json({ success: true, message: `Attendance saved for ${entries.length} employee(s)` });
  } catch (err) {
    return next(err);
  }
};

// ─── Salary structure (admins) ──────────────────────────────────────────────

/** GET /hr/employees — staff with their salary structure */
export const hrEmployees = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const staff = await prisma.user.findMany({
      where: staffWhere(branchId), orderBy: [{ status: 'desc' }, { name: 'asc' }],
      select: { ...userBrief, email: true, contact: true, employeeProfile: true },
    });
    return res.json({
      success: true,
      data: staff.map(({ employeeProfile: p, ...u }) => ({
        ...u,
        profile: p ? { ...p, basicSalary: n(p.basicSalary), hra: n(p.hra), otherAllowance: n(p.otherAllowance), professionalTax: n(p.professionalTax) } : null,
        monthlyGross: p ? r2(n(p.basicSalary) + n(p.hra) + n(p.otherAllowance)) : 0,
      })),
    });
  } catch (err) {
    return next(err);
  }
};

const money = (v: unknown, label: string) => {
  const x = v === undefined || v === null || v === '' ? 0 : Number(v);
  if (!Number.isFinite(x) || x < 0) throw new AppError(400, `${label} must be 0 or more`);
  return r2(x);
};
const text = (v: unknown, max = 100) => (v === undefined || v === null || String(v).trim() === '' ? null : String(v).trim().slice(0, max));

/** PUT /hr/employees/:userId/profile */
export const saveProfile = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const u = await staffMember(branchId, req.params.userId);
    const b = req.body ?? {};
    const doj = text(b.dateOfJoining, 10);
    if (doj && !isDate(doj)) return next(new AppError(400, 'Date of joining must be YYYY-MM-DD'));
    const wo = b.weeklyOff === null || b.weeklyOff === '' || b.weeklyOff === undefined ? null : Number(b.weeklyOff);
    if (wo !== null && !(Number.isInteger(wo) && wo >= 0 && wo <= 6)) return next(new AppError(400, 'Weekly off must be a day of the week'));
    const ifsc = text(b.ifsc, 11)?.toUpperCase() ?? null;
    if (ifsc && !/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) return next(new AppError(400, 'IFSC should look like SBIN0001234'));
    const pan = text(b.pan, 10)?.toUpperCase() ?? null;
    if (pan && !/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return next(new AppError(400, 'PAN should look like ABCDE1234F'));
    const data = {
      designation: text(b.designation), dateOfJoining: doj,
      basicSalary: money(b.basicSalary, 'Basic salary'), hra: money(b.hra, 'HRA'), otherAllowance: money(b.otherAllowance, 'Other allowance'),
      pfEnabled: !!b.pfEnabled, esiEnabled: !!b.esiEnabled, professionalTax: money(b.professionalTax, 'Professional tax'), weeklyOff: wo,
      bankName: text(b.bankName), bankAccountNo: text(b.bankAccountNo, 30), ifsc, pan, uan: text(b.uan, 20), esiNo: text(b.esiNo, 20),
    };
    const p = await prisma.employeeProfile.upsert({ where: { userId: u.id }, update: data, create: { branchId, userId: u.id, ...data } });
    await writeAuditLog({ req, action: 'UPDATE', entity: 'EmployeeProfile', entityId: p.id, description: `Salary structure saved for ${u.name}: basic ${data.basicSalary}, HRA ${data.hra}, other ${data.otherAllowance}` });
    return res.json({ success: true, data: p });
  } catch (err) {
    return next(err);
  }
};

// ─── Advances & one-off adjustments (admins) ────────────────────────────────

/** GET /hr/advances?status=ACTIVE|CLOSED */
export const listAdvances = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const status = req.query.status === 'ACTIVE' || req.query.status === 'CLOSED' ? req.query.status : undefined;
    const rows = await prisma.salaryAdvance.findMany({ where: { branchId, ...(status ? { status } : {}) }, include: { user: { select: { name: true, empId: true } } }, orderBy: { createdAt: 'desc' }, take: 300 });
    return res.json({
      success: true,
      data: rows.map((a) => ({ ...a, amount: n(a.amount), recovered: n(a.recovered), monthlyRecovery: n(a.monthlyRecovery), balance: r2(n(a.amount) - n(a.recovered)) })),
    });
  } catch (err) {
    return next(err);
  }
};

/** POST /hr/advances { userId, amount, monthlyRecovery, mode, reason, issuedOn? } — the payout is booked as an expense */
export const createAdvance = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const u = await staffMember(branchId, String(req.body?.userId ?? ''));
    const amount = money(req.body?.amount, 'Amount');
    if (amount <= 0) return next(new AppError(400, 'Enter the advance amount'));
    const monthly = req.body?.monthlyRecovery === undefined || req.body?.monthlyRecovery === '' ? amount : money(req.body.monthlyRecovery, 'Monthly recovery');
    if (monthly <= 0 || monthly > amount) return next(new AppError(400, 'Monthly recovery must be more than 0 and at most the advance'));
    const mode = PAY_MODES.includes(req.body?.mode) ? req.body.mode : 'CASH';
    const issuedOn = isDate(req.body?.issuedOn) ? req.body.issuedOn : businessDate();
    const reason = text(req.body?.reason, 300);
    const a = await prisma.$transaction(async (tx) => {
      const e = await tx.expense.create({
        data: { branchId, category: 'Salary Advance', amount, mode, date: new Date(`${issuedOn}T12:00:00Z`), description: `Advance to ${u.name}${reason ? ` — ${reason}` : ''}`, entryId: req.user!.userId },
      });
      return tx.salaryAdvance.create({ data: { branchId, userId: u.id, amount, monthlyRecovery: monthly, mode, issuedOn, reason, expenseId: e.id, createdById: req.user!.userId } });
    });
    await writeAuditLog({ req, action: 'PAYMENT', entity: 'SalaryAdvance', entityId: a.id, description: `Salary advance ${amount} (${mode}) to ${u.name}, recovered ${monthly}/month` });
    return res.status(201).json({ success: true, data: a });
  } catch (err) {
    return next(err);
  }
};

/** DELETE /hr/advances/:id — only an advance nothing has been recovered from (a mistake) */
export const deleteAdvance = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const a = await prisma.salaryAdvance.findFirst({ where: { id: req.params.id, branchId }, include: { user: { select: { name: true } } } });
    if (!a) return next(new AppError(404, 'Advance not found'));
    if (n(a.recovered) > 0) return next(new AppError(400, 'Part of this advance has been recovered through payroll — it cannot be deleted'));
    await prisma.$transaction(async (tx) => {
      await tx.salaryAdvance.delete({ where: { id: a.id } });
      if (a.expenseId) await tx.expense.deleteMany({ where: { id: a.expenseId, branchId } });
    });
    await writeAuditLog({ req, action: 'DELETE', entity: 'SalaryAdvance', entityId: a.id, description: `Salary advance ${n(a.amount)} to ${a.user.name} deleted` });
    return res.json({ success: true, message: 'Advance deleted' });
  } catch (err) {
    return next(err);
  }
};

/** GET /hr/adjustments?month=YYYY-MM */
export const listAdjustments = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const month = isMonth(req.query.month) ? req.query.month : monthOf(businessDate());
    const rows = await prisma.payAdjustment.findMany({ where: { branchId, month }, include: { user: { select: { name: true, empId: true } } }, orderBy: { createdAt: 'desc' } });
    return res.json({ success: true, data: rows.map((r) => ({ ...r, amount: n(r.amount) })) });
  } catch (err) {
    return next(err);
  }
};

/** POST /hr/adjustments { userId, month, type: EARNING|DEDUCTION, label, amount } */
export const createAdjustment = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const u = await staffMember(branchId, String(req.body?.userId ?? ''));
    const { month, type } = req.body ?? {};
    if (!isMonth(month)) return next(new AppError(400, 'Give the month as YYYY-MM'));
    if (type !== 'EARNING' && type !== 'DEDUCTION') return next(new AppError(400, 'Type must be EARNING or DEDUCTION'));
    const label = text(req.body?.label, 60);
    if (!label) return next(new AppError(400, 'Describe the adjustment (e.g. Bonus, Late fine)'));
    const amount = money(req.body?.amount, 'Amount');
    if (amount <= 0) return next(new AppError(400, 'Enter the amount'));
    await assertMonthOpen(u.id, month);
    const a = await prisma.payAdjustment.create({ data: { branchId, userId: u.id, month, type, label, amount, createdById: req.user!.userId } });
    await writeAuditLog({ req, action: 'CREATE', entity: 'PayAdjustment', entityId: a.id, description: `${type === 'EARNING' ? 'Earning' : 'Deduction'} "${label}" ${amount} for ${u.name} (${month})` });
    return res.status(201).json({ success: true, data: a });
  } catch (err) {
    return next(err);
  }
};

/** DELETE /hr/adjustments/:id */
export const deleteAdjustment = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const a = await prisma.payAdjustment.findFirst({ where: { id: req.params.id, branchId } });
    if (!a) return next(new AppError(404, 'Adjustment not found'));
    await assertMonthOpen(a.userId, a.month);
    await prisma.payAdjustment.delete({ where: { id: a.id } });
    await writeAuditLog({ req, action: 'DELETE', entity: 'PayAdjustment', entityId: a.id, description: `Pay adjustment "${a.label}" ${n(a.amount)} (${a.month}) removed` });
    return res.json({ success: true, message: 'Adjustment removed' });
  } catch (err) {
    return next(err);
  }
};

// ─── Payroll (admins) ───────────────────────────────────────────────────────

type PayslipRow = Prisma.PayslipGetPayload<object>;
const shapePayslip = (p: PayslipRow) => ({
  ...p,
  paidDays: n(p.paidDays), lopDays: n(p.lopDays),
  grossEarnings: n(p.grossEarnings), totalDeductions: n(p.totalDeductions), netPay: n(p.netPay),
});

/** GET /hr/payroll?month=YYYY-MM — payslips of the month and who still has none */
export const listPayroll = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const month = isMonth(req.query.month) ? req.query.month : monthOf(businessDate());
    const [slips, staff] = await Promise.all([
      prisma.payslip.findMany({ where: { branchId, month }, include: { user: { select: { name: true, empId: true } } }, orderBy: { user: { name: 'asc' } } }),
      prisma.user.findMany({ where: staffWhere(branchId, true), select: { id: true, name: true, employeeProfile: { select: { basicSalary: true, hra: true, otherAllowance: true } } } }),
    ]);
    const have = new Set(slips.map((s) => s.userId));
    const sum = (k: 'grossEarnings' | 'totalDeductions' | 'netPay') => r2(slips.reduce((t, s) => t + n(s[k]), 0));
    return res.json({
      success: true,
      data: {
        month,
        payslips: slips.map((s) => ({ ...shapePayslip(s), user: s.user })),
        missing: staff.filter((u) => !have.has(u.id)).map((u) => ({
          id: u.id, name: u.name,
          reason: !u.employeeProfile || n(u.employeeProfile.basicSalary) + n(u.employeeProfile.hra) + n(u.employeeProfile.otherAllowance) <= 0 ? 'No salary set' : 'Not generated',
        })),
        totals: { gross: sum('grossEarnings'), deductions: sum('totalDeductions'), net: sum('netPay'), paid: r2(slips.filter((s) => s.status === 'PAID').reduce((t, s) => t + n(s.netPay), 0)) },
      },
    });
  } catch (err) {
    return next(err);
  }
};

/** POST /hr/payroll/generate { month, unmarkedAs?: PRESENT|ABSENT, userIds? } — (re)builds draft payslips */
export const generatePayroll = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const month = req.body?.month;
    if (!isMonth(month)) return next(new AppError(400, 'Give the month as YYYY-MM'));
    if (month > monthOf(businessDate())) return next(new AppError(400, 'Payroll cannot be run for a future month'));
    const unmarkedAs = req.body?.unmarkedAs === 'ABSENT' ? 'ABSENT' : 'PRESENT';
    const only = Array.isArray(req.body?.userIds) && req.body.userIds.length ? req.body.userIds.map(String) : null;
    const end = lastDateOf(month);

    const staff = await prisma.user.findMany({
      where: { ...staffWhere(branchId, true), ...(only ? { id: { in: only } } : {}), employeeProfile: { isNot: null } },
      include: { employeeProfile: true },
    });
    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { name: true } });
    const generated: string[] = [];
    const skipped: { name: string; reason: string }[] = [];

    for (const u of staff) {
      const p = u.employeeProfile!;
      if (n(p.basicSalary) + n(p.hra) + n(p.otherAllowance) <= 0) { skipped.push({ name: u.name, reason: 'No salary set' }); continue; }
      if (p.dateOfJoining && p.dateOfJoining > end) { skipped.push({ name: u.name, reason: 'Joins after this month' }); continue; }
      const existing = await prisma.payslip.findUnique({ where: { userId_month: { userId: u.id, month } } });
      if (existing && existing.status !== 'DRAFT') { skipped.push({ name: u.name, reason: `Already ${existing.status.toLowerCase()}` }); continue; }

      const [att, adj, adv] = await Promise.all([
        prisma.attendance.findMany({ where: { userId: u.id, date: { gte: `${month}-01`, lte: end } }, select: { date: true, status: true } }),
        prisma.payAdjustment.findMany({ where: { userId: u.id, month } }),
        prisma.salaryAdvance.findMany({ where: { userId: u.id, branchId, status: 'ACTIVE', issuedOn: { lte: end } }, orderBy: { issuedOn: 'asc' } }),
      ]);
      const calc = computePayslip(
        month,
        { basicSalary: n(p.basicSalary), hra: n(p.hra), otherAllowance: n(p.otherAllowance), pfEnabled: p.pfEnabled, esiEnabled: p.esiEnabled, professionalTax: n(p.professionalTax), weeklyOff: p.weeklyOff, dateOfJoining: p.dateOfJoining },
        new Map(att.map((a) => [a.date, a.status as DayStatus])),
        adj.map((a) => ({ type: a.type, label: a.label, amount: n(a.amount) })),
        adv.map((a) => ({ id: a.id, remaining: r2(n(a.amount) - n(a.recovered)), monthlyRecovery: n(a.monthlyRecovery) })),
        unmarkedAs,
      );
      const snapshot = {
        name: u.name, empId: u.empId, role: u.role, designation: p.designation, dateOfJoining: p.dateOfJoining,
        bankName: p.bankName, bankAccountNo: p.bankAccountNo, ifsc: p.ifsc, pan: p.pan, uan: p.uan, esiNo: p.esiNo, branchName: branch?.name ?? null,
        structure: { basicSalary: n(p.basicSalary), hra: n(p.hra), otherAllowance: n(p.otherAllowance) },
      };
      const data = {
        daysInMonth: calc.daysInMonth, paidDays: calc.paidDays, lopDays: calc.lopDays,
        attendance: calc.attendance as unknown as Prisma.InputJsonValue,
        earnings: calc.earnings as unknown as Prisma.InputJsonValue,
        deductions: calc.deductions as unknown as Prisma.InputJsonValue,
        advanceRecoveries: calc.advanceRecoveries as unknown as Prisma.InputJsonValue,
        grossEarnings: calc.grossEarnings, totalDeductions: calc.totalDeductions, netPay: calc.netPay,
        snapshot: snapshot as unknown as Prisma.InputJsonValue, generatedById: req.user!.userId,
      };
      await prisma.payslip.upsert({
        where: { userId_month: { userId: u.id, month } },
        update: data,
        create: { branchId, userId: u.id, month, ...data },
      });
      generated.push(u.name);
    }
    await writeAuditLog({ req, action: 'CREATE', entity: 'Payslip', description: `Payroll ${month}: ${generated.length} draft payslip(s) generated (unmarked days as ${unmarkedAs.toLowerCase()})` });
    return res.json({ success: true, data: { month, generated, skipped } });
  } catch (err) {
    return next(err);
  }
};

const loadSlip = async (req: AuthRequest) => {
  const branchId = getBranchId(req);
  const p = await prisma.payslip.findFirst({ where: { id: req.params.id, branchId }, include: { user: { select: { name: true } } } });
  if (!p) throw new AppError(404, 'Payslip not found');
  return { branchId, p };
};

/** POST /hr/payslips/:id/finalize — locks the payslip and applies advance recoveries */
export const finalizePayslip = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { p } = await loadSlip(req);
    if (p.status !== 'DRAFT') return next(new AppError(400, `This payslip is already ${p.status.toLowerCase()}`));
    const recoveries = (p.advanceRecoveries as { advanceId: string; amount: number }[]) ?? [];
    await prisma.$transaction(async (tx) => {
      const u = await tx.payslip.updateMany({ where: { id: p.id, status: 'DRAFT' }, data: { status: 'FINALIZED', finalizedAt: new Date(), finalizedById: req.user!.userId } });
      if (!u.count) throw new AppError(400, 'This payslip is already finalized');
      for (const r of recoveries) {
        const a = await tx.salaryAdvance.findUnique({ where: { id: r.advanceId } });
        if (!a || n(a.amount) - n(a.recovered) < r.amount - 0.001) {
          throw new AppError(400, 'An advance balance changed since this payslip was generated — regenerate it and try again');
        }
        const recovered = r2(n(a.recovered) + r.amount);
        await tx.salaryAdvance.update({ where: { id: a.id }, data: { recovered, status: recovered >= n(a.amount) - 0.001 ? 'CLOSED' : 'ACTIVE' } });
      }
    });
    await writeAuditLog({ req, action: 'UPDATE', entity: 'Payslip', entityId: p.id, description: `Payslip ${p.month} for ${p.user.name} finalized: net ${n(p.netPay)}` });
    return res.json({ success: true, message: 'Payslip finalized' });
  } catch (err) {
    return next(err);
  }
};

/** POST /hr/payslips/:id/revert — finalized (unpaid) back to draft; advance recoveries are undone */
export const revertPayslip = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { p } = await loadSlip(req);
    if (p.status !== 'FINALIZED') return next(new AppError(400, p.status === 'PAID' ? 'A paid payslip cannot be reverted' : 'This payslip is still a draft'));
    const recoveries = (p.advanceRecoveries as { advanceId: string; amount: number }[]) ?? [];
    await prisma.$transaction(async (tx) => {
      const u = await tx.payslip.updateMany({ where: { id: p.id, status: 'FINALIZED' }, data: { status: 'DRAFT', finalizedAt: null, finalizedById: null } });
      if (!u.count) throw new AppError(400, 'This payslip is no longer finalized');
      for (const r of recoveries) {
        const a = await tx.salaryAdvance.findUnique({ where: { id: r.advanceId } });
        if (!a) continue;
        await tx.salaryAdvance.update({ where: { id: a.id }, data: { recovered: r2(Math.max(0, n(a.recovered) - r.amount)), status: 'ACTIVE' } });
      }
    });
    await writeAuditLog({ req, action: 'UPDATE', entity: 'Payslip', entityId: p.id, description: `Payslip ${p.month} for ${p.user.name} reverted to draft` });
    return res.json({ success: true, message: 'Payslip reverted to draft' });
  } catch (err) {
    return next(err);
  }
};

/** POST /hr/payslips/:id/pay { mode, reference? } — records the salary payout as an expense */
export const payPayslip = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { branchId, p } = await loadSlip(req);
    if (p.status !== 'FINALIZED') return next(new AppError(400, p.status === 'PAID' ? 'This payslip is already paid' : 'Finalize the payslip before paying it'));
    const mode = PAY_MODES.includes(req.body?.mode) ? req.body.mode : 'BANK';
    const reference = text(req.body?.reference, 100);
    const today = businessDate();
    await prisma.$transaction(async (tx) => {
      const u = await tx.payslip.updateMany({ where: { id: p.id, status: 'FINALIZED' }, data: { status: 'PAID' } });
      if (!u.count) throw new AppError(400, 'This payslip is already paid');
      const e = n(p.netPay) > 0
        ? await tx.expense.create({ data: { branchId, category: 'Salaries', amount: n(p.netPay), mode, date: new Date(`${today}T12:00:00Z`), description: `Salary ${p.month} — ${p.user.name}`, reference, entryId: req.user!.userId } })
        : null;
      await tx.payslip.update({ where: { id: p.id }, data: { paidAt: new Date(), paidById: req.user!.userId, paymentMode: mode, paymentRef: reference, expenseId: e?.id ?? null } });
    });
    await writeAuditLog({ req, action: 'PAYMENT', entity: 'Payslip', entityId: p.id, description: `Salary ${p.month} paid to ${p.user.name}: ${n(p.netPay)} via ${mode}` });
    return res.json({ success: true, message: 'Salary marked as paid' });
  } catch (err) {
    return next(err);
  }
};

/** DELETE /hr/payslips/:id — drafts only */
export const deletePayslip = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { p } = await loadSlip(req);
    if (p.status !== 'DRAFT') return next(new AppError(400, 'Only a draft payslip can be deleted'));
    await prisma.payslip.delete({ where: { id: p.id } });
    return res.json({ success: true, message: 'Draft payslip deleted' });
  } catch (err) {
    return next(err);
  }
};
