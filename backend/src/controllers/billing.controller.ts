import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { currentFinancialYear } from '../utils/invoice.utils';
import { branchAccess } from '../middleware/subscription.middleware';
import { branchFeatures, FEATURES } from '../utils/entitlements';

/**
 * Online subscription payments through Razorpay. The browser never decides
 * whether a payment succeeded: the subscription is extended only after the
 * server checks Razorpay's HMAC signature (checkout callback or webhook), and
 * only once per order however many times either arrives.
 */
const cfg = () => ({
  keyId: process.env.RAZORPAY_KEY_ID || '',
  keySecret: process.env.RAZORPAY_KEY_SECRET || '',
  webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET || '',
  apiBase: process.env.RAZORPAY_API_BASE || 'https://api.razorpay.com/v1',
  gstPercent: Number(process.env.SUBSCRIPTION_GST_PERCENT ?? 18),
  platformState: process.env.PLATFORM_STATE_CODE || '37',
  platformGstin: process.env.PLATFORM_GSTIN || null,
  platformName: process.env.PLATFORM_LEGAL_NAME || 'PharmaSmart',
});
export const gatewayConfigured = () => !!(cfg().keyId && cfg().keySecret);

const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;
const hmac = (secret: string, data: string | Buffer) => crypto.createHmac('sha256', secret).update(data).digest('hex');
const safeEqual = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

/** GET /billing — plans, current subscription, payment history */
export const billingStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = req.user!.branchId;
    if (!branchId) return next(new AppError(400, 'No branch'));
    const [plans, current, payments, access, features] = await Promise.all([
      prisma.subscriptionPlan.findMany({ where: { isActive: true }, orderBy: { sortOrder: 'asc' } }),
      prisma.branchSubscription.findFirst({ where: { branchId }, orderBy: [{ endDate: 'desc' }, { createdAt: 'desc' }], include: { plan: { select: { name: true } } } }),
      prisma.subscriptionPayment.findMany({ where: { branchId }, orderBy: { createdAt: 'desc' }, take: 50 }),
      branchAccess(branchId),
      branchFeatures(branchId),
    ]);
    const gst = cfg().gstPercent;
    return res.json({
      success: true,
      data: {
        gatewayEnabled: gatewayConfigured(), gstPercent: gst, featureNames: FEATURES,
        access, features: features === 'all' ? 'all' : [...features],
        current: current && { plan: current.plan.name, interval: current.interval, status: current.status, startDate: current.startDate, endDate: current.endDate },
        plans: plans.map((p) => ({ id: p.id, name: p.name, description: p.description, monthlyPrice: n(p.monthlyPrice), yearlyPrice: n(p.yearlyPrice), features: p.features, entitlements: p.entitlements, maxUsers: p.maxUsers, maxMedicines: p.maxMedicines })),
        payments: payments.map((p) => ({ ...p, baseAmount: n(p.baseAmount), gstAmount: n(p.gstAmount), total: n(p.total), gstPercent: n(p.gstPercent), rawEvent: undefined })),
      },
    });
  } catch (err) {
    return next(err);
  }
};

/** POST /billing/checkout { planId, interval } — create a Razorpay order at the server's price */
export const checkout = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!gatewayConfigured()) return next(new AppError(503, 'Online payment is not set up yet. Contact PharmaSmart to renew.'));
    const branchId = req.user!.branchId!;
    const interval = req.body?.interval === 'MONTHLY' ? 'MONTHLY' : 'YEARLY';
    const plan = await prisma.subscriptionPlan.findFirst({ where: { id: String(req.body?.planId), isActive: true } });
    if (!plan) return next(new AppError(404, 'Plan not found'));
    // Price comes from the plan on the server — never from the browser
    const base = r2(n(interval === 'YEARLY' ? plan.yearlyPrice : plan.monthlyPrice));
    if (base <= 0) return next(new AppError(400, 'This plan has no price set'));
    const gstPercent = cfg().gstPercent;
    const gstAmount = r2(base * gstPercent / 100);
    const total = r2(base + gstAmount);
    const c = cfg();
    const r = await fetch(`${c.apiBase}/orders`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Basic ${Buffer.from(`${c.keyId}:${c.keySecret}`).toString('base64')}` },
      body: JSON.stringify({ amount: Math.round(total * 100), currency: 'INR', receipt: `${branchId.slice(-12)}-${Date.now()}`, notes: { branchId, planId: plan.id, interval } }),
    }).catch(() => null);
    if (!r || !r.ok) return next(new AppError(502, 'Could not reach the payment gateway — please try again'));
    const order = await r.json() as { id: string; amount: number };
    if (!order.id || order.amount !== Math.round(total * 100)) return next(new AppError(502, 'The payment gateway returned an unexpected order'));
    await prisma.subscriptionPayment.create({ data: { branchId, planId: plan.id, interval, baseAmount: base, gstPercent, gstAmount, total, orderId: order.id, createdById: req.user!.userId } });
    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { name: true, email: true, contact: true } });
    return res.json({ success: true, data: { keyId: c.keyId, orderId: order.id, amount: order.amount, currency: 'INR', plan: plan.name, interval, base, gstAmount, total, prefill: { name: branch?.name, email: branch?.email, contact: branch?.contact } } });
  } catch (err) {
    return next(err);
  }
};

/**
 * Extend the subscription for a verified payment. Locks the payment row so the
 * checkout callback and the webhook arriving together activate it only once.
 */
async function activate(orderId: string, paymentId: string, amountPaise: number | null, rawEvent?: unknown) {
  return prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1 FROM subscription_payments WHERE "orderId" = ${orderId} FOR UPDATE`;
    const pay = await tx.subscriptionPayment.findUnique({ where: { orderId } });
    if (!pay) throw new AppError(404, 'Unknown order');
    if (pay.status === 'PAID') return { pay, alreadyActive: true };
    if (amountPaise != null && amountPaise !== Math.round(n(pay.total) * 100)) {
      await tx.subscriptionPayment.update({ where: { id: pay.id }, data: { status: 'AMOUNT_MISMATCH', paymentId, rawEvent: (rawEvent ?? null) as Prisma.InputJsonValue } });
      throw new AppError(400, 'Paid amount does not match the order');
    }
    const latest = await tx.branchSubscription.findFirst({ where: { branchId: pay.branchId }, orderBy: { endDate: 'desc' } });
    // Renewal before expiry continues from the current end date; otherwise from today
    const start = latest && latest.endDate > new Date() && latest.status !== 'SUSPENDED' ? latest.endDate : new Date();
    const end = new Date(start);
    end.setMonth(end.getMonth() + (pay.interval === 'YEARLY' ? 12 : 1));
    const sub = await tx.branchSubscription.create({
      data: { branchId: pay.branchId, planId: pay.planId, interval: pay.interval, status: 'ACTIVE', startDate: start, endDate: end, pricePaid: pay.total, notes: `Online payment ${paymentId}` },
    });
    await tx.paymentRecord.create({ data: { branchId: pay.branchId, subscriptionId: sub.id, amount: pay.total, method: 'RAZORPAY', reference: paymentId, notes: `Order ${orderId}` } });
    // One gap-free invoice series for all PharmaSmart subscription invoices
    const [{ nextval }] = await tx.$queryRaw<{ nextval: bigint }[]>`SELECT nextval('subscription_invoice_seq')`;
    const invoiceNo = `PS/${currentFinancialYear()}/${String(nextval).padStart(5, '0')}`;
    const updated = await tx.subscriptionPayment.update({
      where: { id: pay.id },
      data: { status: 'PAID', paymentId, paidAt: new Date(), invoiceNo, subscriptionId: sub.id, rawEvent: (rawEvent ?? null) as Prisma.InputJsonValue },
    });
    return { pay: updated, alreadyActive: false };
  });
}

/** POST /billing/verify — Razorpay checkout handler result, checked by signature */
export const verify = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    if (!gatewayConfigured()) return next(new AppError(503, 'Online payment is not set up'));
    const { razorpay_order_id: orderId, razorpay_payment_id: paymentId, razorpay_signature: sig } = req.body ?? {};
    if (!orderId || !paymentId || !sig) return next(new AppError(400, 'Missing payment details'));
    const pay = await prisma.subscriptionPayment.findFirst({ where: { orderId: String(orderId), branchId: req.user!.branchId! } });
    if (!pay) return next(new AppError(404, 'Order not found for this pharmacy'));
    if (!safeEqual(hmac(cfg().keySecret, `${orderId}|${paymentId}`), String(sig))) {
      await prisma.subscriptionPayment.update({ where: { id: pay.id }, data: { status: pay.status === 'PAID' ? 'PAID' : 'SIGNATURE_FAILED' } });
      return next(new AppError(400, 'Payment could not be verified'));
    }
    const r = await activate(String(orderId), String(paymentId), null);
    if (!r.alreadyActive) await writeAuditLog({ req, action: 'PAYMENT', entity: 'SubscriptionPayment', entityId: r.pay.id, description: `Subscription paid online: ${n(r.pay.total)} (${r.pay.invoiceNo})` });
    return res.json({ success: true, data: { invoiceNo: r.pay.invoiceNo, status: r.pay.status } });
  } catch (err) {
    return next(err);
  }
};

/** POST /public/razorpay/webhook — server-to-server confirmation, signed with the webhook secret */
export const webhook = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const secret = cfg().webhookSecret;
    const raw = (req as Request & { rawBody?: Buffer }).rawBody;
    const sig = req.header('X-Razorpay-Signature') || '';
    if (!secret || !raw || !safeEqual(hmac(secret, raw), sig)) return next(new AppError(400, 'Invalid signature'));
    const event = req.body as { event?: string; payload?: { payment?: { entity?: { id: string; order_id: string; amount: number; status: string } } } };
    const p = event.payload?.payment?.entity;
    if ((event.event === 'payment.captured' || event.event === 'order.paid') && p?.order_id) {
      const known = await prisma.subscriptionPayment.findUnique({ where: { orderId: p.order_id } });
      if (known) await activate(p.order_id, p.id, p.amount, event);
    } else if (event.event === 'payment.failed' && p?.order_id) {
      await prisma.subscriptionPayment.updateMany({ where: { orderId: p.order_id, status: 'CREATED' }, data: { status: 'FAILED', paymentId: p.id } });
    }
    // Always 200 for a verified event so the gateway stops retrying
    return res.json({ ok: true });
  } catch (err) {
    return next(err);
  }
};

/** GET /billing/invoices/:id — tax invoice data for a paid subscription */
export const subscriptionInvoice = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const pay = await prisma.subscriptionPayment.findFirst({ where: { id: req.params.id, status: 'PAID', ...(req.user!.role === 'MASTER_ADMIN' ? {} : { branchId: req.user!.branchId! }) } });
    if (!pay) return next(new AppError(404, 'Invoice not found'));
    const [branch, plan] = await Promise.all([
      prisma.branch.findUnique({ where: { id: pay.branchId }, select: { name: true, address: true, gstNumber: true, stateCode: true } }),
      prisma.subscriptionPlan.findUnique({ where: { id: pay.planId }, select: { name: true } }),
    ]);
    const c = cfg();
    const buyerState = branch?.stateCode || branch?.gstNumber?.slice(0, 2) || null;
    const intra = buyerState === c.platformState;
    const gst = n(pay.gstAmount);
    return res.json({
      success: true,
      data: {
        invoiceNo: pay.invoiceNo, date: pay.paidAt, seller: { name: c.platformName, gstin: c.platformGstin, stateCode: c.platformState },
        buyer: branch, description: `${plan?.name ?? 'PharmaSmart'} subscription (${pay.interval.toLowerCase()})`, sac: '998314',
        taxable: n(pay.baseAmount), gstPercent: n(pay.gstPercent),
        cgst: intra ? r2(gst / 2) : 0, sgst: intra ? r2(gst - r2(gst / 2)) : 0, igst: intra ? 0 : gst, total: n(pay.total),
        paymentRef: pay.paymentId,
      },
    });
  } catch (err) {
    return next(err);
  }
};
