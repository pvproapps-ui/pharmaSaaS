import api from './client';
import { ApiResponse, Branch, Medicine, Customer, Supplier, Sale, SaleQuote, Purchase, DashboardData, BranchSettings, Bank, Rack, MedicineBatch, StockAdjustment, SalePayment, AuditLog, NotificationLog } from '@/types';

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
  forgotPassword: (email: string) => api.post('/auth/forgot-password', { email }),
  resetPassword: (token: string, newPassword: string) => api.post('/auth/reset-password', { token, newPassword }),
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
  byBarcode: (code: string) => api.get<ApiResponse<Medicine>>(`/medicines/barcode/${encodeURIComponent(code)}`),
  importTemplate: () => api.get('/medicines/import/template', { responseType: 'blob' }),
  import: (data: FormData, dryRun = false) => api.post('/medicines/import', data, { params: dryRun ? { dryRun: true } : {}, headers: { 'Content-Type': 'multipart/form-data' } }),
};

// ─── Batches ──────────────────────────────────────────────────────────────────
export const batchApi = {
  getAll: (params?: Record<string, unknown>) => api.get<ApiResponse<MedicineBatch[]>>('/batches', { params }),
  getByMedicine: (medicineId: string, params?: Record<string, unknown>) =>
    api.get<ApiResponse<MedicineBatch[]>>(`/batches/medicine/${medicineId}`, { params }),
  getById: (id: string) => api.get<ApiResponse<MedicineBatch>>(`/batches/${id}`),
  getExpirySummary: () => api.get('/batches/expiry-summary'),
  writeOff: (id: string, reason = 'Expired') => api.post(`/batches/${id}/write-off`, { reason }),
  writeOffAllExpired: () => api.post('/batches/write-off-expired'),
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
  create: (data: Record<string, unknown>, idempotencyKey?: string) =>
    api.post<ApiResponse<Sale>>('/sales', data, idempotencyKey ? { headers: { 'Idempotency-Key': idempotencyKey } } : undefined),
  quote: (data: Record<string, unknown>) => api.post<ApiResponse<SaleQuote>>('/sales/quote', data),
  processReturn: (data: Record<string, unknown>) => api.post('/sales/return', data),
  cancel: (id: string, reason: string) => api.post(`/sales/${id}/cancel`, { reason }),
  share: (id: string) => api.get<ApiResponse<{ url: string; message: string; phone: string | null }>>(`/sales/${id}/share`),
};

// ─── Purchases ────────────────────────────────────────────────────────────────
export const purchaseApi = {
  getAll: (params?: Record<string, unknown>) => api.get<ApiResponse<Purchase[]>>('/purchases', { params }),
  getById: (id: string) => api.get<ApiResponse<Purchase>>(`/purchases/${id}`),
  create: (data: Record<string, unknown>) => api.post<ApiResponse<Purchase>>('/purchases', data),
  /** Correct a saved invoice: lines carry historyId; lines left out are removed */
  update: (id: string, data: Record<string, unknown>) => api.put<ApiResponse<Purchase>>(`/purchases/${id}`, data),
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
  getHsn: (params?: Record<string, unknown>) => api.get('/reports/hsn', { params }),
  getScheduleRegister: (params?: Record<string, unknown>) => api.get('/reports/schedule-register', { params }),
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
  gstr1: (params?: Record<string, unknown>) =>
    api.get('/export/gstr1', { params, responseType: 'blob' }),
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
  updateDoctor: (id: string, data: Record<string, unknown>) => api.put(`/settings/doctors/${id}`, data),
  deleteDoctor: (id: string) => api.delete(`/settings/doctors/${id}`),
  getEmergencyContacts: (type?: string) => api.get('/settings/emergency-contacts', { params: { type } }),
  createEmergencyContact: (data: Record<string, unknown>) => api.post('/settings/emergency-contacts', data),
  updateEmergencyContact: (id: string, data: Record<string, unknown>) => api.put(`/settings/emergency-contacts/${id}`, data),
  deleteEmergencyContact: (id: string) => api.delete(`/settings/emergency-contacts/${id}`),
};

// ─── Expenses ─────────────────────────────────────────────────────────────────
export const expenseApi = {
  getAll: (params?: Record<string, unknown>) => api.get('/expenses', { params }),
  create: (data: Record<string, unknown>) => api.post('/expenses', data),
  delete: (id: string) => api.delete(`/expenses/${id}`),
};

// ─── Purchase orders ──────────────────────────────────────────────────────────
export const purchaseOrderApi = {
  getAll: (params?: Record<string, unknown>) => api.get('/purchase-orders', { params }),
  getById: (id: string) => api.get(`/purchase-orders/${id}`),
  suggestions: () => api.get('/purchase-orders/suggestions'),
  create: (data: Record<string, unknown>) => api.post('/purchase-orders', data),
  setStatus: (id: string, status: 'SENT' | 'CANCELLED') => api.patch(`/purchase-orders/${id}/status`, { status }),
};

// ─── Quick sale notes (voice) ─────────────────────────────────────────────────
export const pendingSaleApi = {
  parse: (text: string) => api.post('/pending-sales/parse', { text }),
  create: (data: Record<string, unknown>) => api.post('/pending-sales', data),
  getAll: (status = 'PENDING') => api.get('/pending-sales', { params: { status } }),
  count: () => api.get('/pending-sales/count'),
  update: (id: string, data: Record<string, unknown>) => api.put(`/pending-sales/${id}`, data),
  confirm: (id: string, paymentMode?: string) => api.post(`/pending-sales/${id}/confirm`, { paymentMode }),
  confirmAll: (ids?: string[], paymentMode?: string) => api.post('/pending-sales/confirm-all', { ids, paymentMode }),
  discard: (id: string, reason?: string) => api.post(`/pending-sales/${id}/discard`, { reason }),
};

// ─── Inventory ledger, counts, transfers ──────────────────────────────────────
export const inventoryApi = {
  movements: (params?: Record<string, unknown>) => api.get('/inventory/movements', { params }),
  reconcile: () => api.get('/inventory/reconcile'),
  valuation: () => api.get('/inventory/valuation'),
  setBatchStatus: (id: string, status: string, reason?: string) => api.patch(`/batches/${id}/status`, { status, reason }),
  recall: (data: { batchNo: string; reason: string; medicineId?: string }) => api.post('/batches/recall', data),
};

export const stockCountApi = {
  getAll: () => api.get('/stock-counts'),
  getById: (id: string) => api.get(`/stock-counts/${id}`),
  create: (data: Record<string, unknown>) => api.post('/stock-counts', data),
  saveItems: (id: string, items: { id: string; countedQty: number | null }[]) => api.put(`/stock-counts/${id}/items`, { items }),
  post: (id: string) => api.post(`/stock-counts/${id}/post`),
  cancel: (id: string) => api.post(`/stock-counts/${id}/cancel`),
};

export const transferApi = {
  targets: () => api.get('/transfers/targets'),
  getAll: (direction?: 'in' | 'out') => api.get('/transfers', { params: { direction } }),
  create: (data: Record<string, unknown>, idempotencyKey: string) => api.post('/transfers', data, { headers: { 'Idempotency-Key': idempotencyKey } }),
  receive: (id: string) => api.post(`/transfers/${id}/receive`),
  cancel: (id: string) => api.post(`/transfers/${id}/cancel`),
};

export const organizationApi = {
  getAll: () => api.get('/organizations'),
  create: (data: { name: string; branchIds: string[] }) => api.post('/organizations', data),
  update: (id: string, data: { name?: string; branchIds?: string[] }) => api.put(`/organizations/${id}`, data),
  summary: (params?: Record<string, unknown>) => api.get('/organizations/summary', { params }),
};

// ─── Expiry, planning, analytics, shifts ──────────────────────────────────────
export const expiryApi = {
  overview: (horizon = 90) => api.get('/expiry/overview', { params: { horizon } }),
};

export const planningApi = {
  get: (budget?: number | null) => api.get('/purchase-plan', { params: budget != null ? { budget } : {} }),
};

export const analyticsApi = {
  profitability: (params: Record<string, unknown>) => api.get('/reports/profitability', { params }),
  payments: (params?: Record<string, unknown>) => api.get('/reports/payments', { params }),
};

export const shiftApi = {
  current: () => api.get('/shifts/current'),
  getAll: (params?: Record<string, unknown>) => api.get('/shifts', { params }),
  open: (openingCash: number | null, fromShiftId?: string) => api.post('/shifts/open', { ...(openingCash == null ? {} : { openingCash }), ...(fromShiftId ? { fromShiftId } : {}) }),
  close: (id: string, countedCash: number, notes?: string, handover?: { handoverToId: string; handoverAmount: number }) => api.post(`/shifts/${id}/close`, { countedCash, notes, ...(handover ?? {}) }),
  handovers: () => api.get('/shifts/handovers'),
  handoverCandidates: () => api.get('/shifts/handover-candidates'),
  acknowledge: (id: string, receivedAmount: number, notes?: string) => api.post(`/shifts/${id}/acknowledge`, { receivedAmount, notes }),
};

// ─── Insights & assistant ─────────────────────────────────────────────────────
export const insightApi = {
  getAll: (status = 'OPEN') => api.get('/insights', { params: { status } }),
  refresh: () => api.post('/insights/refresh'),
  update: (id: string, status: string, note?: string) => api.patch(`/insights/${id}`, { status, note }),
};

export const assistantApi = {
  status: () => api.get('/assistant/status'),
  ask: (question: string, history: { role: 'user' | 'assistant'; content: string }[]) => api.post('/assistant/ask', { question, history }, { timeout: 120_000 }),
};

// ─── Billing (own subscription), CRM, procurement, imports ────────────────────
export const billingApi = {
  status: () => api.get('/billing'),
  checkout: (planId: string, interval: 'MONTHLY' | 'YEARLY') => api.post('/billing/checkout', { planId, interval }),
  verify: (data: Record<string, string>) => api.post('/billing/verify', data),
  invoice: (id: string) => api.get(`/billing/invoices/${id}`),
};

export const crmApi = {
  setConsent: (customerId: string, data: { whatsappOptIn?: boolean; smsOptIn?: boolean; marketingOptIn?: boolean; source?: string }) => api.put(`/crm/customers/${customerId}/consent`, data),
  history: (customerId: string) => api.get(`/crm/customers/${customerId}/history`),
  dueRefills: (days = 3) => api.get('/crm/refills/due', { params: { days } }),
  createRefill: (data: { customerId: string; medicineId: string; intervalDays: number; firstDue?: string }) => api.post('/crm/refills', data),
  stopRefill: (id: string) => api.delete(`/crm/refills/${id}`),
  logMessage: (data: { customerId?: string | null; purpose: string; body: string; refId?: string; channel?: string }) => api.post('/crm/messages', data),
  summary: () => api.get('/crm/summary'),
};

export const procurementApi = {
  supplierPerformance: (supplierId: string) => api.get(`/suppliers/${supplierId}/performance`),
  priceHistory: (medicineId: string) => api.get(`/medicines/${medicineId}/price-history`),
  scans: () => api.get('/purchases/scans'),
  scanFileUrl: (id: string) => `/purchases/scans/${id}/file`,
};

export const importApi = {
  contacts: (kind: 'suppliers' | 'customers', file: File, dryRun: boolean) => {
    const fd = new FormData(); fd.append('file', file);
    return api.post(`/${kind}/import`, fd, { params: { dryRun: dryRun || undefined }, headers: { 'Content-Type': 'multipart/form-data' } });
  },
};

// ─── Universal catalogue & Product Master ─────────────────────────────────────
export const catalogApi = {
  molecules: (search: string) => api.get('/catalog/molecules', { params: { search } }),
  compositions: (search: string) => api.get('/catalog/compositions', { params: { search } }),
  createComposition: (parts: { moleculeId?: string; name?: string; strength?: string }[]) => api.post('/catalog/compositions', { parts }),
  products: (params: Record<string, unknown>) => api.get('/catalog/products', { params }),
  createProduct: (data: Record<string, unknown>) => api.post('/catalog/products', data),
  updateProduct: (id: string, data: Record<string, unknown>) => api.put(`/catalog/products/${id}`, data),
  importProducts: (file: File, dryRun: boolean) => { const fd = new FormData(); fd.append('file', file); return api.post('/catalog/products/import', fd, { params: { dryRun: dryRun || undefined }, headers: { 'Content-Type': 'multipart/form-data' } }); },
  adopt: (productIds: string[]) => api.post('/catalog/adopt', { productIds }),
  unlinked: () => api.get('/catalog/unlinked'),
  link: (links: { medicineId: string; compositionId?: string; parts?: { name?: string; strength?: string }[] }[]) => api.post('/catalog/link', { links }),
};

export const nationalDrugApi = {
  search: (search: string, offset = 0) => api.get('/catalog/national', { params: { search, offset } }),
  import: (sctIds: string[], addToMyList: boolean) => api.post('/catalog/national/import', { sctIds, addToMyList }),
};

// ─── Day book (day start / day close) ─────────────────────────────────────────
export const dayBookApi = {
  current: () => api.get('/day-book/current'),
  start: (data: { openingBalance?: number; notes?: string }) => api.post('/day-book/start', data),
  get: (id: string) => api.get(`/day-book/${id}`),
  close: (id: string, data: { actualClosing?: number | null; notes?: string }) => api.post(`/day-book/${id}/close`, data),
  reopen: (id: string, reason: string) => api.post(`/day-book/${id}/reopen`, { reason }),
  list: (params?: Record<string, unknown>) => api.get('/day-book', { params }),
};

// ─── HR & payroll ─────────────────────────────────────────────────────────────
export const hrApi = {
  me: (month?: string) => api.get('/hr/me', { params: month ? { month } : {} }),
  checkIn: () => api.post('/hr/me/check-in'),
  checkOut: () => api.post('/hr/me/check-out'),
  payslip: (id: string) => api.get(`/hr/payslips/${id}`),
  dayAttendance: (date?: string) => api.get('/hr/attendance', { params: date ? { date } : {} }),
  monthAttendance: (month: string) => api.get('/hr/attendance/month', { params: { month } }),
  markAttendance: (date: string, entries: { userId: string; status: string; notes?: string }[]) => api.put('/hr/attendance', { date, entries }),
  employees: () => api.get('/hr/employees'),
  saveProfile: (userId: string, data: Record<string, unknown>) => api.put(`/hr/employees/${userId}/profile`, data),
  advances: (status?: string) => api.get('/hr/advances', { params: status ? { status } : {} }),
  createAdvance: (data: Record<string, unknown>) => api.post('/hr/advances', data),
  deleteAdvance: (id: string) => api.delete(`/hr/advances/${id}`),
  adjustments: (month: string) => api.get('/hr/adjustments', { params: { month } }),
  createAdjustment: (data: Record<string, unknown>) => api.post('/hr/adjustments', data),
  deleteAdjustment: (id: string) => api.delete(`/hr/adjustments/${id}`),
  payroll: (month: string) => api.get('/hr/payroll', { params: { month } }),
  generate: (month: string, unmarkedAs: 'PRESENT' | 'ABSENT') => api.post('/hr/payroll/generate', { month, unmarkedAs }),
  finalize: (id: string) => api.post(`/hr/payslips/${id}/finalize`),
  revert: (id: string) => api.post(`/hr/payslips/${id}/revert`),
  pay: (id: string, mode: string, reference?: string) => api.post(`/hr/payslips/${id}/pay`, { mode, reference }),
  deletePayslip: (id: string) => api.delete(`/hr/payslips/${id}`),
};
