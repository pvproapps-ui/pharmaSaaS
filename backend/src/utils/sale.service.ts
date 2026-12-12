import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { nextInvoiceNo } from './invoice.utils';
import { quoteSale, deductStock, SaleInputItem } from './pricing.utils';
import { applySaleLoyalty, redemptionValue } from './loyalty';

export interface SaleInput {
  customerId?: string | null;
  items: SaleInputItem[];
  extraDiscount?: number;
  /** Amount collected; use `payInFull` instead to collect exactly the bill total */
  paidAmount?: number;
  payInFull?: boolean;
  paymentMode?: string;
  counter?: string | null;
  notes?: string | null;
  patientName?: string | null;
  patientAge?: string | null;
  patientContact?: string | null;
  doctorId?: string | null;
  doctorName?: string | null;
  doctorAddress?: string | null;
  prescriptionNo?: string | null;
  prescriptionDate?: string | null;
  /** Loyalty points to redeem as a discount on this bill */
  redeemPoints?: number | null;
  /** Split payment across modes; overrides paidAmount / paymentMode */
  payments?: { mode: 'CASH' | 'UPI' | 'CARD' | 'CHEQUE'; amount: number; reference?: string | null }[] | null;
}

type Tender = { mode: 'CASH' | 'UPI' | 'CARD' | 'CHEQUE'; amount: number; reference: string | null };

/**
 * Turn the payments offered at the counter into what is kept against the bill.
 * Cash beyond the bill is change handed back; UPI/card/cheque cannot exceed it.
 */
export function settleTenders(payments: NonNullable<SaleInput['payments']>, total: number): { paid: number; tenders: Tender[] } {
  const r = (v: number) => Math.round(v * 100) / 100;
  const byMode = new Map<Tender['mode'], Tender>();
  for (const p of payments) {
    const amt = r(Number(p.amount) || 0);
    if (amt <= 0) continue;
    const prev = byMode.get(p.mode);
    byMode.set(p.mode, { mode: p.mode, amount: r((prev?.amount ?? 0) + amt), reference: [prev?.reference, p.reference?.trim()].filter(Boolean).join(', ') || null });
  }
  const nonCash = [...byMode.values()].filter((t) => t.mode !== 'CASH');
  const nonCashTotal = r(nonCash.reduce((s, t) => s + t.amount, 0));
  if (nonCashTotal > total + 0.005) throw new AppError(400, `UPI / card / cheque add up to ${nonCashTotal.toFixed(2)}, more than the bill of ${total.toFixed(2)}`);
  const cashOffered = byMode.get('CASH')?.amount ?? 0;
  const cashKept = r(Math.min(cashOffered, total - nonCashTotal));
  const tenders = [...(cashKept > 0 ? [{ mode: 'CASH' as const, amount: cashKept, reference: null }] : []), ...nonCash];
  return { paid: r(nonCashTotal + cashKept), tenders };
}

/**
 * Create an invoice: server-side pricing, prescription and discount rules,
 * atomic stock deduction and customer ledger update. Shared by the POS and by
 * acknowledging pending (voice-noted) sales. `at` back-dates the invoice to
 * when the goods actually left the counter.
 */
export async function recordSale(opts: { branchId: string; userId: string; role: string; input: SaleInput; at?: Date }) {
  const { branchId, userId, role, input } = opts;
  const { customerId, items, extraDiscount, paidAmount, paymentMode, counter, notes,
    patientName, patientAge, patientContact, doctorId, doctorName, prescriptionNo, prescriptionDate } = input;

  const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { code: true } });
  if (!branch) throw new AppError(404, 'Branch not found');

  if (customerId && !(await prisma.customer.findFirst({ where: { id: customerId, branchId } }))) {
    throw new AppError(400, 'Customer not found in this branch');
  }
  const doctor = doctorId ? await prisma.doctor.findFirst({ where: { id: doctorId, branchId } }) : null;
  if (doctorId && !doctor) throw new AppError(400, 'Doctor not found in this branch');

  const settings = await prisma.branchSettings.findUnique({ where: { branchId }, select: { maxDiscountPercent: true, requirePrescription: true } });

  // Salesmen are held to the branch's discount ceiling
  const cap = settings?.maxDiscountPercent != null ? Number(settings.maxDiscountPercent) : null;
  if (cap != null && role === 'SALESMAN') {
    const over = items.find((i) => Number(i.discount ?? 0) > cap);
    if (over) throw new AppError(403, `Discount above ${cap}% needs a manager`);
  }

  const when = opts.at ?? new Date();
  return prisma.$transaction(async (tx) => {
    // Redeemed loyalty points become a bill discount (not counted against a salesman's discount cap)
    const redeem = await redemptionValue(tx, branchId, customerId, input.redeemPoints);
    const q = await quoteSale(tx, branchId, items, (Number(extraDiscount) || 0) + redeem.value, { customerId });
    if (q.totalAmount <= 0) throw new AppError(400, 'Sale total must be greater than zero');

    if (cap != null && role === 'SALESMAN' && q.subtotal > 0 && (q.totalDiscount - redeem.value - q.autoDiscount.total) / q.subtotal * 100 > cap + 0.01) {
      throw new AppError(403, `Total discount above ${cap}% needs a manager`);
    }

    // Schedule H/H1/X/narcotic drugs: prescription register details are mandatory
    if (q.scheduledItems.length && settings?.requirePrescription !== false) {
      const names = q.scheduledItems.map((i) => `${i.productName} (Sch. ${i.schedule})`).join(', ');
      if (!patientName?.trim()) throw new AppError(400, `Patient name is required for ${names}`);
      if (!doctor && !doctorName?.trim()) throw new AppError(400, `Prescribing doctor is required for ${names}`);
      const strict = q.scheduledItems.some((i) => ['H1', 'X', 'NARCOTIC'].includes(i.schedule));
      if (strict && !prescriptionNo?.trim()) throw new AppError(400, `Prescription number is required for ${names}`);
      // Schedule H1 register (Drugs Rules 65(3)(h)) records the prescriber's name and address
      const h1 = q.scheduledItems.filter((i) => i.schedule === 'H1');
      if (h1.length && !(doctor?.address?.trim() || input.doctorAddress?.trim())) {
        throw new AppError(400, `Prescriber address is required for Schedule H1 medicines (${h1.map((i) => i.productName).join(', ')}) — add it to the doctor or type it in`);
      }
    }

    // Change is handed back, so the recorded payment never exceeds the bill
    const split = input.payments?.length ? settleTenders(input.payments, q.totalAmount) : null;
    const paid = split ? split.paid : input.payInFull ? q.totalAmount : Math.min(Math.max(0, Number(paidAmount) || 0), q.totalAmount);
    const mode = split
      ? (split.tenders.length > 1 ? 'MIXED' : split.tenders[0]?.mode ?? 'CREDIT')
      : (paid <= 0 ? 'CREDIT' : paymentMode || 'CASH');
    if (!split && mode === 'MIXED') throw new AppError(400, 'For a split payment, enter how much was paid in each mode');
    const due = Math.round((q.totalAmount - paid) * 100) / 100;
    if (due > 0 && !customerId) throw new AppError(400, 'Credit or partial payment needs a customer — select one or collect the full amount');
    const payStatus = due <= 0 ? 'PAID' : paid <= 0 ? 'DUE' : 'PARTIAL';

    const invoiceNo = await nextInvoiceNo(tx as never, branchId, branch.code, 'INV');
    const sale = await tx.sale.create({
      data: {
        saleId: invoiceNo,
        branchId,
        customerId: customerId || null,
        invoiceNo,
        totalDiscount: q.totalDiscount,
        taxableAmount: q.taxableAmount,
        cgstAmount: q.cgstAmount,
        sgstAmount: q.sgstAmount,
        igstAmount: q.igstAmount,
        totalAmount: q.totalAmount,
        paidAmount: paid,
        paidAtSale: paid,
        dueAmount: due,
        payStatus,
        paymentMode: (paid <= 0 ? 'CREDIT' : mode) as never,
        ...(split && split.tenders.length > 1 ? { tenders: { create: split.tenders } } : {}),
        counter: counter || null,
        entryId: userId,
        monthYear: `${when.getMonth() + 1}-${when.getFullYear()}`,
        salesTime: when.toTimeString().split(' ')[0],
        notes: notes || null,
        patientName: patientName || null,
        patientAge: patientAge || null,
        patientContact: patientContact || null,
        doctorId: doctor?.id ?? null,
        doctorName: doctor?.name ?? (doctorName || null),
        doctorAddress: doctor?.address ?? (input.doctorAddress || null),
        prescriptionNo: prescriptionNo || null,
        prescriptionDate: prescriptionDate ? new Date(prescriptionDate) : null,
        ...(opts.at ? { createdAt: opts.at } : {}),
        details: {
          create: q.lines.map((l) => ({
            medicineId: l.medicineId,
            batchId: l.batchId,
            hsnCode: l.hsnCode,
            gstRate: l.gstRate || null,
            cgstAmount: l.cgstAmount || null,
            sgstAmount: l.sgstAmount || null,
            igstAmount: l.igstAmount || null,
            qty: l.qty,
            rate: l.rate,
            suppRate: l.suppRate,
            totalPrice: l.totalPrice,
            discount: l.discount || null,
            totalDiscount: l.totalDiscount || null,
          })),
        },
      },
    });

    await deductStock(tx, q.lines, { branchId, saleId: sale.id, invoiceNo, userId, at: opts.at });

    if (customerId) {
      await applySaleLoyalty(tx, { branchId, customerId, saleId: sale.id, billTotal: q.totalAmount, redeemPoints: redeem.points, userId });
      await tx.customerLedger.upsert({
        where: { customerId },
        update: { totalBalance: { increment: q.totalAmount }, totalPaid: { increment: paid }, totalDue: { increment: due } },
        create: { customerId, totalBalance: q.totalAmount, totalPaid: paid, totalDue: due },
      });
    }
    return sale;
  });
}
