import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';
import { getBranchId, dateRange } from '../utils/branch.utils';
import { writeAuditLog } from '../utils/audit.utils';

export const EXPENSE_CATEGORIES = ['Rent', 'Salaries', 'Salary Advance', 'Electricity', 'Water', 'Internet & Phone', 'Transport', 'Repairs & Maintenance', 'Packaging', 'Licence & Fees', 'Bank Charges', 'Marketing', 'Miscellaneous'];

export const getExpenses = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { category, page = '1', limit = '50' } = req.query;
    const range = dateRange(req.query.from, req.query.to);
    const where = { branchId, ...(category ? { category: String(category) } : {}), ...(range ? { date: range } : {}) };
    const take = Math.min(200, parseInt(String(limit)) || 50);
    const skip = (Math.max(1, parseInt(String(page)) || 1) - 1) * take;

    const [expenses, total, sum, byCategory] = await Promise.all([
      prisma.expense.findMany({ where, include: { user: { select: { name: true } } }, orderBy: [{ date: 'desc' }, { createdAt: 'desc' }], skip, take }),
      prisma.expense.count({ where }),
      prisma.expense.aggregate({ where, _sum: { amount: true } }),
      prisma.expense.groupBy({ by: ['category'], where, _sum: { amount: true }, orderBy: { _sum: { amount: 'desc' } } }),
    ]);
    return res.json({
      success: true,
      data: expenses,
      meta: { total, page: skip / take + 1, limit: take, totalPages: Math.max(1, Math.ceil(total / take)) },
      summary: { total: Number(sum._sum.amount ?? 0), byCategory: byCategory.map((c) => ({ category: c.category, amount: Number(c._sum.amount ?? 0) })) },
      categories: EXPENSE_CATEGORIES,
    });
  } catch (err) {
    return next(err);
  }
};

export const createExpense = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { category, amount, mode, date, description, reference } = req.body;
    const expense = await prisma.expense.create({
      data: { branchId, category, amount, mode, date: new Date(date), description: description || null, reference: reference || null, entryId: req.user!.userId },
    });
    await writeAuditLog({ req, action: 'CREATE', entity: 'Expense', entityId: expense.id, description: `Expense ${category}: ${amount}` });
    return res.status(201).json({ success: true, data: expense });
  } catch (err) {
    return next(err);
  }
};

export const deleteExpense = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.expense.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Expense not found'));
    await prisma.expense.delete({ where: { id: existing.id } });
    await writeAuditLog({ req, action: 'DELETE', entity: 'Expense', entityId: existing.id, description: `Expense deleted: ${existing.category} ${existing.amount}` });
    return res.json({ success: true, message: 'Expense deleted' });
  } catch (err) {
    return next(err);
  }
};
