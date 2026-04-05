import cron from 'node-cron';
import { prisma } from '../lib/prisma';
import { generateAlerts } from '../controllers/notification.controller';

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
    console.log('[cron] Nightly jobs complete.');
  });

  // Also run on startup to catch any missed jobs
  syncExpiredSubscriptions().catch(console.error);
  generateAlerts().catch(console.error);

  console.log('✅ Cron jobs scheduled');
}
