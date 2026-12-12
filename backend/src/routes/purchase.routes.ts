import { Router } from 'express';
import { idempotent } from '../middleware/idempotency.middleware';
import { getPurchases, getPurchaseById, createPurchase, updatePurchase, purchaseReturn } from '../controllers/purchase.controller';
import { authenticate, authorize, requireBranch, MANAGER_ROLES } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { createPurchaseSchema, updatePurchaseSchema, purchaseReturnSchema } from '../schemas';
import { uploadBill } from '../middleware/upload.middleware';
import { scanBill, scanStatus, listScans, scanFile } from '../controllers/billScan.controller';

const router = Router();

router.use(authenticate, requireBranch, authorize(...MANAGER_ROLES));

router.get('/scan-bill/status', scanStatus);
router.get('/scans', listScans);
router.get('/scans/:id/file', scanFile);
// Free reading for every plan; the paid AI reader is used only when the plan includes it
router.post('/scan-bill', uploadBill.single('bill'), scanBill);
router.get('/', getPurchases);
router.get('/:id', getPurchaseById);
router.post('/', idempotent('purchase'), validate(createPurchaseSchema), createPurchase);
router.put('/:id', validate(updatePurchaseSchema), updatePurchase);
router.post('/return', idempotent('purchase-return'), validate(purchaseReturnSchema), purchaseReturn);

export default router;
