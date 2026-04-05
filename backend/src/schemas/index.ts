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

export const saleItemSchema = z.object({
  medicineId: z.string().min(1),
  batchId: z.string().optional().nullable(),
  qty: z.number().int().positive('Quantity must be positive'),
  rate: z.number().nonnegative(),
  suppRate: z.number().nonnegative().optional().nullable(),
  totalPrice: z.number().nonnegative(),
  discount: z.number().min(0).max(100).optional().nullable(),
  totalDiscount: z.number().nonnegative().optional().nullable(),
  hsnCode: z.string().optional().nullable(),
  gstRate: z.number().min(0).max(100).optional().nullable(),
  cgstAmount: z.number().nonnegative().optional().nullable(),
  sgstAmount: z.number().nonnegative().optional().nullable(),
  igstAmount: z.number().nonnegative().optional().nullable(),
});

export const createSaleSchema = z.object({
  customerId: z.string().optional().nullable(),
  items: z.array(saleItemSchema).min(1, 'At least one item required'),
  totalDiscount: z.number().nonnegative().default(0),
  taxableAmount: z.number().nonnegative().default(0),
  cgstAmount: z.number().nonnegative().default(0),
  sgstAmount: z.number().nonnegative().default(0),
  igstAmount: z.number().nonnegative().default(0),
  totalAmount: z.number().positive('Total amount must be positive'),
  paidAmount: z.number().nonnegative(),
  payStatus: z.enum(['PAID', 'DUE', 'PARTIAL']),
  paymentMode: z.enum(['CASH', 'UPI', 'CARD', 'CHEQUE', 'CREDIT', 'MIXED']).default('CASH'),
  counter: z.string().optional().nullable(),
  notes: z.string().optional().nullable(),
});

export const saleReturnSchema = z.object({
  saleId: z.string().min(1),
  items: z.array(z.object({
    medicineId: z.string().min(1),
    qty: z.number().int().positive(),
    total: z.number().nonnegative(),
    deduction: z.number().nonnegative().default(0),
  })).min(1),
  totalDeduction: z.number().nonnegative().default(0),
  totalAmount: z.number().nonnegative(),
});

// ─── Purchase ─────────────────────────────────────────────────────────────────

export const purchaseItemSchema = z.object({
  medicineId: z.string().min(1),
  qty: z.number().int().positive(),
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
});

export const createPurchaseSchema = z.object({
  supplierId: z.string().min(1, 'Supplier required'),
  invoiceNo: z.string().optional(),
  purchaseDate: z.string().optional(),
  details: z.string().optional().nullable(),
  totalDiscount: z.number().nonnegative().default(0),
  cgstAmount: z.number().nonnegative().default(0),
  sgstAmount: z.number().nonnegative().default(0),
  grandTotal: z.number().positive('Grand total must be positive'),
  items: z.array(purchaseItemSchema).min(1, 'At least one item required'),
});

// ─── Stock Adjustment ─────────────────────────────────────────────────────────

export const stockAdjustmentSchema = z.object({
  medicineId: z.string().min(1),
  type: z.enum(['ADD', 'REMOVE']),
  qty: z.number().int().positive('Quantity must be positive'),
  reason: z.string().min(1, 'Reason required'),
  notes: z.string().optional().nullable(),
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
});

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
});

// ─── Supplier ─────────────────────────────────────────────────────────────────

export const createSupplierSchema = z.object({
  name: z.string().min(1, 'Supplier name required'),
  email: z.string().email().optional().nullable(),
  note: z.string().optional().nullable(),
  phone: z.string().optional().nullable(),
  address: z.string().optional().nullable(),
  gstNumber: z.string().optional().nullable(),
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
});
