import { Router } from 'express';
import { exportBackup } from '../controllers/backup.controller';
import { authenticate, authorize, requireBranch } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/export', authorize('MASTER_ADMIN', 'BRANCH_ADMIN'), exportBackup);

export default router;
