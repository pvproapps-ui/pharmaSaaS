import { Router } from 'express';
import { getSales, getSaleById, createSale, saleReturn, getTodaySales } from '../controllers/sale.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';
import { validate } from '../middleware/validate.middleware';
import { createSaleSchema, saleReturnSchema } from '../schemas';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/', getSales);
router.get('/today', getTodaySales);
router.get('/:id', getSaleById);
router.post('/', validate(createSaleSchema), createSale);
router.post('/return', validate(saleReturnSchema), saleReturn);

export default router;
