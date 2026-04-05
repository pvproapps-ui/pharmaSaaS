import { Response, NextFunction } from 'express';
import ExcelJS from 'exceljs';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

const styleHeader = (sheet: ExcelJS.Worksheet, cols: number) => {
  const row = sheet.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
  row.alignment = { vertical: 'middle', horizontal: 'center' };
  row.height = 20;
  for (let i = 1; i <= cols; i++) {
    sheet.getCell(1, i).border = {
      bottom: { style: 'thin', color: { argb: 'FF000000' } },
    };
  }
};

/** Export sales to Excel */
export const exportSales = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { from, to } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (from || to) {
      where.createdAt = {};
      if (from) (where.createdAt as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.createdAt as Record<string, unknown>).lte = new Date(String(to));
    }

    const sales = await prisma.sale.findMany({
      where,
      include: { customer: { select: { name: true } }, user: { select: { name: true } } },
      orderBy: { createdAt: 'desc' },
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Sales');
    ws.columns = [
      { header: 'Invoice No', key: 'invoiceNo', width: 22 },
      { header: 'Date', key: 'date', width: 16 },
      { header: 'Customer', key: 'customer', width: 24 },
      { header: 'Payment Mode', key: 'paymentMode', width: 14 },
      { header: 'Pay Status', key: 'payStatus', width: 12 },
      { header: 'Discount', key: 'discount', width: 12 },
      { header: 'Taxable Amt', key: 'taxable', width: 14 },
      { header: 'CGST', key: 'cgst', width: 10 },
      { header: 'SGST', key: 'sgst', width: 10 },
      { header: 'Total', key: 'total', width: 14 },
      { header: 'Paid', key: 'paid', width: 14 },
      { header: 'Due', key: 'due', width: 14 },
      { header: 'Billed By', key: 'by', width: 18 },
    ];
    styleHeader(ws, ws.columns.length);

    sales.forEach((s) => {
      ws.addRow({
        invoiceNo: s.invoiceNo,
        date: s.createdAt.toLocaleDateString('en-IN'),
        customer: s.customer?.name ?? 'Walk-in',
        paymentMode: s.paymentMode,
        payStatus: s.payStatus,
        discount: Number(s.totalDiscount),
        taxable: Number(s.taxableAmount),
        cgst: Number(s.cgstAmount),
        sgst: Number(s.sgstAmount),
        total: Number(s.totalAmount),
        paid: Number(s.paidAmount),
        due: Number(s.dueAmount),
        by: (s as unknown as { user?: { name: string } }).user?.name ?? '',
      });
    });

    await writeAuditLog({ req, action: 'EXPORT', entity: 'Sale', description: `Exported ${sales.length} sales` });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="sales_export.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    return next(err);
  }
};

/** Export inventory to Excel */
export const exportInventory = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);

    const medicines = await prisma.medicine.findMany({
      where: { branchId },
      include: { supplier: { select: { name: true } }, rack: true },
      orderBy: { productName: 'asc' },
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Inventory');
    ws.columns = [
      { header: 'Product ID', key: 'productId', width: 16 },
      { header: 'Medicine Name', key: 'name', width: 30 },
      { header: 'Generic Name', key: 'generic', width: 24 },
      { header: 'Category', key: 'category', width: 14 },
      { header: 'Form', key: 'form', width: 12 },
      { header: 'Strength', key: 'strength', width: 12 },
      { header: 'HSN Code', key: 'hsn', width: 12 },
      { header: 'GST %', key: 'gst', width: 10 },
      { header: 'Batch No', key: 'batch', width: 14 },
      { header: 'Expiry Date', key: 'expiry', width: 14 },
      { header: 'Stock', key: 'stock', width: 10 },
      { header: 'Min Stock', key: 'minStock', width: 10 },
      { header: 'Trade Price', key: 'trade', width: 14 },
      { header: 'MRP', key: 'mrp', width: 12 },
      { header: 'Supplier', key: 'supplier', width: 20 },
      { header: 'Rack', key: 'rack', width: 12 },
      { header: 'Status', key: 'status', width: 12 },
    ];
    styleHeader(ws, ws.columns.length);

    const now = new Date();
    medicines.forEach((m) => {
      const status = m.instock === 0 ? 'OUT OF STOCK' : m.expireDate && m.expireDate < now ? 'EXPIRED' : m.instock <= m.shortStock ? 'LOW STOCK' : 'OK';
      const row = ws.addRow({
        productId: m.productId,
        name: m.productName,
        generic: m.genericName ?? '',
        category: m.category ?? '',
        form: m.form ?? '',
        strength: m.strength ?? '',
        hsn: m.hsnCode ?? '',
        gst: m.gstRate ? Number(m.gstRate) : '',
        batch: m.batchNo ?? '',
        expiry: m.expireDate ? m.expireDate.toLocaleDateString('en-IN') : '',
        stock: m.instock,
        minStock: m.shortStock,
        trade: Number(m.tradePrice),
        mrp: Number(m.mrp),
        supplier: m.supplier?.name ?? '',
        rack: m.rack ? `${m.rack.rowName}${m.rack.colName ? '-' + m.rack.colName : ''}` : '',
        status,
      });
      if (status === 'OUT OF STOCK' || status === 'EXPIRED') {
        row.getCell('status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE0E0' } };
      } else if (status === 'LOW STOCK') {
        row.getCell('status').fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF3CD' } };
      }
    });

    await writeAuditLog({ req, action: 'EXPORT', entity: 'Medicine', description: `Exported inventory (${medicines.length} items)` });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="inventory_export.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    return next(err);
  }
};

/** Export purchases to Excel */
export const exportPurchases = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { from, to } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (from || to) {
      where.purchaseDate = {};
      if (from) (where.purchaseDate as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.purchaseDate as Record<string, unknown>).lte = new Date(String(to));
    }

    const purchases = await prisma.purchase.findMany({
      where,
      include: { supplier: { select: { name: true } } },
      orderBy: { purchaseDate: 'desc' },
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Purchases');
    ws.columns = [
      { header: 'Invoice No', key: 'invoiceNo', width: 22 },
      { header: 'Purchase Date', key: 'date', width: 16 },
      { header: 'Supplier', key: 'supplier', width: 24 },
      { header: 'Discount', key: 'discount', width: 12 },
      { header: 'CGST', key: 'cgst', width: 10 },
      { header: 'SGST', key: 'sgst', width: 10 },
      { header: 'Grand Total', key: 'total', width: 14 },
    ];
    styleHeader(ws, ws.columns.length);

    purchases.forEach((p) => {
      ws.addRow({
        invoiceNo: p.invoiceNo,
        date: p.purchaseDate.toLocaleDateString('en-IN'),
        supplier: p.supplier?.name ?? '',
        discount: Number(p.totalDiscount),
        cgst: Number(p.cgstAmount),
        sgst: Number(p.sgstAmount),
        total: Number(p.grandTotal),
      });
    });

    await writeAuditLog({ req, action: 'EXPORT', entity: 'Purchase', description: `Exported ${purchases.length} purchases` });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="purchases_export.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    return next(err);
  }
};

/** Export expiry report to Excel */
export const exportExpiryReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const now = new Date();
    const in90 = new Date(now.getTime() + 90 * 24 * 60 * 60 * 1000);

    const batches = await prisma.medicineBatch.findMany({
      where: {
        branchId,
        expiryDate: { lte: in90 },
        qty: { gt: 0 },
      },
      include: { medicine: { select: { productName: true, hsnCode: true } } },
      orderBy: { expiryDate: 'asc' },
    });

    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet('Expiry Report');
    ws.columns = [
      { header: 'Medicine', key: 'name', width: 30 },
      { header: 'Batch No', key: 'batch', width: 16 },
      { header: 'Expiry Date', key: 'expiry', width: 14 },
      { header: 'Days Remaining', key: 'days', width: 16 },
      { header: 'Qty in Stock', key: 'qty', width: 14 },
      { header: 'MRP', key: 'mrp', width: 12 },
      { header: 'Status', key: 'status', width: 12 },
    ];
    styleHeader(ws, ws.columns.length);

    batches.forEach((b) => {
      const daysLeft = Math.floor((b.expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
      const status = daysLeft < 0 ? 'EXPIRED' : daysLeft <= 30 ? 'CRITICAL' : 'WARNING';
      const row = ws.addRow({
        name: b.medicine?.productName ?? '',
        batch: b.batchNo,
        expiry: b.expiryDate.toLocaleDateString('en-IN'),
        days: daysLeft,
        qty: b.qty,
        mrp: Number(b.mrp),
        status,
      });
      if (status === 'EXPIRED') {
        row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFE0E0' } };
      } else if (status === 'CRITICAL') {
        row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFFF3CD' } };
      }
    });

    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', 'attachment; filename="expiry_report.xlsx"');
    await wb.xlsx.write(res);
    res.end();
  } catch (err) {
    return next(err);
  }
};
