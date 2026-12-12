import { Response, NextFunction } from 'express';
import { Prisma, BusinessDay } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { getBranchId } from '../utils/branch.utils';
import { businessDate, dayBounds, isDate, moneyFlow, r2 } from '../utils/cashbook';

const n = (v: unknown) => Number(v ?? 0);
const money = (v: unknown) => (v == null ? null : n(v));

/** What the latest close before `date` (or up to and including it) hands on to the next day */
async function carriedForward(branchId: string, date: string, inclusive = false) {
  const prev = await prisma.businessDay.findFirst({ where: { branchId, status: 'CLOSED', date: inclusive ? { lte: date } : { lt: date } }, orderBy: { date: 'desc' } });
  if (prev) return { amount: n(prev.actualClosing ?? prev.closingBalance), from: prev.date, source: 'day-book' as const };
  // First day in the day book: continue from the old daily-closing register if there is one
  const legacy = await prisma.closing.findFirst({ where: { branchId }, orderBy: { date: 'desc' } });
  if (legacy) return { amount: n(legacy.closingBalance), from: legacy.date.toISOString().slice(0, 10), source: 'daily-closing' as const };
  return { amount: 0, from: null, source: 'none' as const };
}

async function names(ids: (string | null)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  const users = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

const shape = (d: BusinessDay, who: Map<string, string>) => ({
  id: d.id, date: d.date, status: d.status,
  openingBalance: n(d.openingBalance), carriedForward: money(d.carriedForward),
  openedAt: d.openedAt, openedBy: who.get(d.openedById) ?? null, openingNotes: d.openingNotes,
  closedAt: d.closedAt, closedBy: d.closedById ? who.get(d.closedById) ?? null : null, closingNotes: d.closingNotes,
  receipts: money(d.receipts), refunds: money(d.refunds), expenses: money(d.expenses), supplierPaid: money(d.supplierPaid),
  closingBalance: money(d.closingBalance), actualClosing: money(d.actualClosing), variance: money(d.variance),
  summary: d.summary,
});

/** Live figures for a day, and what still needs doing before it can be closed */
async function liveDay(branchId: string, d: BusinessDay) {
  const { from, to } = dayBounds(d.date);
  const flow = await moneyFlow(branchId, from, to);
  const [openShifts, pendingHandovers] = await Promise.all([
    prisma.cashShift.findMany({ where: { branchId, status: 'OPEN', openedAt: { lte: to } }, select: { id: true, userId: true, openedAt: true } }),
    prisma.cashShift.findMany({ where: { branchId, handoverStatus: 'PENDING', closedAt: { lte: to } }, select: { id: true, userId: true, handoverToId: true, handoverAmount: true } }),
  ]);
  const who = await names([...openShifts.map((s) => s.userId), ...pendingHandovers.flatMap((h) => [h.userId, h.handoverToId])]);
  return {
    flow,
    expectedClosing: r2(n(d.openingBalance) + flow.net),
    openShifts: openShifts.map((s) => ({ id: s.id, cashier: who.get(s.userId) ?? null, openedAt: s.openedAt })),
    pendingHandovers: pendingHandovers.map((h) => ({ id: h.id, from: who.get(h.userId) ?? null, to: who.get(h.handoverToId ?? '') ?? null, amount: n(h.handoverAmount) })),
  };
}

/** GET /day-book/current — the open day (with live figures), or what a new day would open with */
export const currentDay = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const today = businessDate();
    const open = await prisma.businessDay.findFirst({ where: { branchId, status: 'OPEN' }, orderBy: { date: 'desc' } });
    const todayRow = open?.date === today ? open : await prisma.businessDay.findUnique({ where: { branchId_date: { branchId, date: today } } });
    const who = await names([open?.openedById ?? null, todayRow?.openedById ?? null, todayRow?.closedById ?? null]);
    return res.json({
      success: true,
      data: {
        today,
        open: open ? { ...shape(open, who), live: await liveDay(branchId, open), isStale: open.date !== today } : null,
        todayClosed: todayRow?.status === 'CLOSED' ? shape(todayRow, who) : null,
        // Once today is closed, this is what tomorrow will open with
        carriedForward: open ? null : await carriedForward(branchId, today, todayRow?.status === 'CLOSED'),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/** POST /day-book/start { openingBalance?, notes? } — opens today's business day */
export const startDay = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const today = businessDate();
    const open = await prisma.businessDay.findFirst({ where: { branchId, status: 'OPEN' } });
    if (open) return next(new AppError(400, open.date === today ? 'Today is already started' : `Close the day of ${open.date} before starting a new one`));

    const cf = await carriedForward(branchId, today);
    const raw = req.body?.openingBalance;
    const opening = raw === undefined || raw === null || raw === '' ? cf.amount : Number(raw);
    if (!Number.isFinite(opening)) return next(new AppError(400, 'Enter a valid opening balance'));
    const notes = String(req.body?.notes ?? '').trim() || null;
    if (cf.source !== 'none' && Math.abs(opening - cf.amount) >= 0.005 && !notes) {
      return next(new AppError(400, `The previous close carried forward ${cf.amount.toFixed(2)} — add a note explaining why today opens with ${opening.toFixed(2)}`));
    }
    const day = await prisma.businessDay.create({
      data: { branchId, date: today, openingBalance: r2(opening), carriedForward: cf.source === 'none' ? null : r2(cf.amount), openedById: req.user!.userId, openingNotes: notes },
    });
    await writeAuditLog({ req, action: 'CREATE', entity: 'BusinessDay', entityId: day.id, description: `Day ${today} started with opening balance ${r2(opening)}` });
    return res.status(201).json({ success: true, data: day });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      return next(new AppError(400, 'Today has already been closed — an admin can reopen it from the day book'));
    }
    return next(err);
  }
};

/** GET /day-book/:id — a day with its live figures (a closed day also shows what changed since closing) */
export const getDay = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const d = await prisma.businessDay.findFirst({ where: { id: req.params.id, branchId } });
    if (!d) return next(new AppError(404, 'Day not found'));
    const who = await names([d.openedById, d.closedById]);
    const live = await liveDay(branchId, d);
    const changedSinceClose = d.status === 'CLOSED' && Math.abs(live.expectedClosing - n(d.closingBalance)) >= 0.005
      ? r2(live.expectedClosing - n(d.closingBalance)) : null;
    return res.json({ success: true, data: { ...shape(d, who), live, changedSinceClose } });
  } catch (err) {
    return next(err);
  }
};

/** POST /day-book/:id/close { actualClosing?, notes? } */
export const closeDay = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const d = await prisma.businessDay.findFirst({ where: { id: req.params.id, branchId } });
    if (!d) return next(new AppError(404, 'Day not found'));
    if (d.status !== 'OPEN') return next(new AppError(400, 'This day is already closed'));
    const live = await liveDay(branchId, d);
    if (live.openShifts.length) {
      return next(new AppError(400, `Close the open till shift${live.openShifts.length > 1 ? 's' : ''} first: ${live.openShifts.map((s) => s.cashier).join(', ')}`));
    }
    const raw = req.body?.actualClosing;
    const actual = raw === undefined || raw === null || raw === '' ? null : Number(raw);
    if (actual !== null && !Number.isFinite(actual)) return next(new AppError(400, 'Enter a valid actual closing balance'));
    const variance = actual === null ? null : r2(actual - live.expectedClosing);
    const f = live.flow;
    const u = await prisma.businessDay.updateMany({
      where: { id: d.id, status: 'OPEN' },
      data: {
        status: 'CLOSED', closedAt: new Date(), closedById: req.user!.userId, closingNotes: String(req.body?.notes ?? '').trim() || null,
        summary: { byMode: f.byMode, invoices: f.invoices, salesValue: f.salesValue, creditGiven: f.creditGiven, pendingHandovers: live.pendingHandovers } as unknown as Prisma.InputJsonValue,
        receipts: f.receipts, refunds: f.refunds, expenses: f.expenses, supplierPaid: f.supplierPaid,
        closingBalance: live.expectedClosing, actualClosing: actual === null ? null : r2(actual), variance,
      },
    });
    if (!u.count) return next(new AppError(400, 'This day is already closed'));
    await writeAuditLog({
      req, action: 'UPDATE', entity: 'BusinessDay', entityId: d.id,
      description: `Day ${d.date} closed: opening ${n(d.openingBalance)} + received ${f.receipts} − refunds ${f.refunds} − expenses ${f.expenses} − supplier payments ${f.supplierPaid} = ${live.expectedClosing}${actual !== null ? `; actual ${r2(actual)}, variance ${variance}` : ''}`,
    });
    const closed = await prisma.businessDay.findUnique({ where: { id: d.id } });
    const who = await names([closed!.openedById, closed!.closedById]);
    return res.json({ success: true, data: { ...shape(closed!, who), warnings: live.pendingHandovers.length ? [`${live.pendingHandovers.length} cash handover(s) not yet acknowledged`] : [] } });
  } catch (err) {
    return next(err);
  }
};

/** POST /day-book/:id/reopen — admins only, and only the latest day (later days were opened from its close) */
export const reopenDay = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const d = await prisma.businessDay.findFirst({ where: { id: req.params.id, branchId } });
    if (!d) return next(new AppError(404, 'Day not found'));
    if (d.status !== 'CLOSED') return next(new AppError(400, 'This day is not closed'));
    const later = await prisma.businessDay.findFirst({ where: { branchId, date: { gt: d.date } } });
    if (later) return next(new AppError(400, `A later day (${later.date}) was already started from this close — it cannot be reopened`));
    const reason = String(req.body?.reason ?? '').trim();
    if (!reason) return next(new AppError(400, 'Give a reason for reopening the day'));
    await prisma.businessDay.update({
      where: { id: d.id },
      data: {
        status: 'OPEN', closedAt: null, closedById: null, summary: Prisma.DbNull, receipts: null, refunds: null, expenses: null, supplierPaid: null,
        closingBalance: null, actualClosing: null, variance: null,
        closingNotes: [d.closingNotes, `Reopened: ${reason}`].filter(Boolean).join(' | '),
      },
    });
    await writeAuditLog({ req, action: 'UPDATE', entity: 'BusinessDay', entityId: d.id, description: `Day ${d.date} reopened (was closed at ${n(d.closingBalance)}): ${reason}` });
    return res.json({ success: true, message: `Day ${d.date} reopened` });
  } catch (err) {
    return next(err);
  }
};

/** GET /day-book?from=YYYY-MM-DD&to=YYYY-MM-DD */
export const listDays = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const from = isDate(req.query.from) ? req.query.from : undefined;
    const to = isDate(req.query.to) ? req.query.to : undefined;
    const rows = await prisma.businessDay.findMany({
      where: { branchId, ...(from || to ? { date: { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) } } : {}) },
      orderBy: { date: 'desc' }, take: 120,
    });
    const who = await names(rows.flatMap((r) => [r.openedById, r.closedById]));
    return res.json({ success: true, data: rows.map((r) => shape(r, who)) });
  } catch (err) {
    return next(err);
  }
};
