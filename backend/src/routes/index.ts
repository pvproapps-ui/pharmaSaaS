import { Router } from 'express';
import authRoutes from './auth.routes';
import branchRoutes from './branch.routes';
import dashboardRoutes from './dashboard.routes';
import medicineRoutes from './medicine.routes';
import customerRoutes from './customer.routes';
import supplierRoutes from './supplier.routes';
import saleRoutes from './sale.routes';
import purchaseRoutes from './purchase.routes';
import employeeRoutes from './employee.routes';
import reportRoutes from './report.routes';
import settingsRoutes from './settings.routes';
import subscriptionRoutes from './subscription.routes';
import batchRoutes from './batch.routes';
import stockAdjustmentRoutes from './stockAdjustment.routes';
import auditLogRoutes from './auditLog.routes';
import salePaymentRoutes from './salePayment.routes';
import exportRoutes from './export.routes';
import notificationRoutes from './notification.routes';
import backupRoutes from './backup.routes';
import { authenticate } from '../middleware/auth.middleware';
import { requireActiveSubscription } from '../middleware/subscription.middleware';
import { generateBarcode } from '../controllers/medicine.controller';
import expenseRoutes from './expense.routes';
import purchaseOrderRoutes from './purchaseOrder.routes';
import pendingSaleRoutes from './pendingSale.routes';
import publicRoutes from './public.routes';
import organizationRoutes from './organization.routes';
import { expiryRouter, planningRouter, shiftRouter } from './analytics.routes';
import { insightRouter, assistantRouter } from './insight.routes';
import crmRoutes from './crm.routes';
import billingRoutes from './billing.routes';
import catalogRoutes from './catalog.routes';
import { inventoryRouter, stockCountRouter, transferRouter } from './inventory.routes';
import dayBookRoutes from './dayBook.routes';
import hrRoutes from './hr.routes';

export const apiRouter = Router();

// Public routes
apiRouter.use('/auth', authRoutes);
apiRouter.use('/public', publicRoutes);

// Authenticated but no subscription gate
apiRouter.use('/branches', branchRoutes);
apiRouter.use('/dashboard', dashboardRoutes);
apiRouter.use('/subscriptions', subscriptionRoutes);
apiRouter.use('/settings', settingsRoutes);
apiRouter.use('/audit-logs', auditLogRoutes);
apiRouter.use('/notifications', notificationRoutes);
apiRouter.use('/organizations', organizationRoutes);
apiRouter.use('/billing', billingRoutes);
apiRouter.use('/catalog', catalogRoutes);

// Barcode: authenticated + branch-scoped (not public anymore)
apiRouter.get('/medicines/:id/barcode', authenticate, generateBarcode);

// All data routes require auth + active subscription
const dataMiddleware = [authenticate, requireActiveSubscription];
apiRouter.use('/medicines', ...dataMiddleware, medicineRoutes);
apiRouter.use('/batches', ...dataMiddleware, batchRoutes);
apiRouter.use('/stock-adjustments', ...dataMiddleware, stockAdjustmentRoutes);
apiRouter.use('/customers', ...dataMiddleware, customerRoutes);
apiRouter.use('/sale-payments', ...dataMiddleware, salePaymentRoutes);
apiRouter.use('/suppliers', ...dataMiddleware, supplierRoutes);
apiRouter.use('/sales', ...dataMiddleware, saleRoutes);
apiRouter.use('/purchases', ...dataMiddleware, purchaseRoutes);
apiRouter.use('/employees', ...dataMiddleware, employeeRoutes);
apiRouter.use('/reports', ...dataMiddleware, reportRoutes);
apiRouter.use('/export', ...dataMiddleware, exportRoutes);
apiRouter.use('/backup', ...dataMiddleware, backupRoutes);
apiRouter.use('/expenses', ...dataMiddleware, expenseRoutes);
apiRouter.use('/purchase-orders', ...dataMiddleware, purchaseOrderRoutes);
apiRouter.use('/pending-sales', ...dataMiddleware, pendingSaleRoutes);
apiRouter.use('/inventory', ...dataMiddleware, inventoryRouter);
apiRouter.use('/stock-counts', ...dataMiddleware, stockCountRouter);
apiRouter.use('/transfers', ...dataMiddleware, transferRouter);
apiRouter.use('/expiry', ...dataMiddleware, expiryRouter);
apiRouter.use('/purchase-plan', ...dataMiddleware, planningRouter);
apiRouter.use('/shifts', ...dataMiddleware, shiftRouter);
apiRouter.use('/day-book', ...dataMiddleware, dayBookRoutes);
apiRouter.use('/hr', ...dataMiddleware, hrRoutes);
apiRouter.use('/insights', ...dataMiddleware, insightRouter);
apiRouter.use('/assistant', ...dataMiddleware, assistantRouter);
apiRouter.use('/crm', ...dataMiddleware, crmRoutes);
