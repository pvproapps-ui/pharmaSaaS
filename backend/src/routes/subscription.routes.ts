import { Router } from 'express';
import {
  getPlans, createPlan, updatePlan, togglePlan,
  getBranchSubscription, createSubscription, renewSubscription, updateSubscriptionStatus,
  getExpiringBranches,
  getReferrals, createReferral, getBranchReferrals,
} from '../controllers/subscription.controller';
import { authenticate, authorize, requireOwnBranchParam } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { createPlanSchema } from '../schemas';

const router = Router();
router.use(authenticate);

// Plans (master admin)
router.get('/plans', getPlans);
router.post('/plans', authorize('MASTER_ADMIN'), validate(createPlanSchema), createPlan);
router.put('/plans/:id', authorize('MASTER_ADMIN'), validate(createPlanSchema), updatePlan);
router.patch('/plans/:id/toggle', authorize('MASTER_ADMIN'), togglePlan);

// Expiry alerts
router.get('/expiring', authorize('MASTER_ADMIN'), getExpiringBranches);

// Branch subscriptions
router.get('/branch/:branchId', requireOwnBranchParam('branchId'), getBranchSubscription);
router.post('/branch/:branchId', authorize('MASTER_ADMIN'), createSubscription);
router.post('/branch/:branchId/renew', authorize('MASTER_ADMIN'), renewSubscription);
router.patch('/:id/status', authorize('MASTER_ADMIN'), updateSubscriptionStatus);

// Referrals
router.get('/referrals', authorize('MASTER_ADMIN'), getReferrals);
router.post('/referrals', authorize('MASTER_ADMIN'), createReferral);
router.get('/referrals/branch/:branchId', requireOwnBranchParam('branchId'), getBranchReferrals);

export default router;
