import { Router } from 'express';
import { exportSales, exportInventory, exportPurchases, exportExpiryReport } from '../controllers/export.controller';
import { exportGstr1 } from '../controllers/compliance.controller';
import { authenticate, authorize, requireBranch, MANAGER_ROLES } from '../middleware/auth.middleware';

const router = Router();

router.use(authenticate, requireBranch, authorize(...MANAGER_ROLES));

router.get('/sales', exportSales);
router.get('/inventory', exportInventory);
router.get('/purchases', exportPurchases);
router.get('/expiry', exportExpiryReport);
router.get('/gstr1', exportGstr1);

export default router;
