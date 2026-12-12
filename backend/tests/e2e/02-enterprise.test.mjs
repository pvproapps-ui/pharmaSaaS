// Phase 3 feature tests — run after e2e.mjs on the same database.
const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const results = [];
const log = (area, name, ok, info = '') => { results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };
async function call(token, method, path, body, raw) {
  const r = await fetch(BASE + path, { method, headers: { ...(raw ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: raw ?? (body ? JSON.stringify(body) : undefined) });
  const ct = r.headers.get('content-type') || '';
  let j = null; if (ct.includes('json')) { try { j = await r.json(); } catch { /* empty */ } } else { await r.arrayBuffer(); }
  return { status: r.status, body: j, ct };
}
const login = async (e, p) => (await call(null, 'POST', '/auth/login', { email: e, password: p })).body?.data?.accessToken;
const num = (v) => Number(v);
const exp = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

const A = await login('admin@a.test', 'Branch@12345');
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');
log('Setup', 'admin + salesman login', !!A && !!S);

// Schedule H1 medicine with stock
let r = await call(A, 'POST', '/medicines', { productName: 'Alprazolam 0.5', tradePrice: 2, mrp: 5, schedule: 'H1', instock: 50, expireDate: exp(300), gstRate: 12 });
const h1 = r.body?.data;
log('Schedule', 'create Schedule H1 medicine with opening stock', r.status === 201 && h1?.schedule === 'H1', `status ${r.status} ${r.body?.message || ''}`);
r = await call(A, 'POST', '/sales', { items: [{ medicineId: h1.id, qty: 2 }], paidAmount: 10 });
log('Schedule', 'H1 sale without prescription is blocked', r.status === 400, r.body?.message);
r = await call(A, 'POST', '/sales', { items: [{ medicineId: h1.id, qty: 2 }], paidAmount: 10, patientName: 'Ravi', doctorName: 'Dr X' });
log('Schedule', 'H1 sale without Rx number is blocked', r.status === 400, r.body?.message);
r = await call(A, 'POST', '/sales', { items: [{ medicineId: h1.id, qty: 2 }], paidAmount: 10, patientName: 'Ravi', patientAge: '42', doctorName: 'Dr X', prescriptionNo: 'RX-881' });
log('Schedule', 'H1 sale without prescriber address is blocked (Rule 65(3)(h))', r.status === 400 && /address/i.test(r.body?.message || ''), r.body?.message);
r = await call(A, 'POST', '/sales', { items: [{ medicineId: h1.id, qty: 2 }], paidAmount: 10, patientName: 'Ravi', patientAge: '42', doctorName: 'Dr X', doctorAddress: 'Clinic Road, Vizag', prescriptionNo: 'RX-881' });
const h1Sale = r.body?.data;
log('Schedule', 'H1 sale with full prescription succeeds', r.status === 201 && h1Sale?.prescriptionNo === 'RX-881', `status ${r.status} ${r.body?.message || ''}`);
r = await call(A, 'GET', '/reports/schedule-register');
log('Schedule', 'schedule register lists the H1 sale with patient & Rx', (r.body?.data || []).some((x) => x.prescriptionNo === 'RX-881' && x.patientName === 'Ravi' && x.doctorAddress === 'Clinic Road, Vizag'), `rows=${r.body?.data?.length}`);

// Discount cap for salesman
await call(A, 'PUT', '/settings/receipt', { maxDiscountPercent: 10 });
const para = (await call(A, 'GET', '/medicines?search=Paracetamol')).body?.data?.[0];
r = await call(S, 'POST', '/sales', { items: [{ medicineId: para.id, qty: 1, discount: 20 }], paidAmount: 10 });
log('Controls', 'salesman 20% discount above 10% cap is refused', r.status === 403, r.body?.message);
r = await call(A, 'POST', '/sales', { items: [{ medicineId: para.id, qty: 1, discount: 20 }], paidAmount: 10 });
log('Controls', 'admin may give 20% discount', r.status === 201 && num(r.body?.data?.totalAmount) === 8, `status ${r.status} total=${r.body?.data?.totalAmount}`);
await call(A, 'PUT', '/settings/receipt', { maxDiscountPercent: '' });

// Cancel invoice
const stockBefore = (await call(A, 'GET', `/medicines/${h1.id}`)).body?.data?.instock;
r = await call(S, 'POST', `/sales/${h1Sale.id}/cancel`, { reason: 'Wrong patient' });
log('Cancel', 'salesman cannot cancel an invoice', r.status === 403, `status ${r.status}`);
r = await call(A, 'POST', `/sales/${h1Sale.id}/cancel`, { reason: 'Wrong patient' });
const stockAfter = (await call(A, 'GET', `/medicines/${h1.id}`)).body?.data?.instock;
log('Cancel', 'admin cancels invoice; stock restored', r.status === 200 && stockAfter === stockBefore + 2, `status ${r.status} stock ${stockBefore} → ${stockAfter}`);
r = await call(A, 'POST', `/sales/${h1Sale.id}/cancel`, { reason: 'again' });
log('Cancel', 'cannot cancel twice', r.status === 400, r.body?.message);
r = await call(A, 'POST', '/sales/return', { saleId: h1Sale.id, items: [{ medicineId: h1.id, qty: 1 }] });
log('Cancel', 'cannot return against a cancelled invoice', r.status === 400, r.body?.message);
r = await call(A, 'GET', '/reports/schedule-register');
log('Cancel', 'cancelled sale drops out of schedule register', !(r.body?.data || []).some((x) => x.prescriptionNo === 'RX-881'));

// Expenses → net profit
r = await call(A, 'POST', '/expenses', { category: 'Rent', amount: 500, date: exp(0), mode: 'BANK' });
log('Expenses', 'record rent expense', r.status === 201, `status ${r.status} ${r.body?.message || ''}`);
r = await call(S, 'POST', '/expenses', { category: 'Tea', amount: 1, date: exp(0) });
log('Expenses', 'salesman can record a cash expense paid from the drawer', r.status === 201);
r = await call(S, 'GET', '/expenses');
log('Expenses', 'salesman cannot see the expense list', r.status === 403);
r = await call(A, 'GET', '/reports/profit-loss');
const pl = r.body?.data;
log('Expenses', 'P&L net profit = gross − expenses − recorded stock losses', pl && num(pl.expenses) === 501 && Math.abs(num(pl.netProfit) - (num(pl.grossProfit) - 501 - num(pl.writeOffLoss) - num(pl.adjustmentLoss))) < 0.01, `gross=${pl?.grossProfit} exp=${pl?.expenses} wo=${pl?.writeOffLoss} adj=${pl?.adjustmentLoss} net=${pl?.netProfit}`);

// Reorder suggestions → PO → receive
const sup = (await call(A, 'GET', '/suppliers')).body?.data?.[0];
r = await call(A, 'POST', '/medicines', { productName: 'Cetirizine 10', tradePrice: 1, mrp: 3, shortStock: 20, supplierId: sup.id });
const cet = r.body?.data;
r = await call(A, 'GET', '/purchase-orders/suggestions');
const sugg = (r.body?.data || []).flatMap((g) => g.items).find((i) => i.id === cet.id);
log('PO', 'out-of-stock medicine appears in reorder suggestions', !!sugg && sugg.suggestedQty > 0, `suggested=${sugg?.suggestedQty}`);
r = await call(A, 'POST', '/purchase-orders', { supplierId: sup.id, items: [{ medicineId: cet.id, qty: 40, estimatedPrice: 1 }] });
const po = r.body?.data;
log('PO', 'create purchase order', r.status === 201 && po?.poNo?.startsWith('PO/'), `status ${r.status} ${po?.poNo || r.body?.message}`);
r = await call(A, 'PATCH', `/purchase-orders/${po.id}/status`, { status: 'SENT' });
log('PO', 'mark PO as sent', r.body?.data?.status === 'SENT');
r = await call(A, 'GET', '/purchase-orders/suggestions');
const sugg2 = (r.body?.data || []).flatMap((g) => g.items).find((i) => i.id === cet.id);
log('PO', 'quantity on order is subtracted from new suggestions', !sugg2 || sugg2.onOrder === 40, `onOrder=${sugg2?.onOrder}`);
r = await call(A, 'POST', '/purchases', { supplierId: sup.id, purchaseOrderId: po.id, grandTotal: 25, items: [{ medicineId: cet.id, qty: 25, supplierPrice: 1, batchNo: 'CT1', expireDate: exp(500), totalAmount: 25 }] });
let poAfter = (await call(A, 'GET', `/purchase-orders/${po.id}`)).body?.data;
log('PO', 'partial receipt marks PO PARTIAL with received qty', r.status === 201 && poAfter?.status === 'PARTIAL' && poAfter.items[0].receivedQty === 25, `status ${poAfter?.status} received=${poAfter?.items?.[0]?.receivedQty}`);
r = await call(A, 'POST', '/purchases', { supplierId: sup.id, purchaseOrderId: po.id, grandTotal: 15, items: [{ medicineId: cet.id, qty: 15, supplierPrice: 1, batchNo: 'CT2', expireDate: exp(500), totalAmount: 15 }] });
poAfter = (await call(A, 'GET', `/purchase-orders/${po.id}`)).body?.data;
log('PO', 'second receipt completes PO (RECEIVED)', poAfter?.status === 'RECEIVED', poAfter?.status);

// Expired stock write-off
r = await call(A, 'POST', '/stock-adjustments', { medicineId: cet.id, type: 'ADD', qty: 6, reason: 'Found', batchNo: 'OLD1', expiryDate: '2024-01-31' });
const expired = (await call(A, 'GET', '/batches?status=expired')).body?.data || [];
const oldB = expired.find((b) => b.batchNo === 'OLD1');
log('Expiry', 'expired batch listed under expired filter', !!oldB, `expired batches=${expired.length}`);
const before = (await call(A, 'GET', `/medicines/${cet.id}`)).body?.data?.instock;
r = await call(A, 'POST', `/batches/${oldB?.id}/write-off`, { reason: 'Expired' });
const after = (await call(A, 'GET', `/medicines/${cet.id}`)).body?.data?.instock;
log('Expiry', 'write-off removes the batch stock', r.status === 200 && after === before - 6, `status ${r.status} stock ${before} → ${after}`);
r = await call(A, 'POST', '/batches/write-off-expired');
log('Expiry', 'bulk write-off of all expired batches', r.status === 200, JSON.stringify(r.body?.data));

// Import
const csv = 'Product Name,Strength,MRP,Purchase Price,GST %,Schedule,Opening Stock,Batch No,Expiry (YYYY-MM-DD)\n'
  + `Azithromycin,500mg,120,80,12,H,30,AZ1,${exp(400)}\n`
  + `Paracetamol 500,,10,5,12,OTC,0,,\n`
  + `Bad Row,,abc,1,12,OTC,0,,\n`
  + `Old Stock,,50,20,12,OTC,5,OS1,2020-01-01\n`;
const fd = new FormData(); fd.append('file', new Blob([csv], { type: 'text/csv' }), 'meds.csv');
r = await call(A, 'POST', '/medicines/import', null, fd);
log('Import', 'CSV import creates valid rows and reports skipped ones', r.status === 200 && r.body?.data?.created === 1 && r.body?.data?.skipped?.length === 3, `${JSON.stringify(r.body?.data || r.body?.message)}`);
const az = (await call(A, 'GET', '/medicines?search=Azithromycin')).body?.data?.[0];
const azB = (await call(A, 'GET', `/batches/medicine/${az?.id}`)).body?.data || [];
log('Import', 'imported medicine has schedule, GST and opening batch', az?.schedule === 'H' && num(az?.gstRate) === 12 && azB[0]?.qty === 30, `schedule=${az?.schedule} gst=${az?.gstRate} batch=${azB[0]?.batchNo}:${azB[0]?.qty}`);
r = await call(A, 'GET', '/medicines/import/template');
log('Import', 'template download', r.status === 200 && r.ct.includes('spreadsheet'), r.ct);
r = await call(S, 'POST', '/medicines/import', null, fd);
log('Import', 'salesman cannot import', r.status === 403);

// IGST for inter-state customer
await call(A, 'PUT', `/branches/${(await call(A, 'GET', '/auth/me')).body.data.branch.id}`, { stateCode: '36' });
r = await call(A, 'POST', '/customers', { name: 'Interstate Distributor', gstNumber: '29ABCDE1234F1Z5' });
const igstCust = r.body?.data;
log('GST', 'customer GSTIN saved and state derived (29)', igstCust?.stateCode === '29', `state=${igstCust?.stateCode}`);
r = await call(A, 'POST', '/sales/quote', { customerId: igstCust.id, items: [{ medicineId: para.id, qty: 1 }] });
log('GST', 'inter-state customer is billed IGST', r.body?.data?.interState === true && num(r.body?.data?.igstAmount) > 0 && num(r.body?.data?.cgstAmount) === 0, `igst=${r.body?.data?.igstAmount} cgst=${r.body?.data?.cgstAmount}`);
r = await call(A, 'POST', '/sales', { customerId: igstCust.id, items: [{ medicineId: para.id, qty: 2 }], paidAmount: 20 });
log('GST', 'B2B IGST sale', r.status === 201 && num(r.body?.data?.igstAmount) > 0, `status ${r.status}`);
r = await call(A, 'GET', '/reports/hsn');
log('GST', 'HSN summary', r.status === 200 && (r.body?.data || []).some((x) => x.hsnCode === '3004'), `rows=${r.body?.data?.length}`);
r = await call(A, 'GET', '/export/gstr1');
log('GST', 'GSTR-1 workbook export', r.status === 200 && r.ct.includes('spreadsheet'), `status ${r.status}`);

// Password reset flow
r = await call(null, 'POST', '/auth/forgot-password', { email: 'nobody@nowhere.test' });
log('Auth', 'forgot-password gives the same answer for unknown emails', r.status === 200);
r = await call(null, 'POST', '/auth/forgot-password', { email: 'mgr@a.test' });
log('Auth', 'forgot-password for real user', r.status === 200);
r = await call(null, 'POST', '/auth/reset-password', { token: 'x'.repeat(64), newPassword: 'Whatever@123' });
log('Auth', 'reset with a bad token is refused', r.status === 400, r.body?.message);

// Inactive medicine cannot be sold
await call(A, 'PUT', `/medicines/${cet.id}`, { isActive: false });
r = await call(A, 'POST', '/sales/quote', { items: [{ medicineId: cet.id, qty: 1 }] });
log('Inventory', 'inactive medicine cannot be billed', r.status === 400, r.body?.message);

// SVG upload blocked
const svg = new FormData(); svg.append('logo', new Blob(['<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'], { type: 'image/svg+xml' }), 'x.svg');
r = await call(A, 'PUT', '/settings', null, svg);
log('Security', 'SVG upload is rejected', r.status === 400, r.body?.message);

const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
const failures = () => results.filter((x) => !x.ok).length;
process.exitCode = failures() ? 1 : 0;
