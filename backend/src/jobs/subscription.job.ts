import cron from 'node-cron';
import { prisma } from '../lib/prisma';
import { generateAlerts } from '../controllers/notification.controller';
import { refreshInsights } from '../utils/insights';

/** Sync expired subscriptions: ACTIVE→GRACE→EXPIRED */
async function syncExpiredSubscriptions() {
  const now = new Date();
  try {
    await prisma.branchSubscription.updateMany({
      where: { status: 'ACTIVE', endDate: { lt: now } },
      data: { status: 'GRACE' },
    });
    await prisma.$executeRaw`
      UPDATE branch_subscriptions
      SET status = 'EXPIRED'
      WHERE status = 'GRACE'
        AND "endDate" + ("gracePeriodDays" * INTERVAL '1 day') < NOW()
    `;
  } catch (err) {
    console.error('[cron] subscription sync error:', err);
  }
}

export function startCronJobs() {
  // Run every night at midnight
  cron.schedule('0 0 * * *', async () => {
    console.log('[cron] Running nightly jobs...');
    await syncExpiredSubscriptions();
    await generateAlerts();
    // Business findings for every active branch
    const branches = await prisma.branch.findMany({ where: { isActive: true }, select: { id: true } });
    for (const b of branches) await refreshInsights(b.id).catch((e) => console.error('[cron] insights', b.id, e));
    // Replay protection only needs to outlive client retries
    await prisma.idempotencyKey.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) } } }).catch(console.error);
    console.log('[cron] Nightly jobs complete.');
  });

  // Also run on startup to catch any missed jobs
  syncExpiredSubscriptions().catch(console.error);
  generateAlerts().catch(console.error);

  console.log('✅ Cron jobs scheduled');
}
