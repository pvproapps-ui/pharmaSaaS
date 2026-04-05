// ─── Auth ───────────────────────────────────────────────────────────────────
export type UserRole = 'MASTER_ADMIN' | 'BRANCH_ADMIN' | 'MANAGER' | 'SALESMAN';

export interface User {
  id: string;
  empId: string;
  name: string;
  email: string;
  role: UserRole;
  contact?: string;
  address?: string;
  image?: string;
  status: boolean;
  branchId: string | null;
  branch?: Branch | null;
}

export interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
}

// ─── Billing ─────────────────────────────────────────────────────────────────
export type PlanInterval = 'MONTHLY' | 'YEARLY';
export type SubscriptionStatus = 'ACTIVE' | 'GRACE' | 'EXPIRED' | 'SUSPENDED';
export type ReferralStatus = 'PENDING' | 'ACTIVE' | 'REDEEMED' | 'EXPIRED';

export interface SubscriptionPlan {
  id: string;
  name: string;
  description?: string | null;
  monthlyPrice: number;
  yearlyPrice: number;
  amcCharge: number;
  otcCharge: number;
  maxUsers?: number | null;
  maxMedicines?: number | null;
  features?: Record<string, boolean> | null;
  isActive: boolean;
  sortOrder: number;
}

export interface BranchSubscription {
  id: string;
  branchId: string;
  planId: string;
  interval: PlanInterval;
  status: SubscriptionStatus;
  startDate: string;
  endDate: string;
  gracePeriodDays: number;
  pricePaid: number;
  otcPaid: number;
  amcPaid: number;
  discountApplied: number;
  notes?: string | null;
  plan?: SubscriptionPlan;
  payments?: PaymentRecord[];
  createdAt?: string;
}

export interface PaymentRecord {
  id: string;
  amount: number;
  method: string;
  reference?: string | null;
  bankName?: string | null;
  paidAt: string;
  notes?: string | null;
}

export interface Referral {
  id: string;
  referrerBranchId: string;
  refereeBranchId?: string | null;
  refereeEmail?: string | null;
  referralCode: string;
  status: ReferralStatus;
  discountAmount: number;
  discountPercent?: number | null;
  expiresAt?: string | null;
  redeemedAt?: string | null;
  createdAt: string;
  referrerBranch?: { id: string; name: string; code: string };
  refereeBranch?: { id: string; name: string; code: string } | null;
}

// ─── Branch ──────────────────────────────────────────────────────────────────
export type GstType = 'NONE' | 'CGST_SGST' | 'IGST';

export interface Branch {
  id: string;
  code: string;
  name: string;
  logo?: string | null;
  address?: string | null;
  contact?: string | null;
  email?: string | null;
  currency: string;
  symbol: string;
  description?: string | null;
  isActive: boolean;
  gstNumber?: string | null;
  drugLicenseNo?: string | null;
  stateCode?: string | null;
  panNumber?: string | null;
  createdAt: string;
  subscription?: BranchSubscription | null;
  _count?: {
    users: number;
    medicines: number;
    sales: number;
    customers?: number;
    suppliers?: number;
  };
}

export interface BranchSettings {
  id: string;
  branchId: string;
  siteName: string;
  siteTitle?: string | null;
  logo?: string | null;
  description?: string | null;
  copyright?: string | null;
  contact?: string | null;
  email?: string | null;
  address?: string | null;
  currency: string;
  symbol: string;
  // GST settings
  enableGst: boolean;
  gstType: GstType;
  gstNumber?: string | null;
  gstLabel?: string | null;
  // Notification settings
  notifyLowStock: boolean;
  notifyExpiry: boolean;
  notifyExpirySoon: boolean;
  lowStockThreshold: number;
  expiryAlertDays: number;
  notifyEmail?: string | null;
  // Receipt settings
  receiptPaperSize: string;
  receiptShowLogo: boolean;
  receiptShowAddress: boolean;
  receiptShowContact: boolean;
  receiptShowEmail: boolean;
  receiptShowMRP: boolean;
  receiptShowDiscount: boolean;
  receiptShowTax: boolean;
  receiptTaxLabel?: string | null;
  receiptShowPatient: boolean;
  receiptShowDoctor: boolean;
  receiptHeaderText?: string | null;
  receiptFooterText: string;
  receiptShowSignature: boolean;
  receiptSignatureLabel: string;
  receiptCopies: number;
  receiptShowGst: boolean;
  receiptShowHsn: boolean;
  receiptShowBatchNo: boolean;
  receiptShowExpiry: boolean;
}

// ─── Medicine ────────────────────────────────────────────────────────────────
export interface Medicine {
  id: string;
  productId: string;
  branchId: string;
  supplierId?: string | null;
  rackId?: string | null;
  batchNo?: string | null;
  productName: string;
  genericName?: string | null;
  strength?: string | null;
  form?: string | null;
  boxSize?: number | null;
  tradePrice: number;
  mrp: number;
  boxPrice?: number | null;
  productDetails?: string | null;
  sideEffect?: string | null;
  expireDate?: string | null;
  instock: number;
  wDiscount?: number | null;
  productImage?: string | null;
  shortStock: number;
  favourite: boolean;
  discount?: number | null;
  saleQty: number;
  hsnCode?: string | null;
  gstRate?: number | null;
  manufacturer?: string | null;
  category?: string | null;
  createdAt: string;
  supplier?: { id: string; name: string } | null;
  rack?: Rack | null;
  batches?: MedicineBatch[];
}

// ─── Medicine Batch ───────────────────────────────────────────────────────────
export interface MedicineBatch {
  id: string;
  medicineId: string;
  branchId: string;
  purchaseId?: string | null;
  batchNo: string;
  manufacturingDate?: string | null;
  expiryDate: string;
  qty: number;
  purchasePrice: number;
  mrp: number;
  isActive: boolean;
  createdAt: string;
  medicine?: { id: string; productName: string; genericName?: string | null };
  purchase?: { id: string; invoiceNo: string; purchaseDate: string } | null;
}

// ─── Stock Adjustment ────────────────────────────────────────────────────────
export type AdjustmentType = 'ADD' | 'REMOVE';

export interface StockAdjustment {
  id: string;
  branchId: string;
  medicineId: string;
  adjustedById: string;
  type: AdjustmentType;
  qty: number;
  previousQty: number;
  newQty: number;
  reason: string;
  notes?: string | null;
  createdAt: string;
  medicine?: { id: string; productName: string; genericName?: string | null };
  adjustedBy?: { id: string; name: string };
}

// ─── Customer ────────────────────────────────────────────────────────────────
export type CustomerType = 'REGULAR' | 'WHOLESALE';

export interface Customer {
  id: string;
  customerId: string;
  branchId: string;
  name: string;
  pharmacyName?: string | null;
  email?: string | null;
  type: CustomerType;
  barcode?: string | null;
  contact?: string | null;
  address?: string | null;
  note?: string | null;
  image?: string | null;
  regularDiscount?: number | null;
  targetAmount?: number | null;
  targetDiscount?: number | null;
  createdAt: string;
  ledger?: CustomerLedger | null;
}

export interface CustomerLedger {
  id: string;
  customerId: string;
  totalBalance: number;
  totalPaid: number;
  totalDue: number;
}

// ─── Sale Payment ────────────────────────────────────────────────────────────
export type SalePaymentMode = 'CASH' | 'UPI' | 'CARD' | 'CHEQUE' | 'CREDIT' | 'MIXED';

export interface SalePayment {
  id: string;
  branchId: string;
  customerId: string;
  saleId?: string | null;
  amount: number;
  mode: SalePaymentMode;
  reference?: string | null;
  notes?: string | null;
  collectedBy: string;
  collectedAt: string;
  createdAt: string;
  collector?: { id: string; name: string };
  sale?: { id: string; invoiceNo: string } | null;
}

// ─── Supplier ────────────────────────────────────────────────────────────────
export interface Supplier {
  id: string;
  supplierId: string;
  branchId: string;
  name: string;
  email?: string | null;
  note?: string | null;
  phone?: string | null;
  address?: string | null;
  image?: string | null;
  gstNumber?: string | null;
  status: boolean;
  createdAt: string;
  ledger?: SupplierLedger | null;
}

export interface SupplierLedger {
  id: string;
  supplierId: string;
  totalAmount: number;
  totalPaid: number;
  totalDue: number;
}

// ─── Sales ───────────────────────────────────────────────────────────────────
export type PayStatus = 'PAID' | 'DUE' | 'PARTIAL';

export interface Sale {
  id: string;
  saleId: string;
  branchId: string;
  customerId?: string | null;
  invoiceNo: string;
  totalDiscount: number;
  taxableAmount: number;
  cgstAmount: number;
  sgstAmount: number;
  igstAmount: number;
  totalAmount: number;
  paidAmount: number;
  dueAmount: number;
  payStatus: PayStatus;
  paymentMode: SalePaymentMode;
  counter?: string | null;
  notes?: string | null;
  createdAt: string;
  customer?: { id: string; name: string; type: CustomerType } | null;
  user?: { id: string; name: string } | null;
  details?: SaleDetail[];
  payments?: SalePayment[];
}

export interface SaleDetail {
  id: string;
  saleId: string;
  medicineId: string;
  batchId?: string | null;
  hsnCode?: string | null;
  gstRate?: number | null;
  cgstAmount?: number | null;
  sgstAmount?: number | null;
  igstAmount?: number | null;
  cartoon?: number;
  qty: number;
  rate: number;
  suppRate?: number | null;
  totalPrice: number;
  discount?: number | null;
  totalDiscount?: number | null;
  medicine?: { id: string; productName: string; genericName?: string | null; form?: string | null; hsnCode?: string | null };
  batch?: { id: string; batchNo: string; expiryDate: string } | null;
}

// ─── Purchase ────────────────────────────────────────────────────────────────
export interface Purchase {
  id: string;
  purchaseId: string;
  branchId: string;
  supplierId: string;
  invoiceNo: string;
  purchaseDate: string;
  details?: string | null;
  totalDiscount: number;
  cgstAmount: number;
  sgstAmount: number;
  grandTotal: number;
  createdAt: string;
  supplier?: { id: string; name: string } | null;
  user?: { id: string; name: string } | null;
  histories?: PurchaseHistory[];
  batches?: MedicineBatch[];
}

export interface PurchaseHistory {
  id: string;
  purchaseId: string;
  medicineId: string;
  supplierId: string;
  batchId?: string | null;
  qty: number;
  supplierPrice: number;
  discount?: number | null;
  expireDate?: string | null;
  batchNo?: string | null;
  hsnCode?: string | null;
  gstRate?: number | null;
  cgstAmount?: number | null;
  sgstAmount?: number | null;
  totalAmount: number;
  medicine?: { id: string; productName: string };
}

// ─── Finance ─────────────────────────────────────────────────────────────────
export interface Bank {
  id: string;
  branchId: string;
  name: string;
  accountName?: string | null;
  accountNumber?: string | null;
  bankBranch?: string | null;
}

export interface Rack {
  id: string;
  branchId: string;
  rowName: string;
  colName?: string | null;
}

// ─── Audit Log ───────────────────────────────────────────────────────────────
export type AuditAction = 'CREATE' | 'UPDATE' | 'DELETE' | 'LOGIN' | 'LOGOUT' | 'EXPORT' | 'IMPORT' | 'ADJUST' | 'PAYMENT';

export interface AuditLog {
  id: string;
  branchId?: string | null;
  userId?: string | null;
  userName?: string | null;
  action: AuditAction;
  entity: string;
  entityId?: string | null;
  description?: string | null;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  ipAddress?: string | null;
  createdAt: string;
}

// ─── Notifications ───────────────────────────────────────────────────────────
export interface NotificationLog {
  id: string;
  branchId: string;
  channel: 'IN_APP' | 'EMAIL' | 'SMS';
  type: 'EXPIRY_ALERT' | 'LOW_STOCK' | 'SUBSCRIPTION_EXPIRY' | 'PAYMENT_DUE';
  title: string;
  message: string;
  entityId?: string | null;
  entityType?: string | null;
  isRead: boolean;
  sentAt: string;
  readAt?: string | null;
}

// ─── API Response ────────────────────────────────────────────────────────────
export interface ApiResponse<T> {
  success: boolean;
  data: T;
  message?: string;
  meta?: {
    total: number;
    page: number;
    limit: number;
    totalPages?: number;
    unreadCount?: number;
  };
}

// ─── Dashboard ───────────────────────────────────────────────────────────────
export interface DashboardData {
  kpis: {
    todaySalesAmount: number;
    todaySalesCount: number;
    todayPaidAmount: number;
    todayDueAmount: number;
    monthSalesAmount: number;
    monthSalesCount: number;
    todayPurchaseAmount: number;
    totalMedicines: number;
    expiredMedicines: number;
    totalCustomers: number;
    totalSuppliers: number;
  };
  shortStockMedicines: Medicine[];
  expiringSoonMedicines: Medicine[];
  recentSales: Sale[];
  topSelling: Medicine[];
  weeklySales: { date: string; total: number }[];
}

// ─── Reports ─────────────────────────────────────────────────────────────────
export interface ProfitLossData {
  revenue: number;
  costOfGoods: number;
  grossProfit: number;
  grossProfitMargin: string;
  totalDiscount: number;
  totalGst: number;
  netRevenue: number;
  salesCount: number;
  purchaseTotal: number;
  purchaseCount: number;
  paidAmount: number;
  dueAmount: number;
}
