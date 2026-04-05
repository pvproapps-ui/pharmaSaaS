import { Router } from 'express';
import { getBatchesByMedicine, getAllBatches, getBatchById, getBatchExpirySummary } from '../controllers/batch.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getAllBatches);
router.get('/expiry-summary', getBatchExpirySummary);
router.get('/medicine/:medicineId', getBatchesByMedicine);
router.get('/:id', getBatchById);

export default router;
