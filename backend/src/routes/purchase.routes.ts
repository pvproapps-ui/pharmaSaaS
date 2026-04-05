import { Router } from 'express';
import { getPurchases, getPurchaseById, createPurchase, purchaseReturn } from '../controllers/purchase.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { createPurchaseSchema } from '../schemas';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getPurchases);
router.get('/:id', getPurchaseById);
router.post('/', validate(createPurchaseSchema), createPurchase);
router.post('/return', purchaseReturn);

export default router;
