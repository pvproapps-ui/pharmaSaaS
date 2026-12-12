import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { useAuthStore } from '@/store/auth.store';
import { AppLayout } from '@/components/layout/AppLayout';
import { LoginPage } from '@/pages/auth/LoginPage';
import { DashboardPage } from '@/pages/dashboard/DashboardPage';
import { BranchesPage } from '@/pages/branches/BranchesPage';
import { PlansPage } from '@/pages/branches/PlansPage';
import { MasterDashboardPage } from '@/pages/dashboard/MasterDashboardPage';
import { MedicinesPage } from '@/pages/inventory/MedicinesPage';
import { CustomersPage } from '@/pages/customers/CustomersPage';
import { SuppliersPage } from '@/pages/suppliers/SuppliersPage';
import { SalesPage } from '@/pages/sales/SalesPage';
import { NewSalePage } from '@/pages/sales/NewSalePage';
import { PurchasesPage } from '@/pages/purchases/PurchasesPage';
import { NewPurchasePage } from '@/pages/purchases/NewPurchasePage';
import { PurchaseDetailPage } from '@/pages/purchases/PurchaseDetailPage';
import { EmployeesPage } from '@/pages/employees/EmployeesPage';
import { SaleDetailPage } from '@/pages/sales/SaleDetailPage';
import { ReportsPage } from '@/pages/reports/ReportsPage';
import { SettingsPage } from '@/pages/settings/SettingsPage';
import { FinancePage } from '@/pages/finance/FinancePage';
import { BatchesPage } from '@/pages/inventory/BatchesPage';
import { StockAdjustmentPage } from '@/pages/inventory/StockAdjustmentPage';
import { AuditLogPage } from '@/pages/audit/AuditLogPage';
import { PurchaseOrdersPage } from '@/pages/purchases/PurchaseOrdersPage';
import { ResetPasswordPage } from '@/pages/auth/ResetPasswordPage';
import { SharedInvoicePage } from '@/pages/public/SharedInvoicePage';
import { PendingSalesPage } from '@/pages/sales/PendingSalesPage';
import { ExpiryCentrePage } from '@/pages/inventory/ExpiryCentrePage';
import { StockLedgerPage } from '@/pages/inventory/StockLedgerPage';
import { StockCountsPage } from '@/pages/inventory/StockCountsPage';
import { TransfersPage } from '@/pages/inventory/TransfersPage';
import { PurchasePlanPage } from '@/pages/purchases/PurchasePlanPage';
import { InsightsPage } from '@/pages/insights/InsightsPage';
import { BillingPage } from '@/pages/billing/BillingPage';
import { CrmPage } from '@/pages/crm/CrmPage';
import { ProductMasterPage } from '@/pages/inventory/ProductMasterPage';
import { HrPage } from '@/pages/hr/HrPage';
import { PayslipPage } from '@/pages/hr/PayslipPage';
import { Toaster } from '@/components/ui/toaster';

const PrivateRoute = ({ children }: { children: React.ReactNode }) => {
  const { isAuthenticated } = useAuthStore();
  return isAuthenticated() ? <>{children}</> : <Navigate to="/login" replace />;
};

const MasterRoute = ({ children }: { children: React.ReactNode }) => {
  const { isMasterAdmin } = useAuthStore();
  return isMasterAdmin() ? <>{children}</> : <Navigate to="/dashboard" replace />;
};

const MANAGERS = ['MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'];
const ADMINS = ['MASTER_ADMIN', 'BRANCH_ADMIN'];

/** Pages restricted by role; the API enforces the same rules */
const RoleRoute = ({ roles, children }: { roles: string[]; children: React.ReactNode }) => {
  const { user } = useAuthStore();
  return roles.includes(user?.role || '') ? <>{children}</> : <Navigate to="/dashboard" replace />;
};

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/reset-password" element={<ResetPasswordPage />} />
        <Route path="/i/:token" element={<SharedInvoicePage />} />
        {/* Standalone so it prints without the app chrome */}
        <Route path="/hr/payslips/:id" element={<PrivateRoute><PayslipPage /></PrivateRoute>} />
        <Route
          path="/"
          element={
            <PrivateRoute>
              <AppLayout />
            </PrivateRoute>
          }
        >
          {/* Master admin default */}
          <Route index element={<RootRedirect />} />

          {/* Branch dashboard */}
          <Route path="dashboard" element={<DashboardPage />} />

          {/* Master admin routes */}
          <Route
            path="master-dashboard"
            element={
              <MasterRoute>
                <MasterDashboardPage />
              </MasterRoute>
            }
          />
          <Route
            path="branches"
            element={
              <MasterRoute>
                <BranchesPage />
              </MasterRoute>
            }
          />
          <Route
            path="billing/plans"
            element={
              <MasterRoute>
                <PlansPage />
              </MasterRoute>
            }
          />

          {/* Branch routes */}
          <Route path="inventory" element={<MedicinesPage />} />
          <Route path="customers" element={<CustomersPage />} />
          <Route path="suppliers" element={<SuppliersPage />} />
          <Route path="sales" element={<SalesPage />} />
          <Route path="sales/new" element={<NewSalePage />} />
          <Route path="sales/pending" element={<RoleRoute roles={ADMINS}><PendingSalesPage /></RoleRoute>} />
          <Route path="sales/:id" element={<SaleDetailPage />} />
          <Route path="purchases" element={<RoleRoute roles={MANAGERS}><PurchasesPage /></RoleRoute>} />
          <Route path="purchases/new" element={<RoleRoute roles={MANAGERS}><NewPurchasePage /></RoleRoute>} />
          <Route path="purchases/:id/edit" element={<RoleRoute roles={MANAGERS}><NewPurchasePage /></RoleRoute>} />
          <Route path="purchases/orders" element={<RoleRoute roles={MANAGERS}><PurchaseOrdersPage /></RoleRoute>} />
          <Route path="employees" element={<RoleRoute roles={MANAGERS}><EmployeesPage /></RoleRoute>} />
          <Route path="hr" element={<HrPage />} />
          <Route path="finance" element={<RoleRoute roles={MANAGERS}><FinancePage /></RoleRoute>} />
          <Route path="inventory/batches" element={<BatchesPage />} />
          <Route path="inventory/stock-adjustments" element={<StockAdjustmentPage />} />
          <Route path="inventory/expiry" element={<RoleRoute roles={MANAGERS}><ExpiryCentrePage /></RoleRoute>} />
          <Route path="inventory/master" element={<ProductMasterPage />} />
          <Route path="inventory/ledger" element={<StockLedgerPage />} />
          <Route path="inventory/counts" element={<StockCountsPage />} />
          <Route path="inventory/transfers" element={<TransfersPage />} />
          <Route path="crm" element={<RoleRoute roles={MANAGERS}><CrmPage /></RoleRoute>} />
          <Route path="billing" element={<RoleRoute roles={['BRANCH_ADMIN']}><BillingPage /></RoleRoute>} />
          <Route path="insights" element={<RoleRoute roles={MANAGERS}><InsightsPage /></RoleRoute>} />
          <Route path="purchases/plan" element={<RoleRoute roles={MANAGERS}><PurchasePlanPage /></RoleRoute>} />
          <Route path="purchases/:id" element={<RoleRoute roles={MANAGERS}><PurchaseDetailPage /></RoleRoute>} />
          <Route path="audit-logs" element={<RoleRoute roles={MANAGERS}><AuditLogPage /></RoleRoute>} />
          <Route path="reports" element={<RoleRoute roles={MANAGERS}><ReportsPage /></RoleRoute>} />
          <Route path="settings" element={<RoleRoute roles={ADMINS}><SettingsPage /></RoleRoute>} />
        </Route>

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster />
    </BrowserRouter>
  );
}

function RootRedirect() {
  const { isMasterAdmin } = useAuthStore();
  return <Navigate to={isMasterAdmin() ? '/master-dashboard' : '/dashboard'} replace />;
}
