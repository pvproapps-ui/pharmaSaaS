import { Request, Response, NextFunction } from 'express';
import bcrypt from 'bcryptjs';
import { prisma } from '../lib/prisma';
import { branchAccess } from '../middleware/subscription.middleware';
import { branchFeatures } from '../utils/entitlements';
import { AppError } from '../middleware/error.middleware';
import { signAccessToken, signRefreshToken, verifyRefreshToken, JwtPayload } from '../utils/jwt.utils';
import { AuthRequest } from '../middleware/auth.middleware';
import { writeAuditLog } from '../utils/audit.utils';
import crypto from 'crypto';
import { sendMail, escapeHtml } from '../utils/mailer';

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
        contact: true, address: true, image: true, status: true, branchId: true, language: true,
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
      delete (userData.branch as Record<string, unknown>)['settings'];
    }
    const subscription = user.branchId ? { ...(await branchAccess(user.branchId)), features: await branchFeatures(user.branchId).then((f) => (f === 'all' ? 'all' : [...f])) } : null;
    return res.json({ success: true, data: { ...userData, subscription } });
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

const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');

/**
 * POST /auth/forgot-password — email a single-use reset link (30 minutes).
 * Always answers the same way so it can't be used to discover accounts.
 */
export const forgotPassword = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const generic = { success: true, message: 'If that email is registered, a reset link has been sent.' };
    const user = await prisma.user.findUnique({ where: { email: req.body.email } });
    if (!user || !user.status) return res.json(generic);

    const token = crypto.randomBytes(32).toString('hex');
    await prisma.user.update({
      where: { id: user.id },
      data: { resetTokenHash: hashToken(token), resetTokenExpires: new Date(Date.now() + 30 * 60 * 1000) },
    });

    const base = (process.env.APP_URL || process.env.CORS_ORIGIN || '').replace(/\/$/, '');
    const link = `${base}/reset-password?token=${token}`;
    const sent = await sendMail({
      to: user.email,
      subject: 'Reset your PharmaSmart password',
      text: `Hello ${user.name},\n\nUse this link within 30 minutes to set a new password:\n${link}\n\nIf you did not ask for this, ignore this email.`,
      html: `<p>Hello ${escapeHtml(user.name)},</p><p>Use the link below within 30 minutes to set a new password:</p><p><a href="${link}">Reset my password</a></p><p>If you did not ask for this, you can ignore this email.</p>`,
    });
    if (!sent) console.warn(`Password reset requested for ${user.email} but email is not configured (SMTP_HOST)`);

    await writeAuditLog({ branchId: user.branchId, userId: user.id, userName: user.name, action: 'UPDATE', entity: 'User', entityId: user.id, description: 'Password reset requested', req: req as AuthRequest });
    return res.json(generic);
  } catch (err) {
    return next(err);
  }
};

/** POST /auth/reset-password — set a new password with a valid reset token */
export const resetPasswordWithToken = async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { token, newPassword } = req.body;
    const user = await prisma.user.findFirst({
      where: { resetTokenHash: hashToken(token), resetTokenExpires: { gt: new Date() } },
    });
    if (!user) return next(new AppError(400, 'This reset link is invalid or has expired. Request a new one.'));

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { password: await bcrypt.hash(newPassword, 12), resetTokenHash: null, resetTokenExpires: null },
      }),
      prisma.refreshToken.deleteMany({ where: { userId: user.id } }),
    ]);
    await writeAuditLog({ branchId: user.branchId, userId: user.id, userName: user.name, action: 'UPDATE', entity: 'User', entityId: user.id, description: 'Password reset via email link', req: req as AuthRequest });
    return res.json({ success: true, message: 'Password updated. You can sign in now.' });
  } catch (err) {
    return next(err);
  }
};

/** PUT /auth/language — remember the user's UI language (en, te, hi) */
export const setLanguage = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    await prisma.user.update({ where: { id: req.user!.userId }, data: { language: req.body.language } });
    return res.json({ success: true, data: { language: req.body.language } });
  } catch (err) {
    return next(err);
  }
};
