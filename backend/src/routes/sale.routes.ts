import { Router } from 'express';
import { idempotent } from '../middleware/idempotency.middleware';
import { getSales, getSaleById, createSale, saleReturn, getTodaySales, quote, cancelSale } from '../controllers/sale.controller';
import { authenticate, authorize, requireBranch, MANAGER_ROLES } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { createSaleSchema, saleReturnSchema, cancelSaleSchema } from '../schemas';
import { getSaleShare } from '../controllers/public.controller';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getSales);
router.get('/today', getTodaySales);
router.get('/:id/share', getSaleShare);
router.get('/:id', getSaleById);
router.post('/quote', validate(createSaleSchema.pick({ items: true, extraDiscount: true, customerId: true, redeemPoints: true })), quote);
router.post('/', idempotent('sale'), validate(createSaleSchema), createSale);
router.post('/:id/cancel', authorize(...MANAGER_ROLES), validate(cancelSaleSchema), cancelSale);
router.post('/return', authorize(...MANAGER_ROLES), idempotent('sale-return'), validate(saleReturnSchema), saleReturn);

export default router;
