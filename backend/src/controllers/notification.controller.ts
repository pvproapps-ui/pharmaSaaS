import { Response, NextFunction } from 'express';
import { prisma } from '../lib/prisma';
import { AuthRequest } from '../middleware/auth.middleware';

const getBranchId = (req: AuthRequest): string => {
  if (req.user?.role === 'MASTER_ADMIN' && req.query.branchId) return req.query.branchId as string;
  return req.user!.branchId!;
};

export const getNotifications = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { unreadOnly, page = '1', limit = '30' } = req.query;

    const where: Record<string, unknown> = { branchId };
    if (unreadOnly === 'true') where.isRead = false;

    const skip = (parseInt(String(page)) - 1) * parseInt(String(limit));
    const [notifications, total, unreadCount] = await Promise.all([
      prisma.notificationLog.findMany({
        where,
        orderBy: { sentAt: 'desc' },
        skip,
        take: parseInt(String(limit)),
      }),
      prisma.notificationLog.count({ where }),
      prisma.notificationLog.count({ where: { branchId, isRead: false } }),
    ]);

    return res.json({ success: true, data: notifications, meta: { total, unreadCount, page: parseInt(String(page)), limit: parseInt(String(limit)) } });
  } catch (err) {
    return next(err);
  }
};

export const markNotificationRead = async (req: AuthRequest, res: Response, next: NextFunction) => {
  try {
    const branchId = getBranchId(req);
    const { id } = req.params;

    if (id === 'all') {
      await prisma.notificationLog.updateMany({
        where: { branchId, isRead: false },
        data: { isRead: true, readAt: new Date() },
      });
    } else {
      await prisma.notificationLog.updateMany({
        where: { id, branchId },
        data: { isRead: true, readAt: new Date() },
      });
    }

    return res.json({ success: true, message: 'Marked as read' });
  } catch (err) {
    return next(err);
  }
};

/** Called by cron — generate in-app alerts for expiry, low stock, subscription */
export const generateAlerts = async () => {
  const now = new Date();
  const in30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);

  const branches = await prisma.branch.findMany({
    where: { isActive: true },
    include: { settings: true },
  });

  for (const branch of branches) {
    const settings = branch.settings;
    const alertDays = settings?.expiryAlertDays ?? 30;
    const expiryWindow = new Date(now.getTime() + alertDays * 24 * 60 * 60 * 1000);

    // Low stock alerts
    if (settings?.notifyLowStock !== false) {
      const threshold = settings?.lowStockThreshold ?? 10;
      const lowStockMeds = await prisma.medicine.findMany({
        where: { branchId: branch.id, instock: { gt: 0, lte: threshold } },
        select: { id: true, productName: true, instock: true },
        take: 20,
      });

      for (const med of lowStockMeds) {
        // Avoid duplicate alerts — check if one exists from today
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const existing = await prisma.notificationLog.findFirst({
          where: { branchId: branch.id, entityId: med.id, type: 'LOW_STOCK', sentAt: { gte: today } },
        });
        if (!existing) {
          await prisma.notificationLog.create({
            data: {
              branchId: branch.id,
              type: 'LOW_STOCK',
              title: 'Low Stock Alert',
              message: `${med.productName} has only ${med.instock} units remaining.`,
              entityId: med.id,
              entityType: 'Medicine',
            },
          });
        }
      }
    }

    // Expiry alerts — batch level
    if (settings?.notifyExpirySoon !== false) {
      const expiringBatches = await prisma.medicineBatch.findMany({
        where: { branchId: branch.id, expiryDate: { gte: now, lte: expiryWindow }, qty: { gt: 0 } },
        include: { medicine: { select: { productName: true } } },
        take: 20,
      });

      for (const batch of expiringBatches) {
        const today = new Date(); today.setHours(0, 0, 0, 0);
        const existing = await prisma.notificationLog.findFirst({
          where: { branchId: branch.id, entityId: batch.id, type: 'EXPIRY_ALERT', sentAt: { gte: today } },
        });
        if (!existing) {
          const daysLeft = Math.floor((batch.expiryDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
          await prisma.notificationLog.create({
            data: {
              branchId: branch.id,
              type: 'EXPIRY_ALERT',
              title: 'Medicine Expiring Soon',
              message: `${batch.medicine?.productName} (Batch: ${batch.batchNo}) expires in ${daysLeft} day(s) on ${batch.expiryDate.toLocaleDateString('en-IN')}.`,
              entityId: batch.id,
              entityType: 'MedicineBatch',
            },
          });
        }
      }
    }

    // Subscription expiry alerts
    const activeSub = await prisma.branchSubscription.findFirst({
      where: { branchId: branch.id, status: { in: ['ACTIVE', 'GRACE'] } },
      orderBy: { createdAt: 'desc' },
    });
    if (activeSub && activeSub.endDate <= in30) {
      const today = new Date(); today.setHours(0, 0, 0, 0);
      const existing = await prisma.notificationLog.findFirst({
        where: { branchId: branch.id, type: 'SUBSCRIPTION_EXPIRY', sentAt: { gte: today } },
      });
      if (!existing) {
        const daysLeft = Math.floor((activeSub.endDate.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
        await prisma.notificationLog.create({
          data: {
            branchId: branch.id,
            type: 'SUBSCRIPTION_EXPIRY',
            title: 'Subscription Expiring',
            message: `Your subscription expires in ${daysLeft} day(s). Please renew to continue uninterrupted access.`,
            entityId: activeSub.id,
            entityType: 'BranchSubscription',
          },
        });
      }
    }
  }
};
