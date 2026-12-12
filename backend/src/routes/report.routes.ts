import { Router } from 'express';
import { getProfitability, getPaymentReconciliation } from '../controllers/analytics.controller';
import {
  getSalesReport, getPurchaseReport, getStockReport, getClosingReport, saveClosing,
  getCustomerBalanceReport, getSupplierBalanceReport, getProfitLossReport, getGstReport,
} from '../controllers/report.controller';
import { getHsnReport, getScheduleRegister } from '../controllers/compliance.controller';
import { authenticate, authorize, requireBranch, MANAGER_ROLES } from '../middleware/auth.middleware';

const router = Router();

// Financial reports are for managers and admins only
router.use(authenticate, requireBranch, authorize(...MANAGER_ROLES));

router.get('/sales', getSalesReport);
router.get('/purchases', getPurchaseReport);
router.get('/stock', getStockReport);
router.get('/profit-loss', getProfitLossReport);
router.get('/profitability', getProfitability);
router.get('/payments', getPaymentReconciliation);
router.get('/gst', getGstReport);
router.get('/hsn', getHsnReport);
router.get('/schedule-register', getScheduleRegister);
router.get('/closing', getClosingReport);
router.post('/closing', saveClosing);
router.get('/customer-balances', getCustomerBalanceReport);
router.get('/supplier-balances', getSupplierBalanceReport);

export default router;
