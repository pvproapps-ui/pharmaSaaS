/** English UI strings — the source of truth for keys. Telugu/Hindi files mirror this shape. */
const en = {
  lang: { en: 'English', te: 'తెలుగు', hi: 'हिन्दी', label: 'Language' },
  common: {
    save: 'Save', cancel: 'Cancel', close: 'Close', edit: 'Edit', delete: 'Delete', discard: 'Discard',
    acknowledge: 'Acknowledge', loading: 'Loading…', search: 'Search', viewAll: 'View all', logout: 'Log out', clear: 'Clear',
  },
  nav: {
    dashboard: 'Dashboard', masterDashboard: 'Master Dashboard', branches: 'Branches', allBranches: 'All Branches', plans: 'Subscription Plans',
    inventory: 'Inventory', expiry: 'Expiry Centre', ledger: 'Stock Ledger', counts: 'Stock Counts', transfers: 'Branch Transfers', purchasePlan: 'Purchase Plan', assistant: 'Ask PharmaSmart', subscription: 'Subscription', crm: 'Customer Care', productMaster: 'Product Master', allMedicines: 'All Medicines', stockAlerts: 'Stock Alerts', batches: 'Batch Management', stockAdjustments: 'Stock Adjustments',
    sales: 'Sales', allSales: 'All Sales', newSale: 'New Sale / POS', pendingSales: 'Pending Sales',
    purchases: 'Purchases', allPurchases: 'All Purchases', newPurchase: 'New Purchase', purchaseOrders: 'Purchase Orders',
    customers: 'Customers', suppliers: 'Suppliers', employees: 'Employees', hr: 'HR & Payroll', finance: 'Finance', reports: 'Reports', auditLog: 'Audit Log', settings: 'Settings',
    home: 'Home', sell: 'Sell', stock: 'Stock', more: 'More',
  },
  header: { search: 'Search medicines, customers...', notifications: 'Notifications', noNotifications: 'No notifications', newSale: 'New Sale' },
  dash: {
    title: 'Dashboard', newSale: 'New Sale', todaysSales: "Today's Sales", transactions: 'Transactions', due: 'Due',
    cashCollected: 'Cash Collected', paidToday: 'Paid today', outstanding: 'Outstanding', monthSales: 'Month Sales', invoices: 'Invoices',
    purchases: 'Purchases', medicines: 'Medicines', expired: 'Expired', lowStockAlerts: 'Low stock alerts', customers: 'Customers',
    totalRegistered: 'Total registered', suppliers: 'Suppliers', todaysPurchases: "Today's Purchases", purchaseAmount: 'Purchase amount',
    stockAlerts: 'Stock Alerts', lowStock: 'Low stock', expiringSoon: 'Expiring soon', allHealthy: 'All stock levels healthy',
    noExpiry: 'No expiry issues', noSalesToday: 'No sales yet today', invoice: 'Invoice', customer: 'Customer', amount: 'Amount',
    status: 'Status', date: 'Date',
  },
  pos: {
    title: 'Point of Sale', subtitle: 'Add items and process payment', search: 'Search medicine or scan barcode...', scan: 'Scan barcode with camera',
    clearCart: 'Clear cart', cart: 'Cart', cartEmpty: 'Cart is empty', cartEmptyHint: 'Search and add medicines above',
    medicine: 'Medicine', qty: 'Qty', rate: 'Rate', disc: 'Disc%', total: 'Total', items: 'items',
    customer: 'Customer', searchCustomer: 'Search customer... (F3)', walkIn: 'Leave empty for walk-in customer',
    payment: 'Payment', subtotal: 'Subtotal', extraDisc: 'Extra Disc.', paymentMode: 'Payment Mode', paidAmount: 'Paid Amount',
    cash: 'Cash', upi: 'UPI', card: 'Card', cheque: 'Cheque', mixed: 'Split', paid: 'Paid', partial: 'Partial', credit: 'Credit',
    due: 'Due', needCustomer: 'Select a customer to bill on credit', completeSale: 'Complete Sale', updating: 'updating…',
    taxable: 'Taxable value', inclGst: 'Incl. CGST + SGST', inclIgst: 'Incl. IGST',
    prescription: 'Prescription', rxRequiredFor: 'Required for', patientName: 'Patient name *', age: 'Age', phone: 'Phone',
    selectDoctor: 'Select doctor — or type below', doctorName: 'Doctor name *', doctorAddress: 'Prescriber address *', rxNumber: 'Rx number', addRx: 'Add prescription details',
    sameSalt: 'Same salt', seeSubstitutes: 'See substitutes →', out: 'Out', inStock: 'in stock', saleDone: 'Sale completed!',
    shortcuts: { search: 'Search / scan', pick: 'Pick item', customer: 'Customer', discount: 'Discount', paid: 'Paid amount', complete: 'Complete sale', clear: 'Clear search' },
  },
  quick: {
    title: 'Quick sale note', subtitle: 'Speak — it saves to Pending Sales by itself', tap: 'Tap and say: “Dolo 650 10 qty and Pan 40 2 strips”',
    listening: 'Listening… just stop talking when done', saving: 'Saving…', noVoice: 'Voice needs Chrome — type below and press Enter',
    saved: 'Saved to Pending Sales', pickLater: 'pick later', undo: 'Undo', type: 'Or type: Dolo 650 10 qty and Crocin 2', review: 'Review pending sales',
  },
  pending: {
    title: 'Pending Sales', subtitle: 'Quick notes from the counter. Acknowledge them to create invoices and update stock.',
    tabPending: 'Pending', tabDone: 'Acknowledged', tabDiscarded: 'Discarded', ackAll: 'Acknowledge all', ackSelected: 'Acknowledge selected',
    paidCash: 'Paid by cash', paidUpi: 'Paid by UPI', paidCard: 'Paid by card', notedBy: 'noted by', notMatched: 'not matched',
    empty: 'No pending notes. Use the mic button at the bottom right to note a sale by voice.',
  },
  login: {
    welcome: 'Welcome back', subtitle: 'Sign in to your account to continue', email: 'Email address', password: 'Password',
    passwordPh: 'Enter your password', forgot: 'Forgot password?', signIn: 'Sign in securely',
  },
};

export default en;
export type Dict = typeof en;
