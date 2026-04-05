import { Router } from 'express';
import { getAllBranches, getBranchById, createBranch, updateBranch, deleteBranch, toggleBranchStatus, getBranchStats } from '../controllers/branch.controller';
import { authenticate, authorize } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticate);

router.get('/', authorize('MASTER_ADMIN'), getAllBranches);
router.post('/', authorize('MASTER_ADMIN'), createBranch);
router.get('/:id', getBranchById);
router.put('/:id', updateBranch);
router.delete('/:id', authorize('MASTER_ADMIN'), deleteBranch);
router.patch('/:id/toggle-status', authorize('MASTER_ADMIN'), toggleBranchStatus);
router.get('/:id/stats', getBranchStats);

export default router;
