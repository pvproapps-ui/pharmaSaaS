import { Response, NextFunction } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { dateRange } from '../utils/branch.utils';

const n = (v: unknown) => Number(v ?? 0);
const r2 = (v: number) => Math.round(v * 100) / 100;

/** GET /organizations (master admin) */
export const listOrganizations = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const rows = await prisma.organization.findMany({ include: { branches: { select: { id: true, name: true, code: true, isActive: true } } }, orderBy: { name: 'asc' } });
    return res.json({ success: true, data: rows });
  } catch (err) {
    return next(err);
  }
};

async function setBranches(orgId: string, branchIds: unknown) {
  if (!Array.isArray(branchIds)) return;
  const ids = branchIds.map(String);
  // A branch belongs to at most one organisation; moving it is explicit here
  await prisma.$transaction([
    prisma.branch.updateMany({ where: { organizationId: orgId, id: { notIn: ids } }, data: { organizationId: null } }),
    prisma.branch.updateMany({ where: { id: { in: ids } }, data: { organizationId: orgId } }),
  ]);
}

/** POST /organizations { name, branchIds } */
export const createOrganization = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const name = String(req.body?.name ?? '').trim();
    if (name.length < 2) return next(new AppError(400, 'Organisation name is required'));
    const org = await prisma.organization.create({ data: { name } });
    await setBranches(org.id, req.body?.branchIds);
    await writeAuditLog({ req, action: 'CREATE', entity: 'Organization', entityId: org.id, description: `Organisation ${name} created` });
    return res.status(201).json({ success: true, data: org });
  } catch (err) {
    return next(err);
  }
};

/** PUT /organizations/:id { name?, branchIds? } */
export const updateOrganization = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const org = await prisma.organization.findUnique({ where: { id: req.params.id } });
    if (!org) return next(new AppError(404, 'Organisation not found'));
    if (req.body?.name) await prisma.organization.update({ where: { id: org.id }, data: { name: String(req.body.name).trim() } });
    await setBranches(org.id, req.body?.branchIds);
    await writeAuditLog({ req, action: 'UPDATE', entity: 'Organization', entityId: org.id, description: `Organisation ${org.name} updated` });
    return res.json({ success: true, message: 'Organisation updated' });
  } catch (err) {
    return next(err);
  }
};

/**
 * GET /organizations/summary?from&to — branch-by-branch totals for the
 * caller's organisation (branch admin) or a named one (?organizationId, master).
 */
export const organizationSummary = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    let orgId: string | null = null;
    if (req.user!.role === 'MASTER_ADMIN') orgId = req.query.organizationId ? String(req.query.organizationId) : null;
    else if (req.user!.branchId) orgId = (await prisma.branch.findUnique({ where: { id: req.user!.branchId }, select: { organizationId: true } }))?.organizationId ?? null;
    if (!orgId) return next(new AppError(400, 'This branch is not part of an organisation'));
    const branches = await prisma.branch.findMany({ where: { organizationId: orgId }, select: { id: true, name: true, code: true } });
    const range = dateRange(req.query.from, req.query.to);
    const rows = await Promise.all(branches.map(async (b) => {
      const [sales, cost, stock, dues] = await Promise.all([
        prisma.sale.aggregate({ where: { branchId: b.id, status: 'COMPLETED', ...(range ? { createdAt: range } : {}) }, _sum: { totalAmount: true, cgstAmount: true, sgstAmount: true, igstAmount: true }, _count: true }),
        prisma.$queryRaw<{ c: unknown }[]>`SELECT COALESCE(SUM(COALESCE(sd."suppRate",0) * sd."qty"),0) AS c FROM sale_details sd JOIN sales s ON s."id" = sd."saleId"
          WHERE s."branchId" = ${b.id} AND s."status" = 'COMPLETED'
          ${range?.gte ? Prisma.sql`AND s."createdAt" >= ${range.gte}` : Prisma.empty} ${range?.lte ? Prisma.sql`AND s."createdAt" <= ${range.lte}` : Prisma.empty}`,
        prisma.$queryRaw<{ v: unknown }[]>`SELECT COALESCE(SUM(b."qty" * b."purchasePrice"),0) AS v FROM medicine_batches b WHERE b."branchId" = ${b.id} AND b."qty" > 0`,
        prisma.customerLedger.aggregate({ where: { customer: { branchId: b.id } }, _sum: { totalDue: true } }),
      ]);
      const gross = n(sales._sum.totalAmount);
      const tax = n(sales._sum.cgstAmount) + n(sales._sum.sgstAmount) + n(sales._sum.igstAmount);
      const netSales = gross - tax;
      const cogs = n(cost[0]?.c);
      return {
        branch: b, invoices: sales._count, grossSales: r2(gross), netSalesExGst: r2(netSales), costOfGoods: r2(cogs),
        grossProfit: r2(netSales - cogs), stockAtCost: r2(n(stock[0]?.v)), receivables: r2(n(dues._sum.totalDue)),
      };
    }));
    const total = rows.reduce((t, r) => ({
      invoices: t.invoices + r.invoices, grossSales: r2(t.grossSales + r.grossSales), netSalesExGst: r2(t.netSalesExGst + r.netSalesExGst),
      costOfGoods: r2(t.costOfGoods + r.costOfGoods), grossProfit: r2(t.grossProfit + r.grossProfit), stockAtCost: r2(t.stockAtCost + r.stockAtCost), receivables: r2(t.receivables + r.receivables),
    }), { invoices: 0, grossSales: 0, netSalesExGst: 0, costOfGoods: 0, grossProfit: 0, stockAtCost: 0, receivables: 0 });
    return res.json({ success: true, data: { branches: rows, total, note: 'Gross profit excludes returns and expenses; see each branch’s Profit & Loss for the full picture.' } });
  } catch (err) {
    return next(err);
  }
};
