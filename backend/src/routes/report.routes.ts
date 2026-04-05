import { Router } from 'express';
import {
  getSalesReport, getPurchaseReport, getStockReport, getClosingReport, saveClosing,
  getCustomerBalanceReport, getSupplierBalanceReport, getProfitLossReport, getGstReport,
} from '../controllers/report.controller';
import { authenticate, requireBranch } from '../middleware/auth.middleware';

const router = Router();
router.use(authenticate, requireBranch);

router.get('/sales', getSalesReport);
router.get('/purchases', getPurchaseReport);
router.get('/stock', getStockReport);
router.get('/profit-loss', getProfitLossReport);
router.get('/gst', getGstReport);
router.get('/closing', getClosingReport);
router.post('/closing', saveClosing);
router.get('/customer-balances', getCustomerBalanceReport);
router.get('/supplier-balances', getSupplierBalanceReport);

export default router;
