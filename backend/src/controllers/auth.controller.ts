import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { AppError } from '../middleware/error.middleware';
import { signAccessToken, signRefreshToken, verifyRefreshToken, JwtPayload } from '../utils/jwt.utils';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';

export const login = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { email, password } = req.body;

    const user = await prisma.user.findUnique({
      where: { email },
      include: {
        branch: {
          select: { id: true, name: true, logo: true, currency: true, symbol: true, isActive: true,
            settings: { select: { logo: true } },
          },
        },
      },
    });

    if (!user || !user.status) {
      return next(new AppError(401, 'Invalid credentials or account disabled'));
    }

    if (user.role !== 'MASTER_ADMIN' && user.branch && !user.branch.isActive) {
      return next(new AppError(403, 'Your branch is inactive. Contact the administrator.'));
    }

    // Check subscription for branch users
    if (user.role !== 'MASTER_ADMIN' && user.branchId) {
      const now = new Date();
      const sub = await prisma.branchSubscription.findFirst({
        where: { branchId: user.branchId, status: { in: ['ACTIVE', 'GRACE'] } },
        orderBy: { createdAt: 'desc' },
      });
      if (sub) {
        const graceEnd = new Date(sub.endDate);
        graceEnd.setDate(graceEnd.getDate() + sub.gracePeriodDays);
        if (graceEnd < now) {
          await prisma.branchSubscription.update({ where: { id: sub.id }, data: { status: 'EXPIRED' } });
          return next(new AppError(403, 'SUBSCRIPTION_EXPIRED: Your subscription has expired. Please contact your administrator to renew.'));
        }
      }
    }

    const isMatch = await bcrypt.compare(password, user.password);
    if (!isMatch) return next(new AppError(401, 'Invalid credentials'));

    const payload: JwtPayload = {
      userId: user.id,
      email: user.email,
      role: user.role,
      branchId: user.branchId,
    };

    const accessToken = signAccessToken(payload);
    const refreshToken = signRefreshToken(payload);

    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);
    await prisma.refreshToken.create({ data: { token: refreshToken, userId: user.id, expiresAt } });

    // Update lastIp
    await prisma.user.update({ where: { id: user.id }, data: { lastIp: req.ip } });

    if (user.branchId) {
      await prisma.loginHistory.create({
        data: {
          branchId: user.branchId,
          userId: user.id,
          date: new Date(),
          loginAt: new Date(),
          ipAddress: req.ip,
        },
      });
    }

    await writeAuditLog({
      branchId: user.branchId,
      userId: user.id,
      userName: user.name,
      action: 'LOGIN',
      entity: 'User',
      entityId: user.id,
      description: `${user.name} logged in`,
      req: req as AuthRequest,
    });

    const { password: _pw, ...userWithoutPassword } = user;
    if (userWithoutPassword.branch) {
      const settingsLogo = (userWithoutPassword.branch as { settings?: { logo?: string | null } }).settings?.logo;
      (userWithoutPassword.branch as { logo: string | null }).logo = settingsLogo || userWithoutPassword.branch.logo;
      delete (userWithoutPassword.branch as { settings?: unknown }).settings;
    }
    return res.json({
      success: true,
      data: { user: userWithoutPassword, accessToken, refreshToken },
    });
  } catch (err) {
    return next(err);
  }
};

export const refreshTokenHandler = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { refreshToken } = req.body;
    if (!refreshToken) return next(new AppError(401, 'No refresh token'));

    const tokenRecord = await prisma.refreshToken.findUnique({ where: { token: refreshToken } });
    if (!tokenRecord || tokenRecord.expiresAt < new Date()) {
      // Clean up expired token
      if (tokenRecord) await prisma.refreshToken.delete({ where: { id: tokenRecord.id } });
      return next(new AppError(401, 'Invalid or expired refresh token'));
    }

    const payload = verifyRefreshToken(refreshToken);
    const newAccessToken = signAccessToken({
      userId: payload.userId,
      email: payload.email,
      role: payload.role,
      branchId: payload.branchId,
    });

    // Rotate the refresh token
    const newRefreshToken = signRefreshToken({
      userId: payload.userId,
      email: payload.email,
      role: payload.role,
      branchId: payload.branchId,
    });
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    await prisma.$transaction([
      prisma.refreshToken.delete({ where: { id: tokenRecord.id } }),
      prisma.refreshToken.create({ data: { token: newRefreshToken, userId: payload.userId, expiresAt } }),
    ]);

    return res.json({ success: true, data: { accessToken: newAccessToken, refreshToken: newRefreshToken } });
  } catch {
    return next(new AppError(401, 'Invalid refresh token'));
  }
};

export const logout = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { refreshToken } = req.body;
    if (refreshToken) {
      await prisma.refreshToken.deleteMany({ where: { token: refreshToken } });
    }

    if (req.user?.branchId) {
      await prisma.loginHistory.updateMany({
        where: { userId: req.user.userId, logoutAt: null },
        data: { logoutAt: new Date() },
      });
    }

    await writeAuditLog({
      req,
      action: 'LOGOUT',
      entity: 'User',
      entityId: req.user?.userId,
      description: 'User logged out',
    });

    return res.json({ success: true, message: 'Logged out successfully' });
  } catch (err) {
    return next(err);
  }
};

export const getMe = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.userId },
      select: {
        id: true, empId: true, name: true, email: true, role: true,
        contact: true, address: true, image: true, status: true, branchId: true,
        branch: {
          select: {
            id: true, name: true, logo: true, currency: true, symbol: true,
            gstNumber: true, drugLicenseNo: true, stateCode: true,
            settings: { select: { logo: true, enableGst: true, gstType: true } },
          },
        },
      },
    });
    if (!user) return next(new AppError(404, 'User not found'));
    const userData = user as typeof user & { branch?: { logo: string | null; settings?: { logo?: string | null; enableGst?: boolean; gstType?: string } } };
    if (userData.branch) {
      userData.branch.logo = userData.branch.settings?.logo || userData.branch.logo;
      delete userData.branch.settings;
    }
    return res.json({ success: true, data: userData });
  } catch (err) {
    return next(err);
  }
};

export const changePassword = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const { currentPassword, newPassword } = req.body;
    const user = await prisma.user.findUnique({ where: { id: req.user!.userId } });
    if (!user) return next(new AppError(404, 'User not found'));

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) return next(new AppError(400, 'Current password is incorrect'));

    const hashed = await bcrypt.hash(newPassword, 12);
    await prisma.user.update({ where: { id: user.id }, data: { password: hashed } });

    await writeAuditLog({ req, action: 'UPDATE', entity: 'User', entityId: user.id, description: 'Password changed' });

    return res.json({ success: true, message: 'Password changed successfully' });
  } catch (err) {
    return next(err);
  }
};
