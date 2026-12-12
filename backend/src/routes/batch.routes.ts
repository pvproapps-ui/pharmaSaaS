import { Router } from 'express';
import { setBatchStatus, recallByBatchNo } from '../controllers/inventory.controller';
import { getBatchesByMedicine, getAllBatches, getBatchById, getBatchExpirySummary, writeOff, writeOffAllExpired } from '../controllers/batch.controller';
import { authenticate, authorize, requireBranch, MANAGER_ROLES } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getAllBatches);
router.get('/expiry-summary', getBatchExpirySummary);
router.get('/medicine/:medicineId', getBatchesByMedicine);
router.post('/write-off-expired', authorize(...MANAGER_ROLES), writeOffAllExpired);
router.post('/recall', authorize(...MANAGER_ROLES), recallByBatchNo);
router.patch('/:id/status', authorize(...MANAGER_ROLES), setBatchStatus);
router.get('/:id', getBatchById);
router.post('/:id/write-off', authorize(...MANAGER_ROLES), writeOff);

export default router;
