import { Router } from 'express';
import { getAdjustments, createAdjustment } from '../controllers/stockAdjustment.controller';
import { authenticate, authorize, requireBranch } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { stockAdjustmentSchema } from '../schemas';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getAdjustments);
router.post('/', authorize('MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'), validate(stockAdjustmentSchema), createAdjustment);

export default router;
