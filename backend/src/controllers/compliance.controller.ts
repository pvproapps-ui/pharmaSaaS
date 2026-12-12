import { Response, NextFunction } from 'express';
import ExcelJS from 'exceljs';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId, dateRange } from '../utils/branch.utils';
import { PRESCRIPTION_SCHEDULES } from '../utils/pricing.utils';
import { writeAuditLog } from '../utils/audit.utils';

const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;

const saleRangeSql = (range?: { gte?: Date; lte?: Date }) => Prisma.sql`
  ${range?.gte ? Prisma.sql`AND s."createdAt" >= ${range.gte}` : Prisma.empty}
  ${range?.lte ? Prisma.sql`AND s."createdAt" <= ${range.lte}` : Prisma.empty}`;

type HsnRow = { hsnCode: string | null; gstRate: unknown; qty: unknown; value: unknown; taxable: unknown; cgst: unknown; sgst: unknown; igst: unknown };

async function hsnSummary(branchId: string, range?: { gte?: Date; lte?: Date }) {
  const rows = await prisma.$queryRaw<HsnRow[]>`
    SELECT COALESCE(sd."hsnCode", m."hsnCode") AS "hsnCode", COALESCE(sd."gstRate", 0) AS "gstRate",
      SUM(sd."qty") AS qty, SUM(sd."totalPrice") AS value,
      SUM(sd."totalPrice" - COALESCE(sd."cgstAmount", 0) - COALESCE(sd."sgstAmount", 0) - COALESCE(sd."igstAmount", 0)) AS taxable,
      SUM(COALESCE(sd."cgstAmount", 0)) AS cgst, SUM(COALESCE(sd."sgstAmount", 0)) AS sgst, SUM(COALESCE(sd."igstAmount", 0)) AS igst
    FROM sale_details sd
    JOIN sales s ON sd."saleId" = s."id"
    JOIN medicines m ON sd."medicineId" = m."id"
    WHERE s."branchId" = ${branchId} AND s."status" = 'COMPLETED' ${saleRangeSql(range)}
    GROUP BY 1, 2 ORDER BY 1 NULLS LAST, 2`;
  return rows.map((r) => ({
    hsnCode: r.hsnCode || '—', gstRate: n(r.gstRate), qty: n(r.qty), value: r2(n(r.value)),
    taxable: r2(n(r.taxable)), cgst: r2(n(r.cgst)), sgst: r2(n(r.sgst)), igst: r2(n(r.igst)),
  }));
}

/** GET /reports/hsn — HSN-wise summary of outward supplies (GSTR-1 Table 12) */
export const getHsnReport = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const data = await hsnSummary(branchId, dateRange(req.query.from, req.query.to));
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

/** GET /reports/schedule-register — sales of Schedule H/H1/X/narcotic drugs with prescription details */
export const getScheduleRegister = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const range = dateRange(req.query.from, req.query.to);
    const schedules = req.query.schedule ? [String(req.query.schedule)] : PRESCRIPTION_SCHEDULES;
    const details = await prisma.saleDetail.findMany({
      where: {
        sale: { branchId, status: 'COMPLETED', ...(range ? { createdAt: range } : {}) },
        medicine: { schedule: { in: schedules as never[] } },
      },
      include: {
        sale: { select: { invoiceNo: true, createdAt: true, patientName: true, patientAge: true, patientContact: true, doctorName: true, doctorAddress: true, prescriptionNo: true, prescriptionDate: true, customer: { select: { name: true } }, user: { select: { name: true } } } },
        medicine: { select: { productName: true, strength: true, schedule: true, manufacturer: true } },
        batch: { select: { batchNo: true, expiryDate: true } },
      },
      orderBy: { sale: { createdAt: 'desc' } },
      take: 2000,
    });
    const data = details.map((d) => ({
      date: d.sale.createdAt, invoiceNo: d.sale.invoiceNo,
      patientName: d.sale.patientName || d.sale.customer?.name || '', patientAge: d.sale.patientAge, patientContact: d.sale.patientContact,
      doctorName: d.sale.doctorName, doctorAddress: d.sale.doctorAddress, prescriptionNo: d.sale.prescriptionNo, prescriptionDate: d.sale.prescriptionDate,
      medicine: `${d.medicine.productName}${d.medicine.strength ? ` ${d.medicine.strength}` : ''}`, schedule: d.medicine.schedule,
      manufacturer: d.medicine.manufacturer, batchNo: d.batch?.batchNo ?? null, expiryDate: d.batch?.expiryDate ?? null,
      qty: d.qty, soldBy: d.sale.user?.name ?? '',
    }));
    return res.json({ success: true, data });
  } catch (err) {
    return next(err);
  }
};

const header = (ws: ExcelJS.Worksheet) => {
  const row = ws.getRow(1);
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF4F46E5' } };
};

/** GET /export/gstr1 — GSTR-1 working file: B2B, B2C (small), HSN summary and credit notes */
export const exportGstr1 = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const range = dateRange(req.query.from, req.query.to);
    const branch = await prisma.branch.findUnique({ where: { id: branchId }, select: { name: true, code: true, gstNumber: true, stateCode: true } });

    const sales = await prisma.sale.findMany({
      where: { branchId, status: 'COMPLETED', ...(range ? { createdAt: range } : {}) },
      include: { customer: { select: { name: true, gstNumber: true, stateCode: true } }, details: { select: { gstRate: true, totalPrice: true, cgstAmount: true, sgstAmount: true, igstAmount: true } } },
      orderBy: { createdAt: 'asc' },
    });
    const returns = await prisma.saleReturn.findMany({
      where: { branchId, ...(range ? { returnDate: range } : {}) },
      include: { sale: { select: { invoiceNo: true, createdAt: true, customer: { select: { name: true, gstNumber: true } } } } },
      orderBy: { returnDate: 'asc' },
    });

    const wb = new ExcelJS.Workbook();
    wb.creator = 'PharmaSmart';

    // B2B: invoice-rate rows for registered customers
    const b2b = wb.addWorksheet('b2b');
    b2b.columns = [
      { header: 'GSTIN of Recipient', key: 'gstin', width: 18 }, { header: 'Receiver Name', key: 'name', width: 24 },
      { header: 'Invoice Number', key: 'inv', width: 24 }, { header: 'Invoice Date', key: 'date', width: 12 },
      { header: 'Invoice Value', key: 'value', width: 12 }, { header: 'Place Of Supply', key: 'pos', width: 10 },
      { header: 'Rate', key: 'rate', width: 6 }, { header: 'Taxable Value', key: 'taxable', width: 12 },
      { header: 'IGST', key: 'igst', width: 10 }, { header: 'CGST', key: 'cgst', width: 10 }, { header: 'SGST', key: 'sgst', width: 10 },
    ];
    header(b2b);

    // B2C small: summary by place of supply and rate
    const b2cs = new Map<string, { pos: string; rate: number; taxable: number; igst: number; cgst: number; sgst: number }>();

    for (const s of sales) {
      const byRate = new Map<number, { taxable: number; igst: number; cgst: number; sgst: number }>();
      for (const d of s.details) {
        const rate = n(d.gstRate);
        const tax = n(d.cgstAmount) + n(d.sgstAmount) + n(d.igstAmount);
        const acc = byRate.get(rate) ?? { taxable: 0, igst: 0, cgst: 0, sgst: 0 };
        acc.taxable += n(d.totalPrice) - tax; acc.igst += n(d.igstAmount); acc.cgst += n(d.cgstAmount); acc.sgst += n(d.sgstAmount);
        byRate.set(rate, acc);
      }
      const pos = s.customer?.stateCode || branch?.stateCode || '';
      if (s.customer?.gstNumber) {
        for (const [rate, a] of byRate) {
          b2b.addRow({ gstin: s.customer.gstNumber, name: s.customer.name, inv: s.invoiceNo, date: s.createdAt.toISOString().slice(0, 10), value: r2(n(s.totalAmount)), pos, rate, taxable: r2(a.taxable), igst: r2(a.igst), cgst: r2(a.cgst), sgst: r2(a.sgst) });
        }
      } else {
        for (const [rate, a] of byRate) {
          const key = `${pos}|${rate}`;
          const acc = b2cs.get(key) ?? { pos, rate, taxable: 0, igst: 0, cgst: 0, sgst: 0 };
          acc.taxable += a.taxable; acc.igst += a.igst; acc.cgst += a.cgst; acc.sgst += a.sgst;
          b2cs.set(key, acc);
        }
      }
    }

    const b2csWs = wb.addWorksheet('b2cs');
    b2csWs.columns = [
      { header: 'Type', key: 'type', width: 6 }, { header: 'Place Of Supply', key: 'pos', width: 10 }, { header: 'Rate', key: 'rate', width: 6 },
      { header: 'Taxable Value', key: 'taxable', width: 14 }, { header: 'IGST', key: 'igst', width: 10 }, { header: 'CGST', key: 'cgst', width: 10 }, { header: 'SGST', key: 'sgst', width: 10 },
    ];
    header(b2csWs);
    for (const v of b2cs.values()) b2csWs.addRow({ type: 'OE', pos: v.pos, rate: v.rate, taxable: r2(v.taxable), igst: r2(v.igst), cgst: r2(v.cgst), sgst: r2(v.sgst) });

    const hsnWs = wb.addWorksheet('hsn');
    hsnWs.columns = [
      { header: 'HSN', key: 'hsnCode', width: 10 }, { header: 'UQC', key: 'uqc', width: 6 }, { header: 'Total Quantity', key: 'qty', width: 12 },
      { header: 'Rate', key: 'gstRate', width: 6 }, { header: 'Total Value', key: 'value', width: 12 }, { header: 'Taxable Value', key: 'taxable', width: 12 },
      { header: 'IGST', key: 'igst', width: 10 }, { header: 'CGST', key: 'cgst', width: 10 }, { header: 'SGST', key: 'sgst', width: 10 },
    ];
    header(hsnWs);
    for (const h of await hsnSummary(branchId, range)) hsnWs.addRow({ ...h, uqc: 'NOS' });

    const cdn = wb.addWorksheet('credit notes');
    cdn.columns = [
      { header: 'Note Number', key: 'no', width: 24 }, { header: 'Note Date', key: 'date', width: 12 }, { header: 'Original Invoice', key: 'inv', width: 24 },
      { header: 'Invoice Date', key: 'invDate', width: 12 }, { header: 'Customer', key: 'cust', width: 22 }, { header: 'GSTIN', key: 'gstin', width: 18 }, { header: 'Note Value', key: 'value', width: 12 },
    ];
    header(cdn);
    for (const r of returns) {
      cdn.addRow({ no: r.invoiceNo, date: r.returnDate.toISOString().slice(0, 10), inv: r.sale.invoiceNo, invDate: r.sale.createdAt.toISOString().slice(0, 10), cust: r.sale.customer?.name ?? 'Walk-in', gstin: r.sale.customer?.gstNumber ?? '', value: r2(n(r.totalAmount)) });
    }

    const info = wb.addWorksheet('about');
    info.addRows([
      ['Branch', branch?.name ?? ''], ['GSTIN', branch?.gstNumber ?? ''], ['State code', branch?.stateCode ?? ''],
      ['Period', `${range?.gte?.toISOString().slice(0, 10) ?? 'start'} to ${range?.lte?.toISOString().slice(0, 10) ?? 'today'}`],
      ['Note', 'Working file for GSTR-1. Review before uploading through the GST offline tool.'],
    ]);

    await writeAuditLog({ req, action: 'EXPORT', entity: 'GSTR1', description: `GSTR-1 working file exported (${sales.length} invoices)` });
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="GSTR1_${branch?.code ?? 'branch'}_${new Date().toISOString().slice(0, 10)}.xlsx"`);
    await wb.xlsx.write(res);
    return res.end();
  } catch (err) {
    return next(err);
  }
};
