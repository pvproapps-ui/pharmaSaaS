import api from './client';
import { ApiResponse, Branch, Medicine, Customer, Supplier, Sale, Purchase, DashboardData, BranchSettings, Bank, Rack, MedicineBatch, StockAdjustment, SalePayment, AuditLog, NotificationLog } from '@/types';

// ─── Branches ─────────────────────────────────────────────────────────────────
export const branchApi = {
  getAll: () => api.get<ApiResponse<Branch[]>>('/branches'),
  getById: (id: string) => api.get<ApiResponse<Branch>>(`/branches/${id}`),
  create: (data: Record<string, unknown>) => api.post<ApiResponse<Branch>>('/branches', data),
  update: (id: string, data: Record<string, unknown>) => api.put<ApiResponse<Branch>>(`/branches/${id}`, data),
  delete: (id: string) => api.delete(`/branches/${id}`),
  toggleStatus: (id: string) => api.patch(`/branches/${id}/toggle-status`),
  getStats: (id: string) => api.get(`/branches/${id}/stats`),
};

// ─── Subscriptions ────────────────────────────────────────────────────────────
export const subscriptionApi = {
  getPlans: () => api.get('/subscriptions/plans'),
  createPlan: (data: Record<string, unknown>) => api.post('/subscriptions/plans', data),
  updatePlan: (id: string, data: Record<string, unknown>) => api.put(`/subscriptions/plans/${id}`, data),
  togglePlan: (id: string) => api.patch(`/subscriptions/plans/${id}/toggle`),
  getExpiring: () => api.get('/subscriptions/expiring'),
  getBranchSubscription: (branchId: string) => api.get(`/subscriptions/branch/${branchId}`),
  createSubscription: (branchId: string, data: Record<string, unknown>) => api.post(`/subscriptions/branch/${branchId}`, data),
  renewSubscription: (branchId: string, data: Record<string, unknown>) => api.post(`/subscriptions/branch/${branchId}/renew`, data),
  updateStatus: (id: string, status: string) => api.patch(`/subscriptions/${id}/status`, { status }),
  getReferrals: () => api.get('/subscriptions/referrals'),
  createReferral: (data: Record<string, unknown>) => api.post('/subscriptions/referrals', data),
  getBranchReferrals: (branchId: string) => api.get(`/subscriptions/referrals/branch/${branchId}`),
};

// ─── Auth ─────────────────────────────────────────────────────────────────────
export const authApi = {
  getMe: () => api.get('/auth/me'),
};

// ─── Dashboard ────────────────────────────────────────────────────────────────
export const dashboardApi = {
  get: () => api.get<ApiResponse<DashboardData>>('/dashboard'),
  getMaster: () => api.get('/dashboard/master'),
};

// ─── Medicines ────────────────────────────────────────────────────────────────
export const medicineApi = {
  getAll: (params?: Record<string, unknown>) => api.get<ApiResponse<Medicine[]>>('/medicines', { params }),
  getById: (id: string) => api.get<ApiResponse<Medicine>>(`/medicines/${id}`),
  getStockSummary: () => api.get('/medicines/stock-summary'),
  create: (data: FormData) => api.post<ApiResponse<Medicine>>('/medicines', data, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update: (id: string, data: FormData) => api.put<ApiResponse<Medicine>>(`/medicines/${id}`, data, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete: (id: string) => api.delete(`/medicines/${id}`),
  getBarcodeUrl: (id: string) => `/api/medicines/${id}/barcode`,
};

// ─── Batches ──────────────────────────────────────────────────────────────────
export const batchApi = {
  getAll: (params?: Record<string, unknown>) => api.get<ApiResponse<MedicineBatch[]>>('/batches', { params }),
  getByMedicine: (medicineId: string, params?: Record<string, unknown>) =>
    api.get<ApiResponse<MedicineBatch[]>>(`/batches/medicine/${medicineId}`, { params }),
  getById: (id: string) => api.get<ApiResponse<MedicineBatch>>(`/batches/${id}`),
  getExpirySummary: () => api.get('/batches/expiry-summary'),
};

// ─── Stock Adjustments ────────────────────────────────────────────────────────
export const stockAdjustmentApi = {
  getAll: (params?: Record<string, unknown>) => api.get<ApiResponse<StockAdjustment[]>>('/stock-adjustments', { params }),
  create: (data: Record<string, unknown>) => api.post<ApiResponse<StockAdjustment>>('/stock-adjustments', data),
};

// ─── Customers ────────────────────────────────────────────────────────────────
export const customerApi = {
  getAll: (params?: Record<string, unknown>) => api.get<ApiResponse<Customer[]>>('/customers', { params }),
  getById: (id: string) => api.get<ApiResponse<Customer>>(`/customers/${id}`),
  getLedger: (id: string) => api.get(`/customers/${id}/ledger`),
  create: (data: FormData) => api.post<ApiResponse<Customer>>('/customers', data, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update: (id: string, data: FormData) => api.put<ApiResponse<Customer>>(`/customers/${id}`, data, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete: (id: string) => api.delete(`/customers/${id}`),
};

// ─── Sale Payments (credit settlement) ───────────────────────────────────────
export const salePaymentApi = {
  collect: (data: Record<string, unknown>) => api.post<ApiResponse<SalePayment>>('/sale-payments', data),
  getByCustomer: (customerId: string, params?: Record<string, unknown>) =>
    api.get<ApiResponse<SalePayment[]>>(`/sale-payments/customer/${customerId}`, { params }),
  getPendingCredits: () => api.get<ApiResponse<Customer[]>>('/sale-payments/pending-credits'),
};

// ─── Suppliers ────────────────────────────────────────────────────────────────
export const supplierApi = {
  getAll: (params?: Record<string, unknown>) => api.get<ApiResponse<Supplier[]>>('/suppliers', { params }),
  getById: (id: string) => api.get<ApiResponse<Supplier>>(`/suppliers/${id}`),
  getLedger: (id: string) => api.get(`/suppliers/${id}/ledger`),
  create: (data: FormData) => api.post<ApiResponse<Supplier>>('/suppliers', data, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update: (id: string, data: FormData) => api.put<ApiResponse<Supplier>>(`/suppliers/${id}`, data, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete: (id: string) => api.delete(`/suppliers/${id}`),
  makePayment: (data: Record<string, unknown>) => api.post('/suppliers/payment', data),
};

// ─── Sales ────────────────────────────────────────────────────────────────────
export const saleApi = {
  getAll: (params?: Record<string, unknown>) => api.get<ApiResponse<Sale[]>>('/sales', { params }),
  getById: (id: string) => api.get<ApiResponse<Sale>>(`/sales/${id}`),
  getToday: () => api.get('/sales/today'),
  create: (data: Record<string, unknown>) => api.post<ApiResponse<Sale>>('/sales', data),
  processReturn: (data: Record<string, unknown>) => api.post('/sales/return', data),
};

// ─── Purchases ────────────────────────────────────────────────────────────────
export const purchaseApi = {
  getAll: (params?: Record<string, unknown>) => api.get<ApiResponse<Purchase[]>>('/purchases', { params }),
  getById: (id: string) => api.get<ApiResponse<Purchase>>(`/purchases/${id}`),
  create: (data: Record<string, unknown>) => api.post<ApiResponse<Purchase>>('/purchases', data),
  processReturn: (data: Record<string, unknown>) => api.post('/purchases/return', data),
};

// ─── Employees ────────────────────────────────────────────────────────────────
export const employeeApi = {
  getAll: (params?: Record<string, unknown>) => api.get('/employees', { params }),
  getById: (id: string) => api.get(`/employees/${id}`),
  create: (data: FormData) => api.post('/employees', data, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update: (id: string, data: FormData) => api.put(`/employees/${id}`, data, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete: (id: string) => api.delete(`/employees/${id}`),
  resetPassword: (id: string, newPassword: string) => api.patch(`/employees/${id}/reset-password`, { newPassword }),
  toggleStatus: (id: string) => api.patch(`/employees/${id}/toggle-status`),
  getLoginHistory: (params?: Record<string, unknown>) => api.get('/employees/login-history', { params }),
};

// ─── Reports ──────────────────────────────────────────────────────────────────
export const reportApi = {
  getSales: (params?: Record<string, unknown>) => api.get('/reports/sales', { params }),
  getPurchases: (params?: Record<string, unknown>) => api.get('/reports/purchases', { params }),
  getStock: (params?: Record<string, unknown>) => api.get('/reports/stock', { params }),
  getProfitLoss: (params?: Record<string, unknown>) => api.get('/reports/profit-loss', { params }),
  getGst: (params?: Record<string, unknown>) => api.get('/reports/gst', { params }),
  getClosing: () => api.get('/reports/closing'),
  saveClosing: (data: Record<string, unknown>) => api.post('/reports/closing', data),
  getCustomerBalances: () => api.get('/reports/customer-balances'),
  getSupplierBalances: () => api.get('/reports/supplier-balances'),
};

// ─── Export (Excel) ───────────────────────────────────────────────────────────
export const exportApi = {
  sales: (params?: Record<string, unknown>) =>
    api.get('/export/sales', { params, responseType: 'blob' }),
  inventory: (params?: Record<string, unknown>) =>
    api.get('/export/inventory', { params, responseType: 'blob' }),
  purchases: (params?: Record<string, unknown>) =>
    api.get('/export/purchases', { params, responseType: 'blob' }),
  expiry: (params?: Record<string, unknown>) =>
    api.get('/export/expiry', { params, responseType: 'blob' }),
};

// ─── Audit Logs ───────────────────────────────────────────────────────────────
export const auditLogApi = {
  getAll: (params?: Record<string, unknown>) => api.get<ApiResponse<AuditLog[]>>('/audit-logs', { params }),
};

// ─── Notifications ────────────────────────────────────────────────────────────
export const notificationApi = {
  getAll: (params?: Record<string, unknown>) => api.get<ApiResponse<NotificationLog[]>>('/notifications', { params }),
  markRead: (id: string) => api.patch(`/notifications/${id}/read`),
  markAllRead: () => api.patch('/notifications/all/read'),
};

// ─── Backup ───────────────────────────────────────────────────────────────────
export const backupApi = {
  export: (branchId?: string) =>
    api.get('/backup/export', { params: branchId ? { branchId } : {}, responseType: 'blob' }),
};

// ─── Settings ─────────────────────────────────────────────────────────────────
export const settingsApi = {
  get: () => api.get<ApiResponse<BranchSettings>>('/settings'),
  update: (data: FormData) => api.put('/settings', data),
  getBanks: () => api.get<ApiResponse<Bank[]>>('/settings/banks'),
  createBank: (data: Record<string, unknown>) => api.post('/settings/banks', data),
  updateBank: (id: string, data: Record<string, unknown>) => api.put(`/settings/banks/${id}`, data),
  deleteBank: (id: string) => api.delete(`/settings/banks/${id}`),
  getRacks: () => api.get<ApiResponse<Rack[]>>('/settings/racks'),
  createRack: (data: Record<string, unknown>) => api.post('/settings/racks', data),
  deleteRack: (id: string) => api.delete(`/settings/racks/${id}`),
  updateReceiptSettings: (data: Record<string, unknown>) => api.put('/settings/receipt', data),
  getDoctors: () => api.get('/settings/doctors'),
  createDoctor: (data: Record<string, unknown>) => api.post('/settings/doctors', data),
  getEmergencyContacts: (type?: string) => api.get('/settings/emergency-contacts', { params: { type } }),
  createEmergencyContact: (data: Record<string, unknown>) => api.post('/settings/emergency-contacts', data),
};
