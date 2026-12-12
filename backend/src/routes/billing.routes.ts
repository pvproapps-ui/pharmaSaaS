import { Router } from 'express';
import { billingStatus, checkout, verify, subscriptionInvoice } from '../controllers/billing.controller';
import { authenticate, authorize, requireBranch } from '../middleware/auth.middleware';

/** Mounted at /billing — reachable even when the account is read-only, so it can be renewed */
const router = Router();
router.use(authenticate);
router.get('/', requireBranch, authorize('BRANCH_ADMIN'), billingStatus);
router.post('/checkout', requireBranch, authorize('BRANCH_ADMIN'), checkout);
router.post('/verify', requireBranch, authorize('BRANCH_ADMIN'), verify);
router.get('/invoices/:id', authorize('BRANCH_ADMIN', 'MASTER_ADMIN'), subscriptionInvoice);
export default router;
