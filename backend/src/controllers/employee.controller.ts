import { Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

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

    return res.json({ success: true, data: employees, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)) } });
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

export const createEmployee = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { name, email, password, role, contact, address, details } = req.body;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) return next(new AppError(409, 'Email already in use'));

    const hashed = await bcrypt.hash(password, 12);
    const empId = `EMP-${Date.now()}`;

    const employee = await prisma.user.create({
      data: {
        empId,
        branchId,
        name,
        email,
        password: hashed,
        role: role || 'SALESMAN',
        contact,
        address,
        details,
        image: req.file ? req.file.filename : null,
      },
      select: { id: true, empId: true, name: true, email: true, role: true, contact: true, status: true },
    });

    return res.status(201).json({ success: true, data: employee });
  } catch (err) {
    return next(err);
  }
};

export const updateEmployee = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.user.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Employee not found'));

    const updateData: Record<string, unknown> = { ...req.body };
    delete updateData.password; // Don't allow password update via this endpoint
    if (req.file) updateData.image = req.file.filename;

    const employee = await prisma.user.update({
      where: { id: req.params.id },
      data: updateData,
      select: { id: true, empId: true, name: true, email: true, role: true, contact: true, status: true },
    });

    return res.json({ success: true, data: employee });
  } catch (err) {
    return next(err);
  }
};

export const resetEmployeePassword = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.user.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Employee not found'));

    const hashed = await bcrypt.hash(req.body.newPassword, 12);
    await prisma.user.update({ where: { id: req.params.id }, data: { password: hashed } });

    return res.json({ success: true, message: 'Password reset successfully' });
  } catch (err) {
    return next(err);
  }
};

export const toggleEmployeeStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const employee = await prisma.user.findFirst({ where: { id: req.params.id, branchId } });
    if (!employee) return next(new AppError(404, 'Employee not found'));

    await prisma.user.update({ where: { id: req.params.id }, data: { status: !employee.status } });
    return res.json({ success: true, message: `Employee ${!employee.status ? 'activated' : 'deactivated'}` });
  } catch (err) {
    return next(err);
  }
};

export const deleteEmployee = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const existing = await prisma.user.findFirst({ where: { id: req.params.id, branchId } });
    if (!existing) return next(new AppError(404, 'Employee not found'));
    await prisma.user.delete({ where: { id: req.params.id } });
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

    return res.json({ success: true, data: history, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)) } });
  } catch (err) {
    return next(err);
  }
};
