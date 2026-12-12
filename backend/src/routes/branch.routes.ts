import { Router } from 'express';
import { getAllBranches, getBranchById, createBranch, updateBranch, deleteBranch, toggleBranchStatus, getBranchStats } from '../controllers/branch.controller';
import { authenticate, authorize, requireOwnBranchParam, ADMIN_ROLES, MANAGER_ROLES } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { createBranchSchema } from '../schemas';

const router = Router();

router.use(authenticate);

router.get('/', authorize('MASTER_ADMIN'), getAllBranches);
router.post('/', authorize('MASTER_ADMIN'), validate(createBranchSchema), createBranch);
router.get('/:id', requireOwnBranchParam('id'), getBranchById);
router.put('/:id', authorize(...ADMIN_ROLES), requireOwnBranchParam('id'), updateBranch);
router.delete('/:id', authorize('MASTER_ADMIN'), deleteBranch);
router.patch('/:id/toggle-status', authorize('MASTER_ADMIN'), toggleBranchStatus);
router.get('/:id/stats', authorize(...MANAGER_ROLES), requireOwnBranchParam('id'), getBranchStats);

export default router;
