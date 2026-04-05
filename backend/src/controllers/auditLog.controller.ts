import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

export const getAuditLogs = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = req.user?.role === 'MASTER_ADMIN' && !req.query.branchId ? undefined : getBranchId(req);
    const { action, entity, userId, from, to, page = '1', limit = '50' } = req.query;

    const where: Record<string, unknown> = {};
    if (branchId) where.branchId = branchId;
    if (action) where.action = action;
    if (entity) where.entity = entity;
    if (userId) where.userId = userId;
    if (from || to) {
      where.createdAt = {};
      if (from) (where.createdAt as Record<string, unknown>).gte = new Date(String(from));
      if (to) (where.createdAt as Record<string, unknown>).lte = new Date(String(to));
    }

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [logs, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.auditLog.count({ where }),
    ]);

    return res.json({ success: true, data: logs, meta: { total, page: parseInt(String(page)), limit: parseInt(String(limit)) } });
  } catch (err) {
    return next(err);
  }
};
