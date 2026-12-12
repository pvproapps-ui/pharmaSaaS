import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { getBranchId } from '../utils/branch.utils';
import { whatsappNumber } from '../utils/share.utils';

const DAY = 86400000;
const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;

async function ownCustomer(branchId: string, id: string) {
  const c = await prisma.customer.findFirst({ where: { id, branchId } });
  if (!c) throw new AppError(404, 'Customer not found');
  return c;
}

/** PUT /crm/customers/:id/consent { whatsappOptIn, smsOptIn, marketingOptIn, source } */
export const setConsent = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const c = await ownCustomer(branchId, req.params.id);
    const b = req.body ?? {};
    const bool = (v: unknown, prev: boolean) => (v === undefined ? prev : v === true || v === 'true');
    const data = {
      whatsappOptIn: bool(b.whatsappOptIn, c.whatsappOptIn),
      smsOptIn: bool(b.smsOptIn, c.smsOptIn),
      marketingOptIn: bool(b.marketingOptIn, c.marketingOptIn),
      consentUpdatedAt: new Date(),
      consentSource: String(b.source || 'Recorded at counter').slice(0, 120),
    };
    const updated = await prisma.customer.update({ where: { id: c.id }, data });
    // Opting out of messages stops their reminders straight away
    if (!data.whatsappOptIn && !data.smsOptIn) await prisma.refillReminder.updateMany({ where: { customerId: c.id, active: true }, data: { active: false } });
    await writeAuditLog({
      req, action: 'UPDATE', entity: 'CustomerConsent', entityId: c.id,
      oldValues: { whatsappOptIn: c.whatsappOptIn, smsOptIn: c.smsOptIn, marketingOptIn: c.marketingOptIn },
      newValues: { whatsappOptIn: data.whatsappOptIn, smsOptIn: data.smsOptIn, marketingOptIn: data.marketingOptIn },
      description: `Consent updated for ${c.name} (${data.consentSource})`,
    });
    return res.json({ success: true, data: updated });
  } catch (err) {
    return next(err);
  }
};

/** GET /crm/customers/:id/history — invoices with items, loyalty and messages (managers) */
export const customerHistory = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const c = await ownCustomer(branchId, req.params.id);
    const [sales, loyalty, messages, reminders] = await Promise.all([
      prisma.sale.findMany({
        where: { branchId, customerId: c.id }, orderBy: { createdAt: 'desc' }, take: 50,
        select: { id: true, invoiceNo: true, createdAt: true, totalAmount: true, dueAmount: true, status: true, details: { select: { qty: true, medicineId: true, medicine: { select: { productName: true, strength: true } } } } },
      }),
      prisma.loyaltyEntry.findMany({ where: { customerId: c.id }, orderBy: { createdAt: 'desc' }, take: 50 }),
      prisma.messageLog.findMany({ where: { customerId: c.id }, orderBy: { createdAt: 'desc' }, take: 30 }),
      prisma.refillReminder.findMany({ where: { customerId: c.id, active: true } }),
    ]);
    // Products bought at least twice: candidates for a refill reminder or a repeat order
    const counts = new Map<string, { medicineId: string; name: string; times: number; lastQty: number; lastAt: Date }>();
    for (const s of sales.filter((x) => x.status === 'COMPLETED')) {
      for (const d of s.details) {
        const k = d.medicineId;
        const prev = counts.get(k);
        if (prev) prev.times += 1;
        else counts.set(k, { medicineId: k, name: `${d.medicine.productName}${d.medicine.strength ? ` ${d.medicine.strength}` : ''}`, times: 1, lastQty: d.qty, lastAt: s.createdAt });
      }
    }
    return res.json({
      success: true,
      data: {
        customer: c, sales: sales.map((s) => ({ ...s, totalAmount: n(s.totalAmount), dueAmount: n(s.dueAmount) })), loyalty, messages, reminders,
        regulars: [...counts.values()].filter((x) => x.times >= 2).sort((a, b) => b.times - a.times),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/** POST /crm/refills { customerId, medicineId, intervalDays, firstDue? } — only for customers who opted in */
export const createRefill = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const c = await ownCustomer(branchId, String(req.body?.customerId));
    if (!c.whatsappOptIn && !c.smsOptIn) return next(new AppError(400, `${c.name} has not agreed to receive messages — record their consent first`));
    const med = await prisma.medicine.findFirst({ where: { id: String(req.body?.medicineId), branchId }, select: { id: true } });
    if (!med) return next(new AppError(400, 'Medicine not found'));
    const interval = Math.floor(Number(req.body?.intervalDays));
    if (!(interval >= 7 && interval <= 180)) return next(new AppError(400, 'Remind every 7 to 180 days'));
    const first = req.body?.firstDue ? new Date(req.body.firstDue) : new Date(Date.now() + interval * DAY);
    const r = await prisma.refillReminder.create({ data: { branchId, customerId: c.id, medicineId: med.id, intervalDays: interval, nextDueAt: first, createdById: req.user!.userId } });
    return res.status(201).json({ success: true, data: r });
  } catch (err) {
    return next(err);
  }
};

/** DELETE /crm/refills/:id — stop a reminder */
export const stopRefill = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const u = await prisma.refillReminder.updateMany({ where: { id: req.params.id, branchId }, data: { active: false } });
    if (!u.count) return next(new AppError(404, 'Reminder not found'));
    return res.json({ success: true, message: 'Reminder stopped' });
  } catch (err) {
    return next(err);
  }
};

/** GET /crm/refills/due?days=3 — reminders due soon, with a ready-to-send message */
export const dueRefills = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const days = Math.min(30, Math.max(0, Number(req.query.days ?? 3)));
    const rows = await prisma.refillReminder.findMany({ where: { branchId, active: true, nextDueAt: { lte: new Date(Date.now() + days * DAY) } }, orderBy: { nextDueAt: 'asc' }, take: 200 });
    const [customers, meds, branch] = await Promise.all([
      prisma.customer.findMany({ where: { id: { in: rows.map((r) => r.customerId) } }, select: { id: true, name: true, contact: true, whatsappOptIn: true, smsOptIn: true } }),
      prisma.medicine.findMany({ where: { id: { in: rows.map((r) => r.medicineId) } }, select: { id: true, productName: true, strength: true, instock: true } }),
      prisma.branch.findUnique({ where: { id: branchId }, select: { name: true, contact: true } }),
    ]);
    const cOf = new Map(customers.map((c) => [c.id, c]));
    const mOf = new Map(meds.map((m) => [m.id, m]));
    const data = rows.map((r) => {
      const c = cOf.get(r.customerId)!; const m = mOf.get(r.medicineId)!;
      const med = `${m.productName}${m.strength ? ` ${m.strength}` : ''}`;
      // A reminder, not medical advice: no dose or treatment wording
      const message = `Hello ${c.name}, this is ${branch?.name}. Your refill of ${med} may be due around ${r.nextDueAt.toLocaleDateString('en-IN')}. Reply or call ${branch?.contact ?? 'us'} if you would like us to keep it ready. Reply STOP to stop these reminders.`;
      return { ...r, customer: c, medicine: { ...m, name: med }, message, phone: whatsappNumber(c.contact), canMessage: c.whatsappOptIn || c.smsOptIn };
    });
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

/**
 * POST /crm/messages { customerId, channel, purpose, body, refId? } — record a
 * message the user is about to send from their own WhatsApp. Logged as
 * PREPARED: the app cannot see whether it was actually sent or delivered.
 * Reminders and campaigns need consent and respect the weekly limit.
 */
export const logMessage = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { customerId, channel = 'WHATSAPP_LINK', purpose, body, refId } = req.body ?? {};
    if (!['INVOICE', 'DUES', 'REFILL', 'CAMPAIGN'].includes(purpose)) return next(new AppError(400, 'Unknown purpose'));
    const c = customerId ? await ownCustomer(branchId, String(customerId)) : null;
    if (purpose === 'REFILL' || purpose === 'CAMPAIGN') {
      if (!c) return next(new AppError(400, 'Choose the customer'));
      if (!c.whatsappOptIn && !c.smsOptIn) return next(new AppError(403, `${c.name} has not agreed to receive messages`));
      if (purpose === 'CAMPAIGN' && !c.marketingOptIn) return next(new AppError(403, `${c.name} has not agreed to offers and promotions`));
      const s = await prisma.branchSettings.findUnique({ where: { branchId }, select: { reminderMaxPerWeek: true } });
      const recent = await prisma.messageLog.count({ where: { customerId: c.id, purpose: { in: ['REFILL', 'CAMPAIGN'] }, createdAt: { gte: new Date(Date.now() - 7 * DAY) } } });
      if (recent >= (s?.reminderMaxPerWeek ?? 1)) return next(new AppError(429, `${c.name} already got ${recent} reminder(s) this week — limit reached`));
    }
    const log = await prisma.messageLog.create({ data: { branchId, customerId: c?.id ?? null, channel: String(channel).slice(0, 30), purpose, body: String(body ?? '').slice(0, 2000), refId: refId ? String(refId) : null, createdById: req.user!.userId } });
    if (purpose === 'REFILL' && refId) {
      const r = await prisma.refillReminder.findFirst({ where: { id: String(refId), branchId } });
      if (r) await prisma.refillReminder.update({ where: { id: r.id }, data: { lastPreparedAt: new Date(), nextDueAt: new Date(Math.max(Date.now(), r.nextDueAt.getTime()) + r.intervalDays * DAY) } });
    }
    return res.status(201).json({ success: true, data: log });
  } catch (err) {
    return next(err);
  }
};

/** GET /crm/summary — retention and messaging numbers */
export const crmSummary = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const now = Date.now();
    const [rows, total, consent, loyalty, messages, dueSoon] = await Promise.all([
      prisma.$queryRaw<{ customerId: string; last: Date; first: Date; invoices: bigint; spend: unknown }[]>`
        SELECT "customerId", MAX("createdAt") AS last, MIN("createdAt") AS first, COUNT(*) AS invoices, SUM("totalAmount") AS spend
        FROM sales WHERE "branchId" = ${branchId} AND "status" = 'COMPLETED' AND "customerId" IS NOT NULL GROUP BY 1`,
      prisma.customer.count({ where: { branchId } }),
      prisma.customer.groupBy({ by: ['whatsappOptIn', 'marketingOptIn'], where: { branchId }, _count: true }),
      prisma.customer.aggregate({ where: { branchId }, _sum: { loyaltyPoints: true } }),
      prisma.messageLog.groupBy({ by: ['purpose'], where: { branchId, createdAt: { gte: new Date(now - 30 * DAY) } }, _count: true }),
      prisma.refillReminder.count({ where: { branchId, active: true, nextDueAt: { lte: new Date(now + 3 * DAY) } } }),
    ]);
    const active30 = rows.filter((r) => now - new Date(r.last).getTime() <= 30 * DAY).length;
    const active90 = rows.filter((r) => now - new Date(r.last).getTime() <= 90 * DAY).length;
    const repeat = rows.filter((r) => Number(r.invoices) >= 2).length;
    const lapsed = rows.filter((r) => { const age = now - new Date(r.last).getTime(); return age > 60 * DAY && age <= 365 * DAY; });
    const lapsedIds = lapsed.sort((a, b) => n(b.spend) - n(a.spend)).slice(0, 20).map((r) => r.customerId);
    const lapsedCustomers = await prisma.customer.findMany({ where: { id: { in: lapsedIds } }, select: { id: true, name: true, contact: true, marketingOptIn: true, whatsappOptIn: true } });
    return res.json({
      success: true,
      data: {
        customers: total, buyingCustomers: rows.length, active30, active90,
        repeatRatePercent: rows.length ? r2(repeat / rows.length * 100) : 0,
        lapsedCount: lapsed.length,
        lapsed: lapsedIds.map((id) => { const r = rows.find((x) => x.customerId === id)!; return { ...lapsedCustomers.find((c) => c.id === id), lastPurchase: r.last, spend: r2(n(r.spend)) }; }),
        consent: {
          whatsapp: consent.filter((c) => c.whatsappOptIn).reduce((s, c) => s + c._count, 0),
          marketing: consent.filter((c) => c.marketingOptIn).reduce((s, c) => s + c._count, 0),
        },
        loyaltyPointsOutstanding: loyalty._sum.loyaltyPoints ?? 0,
        messagesPrepared30d: Object.fromEntries(messages.map((m) => [m.purpose, m._count])),
        refillsDueSoon: dueSoon,
        note: 'Messages are counted when prepared in WhatsApp; PharmaSmart cannot confirm delivery.',
      },
    });
  } catch (err) {
    return next(err);
  }
};
