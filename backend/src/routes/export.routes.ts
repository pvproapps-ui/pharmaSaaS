import { Router } from 'express';
import { exportSales, exportInventory, exportPurchases, exportExpiryReport } from '../controllers/export.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/sales', exportSales);
router.get('/inventory', exportInventory);
router.get('/purchases', exportPurchases);
router.get('/expiry', exportExpiryReport);

export default router;
