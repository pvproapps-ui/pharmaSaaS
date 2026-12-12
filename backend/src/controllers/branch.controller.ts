import { Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { AuthRequest } from '../middleware/auth.middleware';

export const getAllBranches = async (_req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branches = await prisma.branch.findMany({
      include: {
        _count: { select: { users: true, medicines: true, sales: true } },
        subscriptions: {
          where: { status: { in: ['ACTIVE', 'GRACE'] } },
          include: { plan: true },
          orderBy: { createdAt: 'desc' },
          take: 1,
        },
      },
      orderBy: { createdAt: 'desc' },
    });
    // Flatten subscription to a single field
    const result = branches.map((b) => ({ ...b, subscription: b.subscriptions[0] ?? null, subscriptions: undefined }));
    return res.json({ success: true, data: result });
  } catch (err) {
    return next(err);
  }
};

export const getBranchById = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branch = await prisma.branch.findUnique({
      where: { id: req.params.id },
      include: {
        settings: true,
        _count: { select: { users: true, medicines: true, sales: true, customers: true, suppliers: true } },
      },
    });
    if (!branch) return next(new AppError(404, 'Branch not found'));
    return res.json({ success: true, data: branch });
  } catch (err) {
    return next(err);
  }
};

export const createBranch = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { name, code, address, contact, email, currency, symbol, description, gstNumber, drugLicenseNo, stateCode, panNumber, adminName, adminEmail, adminPassword } = req.body;

    if (adminEmail && await prisma.user.findUnique({ where: { email: adminEmail } })) {
      return next(new AppError(409, 'Admin email is already in use'));
    }

    const existing = await prisma.branch.findUnique({ where: { code } });
    if (existing) return next(new AppError(409, 'Branch code already exists'));

    const branch = await prisma.$transaction(async (tx) => {
      const newBranch = await tx.branch.create({
        data: { name, code, address, contact, email, currency: currency || 'INR', symbol: symbol || '₹', description, gstNumber, drugLicenseNo, stateCode, panNumber },
      });

      // Create branch settings
      await tx.branchSettings.create({
        data: { branchId: newBranch.id, siteName: name, email, contact, address, currency: currency || 'INR', symbol: symbol || '₹' },
      });

      // Create branch admin
      if (adminEmail && adminPassword) {
        const hashed = await bcrypt.hash(adminPassword, 12);
        const empId = `EMP-${Date.now()}`;
        await tx.user.create({
          data: {
            empId,
            name: adminName || `${name} Admin`,
            email: adminEmail,
            password: hashed,
            role: 'BRANCH_ADMIN',
            branchId: newBranch.id,
          },
        });
      }

      // Create default account for branch
      await tx.account.create({ data: { branchId: newBranch.id } });

      return newBranch;
    });

    return res.status(201).json({ success: true, data: branch, message: 'Branch created successfully' });
  } catch (err) {
    return next(err);
  }
};

export const updateBranch = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const { name, address, contact, email, currency, symbol, description, isActive, logo,
      gstNumber, drugLicenseNo, stateCode, panNumber } = req.body;
    const isMaster = req.user?.role === 'MASTER_ADMIN';

    // Non-master-admins can only update their own branch, and never its active status
    if (!isMaster && req.user?.branchId !== id) {
      return next(new AppError(403, 'Cannot update another branch'));
    }

    const branch = await prisma.branch.update({
      where: { id },
      data: {
        name, address, contact, email, currency, symbol, description, logo,
        gstNumber, drugLicenseNo, stateCode, panNumber,
        isActive: isMaster && typeof isActive === 'boolean' ? isActive : undefined,
      },
    });

    return res.json({ success: true, data: branch });
  } catch (err) {
    return next(err);
  }
};

export const deleteBranch = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await prisma.branch.delete({ where: { id: req.params.id } });
    return res.json({ success: true, message: 'Branch deleted successfully' });
  } catch (err) {
    return next(err);
  }
};

export const toggleBranchStatus = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branch = await prisma.branch.findUnique({ where: { id: req.params.id } });
    if (!branch) return next(new AppError(404, 'Branch not found'));

    const updated = await prisma.branch.update({
      where: { id: req.params.id },
      data: { isActive: !branch.isActive },
    });

    return res.json({ success: true, data: updated, message: `Branch ${updated.isActive ? 'activated' : 'deactivated'}` });
  } catch (err) {
    return next(err);
  }
};

export const getBranchStats = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = req.params.id;
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const [todaySales, totalMedicines, shortStock, expiringSoon, totalCustomers] = await Promise.all([
      prisma.sale.aggregate({
        where: { branchId, status: 'COMPLETED', createdAt: { gte: today } },
        _sum: { totalAmount: true },
        _count: true,
      }),
      prisma.medicine.count({ where: { branchId } }),
      prisma.medicine.count({ where: { branchId, instock: { lte: prisma.medicine.fields.shortStock } } }),
      prisma.medicine.count({
        where: {
          branchId,
          expireDate: { lte: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000), gte: new Date() },
        },
      }),
      prisma.customer.count({ where: { branchId } }),
    ]);

    return res.json({
      success: true,
      data: { todaySales, totalMedicines, shortStock, expiringSoon, totalCustomers },
    });
  } catch (err) {
    return next(err);
  }
};
