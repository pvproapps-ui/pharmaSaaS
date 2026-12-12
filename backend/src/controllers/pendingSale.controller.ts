import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId } from '../utils/branch.utils';
import { writeAuditLog } from '../utils/audit.utils';
import { parseVoiceNote } from '../utils/voiceNote.utils';
import { quoteSale } from '../utils/pricing.utils';
import { recordSale } from '../utils/sale.service';

const catalogSelect = { id: true, productName: true, genericName: true, strength: true, form: true, mrp: true, instock: true, schedule: true } as const;

const pendingInclude = {
  createdBy: { select: { name: true } },
  confirmedBy: { select: { name: true } },
  sale: { select: { id: true, invoiceNo: true, totalAmount: true } },
  items: { include: { medicine: { select: catalogSelect } } },
};

/** POST /pending-sales/parse — turn a spoken note into matched line items (nothing is saved) */
export const parseNote = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const catalog = await prisma.medicine.findMany({ where: { branchId, isActive: true }, select: catalogSelect });
    const lines = parseVoiceNote(String(req.body.text), catalog);
    return res.json({ success: true, data: lines });
  } catch (err) {
    return next(err);
  }
};

/** Check items belong to this branch; unmatched lines are allowed (fixed at acknowledgement) */
async function validateItems(branchId: string, items: { medicineId?: string | null }[]) {
  const ids = [...new Set(items.map((i) => i.medicineId).filter(Boolean) as string[])];
  if (ids.length && (await prisma.medicine.count({ where: { id: { in: ids }, branchId } })) !== ids.length) {
    throw new AppError(400, 'One or more medicines are not in this branch');
  }
}

/** POST /pending-sales — save a voice/text note as a pending sale */
export const createPendingSale = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { transcript, items, notes } = req.body;
    await validateItems(branchId, items);
    const pending = await prisma.pendingSale.create({
      data: {
        branchId,
        transcript,
        notes: notes || null,
        createdById: req.user!.userId,
        items: { create: items.map((i: { spokenText: string; medicineId?: string | null; qty: number; matchScore?: number | null }) => ({
          spokenText: i.spokenText, medicineId: i.medicineId || null, qty: i.qty, matchScore: i.matchScore ?? null,
        })) },
      },
      include: pendingInclude,
    });
    await writeAuditLog({ req, action: 'CREATE', entity: 'PendingSale', entityId: pending.id, description: `Quick sale noted: "${transcript}"` });
    return res.status(201).json({ success: true, data: pending });
  } catch (err) {
    return next(err);
  }
};

/** GET /pending-sales?status=PENDING — with an estimated bill for each pending note */
export const getPendingSales = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const status = (req.query.status as string) || 'PENDING';
    const list = await prisma.pendingSale.findMany({
      where: { branchId, status: status as never },
      include: pendingInclude,
      orderBy: { createdAt: status === 'PENDING' ? 'asc' : 'desc' },
      take: 300,
    });

    // Estimate totals so the admin sees what each acknowledgement will bill
    const data = await Promise.all(list.map(async (p) => {
      if (p.status !== 'PENDING') return { ...p, estimate: null, problem: null };
      const ready = p.items.filter((i) => i.medicineId);
      if (ready.length !== p.items.length) return { ...p, estimate: null, problem: 'Pick a medicine for every line' };
      try {
        const q = await quoteSale(prisma, branchId, ready.map((i) => ({ medicineId: i.medicineId!, qty: i.qty })));
        return { ...p, estimate: q.totalAmount, problem: q.scheduledItems.length ? 'Needs prescription details — bill it from the POS' : null };
      } catch (e) {
        return { ...p, estimate: null, problem: (e as Error).message };
      }
    }));
    const pendingCount = status === 'PENDING' ? list.length : await prisma.pendingSale.count({ where: { branchId, status: 'PENDING' } });
    return res.json({ success: true, data, meta: { pendingCount } });
  } catch (err) {
    return next(err);
  }
};

/** GET /pending-sales/count — badge for the widget and menu */
export const getPendingCount = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const count = await prisma.pendingSale.count({ where: { branchId, status: 'PENDING' } });
    return res.json({ success: true, data: { count } });
  } catch (err) {
    return next(err);
  }
};

const findPending = async (branchId: string, id: string) => {
  const p = await prisma.pendingSale.findFirst({ where: { id, branchId }, include: { items: true } });
  if (!p) throw new AppError(404, 'Pending sale not found');
  if (p.status !== 'PENDING') throw new AppError(400, `This note was already ${p.status.toLowerCase()}`);
  return p;
};

/** PUT /pending-sales/:id — correct matches or quantities before acknowledging */
export const updatePendingSale = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const p = await findPending(branchId, req.params.id);
    const { items, notes } = req.body;
    await validateItems(branchId, items);
    const updated = await prisma.$transaction(async (tx) => {
      await tx.pendingSaleItem.deleteMany({ where: { pendingSaleId: p.id } });
      return tx.pendingSale.update({
        where: { id: p.id },
        data: {
          notes: notes === undefined ? undefined : notes || null,
          items: { create: items.map((i: { spokenText: string; medicineId?: string | null; qty: number }) => ({ spokenText: i.spokenText, medicineId: i.medicineId || null, qty: i.qty })) },
        },
        include: pendingInclude,
      });
    });
    return res.json({ success: true, data: updated });
  } catch (err) {
    return next(err);
  }
};

/** Turn one pending note into a real invoice (cash, paid in full, dated when it was noted) */
async function confirmOne(req: AuthRequest, branchId: string, id: string, paymentMode?: string) {
  const p = await findPending(branchId, id);
  if (!p.items.length) throw new AppError(400, 'This note has no items');
  if (p.items.some((i) => !i.medicineId)) throw new AppError(400, 'Pick a medicine for every line first');

  // Claim the note first so a double click can't bill it twice
  const claimed = await prisma.pendingSale.updateMany({
    where: { id: p.id, status: 'PENDING' },
    data: { status: 'CONFIRMED', confirmedById: req.user!.userId, confirmedAt: new Date() },
  });
  if (claimed.count === 0) throw new AppError(409, 'This note is already being acknowledged');

  let sale;
  try {
    sale = await recordSale({
      branchId,
      userId: p.createdById,
      role: req.user!.role,
      at: p.createdAt,
      input: {
        items: p.items.map((i) => ({ medicineId: i.medicineId!, qty: i.qty })),
        payInFull: true,
        paymentMode: paymentMode || 'CASH',
        notes: `Quick sale note: "${p.transcript}"`,
      },
    });
  } catch (e) {
    await prisma.pendingSale.update({ where: { id: p.id }, data: { status: 'PENDING', confirmedById: null, confirmedAt: null } });
    throw e;
  }
  await prisma.pendingSale.update({ where: { id: p.id }, data: { saleId: sale.id } });
  return sale;
}

/** POST /pending-sales/:id/confirm */
export const confirmPendingSale = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const sale = await confirmOne(req, branchId, req.params.id, req.body?.paymentMode);
    await writeAuditLog({ req, action: 'CREATE', entity: 'Sale', entityId: sale.id, description: `Quick sale acknowledged as ${sale.invoiceNo} (${sale.totalAmount})` });
    return res.json({ success: true, data: { invoiceNo: sale.invoiceNo, saleId: sale.id, totalAmount: sale.totalAmount } });
  } catch (err) {
    return next(err);
  }
};

/** POST /pending-sales/confirm-all — acknowledge many; each succeeds or fails on its own */
export const confirmAllPendingSales = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const ids: string[] = req.body?.ids?.length
      ? req.body.ids
      : (await prisma.pendingSale.findMany({ where: { branchId, status: 'PENDING' }, select: { id: true }, orderBy: { createdAt: 'asc' } })).map((p) => p.id);

    const confirmed: { id: string; invoiceNo: string; totalAmount: unknown }[] = [];
    const failed: { id: string; reason: string }[] = [];
    for (const id of ids) {
      try {
        const sale = await confirmOne(req, branchId, id, req.body?.paymentMode);
        confirmed.push({ id, invoiceNo: sale.invoiceNo, totalAmount: sale.totalAmount });
      } catch (e) {
        failed.push({ id, reason: (e as Error).message });
      }
    }
    await writeAuditLog({ req, action: 'CREATE', entity: 'Sale', description: `Quick sales acknowledged: ${confirmed.length} invoiced, ${failed.length} need attention` });
    return res.json({ success: true, data: { confirmed, failed } });
  } catch (err) {
    return next(err);
  }
};

/** POST /pending-sales/:id/discard */
export const discardPendingSale = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const p = await findPending(branchId, req.params.id);
    await prisma.pendingSale.update({
      where: { id: p.id },
      data: { status: 'DISCARDED', confirmedById: req.user!.userId, confirmedAt: new Date(), notes: req.body?.reason || p.notes },
    });
    await writeAuditLog({ req, action: 'DELETE', entity: 'PendingSale', entityId: p.id, description: `Quick sale note discarded: "${p.transcript}"` });
    return res.json({ success: true, message: 'Note discarded' });
  } catch (err) {
    return next(err);
  }
};
