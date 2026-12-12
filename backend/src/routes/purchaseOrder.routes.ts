import { Router } from 'express';
import { getPurchaseOrders, getPurchaseOrder, createPurchaseOrder, updatePurchaseOrderStatus, getReorderSuggestions } from '../controllers/purchaseOrder.controller';
import { authenticate, authorize, requireBranch, MANAGER_ROLES } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { purchaseOrderSchema, purchaseOrderStatusSchema } from '../schemas';

const router = Router();

router.use(authenticate, requireBranch, authorize(...MANAGER_ROLES));

router.get('/', getPurchaseOrders);
router.get('/suggestions', getReorderSuggestions);
router.get('/:id', getPurchaseOrder);
router.post('/', validate(purchaseOrderSchema), createPurchaseOrder);
router.patch('/:id/status', validate(purchaseOrderStatusSchema), updatePurchaseOrderStatus);

export default router;
