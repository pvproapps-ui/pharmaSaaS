import { Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest, ROLE_RANK } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import { getBranchId } from '../utils/branch.utils';


export const getEmployees = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { search, role, page = '1', limit = '20' } = req.query;

    const where: Record<string, unknown> = { branchId, role: { not: 'MASTER_ADMIN' } };
    if (search) {
      where.OR = [
        { name: { contains: String(search), mode: 'insensitive' } },
        { email: { contains: String(search), mode: 'insensitive' } },
        { empId: { contains: String(search) } },
      ];
    }
    if (role) where.role = role;

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [employees, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: { id: true, empId: true, name: true, email: true, role: true, contact: true, address: true, image: true, status: true, createdAt: true },
        orderBy: { name: 'asc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.user.count({ where }),
    ]);

    return res.json({ success: true, data: employees, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)), totalPages: Math.max(1, Math.ceil(total / parseInt(String(limit)))) } });
  } catch (err) {
    return next(err);
  }
};

export const getEmployeeById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const employee = await prisma.user.findFirst({
      where: { id: req.params.id, branchId },
      select: {
        id: true, empId: true, name: true, email: true, role: true, contact: true,
        address: true, image: true, details: true, status: true, createdAt: true,
        loginHistory: { orderBy: { date: 'desc' }, take: 10 },
      },
    });
    if (!employee) return next(new AppError(404, 'Employee not found'));
    return res.json({ success: true, data: employee });
  } catch (err) {
    return next(err);
  }
};

/**
 * Who may manage whom: admins manage anyone up to their own rank; managers only
 * salesmen. Nobody can grant MASTER_ADMIN through this API (schema forbids it).
 */
const canManageRole = (req: AuthRequest, targetRole: string): boolean => {
  const callerRank = ROLE_RANK[req.user?.role ?? ''] ?? 0;
  const targetRank = ROLE_RANK[targetRole] ?? 99;
  if (req.user?.role === 'MANAGER') return targetRank < callerRank;
  return targetRank <= callerRank && targetRole !== 'MASTER_ADMIN';
};

const findManagedEmployee = async (req: AuthRequest, id: string) => {
  const branchId = getBranchId(req);
  const existing = await prisma.user.findFirst({ where: { id, branchId } });
  if (!existing) throw new AppError(404, 'Employee not found');
  if (!canManageRole(req, existing.role)) throw new AppError(403, 'You cannot manage a user with this role');
  return existing;
};

const employeeSelect = { id: true, empId: true, name: true, email: true, role: true, contact: true, status: true } as const;

/** Enforce the plan's user limit, if the branch's active plan sets one */
const assertUserLimit = async (branchId: string) => {
  const sub = await prisma.branchSubscription.findFirst({
    where: { branchId, status: { in: ['ACTIVE', 'GRACE'] } },
    orderBy: { createdAt: 'desc' },
    include: { plan: { select: { maxUsers: true, name: true } } },
  });
  const max = sub?.plan.maxUsers;
  if (!max) return;
  const count = await prisma.user.count({ where: { branchId, status: true } });
  if (count >= max) throw new AppError(403, `Your ${sub!.plan.name} plan allows ${max} active users. Upgrade the plan to add more.`);
};

export const createEmployee = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { name, email, password, role, contact, address, details } = req.body;

    if (!canManageRole(req, role)) return next(new AppError(403, `You cannot create a ${role} user`));

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return next(new AppError(409, 'Email already in use'));

    await assertUserLimit(branchId);

    const hashed = await bcrypt.hash(password, 12);
    const empId = `EMP-${Date.now()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;

    const employee = await prisma.user.create({
      data: {
        empId, branchId, name, email, password: hashed, role, contact, address, details,
        image: req.file ? req.file.filename : null,
      },
      select: employeeSelect,
    });

    await writeAuditLog({ req, action: 'CREATE', entity: 'User', entityId: employee.id, description: `Employee created: ${name} (${role})` });
    return res.status(201).json({ success: true, data: employee });
  } catch (err) {
    return next(err);
  }
};

export const updateEmployee = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const existing = await findManagedEmployee(req, req.params.id);
    const { name, email, role, contact, address, details } = req.body;

    if (role && role !== existing.role) {
      if (existing.id === req.user!.userId) return next(new AppError(400, 'You cannot change your own role'));
      if (!canManageRole(req, role)) return next(new AppError(403, `You cannot assign the ${role} role`));
    }
    if (email && email !== existing.email) {
      const taken = await prisma.user.findUnique({ where: { email } });
      if (taken) return next(new AppError(409, 'Email already in use'));
    }

    const employee = await prisma.user.update({
      where: { id: existing.id },
      data: {
        name: name ?? undefined,
        email: email ?? undefined,
        role: role ?? undefined,
        contact, address, details,
        image: req.file ? req.file.filename : undefined,
      },
      select: employeeSelect,
    });

    // Role/email changes invalidate existing sessions
    if ((role && role !== existing.role) || (email && email !== existing.email)) {
      await prisma.refreshToken.deleteMany({ where: { userId: existing.id } });
    }

    await writeAuditLog({ req, action: 'UPDATE', entity: 'User', entityId: existing.id, description: `Employee updated: ${employee.name}`,
      oldValues: { role: existing.role, email: existing.email }, newValues: { role: employee.role, email: employee.email } });
    return res.json({ success: true, data: employee });
  } catch (err) {
    return next(err);
  }
};

export const resetEmployeePassword = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const existing = await findManagedEmployee(req, req.params.id);
    const hashed = await bcrypt.hash(req.body.newPassword, 12);
    await prisma.$transaction([
      prisma.user.update({ where: { id: existing.id }, data: { password: hashed } }),
      prisma.refreshToken.deleteMany({ where: { userId: existing.id } }),
    ]);
    await writeAuditLog({ req, action: 'UPDATE', entity: 'User', entityId: existing.id, description: `Password reset for ${existing.name}` });
    return res.json({ success: true, message: 'Password reset successfully' });
  } catch (err) {
    return next(err);
  }
};

export const toggleEmployeeStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const employee = await findManagedEmployee(req, req.params.id);
    if (employee.id === req.user!.userId) return next(new AppError(400, 'You cannot deactivate your own account'));
    if (!employee.status) await assertUserLimit(employee.branchId!);

    await prisma.user.update({ where: { id: employee.id }, data: { status: !employee.status } });
    if (employee.status) await prisma.refreshToken.deleteMany({ where: { userId: employee.id } });

    await writeAuditLog({ req, action: 'UPDATE', entity: 'User', entityId: employee.id, description: `Employee ${employee.status ? 'deactivated' : 'activated'}: ${employee.name}` });
    return res.json({ success: true, message: `Employee ${!employee.status ? 'activated' : 'deactivated'}` });
  } catch (err) {
    return next(err);
  }
};

export const deleteEmployee = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const existing = await findManagedEmployee(req, req.params.id);
    if (existing.id === req.user!.userId) return next(new AppError(400, 'You cannot delete your own account'));

    const activity = await prisma.sale.count({ where: { entryId: existing.id } })
      + await prisma.purchase.count({ where: { entryId: existing.id } })
      + await prisma.payslip.count({ where: { userId: existing.id } })
      + await prisma.salaryAdvance.count({ where: { userId: existing.id } });
    if (activity > 0) {
      return next(new AppError(409, `${existing.name} has recorded transactions or payroll history and cannot be deleted. Deactivate the account instead.`));
    }

    await prisma.user.delete({ where: { id: existing.id } });
    await writeAuditLog({ req, action: 'DELETE', entity: 'User', entityId: existing.id, description: `Employee deleted: ${existing.name}` });
    return res.json({ success: true, message: 'Employee deleted' });
  } catch (err) {
    return next(err);
  }
};

export const getLoginHistory = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { page = '1', limit = '20' } = req.query;
    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));

    const [history, total] = await Promise.all([
      prisma.loginHistory.findMany({
        where: { branchId },
        include: { user: { select: { id: true, name: true, email: true, role: true } } },
        orderBy: { loginAt: 'desc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.loginHistory.count({ where: { branchId } }),
    ]);

    return res.json({ success: true, data: history, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)), totalPages: Math.max(1, Math.ceil(total / parseInt(String(limit)))) } });
  } catch (err) {
    return next(err);
  }
};
