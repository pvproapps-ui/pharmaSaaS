import { Router } from 'express';
import { listOrganizations, createOrganization, updateOrganization, organizationSummary } from '../controllers/organization.controller';
import { authenticate, authorize } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);
router.get('/summary', authorize('MASTER_ADMIN', 'BRANCH_ADMIN'), organizationSummary);
router.get('/', authorize('MASTER_ADMIN'), listOrganizations);
router.post('/', authorize('MASTER_ADMIN'), createOrganization);
router.put('/:id', authorize('MASTER_ADMIN'), updateOrganization);
export default router;
