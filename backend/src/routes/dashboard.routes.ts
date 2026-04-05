import { Router } from 'express';
import { getDashboard, getMasterDashboard } from '../controllers/dashboard.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate);
router.get('/', requireBranch, getDashboard);
router.get('/master', getMasterDashboard);

export default router;
