import { Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { getBranchId, dateRange } from '../utils/branch.utils';
import { moneyFlow, r2 } from '../utils/cashbook';

const n = (v: unknown) => Number(v ?? 0);
const MANAGERS = ['MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'];

/** Cash this cashier took in and paid out between two moments */
async function shiftTotals(branchId: string, userId: string, from: Date, to: Date) {
  const f = await moneyFlow(branchId, from, to, userId);
  const m = (mode: string) => f.byMode[mode] ?? { sales: 0, collections: 0, refunds: 0, expenses: 0 };
  return {
    cashSales: m('CASH').sales,
    cashCollections: m('CASH').collections,
    cashRefunds: m('CASH').refunds,
    cashExpenses: m('CASH').expenses,
    upiSales: m('UPI').sales,
    cardSales: m('CARD').sales,
    // Split payments are not broken down by mode, so they are reported separately
    mixedSales: m('MIXED').sales,
  };
}

const expectedOf = (opening: unknown, t: Awaited<ReturnType<typeof shiftTotals>>) =>
  r2(n(opening) + t.cashSales + t.cashCollections - t.cashRefunds - t.cashExpenses);

/** GET /shifts/current — the caller's open shift, with running totals */
export const currentShift = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const s = await prisma.cashShift.findFirst({ where: { branchId, userId: req.user!.userId, status: 'OPEN' } });
    if (!s) return res.json({ success: true, data: null });
    const t = await shiftTotals(branchId, s.userId, s.openedAt, new Date());
    return res.json({ success: true, data: { ...s, openingCash: n(s.openingCash), running: { ...t, expectedCash: expectedOf(s.openingCash, t) } } });
  } catch (err) {
    return next(err);
  }
};

/** POST /shifts/open { openingCash, fromShiftId? } — fromShiftId: start from cash handed over to me */
export const openShift = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const me = req.user!.userId;
    const fromShiftId = req.body?.fromShiftId ? String(req.body.fromShiftId) : null;
    const s = await prisma.$transaction(async (tx) => {
      // One open shift per cashier: lock on the user row so two tabs cannot both open one
      await tx.$queryRaw`SELECT 1 FROM users WHERE "id" = ${me} FOR UPDATE`;
      const open = await tx.cashShift.findFirst({ where: { userId: me, status: 'OPEN' } });
      if (open) throw new AppError(400, 'You already have an open shift — close it first');

      let opening = req.body?.openingCash === undefined || req.body?.openingCash === '' ? NaN : Number(req.body.openingCash);
      if (fromShiftId) {
        const h = await tx.cashShift.findFirst({ where: { id: fromShiftId, branchId, handoverToId: me } });
        if (!h) throw new AppError(404, 'That handover was not made to you');
        if (h.handoverStatus === 'PENDING') throw new AppError(400, 'Acknowledge the handover before starting from it');
        if (await tx.cashShift.findFirst({ where: { openedFromShiftId: h.id } })) throw new AppError(400, 'A shift was already started from this handover');
        if (!Number.isFinite(opening)) opening = n(h.handoverAckAmount);
      }
      if (!Number.isFinite(opening) || opening < 0) throw new AppError(400, 'Enter the opening cash in the drawer (0 or more)');
      return tx.cashShift.create({ data: { branchId, userId: me, openingCash: r2(opening), notes: req.body?.notes || null, openedFromShiftId: fromShiftId } });
    });
    await writeAuditLog({ req, action: 'CREATE', entity: 'CashShift', entityId: s.id, description: `Shift opened with cash ${n(s.openingCash)}${fromShiftId ? ' (from handover)' : ''}` });
    return res.status(201).json({ success: true, data: s });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return next(new AppError(400, 'A shift was already started from this handover'));
    return next(err);
  }
};

/**
 * POST /shifts/:id/close { countedCash, notes, handoverToId?, handoverAmount? }
 * Expected vs counted; optionally hands the cash to the next cashier or the manager,
 * who then acknowledges what they received.
 */
export const closeShift = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const counted = Number(req.body?.countedCash);
    if (!Number.isFinite(counted) || counted < 0) return next(new AppError(400, 'Enter the cash counted in the drawer'));
    const s = await prisma.cashShift.findFirst({ where: { id: req.params.id, branchId } });
    if (!s) return next(new AppError(404, 'Shift not found'));
    // Cashiers close their own shift; a manager can close anyone's
    if (s.userId !== req.user!.userId && !MANAGERS.includes(req.user!.role)) {
      return next(new AppError(403, 'Only the cashier or a manager can close this shift'));
    }

    // Handover: to an active colleague in this branch, never back to the cashier
    const toId = req.body?.handoverToId ? String(req.body.handoverToId) : null;
    let handoverAmount: number | null = null;
    let receiver: { id: string; name: string } | null = null;
    if (toId) {
      if (toId === s.userId) return next(new AppError(400, 'Hand the cash over to someone else'));
      receiver = await prisma.user.findFirst({ where: { id: toId, branchId, status: true }, select: { id: true, name: true } });
      if (!receiver) return next(new AppError(400, 'Choose an active employee of this branch to hand over to'));
      handoverAmount = req.body?.handoverAmount === undefined || req.body?.handoverAmount === '' ? counted : Number(req.body.handoverAmount);
      if (!Number.isFinite(handoverAmount) || handoverAmount < 0) return next(new AppError(400, 'Enter the cash being handed over'));
      if (handoverAmount > counted + 0.001) return next(new AppError(400, 'You cannot hand over more than the cash counted'));
      handoverAmount = r2(handoverAmount);
    }

    const closedAt = new Date();
    const t = await shiftTotals(branchId, s.userId, s.openedAt, closedAt);
    const expected = expectedOf(s.openingCash, t);
    const variance = r2(counted - expected);
    const u = await prisma.cashShift.updateMany({
      where: { id: s.id, status: 'OPEN' },
      data: {
        status: 'CLOSED', closedAt, closedById: req.user!.userId, countedCash: r2(counted), expectedCash: expected, variance,
        cashSales: t.cashSales, cashCollections: t.cashCollections, cashRefunds: t.cashRefunds, cashExpenses: t.cashExpenses,
        upiSales: t.upiSales, cardSales: t.cardSales,
        notes: [s.notes, req.body?.notes].filter(Boolean).join(' | ') || null,
        ...(receiver ? { handoverToId: receiver.id, handoverAmount, handoverStatus: 'PENDING' as const } : {}),
      },
    });
    if (!u.count) return next(new AppError(400, 'This shift is already closed'));
    await writeAuditLog({
      req, action: 'UPDATE', entity: 'CashShift', entityId: s.id,
      description: `Shift closed: expected ${expected}, counted ${r2(counted)}, variance ${variance}${receiver ? `; ${handoverAmount} handed to ${receiver.name}` : ''}`,
    });
    return res.json({
      success: true,
      data: { ...t, openingCash: n(s.openingCash), expectedCash: expected, countedCash: r2(counted), variance, handover: receiver ? { to: receiver.name, amount: handoverAmount, status: 'PENDING' } : null },
    });
  } catch (err) {
    return next(err);
  }
};

/** POST /shifts/:id/acknowledge { receivedAmount, notes } — only the person the cash was handed to */
export const acknowledgeHandover = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const received = Number(req.body?.receivedAmount);
    if (!Number.isFinite(received) || received < 0) return next(new AppError(400, 'Enter the cash you received'));
    const s = await prisma.cashShift.findFirst({ where: { id: req.params.id, branchId } });
    if (!s || !s.handoverToId) return next(new AppError(404, 'Handover not found'));
    if (s.handoverToId !== req.user!.userId) return next(new AppError(403, 'Only the person receiving the cash can acknowledge it'));
    const amount = n(s.handoverAmount);
    const matches = Math.abs(received - amount) < 0.005;
    if (!matches && !String(req.body?.notes || '').trim()) {
      return next(new AppError(400, `You received a different amount than the ${amount.toFixed(2)} handed over — add a note explaining it`));
    }
    const status = matches ? 'ACKNOWLEDGED' : 'DISPUTED';
    const u = await prisma.cashShift.updateMany({
      where: { id: s.id, handoverStatus: 'PENDING' },
      data: { handoverStatus: status, handoverAckAmount: r2(received), handoverAckAt: new Date(), handoverAckNotes: req.body?.notes || null },
    });
    if (!u.count) return next(new AppError(400, 'This handover was already acknowledged'));
    await writeAuditLog({
      req, action: 'UPDATE', entity: 'CashShift', entityId: s.id,
      description: matches ? `Handover of ${amount} acknowledged` : `Handover disputed: ${amount} handed over, ${r2(received)} received`,
    });
    return res.json({ success: true, data: { status, handedOver: amount, received: r2(received), difference: r2(received - amount) } });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /shifts/handovers — handovers waiting for my acknowledgement, acknowledged ones I can
 * start a shift from, and (for managers) every handover still pending in the branch.
 */
export const listHandovers = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const me = req.user!.userId;
    const since = new Date(Date.now() - 7 * 864e5);
    const [mine, available, branchPending] = await Promise.all([
      prisma.cashShift.findMany({ where: { branchId, handoverToId: me, handoverStatus: 'PENDING' }, orderBy: { closedAt: 'desc' } }),
      prisma.cashShift.findMany({
        where: { branchId, handoverToId: me, handoverStatus: { in: ['ACKNOWLEDGED', 'DISPUTED'] }, handoverAckAt: { gte: since } },
        orderBy: { handoverAckAt: 'desc' }, take: 5,
      }),
      MANAGERS.includes(req.user!.role) ? prisma.cashShift.findMany({ where: { branchId, handoverStatus: 'PENDING' }, orderBy: { closedAt: 'desc' } }) : Promise.resolve([]),
    ]);
    const used = new Set((await prisma.cashShift.findMany({ where: { openedFromShiftId: { in: available.map((a) => a.id) } }, select: { openedFromShiftId: true } })).map((x) => x.openedFromShiftId));
    const all = [...mine, ...available, ...branchPending];
    const names = await userNames(all.flatMap((s) => [s.userId, s.handoverToId]));
    const shape = (s: (typeof all)[number]) => ({
      id: s.id, fromUserId: s.userId, fromName: names.get(s.userId) ?? null, toUserId: s.handoverToId, toName: names.get(s.handoverToId ?? '') ?? null,
      closedAt: s.closedAt, amount: n(s.handoverAmount), status: s.handoverStatus, ackAmount: s.handoverAckAmount == null ? null : n(s.handoverAckAmount), ackAt: s.handoverAckAt,
    });
    return res.json({
      success: true,
      data: { pending: mine.map(shape), available: available.filter((a) => !used.has(a.id)).map(shape), branchPending: branchPending.map(shape) },
    });
  } catch (err) {
    return next(err);
  }
};

/** GET /shifts/handover-candidates — colleagues in this branch who can receive the cash */
export const handoverCandidates = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const users = await prisma.user.findMany({
      where: { branchId, status: true, id: { not: req.user!.userId } },
      select: { id: true, name: true, role: true }, orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });
    return res.json({ success: true, data: users });
  } catch (err) {
    return next(err);
  }
};

async function userNames(ids: (string | null)[]) {
  const list = [...new Set(ids.filter((x): x is string => !!x))];
  const users = await prisma.user.findMany({ where: { id: { in: list } }, select: { id: true, name: true } });
  return new Map(users.map((u) => [u.id, u.name]));
}

/** GET /shifts?from&to — managers see everyone's, cashiers their own (and cash handed to them) */
export const listShifts = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const range = dateRange(req.query.from, req.query.to);
    const me = req.user!.userId;
    const own = req.user!.role === 'SALESMAN';
    const rows = await prisma.cashShift.findMany({
      where: { branchId, ...(own ? { OR: [{ userId: me }, { handoverToId: me }] } : {}), ...(range ? { openedAt: range } : {}) },
      orderBy: { openedAt: 'desc' }, take: 200,
    });
    const nameOf = await userNames(rows.flatMap((r) => [r.userId, r.handoverToId]));
    return res.json({
      success: true,
      data: rows.map((r) => ({ ...r, userName: nameOf.get(r.userId) ?? null, handoverToName: r.handoverToId ? nameOf.get(r.handoverToId) ?? null : null })),
    });
  } catch (err) {
    return next(err);
  }
};
