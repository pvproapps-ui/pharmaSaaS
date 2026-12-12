import { z } from 'zod';

// ─── Auth ──────────────────────────────────────────────────────────────────────

export const loginSchema = z.object({
  email: z.string().email('Invalid email'),
  password: z.string().min(1, 'Password required'),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password required'),
  newPassword: z.string().min(8, 'New password must be at least 8 characters'),
});

// ─── Sale ──────────────────────────────────────────────────────────────────────

// Prices, tax and totals are computed on the server from MRP; the client only
// supplies what the cashier controls (item, batch, qty, discount, payment).
// Extra legacy fields sent by older clients are accepted and ignored.
export const saleItemSchema = z.object({
  medicineId: z.string().min(1),
  batchId: z.string().optional().nullable(),
  qty: z.number().int().positive('Quantity must be positive'),
  discount: z.number().min(0).max(100).optional().nullable(),
}).passthrough();

export const createSaleSchema = z.object({
  customerId: z.string().optional().nullable(),
  items: z.array(saleItemSchema).min(1, 'At least one item required'),
  extraDiscount: z.number().nonnegative().default(0),
  paidAmount: z.number().nonnegative(),
  paymentMode: z.enum(['CASH', 'UPI', 'CARD', 'CHEQUE', 'CREDIT', 'MIXED']).default('CASH'),
  counter: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
  // Prescription details (required for scheduled drugs when the branch enforces it)
  patientName: z.string().max(120).optional().nullable(),
  patientAge: z.string().max(20).optional().nullable(),
  patientContact: z.string().max(30).optional().nullable(),
  doctorId: z.string().optional().nullable(),
  doctorName: z.string().max(120).optional().nullable(),
  doctorAddress: z.string().max(300).optional().nullable(),
  prescriptionNo: z.string().max(60).optional().nullable(),
  prescriptionDate: z.string().optional().nullable(),
  redeemPoints: z.coerce.number().int().min(0).max(1_000_000).optional().nullable(),
  /** Split payment: e.g. [{ mode: 'CASH', amount: 500 }, { mode: 'UPI', amount: 500 }] */
  payments: z.array(z.object({
    mode: z.enum(['CASH', 'UPI', 'CARD', 'CHEQUE']),
    amount: z.number().positive('Each payment must be more than zero'),
    reference: z.string().max(60).optional().nullable(),
  })).max(6).optional().nullable(),
}).passthrough();

export const cancelSaleSchema = z.object({
  reason: z.string().min(3, 'Give a reason for cancelling'),
});

// ─── Expenses ─────────────────────────────────────────────────────────────────

export const expenseSchema = z.object({
  category: z.string().min(1, 'Category required'),
  amount: z.coerce.number().positive('Amount must be positive'),
  mode: z.enum(['CASH', 'UPI', 'CARD', 'BANK', 'CHEQUE']).default('CASH'),
  date: z.string().min(1, 'Date required'),
  description: z.string().max(500).optional().nullable(),
  reference: z.string().max(100).optional().nullable(),
});

// ─── Purchase orders ──────────────────────────────────────────────────────────

export const purchaseOrderSchema = z.object({
  supplierId: z.string().min(1, 'Supplier required'),
  expectedDate: z.string().optional().nullable(),
  notes: z.string().max(500).optional().nullable(),
  items: z.array(z.object({
    medicineId: z.string().min(1),
    qty: z.coerce.number().int().positive(),
    estimatedPrice: z.coerce.number().nonnegative().optional().nullable(),
  })).min(1, 'Add at least one item'),
});

export const purchaseOrderStatusSchema = z.object({
  status: z.enum(['SENT', 'CANCELLED']),
});

// ─── Password reset ───────────────────────────────────────────────────────────

export const forgotPasswordSchema = z.object({ email: z.string().email() });
export const resetPasswordWithTokenSchema = z.object({
  token: z.string().min(20),
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

export const saleReturnSchema = z.object({
  saleId: z.string().min(1),
  items: z.array(z.object({
    medicineId: z.string().min(1),
    qty: z.number().int().positive(),
    deduction: z.number().nonnegative().default(0),
  }).passthrough()).min(1),
  refundMode: z.enum(['ADJUST_DUE', 'CASH', 'UPI', 'CARD', 'BANK']).optional(),
}).passthrough();

// ─── Purchase ─────────────────────────────────────────────────────────────────

export const purchaseItemSchema = z.object({
  medicineId: z.string().min(1),
  /** Billed packs; distributors bill half packs ("4.5") — billed + free must be whole packs */
  qty: z.number().positive().max(1000000).refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, 'Quantity can have at most 2 decimals'),
  /** Free / scheme packs on the same line: go into stock, not into the bill amount */
  freeQty: z.number().min(0).max(100000).optional().nullable(),
  /** Pack as billed ("10s", "60ML") — kept on the medicine when it has none */
  packSize: z.string().max(30).optional().nullable(),
  supplierPrice: z.number().nonnegative(),
  mrp: z.number().nonnegative().optional(),
  discount: z.number().min(0).max(100).optional().nullable(),
  expireDate: z.string().optional().nullable(),
  batchNo: z.string().optional().nullable(),
  hsnCode: z.string().optional().nullable(),
  gstRate: z.number().min(0).max(100).optional().nullable(),
  cgstAmount: z.number().nonnegative().optional().nullable(),
  sgstAmount: z.number().nonnegative().optional().nullable(),
  totalAmount: z.number().nonnegative(),
  /** As printed on the supplier's bill — remembered to match the next bill */
  supplierItemName: z.string().max(200).optional().nullable(),
  supplierCode: z.string().max(60).optional().nullable(),
});

export const createPurchaseSchema = z.object({
  supplierId: z.string().optional().nullable(),
  /** Supplier read from a bill and not on file yet: created with the purchase */
  newSupplier: z.object({
    name: z.string().trim().min(2).max(120),
    gstNumber: z.string().trim().max(20).optional().nullable(),
    phone: z.string().trim().max(30).optional().nullable(),
    address: z.string().trim().max(300).optional().nullable(),
  }).optional().nullable(),
  invoiceNo: z.string().optional(),
  purchaseDate: z.string().optional(),
  details: z.string().optional().nullable(),
  totalDiscount: z.number().nonnegative().default(0),
  cgstAmount: z.number().nonnegative().default(0),
  sgstAmount: z.number().nonnegative().default(0),
  grandTotal: z.number().positive('Grand total must be positive'),
  items: z.array(purchaseItemSchema).min(1, 'At least one item required'),
  purchaseOrderId: z.string().optional().nullable(),
  billScanId: z.string().optional().nullable(),
  /** Discount on the invoice value (amount, before GST) and the bill's round off */
  billDiscount: z.number().min(0).optional().nullable(),
  roundOff: z.number().min(-10).max(10).optional().nullable(),
}).refine((b) => !!b.supplierId || !!b.newSupplier, { message: 'Supplier required', path: ['supplierId'] });

/** Correcting a saved invoice: each line names the saved line it replaces (historyId); lines left out are removed */
export const updatePurchaseSchema = z.object({
  supplierId: z.string().optional().nullable(),
  invoiceNo: z.string().trim().max(60).optional(),
  purchaseDate: z.string().optional(),
  details: z.string().optional().nullable(),
  items: z.array(purchaseItemSchema.extend({ historyId: z.string().optional().nullable() })).min(1, 'At least one item required'),
  billDiscount: z.number().min(0).optional().nullable(),
  roundOff: z.number().min(-10).max(10).optional().nullable(),
});

export const purchaseReturnSchema = z.object({
  purchaseId: z.string().min(1),
  items: z.array(z.object({
    medicineId: z.string().min(1),
    qty: z.number().int().positive(),
    deductionAmount: z.number().nonnegative().default(0),
    batchId: z.string().optional().nullable(),
  }).passthrough()).min(1),
}).passthrough();

export const supplierPaymentSchema = z.object({
  supplierId: z.string().min(1),
  accountId: z.string().min(1, 'Select the purchase invoice to pay'),
  type: z.enum(['CASH', 'CHEQUE', 'BANK']),
  bankId: z.string().optional().nullable(),
  chequeNo: z.string().optional().nullable(),
  issueDate: z.string().optional().nullable(),
  receiverName: z.string().optional().nullable(),
  receiverContact: z.string().optional().nullable(),
  paidAmount: z.coerce.number().positive('Amount must be positive'),
});

// ─── Stock Adjustment ─────────────────────────────────────────────────────────

export const stockAdjustmentSchema = z.object({
  medicineId: z.string().min(1),
  type: z.enum(['ADD', 'REMOVE']),
  qty: z.number().int().positive('Quantity must be positive'),
  reason: z.string().min(1, 'Reason required'),
  notes: z.string().optional().nullable(),
  batchId: z.string().optional().nullable(),
  batchNo: z.string().optional().nullable(),
  expiryDate: z.string().optional().nullable(),
});

// ─── Sale Payment (credit settlement) ────────────────────────────────────────

export const salePaymentSchema = z.object({
  customerId: z.string().min(1, 'Customer required'),
  saleId: z.string().optional().nullable(),
  amount: z.number().positive('Amount must be positive'),
  mode: z.enum(['CASH', 'UPI', 'CARD', 'CHEQUE', 'CREDIT', 'MIXED']).default('CASH'),
  reference: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

// ─── Medicine ─────────────────────────────────────────────────────────────────

export const createMedicineSchema = z.object({
  productId: z.string().optional(),
  supplierId: z.string().optional().nullable(),
  rackId: z.string().optional().nullable(),
  batchNo: z.string().optional().nullable(),
  productName: z.string().min(1, 'Medicine name required'),
  barcode: z.string().trim().max(64).regex(/^[A-Za-z0-9-]+$/, 'Barcode can only contain letters, digits and dashes').optional().nullable(),
  genericName: z.string().optional().nullable(),
  strength: z.string().optional().nullable(),
  form: z.string().optional().nullable(),
  boxSize: z.coerce.number().int().optional().nullable(),
  tradePrice: z.coerce.number().nonnegative('Trade price required'),
  mrp: z.coerce.number().nonnegative('MRP required'),
  boxPrice: z.coerce.number().nonnegative().optional().nullable(),
  productDetails: z.string().optional().nullable(),
  sideEffect: z.string().optional().nullable(),
  expireDate: z.string().optional().nullable(),
  instock: z.coerce.number().int().nonnegative().default(0),
  wDiscount: z.coerce.number().min(0).max(100).optional().nullable(),
  shortStock: z.coerce.number().int().nonnegative().default(10),
  favourite: z.union([z.boolean(), z.string()]).optional(),
  discount: z.coerce.number().min(0).max(100).optional().nullable(),
  hsnCode: z.string().optional().nullable(),
  gstRate: z.coerce.number().min(0).max(100).optional().nullable(),
  manufacturer: z.string().optional().nullable(),
  category: z.string().optional().nullable(),
  schedule: z.enum(['OTC', 'G', 'H', 'H1', 'X', 'NARCOTIC']).optional(),
  reorderLevel: z.coerce.number().int().nonnegative().optional().nullable(),
  reorderQty: z.coerce.number().int().positive().optional().nullable(),
  minOrderQty: z.coerce.number().int().positive().optional().nullable(),
  compositionId: z.string().optional().nullable(),
  productType: z.enum(['GENERIC', 'BRANDED', 'GENERAL']).optional().nullable(),
  isActive: z.union([z.boolean(), z.string().transform((v) => v === 'true')]).optional(),
});

export const updateMedicineSchema = createMedicineSchema.partial().omit({ instock: true });

// ─── Customer ─────────────────────────────────────────────────────────────────

export const createCustomerSchema = z.object({
  name: z.string().min(1, 'Customer name required'),
  pharmacyName: z.string().optional().nullable(),
  email: z.string().email().optional().nullable(),
  type: z.enum(['REGULAR', 'WHOLESALE']).default('REGULAR'),
  barcode: z.string().optional().nullable(),
  contact: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  note: z.string().optional().nullable(),
  regularDiscount: z.coerce.number().min(0).max(100).optional().nullable(),
  targetAmount: z.coerce.number().nonnegative().optional().nullable(),
  targetDiscount: z.coerce.number().min(0).max(100).optional().nullable(),
  gstNumber: z.string().regex(/^[0-9]{2}[A-Z0-9]{13}$/i, 'GSTIN must be 15 characters').optional().nullable(),
  stateCode: z.string().max(2).optional().nullable(),
  whatsappOptIn: z.union([z.boolean(), z.string().transform((v) => v === 'true')]).optional(),
  marketingOptIn: z.union([z.boolean(), z.string().transform((v) => v === 'true')]).optional(),
});

// Consent changes after registration go through PUT /crm/customers/:id/consent so they are audited
export const updateCustomerSchema = createCustomerSchema.omit({ whatsappOptIn: true, marketingOptIn: true }).partial();

// ─── Supplier ─────────────────────────────────────────────────────────────────

export const createSupplierSchema = z.object({
  name: z.string().min(1, 'Supplier name required'),
  email: z.string().email().optional().nullable(),
  note: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  gstNumber: z.string().optional().nullable(),
  returnPolicyDays: z.coerce.number().int().min(0).max(730).optional().nullable(),
  leadTimeDays: z.coerce.number().int().min(0).max(120).optional().nullable(),
  productType: z.preprocess((v) => (v === '' ? null : v), z.enum(['GENERIC', 'BRANDED', 'GENERAL']).optional().nullable()),
});

export const updateSupplierSchema = createSupplierSchema.partial().extend({
  status: z.union([z.boolean(), z.string().transform((v) => v === 'true')]).optional(),
});

// ─── Employee ─────────────────────────────────────────────────────────────────

const assignableRole = z.enum(['BRANCH_ADMIN', 'MANAGER', 'SALESMAN']);

export const createEmployeeSchema = z.object({
  name: z.string().min(1, 'Name required'),
  email: z.string().email('Valid email required'),
  password: z.string().min(8, 'Password must be at least 8 characters'),
  role: assignableRole.default('SALESMAN'),
  contact: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  details: z.string().optional().nullable(),
});

export const updateEmployeeSchema = z.object({
  name: z.string().min(1).optional(),
  email: z.string().email().optional(),
  role: assignableRole.optional(),
  contact: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  details: z.string().optional().nullable(),
});

export const resetPasswordSchema = z.object({
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

// ─── Settings sub-records ─────────────────────────────────────────────────────

export const bankSchema = z.object({
  name: z.string().min(1, 'Bank name required'),
  accountName: z.string().optional().nullable(),
  accountNumber: z.string().optional().nullable(),
  bankBranch: z.string().optional().nullable(),
  signature: z.string().optional().nullable(),
});

export const rackSchema = z.object({
  rowName: z.string().min(1, 'Row name required'),
  colName: z.string().optional().nullable(),
});

export const doctorSchema = z.object({
  name: z.string().min(1, 'Doctor name required'),
  address: z.string().optional().nullable(),
  contact: z.string().optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal('')),
});

export const emergencyContactSchema = z.object({
  type: z.string().min(1, 'Type required'),
  name: z.string().min(1, 'Name required'),
  contact: z.string().optional().nullable(),
  email: z.string().email().optional().nullable().or(z.literal('')),
  address: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

// ─── Branch ───────────────────────────────────────────────────────────────────

export const createBranchSchema = z.object({
  name: z.string().min(1, 'Branch name required'),
  code: z.string().min(1, 'Branch code required').toUpperCase(),
  address: z.string().optional().nullable(),
  contact: z.string().optional().nullable(),
  email: z.string().email().optional().nullable(),
  currency: z.string().default('INR'),
  symbol: z.string().default('₹'),
  description: z.string().optional().nullable(),
  gstNumber: z.string().optional().nullable(),
  drugLicenseNo: z.string().optional().nullable(),
  stateCode: z.string().optional().nullable(),
  panNumber: z.string().optional().nullable(),
  adminName: z.string().optional(),
  adminEmail: z.string().email().optional(),
  adminPassword: z.string().min(8).optional(),
});

// ─── Subscription Plan ────────────────────────────────────────────────────────

export const createPlanSchema = z.object({
  name: z.string().min(1, 'Plan name required'),
  description: z.string().optional().nullable(),
  monthlyPrice: z.coerce.number().nonnegative(),
  yearlyPrice: z.coerce.number().nonnegative(),
  amcCharge: z.coerce.number().nonnegative().default(0),
  otcCharge: z.coerce.number().nonnegative().default(0),
  maxUsers: z.coerce.number().int().positive().optional().nullable(),
  maxMedicines: z.coerce.number().int().positive().optional().nullable(),
  features: z.any().optional().nullable(),
  sortOrder: z.coerce.number().int().default(0),
  /** Feature keys; null = all features */
  entitlements: z.array(z.string()).nullable().optional(),
});

// ─── Quick sale notes (voice) ─────────────────────────────────────────────────

export const parseNoteSchema = z.object({
  text: z.string().trim().min(2, 'Say or type what was sold').max(1000),
});

const pendingItemSchema = z.object({
  spokenText: z.string().max(300).default(''),
  medicineId: z.string().optional().nullable(),
  qty: z.coerce.number().int().positive().max(9999),
  matchScore: z.coerce.number().min(0).max(1).optional().nullable(),
});

export const pendingSaleSchema = z.object({
  transcript: z.string().trim().min(2).max(1000),
  notes: z.string().max(300).optional().nullable(),
  items: z.array(pendingItemSchema).min(1, 'No items were recognised'),
});

export const pendingSaleUpdateSchema = z.object({
  notes: z.string().max(300).optional().nullable(),
  items: z.array(pendingItemSchema).min(1, 'Keep at least one item'),
});

export const confirmPendingSchema = z.object({
  paymentMode: z.enum(['CASH', 'UPI', 'CARD']).optional(),
  ids: z.array(z.string()).max(300).optional(),
}).optional().default({});

export const languageSchema = z.object({ language: z.enum(['en', 'te', 'hi']) });
