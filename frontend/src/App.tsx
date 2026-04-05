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
import { EmployeesPage } from '@/pages/employees/EmployeesPage';
import { SaleDetailPage } from '@/pages/sales/SaleDetailPage';
import { ReportsPage } from '@/pages/reports/ReportsPage';
import { SettingsPage } from '@/pages/settings/SettingsPage';
import { FinancePage } from '@/pages/finance/FinancePage';
import { BatchesPage } from '@/pages/inventory/BatchesPage';
import { StockAdjustmentPage } from '@/pages/inventory/StockAdjustmentPage';
import { AuditLogPage } from '@/pages/audit/AuditLogPage';
import { Toaster } from '@/components/ui/toaster';

const PrivateRoute = ({ children }: { children: React.ReactNode }) => {
  const { isAuthenticated } = useAuthStore();
  return isAuthenticated() ? <>{children}</> : <Navigate to="/login" replace />;
};

const MasterRoute = ({ children }: { children: React.ReactNode }) => {
  const { isMasterAdmin } = useAuthStore();
  return isMasterAdmin() ? <>{children}</> : <Navigate to="/dashboard" replace />;
};

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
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
          <Route path="sales/:id" element={<SaleDetailPage />} />
          <Route path="purchases" element={<PurchasesPage />} />
          <Route path="purchases/new" element={<NewPurchasePage />} />
          <Route path="employees" element={<EmployeesPage />} />
          <Route path="finance" element={<FinancePage />} />
          <Route path="inventory/batches" element={<BatchesPage />} />
          <Route path="inventory/stock-adjustments" element={<StockAdjustmentPage />} />
          <Route path="audit-logs" element={<AuditLogPage />} />
          <Route path="reports" element={<ReportsPage />} />
          <Route path="settings" element={<SettingsPage />} />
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
