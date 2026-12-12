import { Request, Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId } from '../utils/branch.utils';
import { appUrl, invoiceShareToken, verifyInvoiceShareToken, whatsappNumber } from '../utils/share.utils';

/** GET /public/invoices/:token — what a customer sees when they open a shared bill (no login) */
export const getSharedInvoice = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const saleId = verifyInvoiceShareToken(String(req.params.token));
    if (!saleId) return next(new AppError(404, 'This bill link is not valid'));

    const sale = await prisma.sale.findUnique({
      where: { id: saleId },
      include: {
        branch: { select: { name: true, address: true, contact: true, gstNumber: true, drugLicenseNo: true, settings: { select: { siteName: true, logo: true, receiptFooterText: true } } } },
        customer: { select: { name: true } },
        details: { include: { medicine: { select: { productName: true, strength: true } }, batch: { select: { batchNo: true, expiryDate: true } } } },
        returns: { select: { invoiceNo: true, totalAmount: true, returnDate: true } },
      },
    });
    if (!sale) return next(new AppError(404, 'Bill not found'));

    // Only receipt-level details: no staff, ledger or other customers' data
    return res.json({
      success: true,
      data: {
        invoiceNo: sale.invoiceNo,
        date: sale.createdAt,
        status: sale.status,
        pharmacy: {
          name: sale.branch.settings?.siteName || sale.branch.name,
          address: sale.branch.address,
          contact: sale.branch.contact,
          gstNumber: sale.branch.gstNumber,
          drugLicenseNo: sale.branch.drugLicenseNo,
          logo: sale.branch.settings?.logo ?? null,
          footer: sale.branch.settings?.receiptFooterText ?? null,
        },
        customerName: sale.customer?.name ?? sale.patientName ?? null,
        doctorName: sale.doctorName,
        items: sale.details.map((d) => ({
          name: `${d.medicine.productName}${d.medicine.strength ? ` ${d.medicine.strength}` : ''}`,
          batchNo: d.batch?.batchNo ?? null,
          expiry: d.batch?.expiryDate ?? null,
          qty: d.qty,
          rate: d.rate,
          amount: d.totalPrice,
        })),
        totals: {
          discount: sale.totalDiscount,
          taxable: sale.taxableAmount,
          cgst: sale.cgstAmount,
          sgst: sale.sgstAmount,
          igst: sale.igstAmount,
          total: sale.totalAmount,
          paid: sale.paidAmount,
          due: sale.dueAmount,
        },
        returns: sale.returns,
      },
    });
  } catch (err) {
    return next(err);
  }
};

/** GET /sales/:id/share — link + ready WhatsApp message for this bill */
export const getSaleShare = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const sale = await prisma.sale.findFirst({
      where: { id: req.params.id, branchId },
      include: { customer: { select: { name: true, contact: true } }, branch: { select: { name: true, settings: { select: { siteName: true } } } } },
    });
    if (!sale) return next(new AppError(404, 'Sale not found'));

    const url = `${appUrl()}/i/${invoiceShareToken(sale.id)}`;
    const shop = sale.branch.settings?.siteName || sale.branch.name;
    const who = sale.customer?.name || sale.patientName;
    const message = [
      `${who ? `Hello ${who}, thank` : 'Thank'} you for shopping at ${shop}.`,
      `Bill ${sale.invoiceNo}: ₹${Number(sale.totalAmount).toFixed(2)}${Number(sale.dueAmount) > 0 ? ` (₹${Number(sale.dueAmount).toFixed(2)} pending)` : ''}.`,
      `View your bill: ${url}`,
    ].join('\n');

    return res.json({ success: true, data: { url, message, phone: whatsappNumber(sale.customer?.contact ?? sale.patientContact) } });
  } catch (err) {
    return next(err);
  }
};
