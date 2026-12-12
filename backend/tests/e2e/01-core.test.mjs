// End-to-end workflow test for a BRANCH_ADMIN against an isolated test backend.
const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const results = [];
const log = (area, name, ok, info = '') => { results.push({ area, name, ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };

async function call(token, method, path, body) {
  const r = await fetch(BASE + path, {
    method,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  let j; try { j = await r.json(); } catch { j = null; }
  return { status: r.status, body: j };
}
const login = async (email, password) => (await call(null, 'POST', '/auth/login', { email, password })).body?.data?.accessToken;
const num = (v) => Number(v);

const master = await login('master@test.local', 'Master@12345');
log('Auth', 'master admin login', !!master);

// ── Setup: two branches (A = ours, B = another pharmacy) ──
const mkBranch = (code, email) => call(master, 'POST', '/branches', { name: `Pharmacy ${code}`, code, currency: 'INR', symbol: '₹', adminName: `Admin ${code}`, adminEmail: email, adminPassword: 'Branch@12345' });
const bA = (await mkBranch('BRA', 'admin@a.test')).body?.data;
const bB = (await mkBranch('BRB', 'admin@b.test')).body?.data;
log('Master', 'create branches with admin', !!bA?.id && !!bB?.id);

const A = await login('admin@a.test', 'Branch@12345');
const B = await login('admin@b.test', 'Branch@12345');
log('Auth', 'branch admin login', !!A && !!B);
const me = await call(A, 'GET', '/auth/me');
log('Auth', '/auth/me returns branch', me.body?.data?.branch?.id === bA.id);

// ── Settings ──
let r = await call(A, 'GET', '/settings');
log('Settings', 'get settings', r.status === 200, `status ${r.status}`);
r = await call(A, 'PUT', '/settings/receipt', { enableGst: 'true', gstType: 'CGST_SGST' });
log('Settings', 'update settings (JSON)', r.status === 200, `status ${r.status} ${r.body?.message || ''}`);
r = await call(A, 'PUT', '/settings/receipt', { receiptPaperSize: 'A4', receiptShowGst: true });
log('Settings', 'update receipt settings', r.status === 200, `status ${r.status} ${r.body?.message || ''}`);
r = await call(A, 'POST', '/settings/banks', { name: 'SBI', accountNumber: '123' });
log('Settings', 'add bank', r.status < 300, `status ${r.status}`);
r = await call(A, 'POST', '/settings/racks', { rowName: 'R1', colName: 'C1' });
log('Settings', 'add rack', r.status < 300, `status ${r.status}`);
r = await call(A, 'POST', '/settings/doctors', { name: 'Dr X' });
log('Settings', 'add doctor', r.status < 300, `status ${r.status}`);

// ── Masters ──
const sup = (await call(A, 'POST', '/suppliers', { name: 'Sup One', phone: '999' })).body?.data;
log('Suppliers', 'create supplier', !!sup?.id);
const cust = (await call(A, 'POST', '/customers', { name: 'Cust One', contact: '888' })).body?.data;
log('Customers', 'create customer', !!cust?.id);

r = await call(A, 'POST', '/medicines', { productName: 'NoPrice Tab', mrp: 10 });
log('Medicines', 'missing trade price gives 400 (not 500)', r.status === 400, `status ${r.status}`);
r = await call(A, 'POST', '/medicines', { productName: 'Paracetamol 500', tradePrice: 5, mrp: 10, hsnCode: '3004', gstRate: 12, manufacturer: 'ACME', category: 'Tablet' });
const med = r.body?.data;
log('Medicines', 'create medicine', !!med?.id, `status ${r.status}`);
log('Medicines', 'HSN/GST/manufacturer/category saved on create', med?.hsnCode === '3004' && num(med?.gstRate) === 12 && med?.manufacturer === 'ACME',
  `hsn=${med?.hsnCode} gst=${med?.gstRate} mfr=${med?.manufacturer} cat=${med?.category}`);
const med2 = (await call(A, 'POST', '/medicines', { productName: 'Opening Stock Syrup', tradePrice: 20, mrp: 40, instock: 30 })).body?.data;
const b2 = await call(A, 'GET', `/batches/medicine/${med2?.id}`);
const b2sum = (b2.body?.data || []).reduce((s, x) => s + x.qty, 0);
log('Inventory', 'opening stock on new medicine creates a batch', b2sum === 30, `instock=30, batch total=${b2sum}`);

// ── Purchase ──
const exp = new Date(Date.now() + 400 * 864e5).toISOString().slice(0, 10);
const exp2 = new Date(Date.now() + 200 * 864e5).toISOString().slice(0, 10);
r = await call(A, 'POST', '/purchases', {
  supplierId: sup.id, grandTotal: 750,
  items: [
    { medicineId: med.id, qty: 100, supplierPrice: 5, mrp: 10, batchNo: 'B1', expireDate: exp, totalAmount: 500 },
    { medicineId: med.id, qty: 50, supplierPrice: 5, mrp: 10, batchNo: 'B2', expireDate: exp2, totalAmount: 250 },
  ],
});
const pur = r.body?.data;
log('Purchases', 'create purchase (2 batches)', r.status === 201, `status ${r.status} ${r.body?.message || ''}`);
let m = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data;
log('Purchases', 'stock increased to 150', m?.instock === 150, `instock=${m?.instock}`);
let sl = (await call(A, 'GET', `/suppliers/${sup.id}/ledger`)).body?.data;
const ledgerOf = (x) => x?.ledger || x?.supplier?.ledger || x;
log('Purchases', 'supplier ledger due = 750', num(ledgerOf(sl)?.totalDue) === 750, JSON.stringify(ledgerOf(sl))?.slice(0, 120));

// Purchase for medicine in ANOTHER branch's supplier → should be rejected
const supB = (await call(B, 'POST', '/suppliers', { name: 'B-only supplier' })).body?.data;
const medB = (await call(B, 'POST', '/medicines', { productName: 'B-only med', tradePrice: 1, mrp: 2 })).body?.data;
r = await call(A, 'POST', '/purchases', { supplierId: supB.id, grandTotal: 10, items: [{ medicineId: medB.id, qty: 5, supplierPrice: 2, batchNo: 'X', expireDate: exp, totalAmount: 10 }] });
const medBafter = (await call(B, 'GET', `/medicines/${medB.id}`)).body?.data;
log('Security', 'branch A cannot purchase into branch B medicine/supplier', r.status >= 400, `status ${r.status}; B medicine stock now ${medBafter?.instock}`);

// ── Supplier payment ──
const pd = (await call(A, 'GET', `/purchases/${pur.id}`)).body?.data;
r = await call(A, 'POST', '/suppliers/payment', { supplierId: sup.id, accountId: pd?.account?.id, type: 'CASH', paidAmount: 300 });
sl = (await call(A, 'GET', `/suppliers/${sup.id}/ledger`)).body?.data;
log('Suppliers', 'supplier payment 300 → due 450', r.status === 200 && num(ledgerOf(sl)?.totalDue) === 450, `status ${r.status} due=${ledgerOf(sl)?.totalDue}`);
r = await call(A, 'POST', '/suppliers/payment', { supplierId: sup.id, accountId: pd?.account?.id, type: 'CASH', paidAmount: 10000 });
log('Suppliers', 'overpayment beyond due is rejected', r.status >= 400, `status ${r.status}`);
// reload after possible overpayment
sl = (await call(A, 'GET', `/suppliers/${sup.id}/ledger`)).body?.data;
const supDueNow = num(ledgerOf(sl)?.totalDue);

// ── Sales ──
const q1 = await call(A, 'POST', '/sales/quote', { items: [{ medicineId: med.id, qty: 120 }] });
log('Sales', 'quote endpoint prices 120 × ₹10 = ₹1200', q1.status === 200 && num(q1.body?.data?.totalAmount) === 1200, `status ${q1.status} total=${q1.body?.data?.totalAmount} lines=${q1.body?.data?.lines?.length}`);
log('Sales', 'GST (12%) is extracted from MRP, not added on top', Math.abs(num(q1.body?.data?.cgstAmount) + num(q1.body?.data?.sgstAmount) - 128.57) < 0.02, `cgst=${q1.body?.data?.cgstAmount} sgst=${q1.body?.data?.sgstAmount}`);
const sale1 = await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 120 }], paidAmount: 1200, paymentMode: 'CASH' });
log('Sales', 'cash sale of 120 (no batch chosen)', sale1.status === 201, `status ${sale1.status} ${sale1.body?.message || ''}`);
m = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data;
let bt = (await call(A, 'GET', `/batches/medicine/${med.id}`)).body?.data || [];
let bsum = bt.reduce((s, x) => s + x.qty, 0);
log('Inventory', 'batch quantities match medicine stock after sale', bsum === m?.instock, `instock=${m?.instock}, sum of batches=${bsum}`);

const tamper = await call(A, 'POST', '/sales', {
  items: [{ medicineId: med.id, qty: 5, rate: 0.01, totalPrice: 0.05 }],
  totalAmount: 0.05, paidAmount: 0.05, payStatus: 'PAID',
});
log('Sales', 'client price tampering ignored (5 units billed at MRP ₹50, not ₹0.05)', num(tamper.body?.data?.totalAmount) === 50 && tamper.body?.data?.payStatus === 'PARTIAL' || tamper.status === 400, `status ${tamper.status} total=${tamper.body?.data?.totalAmount} status=${tamper.body?.data?.payStatus} ${tamper.body?.message || ''}`);

const oversell = await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 9999 }], paidAmount: 99990 });
log('Sales', 'overselling blocked', oversell.status === 400, `status ${oversell.status}`);

const crossSale = await call(A, 'POST', '/sales', { items: [{ medicineId: medB.id, qty: 1 }], paidAmount: 2 });
log('Security', "branch A cannot sell branch B's medicine", crossSale.status >= 400, `status ${crossSale.status}`);

const mismatch = await call(A, 'POST', '/sales', { customerId: cust.id, items: [{ medicineId: med.id, qty: 1 }], paidAmount: 0, payStatus: 'PAID' });
log('Sales', 'payStatus PAID with ₹0 paid is rejected/corrected', mismatch.status >= 400 || mismatch.body?.data?.payStatus !== 'PAID', `status ${mismatch.status} saved payStatus=${mismatch.body?.data?.payStatus}`);
const walkinCredit = await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 1 }], paidAmount: 0 });
log('Sales', 'credit sale without a customer is refused', walkinCredit.status === 400, `status ${walkinCredit.status} ${walkinCredit.body?.message || ''}`);

// Credit sale
const credit = await call(A, 'POST', '/sales', { customerId: cust.id, items: [{ medicineId: med.id, qty: 10 }], paidAmount: 0, paymentMode: 'CREDIT' });
log('Sales', 'credit sale to customer', credit.status === 201, `status ${credit.status}`);
let cl = (await call(A, 'GET', `/customers/${cust.id}/ledger`)).body?.data;
const cLedger = (x) => x?.ledger || x;
const dueBefore = num(cLedger(cl)?.totalDue);
log('Customers', 'customer ledger shows due', dueBefore >= 100, `due=${dueBefore}`);

r = await call(A, 'GET', '/sale-payments/pending-credits');
log('Credits', 'pending credits lists customer', (r.body?.data || []).some((c) => c.id === cust.id), `status ${r.status}`);
r = await call(A, 'POST', '/sale-payments', { customerId: cust.id, saleId: credit.body?.data?.id, amount: 40, mode: 'UPI' });
const s2 = (await call(A, 'GET', `/sales/${credit.body?.data?.id}`)).body?.data;
log('Credits', 'collect ₹40 against credit sale → PARTIAL, due 60', r.status === 201 && s2?.payStatus === 'PARTIAL' && num(s2?.dueAmount) === 60, `status ${r.status} sale=${s2?.payStatus}/${s2?.dueAmount}`);

// Payment linked to another branch's sale
const saleB = await call(B, 'POST', '/purchases', { supplierId: supB.id, grandTotal: 10, items: [{ medicineId: medB.id, qty: 10, supplierPrice: 1, batchNo: 'BB', expireDate: exp, totalAmount: 10 }] });
const custB = (await call(B, 'POST', '/customers', { name: 'B cust' })).body?.data;
const bSale = (await call(B, 'POST', '/sales', { customerId: custB.id, items: [{ medicineId: medB.id, qty: 2 }], paidAmount: 0 })).body?.data;
r = await call(A, 'POST', '/sale-payments', { customerId: cust.id, saleId: bSale?.id, amount: 4, mode: 'CASH' });
const bSaleAfter = (await call(B, 'GET', `/sales/${bSale?.id}`)).body?.data;
log('Security', "branch A payment cannot mark branch B's sale paid", bSaleAfter?.payStatus !== 'PAID', `B sale now ${bSaleAfter?.payStatus}`);

// ── Sale return ──
const stockBeforeRet = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data?.instock;
r = await call(A, 'POST', '/sales/return', { saleId: credit.body?.data?.id, items: [{ medicineId: med.id, qty: 500 }] });
const stockAfterRet = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data?.instock;
log('Returns', 'cannot return more than sold (sold 10, returned 500)', r.status >= 400, `status ${r.status}; stock ${stockBeforeRet} → ${stockAfterRet}`);
r = await call(A, 'POST', '/sales/return', { saleId: credit.body?.data?.id, items: [{ medicineId: med.id, qty: 3 }] });
log('Returns', 'valid return of 3 units', r.status === 201, `status ${r.status} ${JSON.stringify(r.body?.data || r.body?.message)}`);
r = await call(A, 'POST', '/sales/return', { saleId: credit.body?.data?.id, items: [{ medicineId: med.id, qty: 8 }] });
log('Returns', 'second return limited to remaining 7 units', r.status === 400, `status ${r.status} ${r.body?.message || ''}`);
cl = (await call(A, 'GET', `/customers/${cust.id}/ledger`)).body?.data;
log('Returns', 'customer due reduced/refund tracked after return', num(cLedger(cl)?.totalDue) < dueBefore, `due before=${dueBefore}, after=${cLedger(cl)?.totalDue}, totalBalance=${cLedger(cl)?.totalBalance}`);

// ── Purchase return ──
r = await call(A, 'POST', '/purchases/return', { purchaseId: pur.id, items: [{ medicineId: med.id, qty: 5 }], totalDeduction: 0 });
sl = (await call(A, 'GET', `/suppliers/${sup.id}/ledger`)).body?.data;
log('Returns', 'purchase return reduces supplier due by 25', r.status === 201 && Math.abs(num(ledgerOf(sl)?.totalDue) - (supDueNow - 25)) < 0.01, `status ${r.status} due ${supDueNow} → ${ledgerOf(sl)?.totalDue}`);

// ── Stock adjustment ──
const before = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data?.instock;
r = await call(A, 'POST', '/stock-adjustments', { medicineId: med.id, type: 'REMOVE', qty: 2, reason: 'Damaged' });
const after = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data?.instock;
log('Inventory', 'stock adjustment REMOVE 2', r.status === 201 && after === before - 2, `status ${r.status} ${before} → ${after}`);
bt = (await call(A, 'GET', `/batches/medicine/${med.id}`)).body?.data || [];
bsum = bt.reduce((s, x) => s + x.qty, 0);
log('Inventory', 'batches still match stock after returns/adjustments', bsum === after, `instock=${after}, batches=${bsum} (${bt.map((x) => x.batchNo + ':' + x.qty).join(', ')})`);

// ── Employees & roles ──
r = await call(A, 'POST', '/employees', { name: 'Sam', email: 'sales@a.test', password: 'Sales@12345', role: 'SALESMAN' });
log('Employees', 'create salesman', r.status === 201, `status ${r.status}`);
r = await call(A, 'POST', '/employees', { name: 'Mgr', email: 'mgr@a.test', password: 'Mgr@123456', role: 'MANAGER' });
log('Employees', 'create manager', r.status === 201, `status ${r.status}`);
r = await call(A, 'POST', '/employees', { name: 'Evil', email: 'evil@a.test', password: 'Evil@12345', role: 'MASTER_ADMIN' });
log('Security', 'branch admin CANNOT create a MASTER_ADMIN', r.status >= 400, `status ${r.status} role=${r.body?.data?.role}`);
const evil = await login('evil@a.test', 'Evil@12345');
if (evil) {
  const all = await call(evil, 'GET', '/branches');
  log('Security', 'escalated user can list ALL pharmacies', false, `GET /branches → ${all.status}, ${all.body?.data?.length} branches visible`);
}
const sales = await login('sales@a.test', 'Sales@12345');
const mgr = await login('mgr@a.test', 'Mgr@123456');
const salesUser = (await call(A, 'GET', '/employees')).body?.data?.find?.((e) => e.email === 'sales@a.test');
r = await call(mgr, 'PUT', `/employees/${salesUser?.id}`, { role: 'BRANCH_ADMIN' });
log('Security', 'manager cannot promote salesman to BRANCH_ADMIN', r.status >= 400 || r.body?.data?.role !== 'BRANCH_ADMIN', `status ${r.status} role=${r.body?.data?.role}`);
r = await call(A, 'POST', '/employees', { name: 'NoPw', email: 'nopw@a.test' });
log('Employees', 'missing password gives 400 (not 500)', r.status === 400, `status ${r.status}`);

// ── Salesman permissions ──
r = await call(sales, 'PUT', '/settings', { siteName: 'Hacked by salesman' });
log('Security', 'salesman cannot change branch settings', r.status === 403, `status ${r.status}`);
r = await call(sales, 'DELETE', `/customers/${cust.id}`);
log('Security', 'salesman cannot delete customers', r.status === 403, `status ${r.status} ${r.body?.message || ''}`);
r = await call(sales, 'GET', '/backup/export');
log('Security', 'salesman cannot download full backup', r.status === 403, `status ${r.status}`);
r = await call(sales, 'GET', '/reports/profit-loss');
log('Security', 'salesman cannot see profit & loss', r.status === 403, `status ${r.status}`);

r = await call(sales, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 1 }], paidAmount: 10 });
log('Roles', 'salesman can still make a sale', r.status === 201, `status ${r.status} ${r.body?.message || ''}`);
r = await call(sales, 'POST', '/customers', { name: 'Walk-in by salesman' });
log('Roles', 'salesman can add a customer', r.status === 201, `status ${r.status}`);
r = await call(sales, 'GET', '/dashboard');
log('Roles', 'salesman dashboard loads', r.status === 200, `status ${r.status}`);

// ── Cross-tenant reads ──
r = await call(A, 'GET', `/branches/${bB.id}`);
log('Security', "branch A cannot read branch B's details", r.status === 403 || r.status === 404, `status ${r.status} name=${r.body?.data?.name}`);
r = await call(A, 'GET', `/branches/${bB.id}/stats`);
log('Security', "branch A cannot read branch B's stats", r.status === 403 || r.status === 404, `status ${r.status}`);
r = await call(A, 'GET', `/subscriptions/branch/${bB.id}`);
log('Security', "branch A cannot read branch B's subscription", r.status === 403 || r.status === 404, `status ${r.status}`);
r = await call(A, 'POST', '/settings/racks', { rowName: 'Injected', branchId: bB.id });
log('Security', 'rack cannot be injected into branch B', r.body?.data?.branchId !== bB.id, `status ${r.status} branchId=${r.body?.data?.branchId === bB.id ? 'B!' : 'A'}`);
r = await call(sales, 'PUT', `/branches/${bA.id}`, { name: 'Renamed by salesman' });
log('Security', 'salesman cannot rename branch', r.status === 403, `status ${r.status}`);

// ── Reports / dashboard / misc reads ──
const reads = ['/dashboard', '/sales', '/sales/today', '/purchases', '/medicines', '/medicines/stock-summary', '/batches', '/batches/expiry-summary',
  '/stock-adjustments', '/customers', '/suppliers', '/employees', '/employees/login-history', '/notifications', '/audit-logs',
  '/reports/sales', '/reports/purchases', '/reports/stock', '/reports/profit-loss', '/reports/gst', '/reports/closing',
  '/reports/customer-balances', '/reports/supplier-balances', '/export/sales', '/export/inventory', '/export/purchases', '/export/expiry',
  '/backup/export', '/settings/banks', '/settings/racks', '/settings/doctors', '/settings/emergency-contacts', `/subscriptions/branch/${bA.id}`];
for (const p of reads) {
  const x = await call(A, 'GET', p);
  log('Read', `GET ${p}`, x.status === 200, `status ${x.status}${x.status >= 400 ? ' ' + (x.body?.message || '') : ''}`);
}
r = await call(A, 'POST', '/reports/closing', { date: new Date().toISOString().slice(0, 10), openingBalance: 0, cashInHand: 1000 });
log('Finance', 'save day closing', r.status < 300, `status ${r.status} ${r.body?.message || ''}`);
r = await call(master, 'GET', '/notifications');
log('Master', 'master admin notifications load', r.status === 200, `status ${r.status}`);

// Report accuracy: P&L should reflect sales minus cost
const pl = (await call(A, 'GET', '/reports/profit-loss')).body?.data;
console.log('P&L sample:', JSON.stringify(pl)?.slice(0, 400));
const gst = (await call(A, 'GET', '/reports/gst')).body?.data;
console.log('GST sample:', JSON.stringify(gst)?.slice(0, 300));

// ── Deletes with history ──
r = await call(A, 'DELETE', `/customers/${cust.id}`);
log('Data', 'deleting customer with sales gives clear 4xx (not 500)', r.status >= 400 && r.status < 500, `status ${r.status} ${r.body?.message || ''}`);
r = await call(A, 'DELETE', `/medicines/${med.id}`);
log('Data', 'deleting sold medicine gives clear 4xx (not 500)', r.status >= 400 && r.status < 500, `status ${r.status} ${r.body?.message || ''}`);

const fails = results.filter((x) => !x.ok);
console.log(`\n${results.length - fails.length}/${results.length} passed`);
const failures = () => results.filter((x) => !x.ok).length;
process.exitCode = failures() ? 1 : 0;
