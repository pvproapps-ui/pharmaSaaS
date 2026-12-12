// Opening a saved purchase invoice and correcting it: qty, rate, MRP, discount,
// GST, lines added or removed. Stock, batches and the supplier's account move by
// the difference only; stock already sold cannot be taken back.
const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const results = [];
const log = (area, name, ok, info = '') => { results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };
async function call(token, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { status: r.status, body: j };
}
const login = async (e, p) => (await call(null, 'POST', '/auth/login', { email: e, password: p })).body?.data?.accessToken;
const month = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 7);
const num = (v) => Number(v);

const A = await login('admin@a.test', 'Branch@12345');
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');
const sup = (await call(A, 'POST', '/suppliers', { name: 'Edit Test Pharma', phone: '9000000001' })).body?.data;
const sup2 = (await call(A, 'POST', '/suppliers', { name: 'Other Edit Pharma', phone: '9000000002' })).body?.data;
const mk = async (name) => (await call(A, 'POST', '/medicines', { productName: name, tradePrice: 10, mrp: 20, instock: 0 })).body?.data;
const [m1, m2, m3] = [await mk('Edit Tab One'), await mk('Edit Syrup Two'), await mk('Edit Cream Three')];
const ledger = async (id) => (await call(A, 'GET', `/suppliers/${id}/ledger`)).body?.data?.ledger;
const stock = async (m) => (await call(A, 'GET', `/medicines/${m.id}`)).body?.data?.instock;
log('Setup', 'supplier and three medicines', !!(sup?.id && sup2?.id && m1?.id && m2?.id && m3?.id));

// 10 × 10 + 5 × 40 at 12% GST = 336
let r = await call(A, 'POST', '/purchases', {
  supplierId: sup.id, invoiceNo: 'ED-1', grandTotal: 336, items: [
    { medicineId: m1.id, qty: 10, supplierPrice: 10, mrp: 20, gstRate: 12, batchNo: 'B1', expireDate: month(400), totalAmount: 112 },
    { medicineId: m2.id, qty: 5, supplierPrice: 40, mrp: 80, gstRate: 12, batchNo: 'B2', expireDate: month(400), totalAmount: 224 },
  ],
});
const pur = r.body?.data;
log('Create', 'purchase ED-1 saved for 336', r.status === 201 && num(pur?.grandTotal) === 336, `${r.status} ${r.body?.message || ''}`);

r = await call(A, 'GET', `/purchases/${pur.id}`);
let d = r.body?.data;
const h1 = d?.histories?.find((h) => h.medicineId === m1.id);
const h2 = d?.histories?.find((h) => h.medicineId === m2.id);
log('Open', 'the invoice opens with every line, MRP, rate, GST and batch', r.status === 200 && d.histories.length === 2 && num(h1?.supplierPrice) === 10 && num(h1?.gstRate) === 12
  && d.batches?.some((b) => b.batchNo === 'B1' && num(b.mrp) === 20), JSON.stringify(d?.histories?.map((h) => [h.qty, h.supplierPrice, h.gstRate])));

const line = (h, m, over = {}) => ({ historyId: h?.id, medicineId: m.id, qty: h ? h.qty : 1, freeQty: h?.freeQty ?? 0, supplierPrice: num(h?.supplierPrice ?? 10), mrp: 20, discount: num(h?.discount ?? 0), gstRate: num(h?.gstRate ?? 12), batchNo: h?.batchNo, expireDate: month(400), totalAmount: 0, ...over });

// Salesman cannot edit
r = await call(S, 'PUT', `/purchases/${pur.id}`, { items: [line(h1, m1)] });
log('Access', 'a salesman cannot edit purchases', r.status === 403);

// ── Correct qty, rate, MRP, discount ──
// Line 1: 12 + 1 free at 10, disc 10% → 108; line 2: rate 40 → 38, MRP 85 → 190. Taxable 298, GST 35.76 → 333.76
r = await call(A, 'PUT', `/purchases/${pur.id}`, {
  invoiceNo: 'ED-1A', items: [line(h1, m1, { qty: 12, freeQty: 1, discount: 10 }), line(h2, m2, { supplierPrice: 38, mrp: 85 })],
});
log('Edit', 'qty, free, rate, MRP and discount corrected', r.status === 200 && num(r.body?.data?.grandTotal) === 333.76 && r.body?.data?.invoiceNo === 'ED-1A', `${r.status} ${r.body?.message || ''} ${r.body?.data?.grandTotal}`);
log('Edit', 'stock moves by the difference only (10 → 13)', await stock(m1) === 13 && await stock(m2) === 5);
d = (await call(A, 'GET', `/purchases/${pur.id}`)).body?.data;
const b2 = d.batches.find((b) => b.medicineId === m2.id);
log('Edit', 'batch keeps its id and takes the new MRP and cost', d.histories.length === 2 && num(b2?.mrp) === 85 && num(b2?.purchasePrice) === 38 && d.batches.length === 2);
let lg = await ledger(sup.id);
log('Edit', 'supplier ledger follows the new total', num(lg?.totalDue) === 333.76 && num(d.account?.dueAmount) === 333.76, JSON.stringify(lg));

// ── Add a line and remove one ──
const h1b = d.histories.find((h) => h.medicineId === m1.id), h2b = d.histories.find((h) => h.medicineId === m2.id);
r = await call(A, 'PUT', `/purchases/${pur.id}`, { items: [line(h1b, m1), { medicineId: m3.id, qty: 4, supplierPrice: 25, mrp: 50, gstRate: 18, batchNo: 'B3', expireDate: month(300), totalAmount: 100 }] });
log('Lines', 'a missed line is added and a wrong one removed', r.status === 200, `${r.status} ${r.body?.message || ''}`);
log('Lines', 'stock: removed line goes out, added line comes in', await stock(m2) === 0 && await stock(m3) === 4 && await stock(m1) === 13);
d = (await call(A, 'GET', `/purchases/${pur.id}`)).body?.data;
log('Lines', 'invoice now lists the two lines', d.histories.length === 2 && d.histories.some((h) => h.medicineId === m3.id && h.batchNo === 'B3'));
const mv = (await call(A, 'GET', `/medicines/${m2.id}`)).body?.data;
log('Lines', 'removed line\'s batch is emptied', mv?.instock === 0);

// ── Sold stock cannot be taken back ──
await call(A, 'POST', '/sales', { items: [{ medicineId: m3.id, qty: 3 }], paidAmount: 150, paymentMode: 'CASH' });
d = (await call(A, 'GET', `/purchases/${pur.id}`)).body?.data;
const h3 = d.histories.find((h) => h.medicineId === m3.id), h1c = d.histories.find((h) => h.medicineId === m1.id);
r = await call(A, 'PUT', `/purchases/${pur.id}`, { items: [line(h1c, m1), line(h3, m3, { qty: 2, supplierPrice: 25, gstRate: 18 })] });
log('Guard', '3 of 4 sold: cannot reduce the line to 2', r.status === 400 && /still in stock/.test(r.body?.message || ''), r.body?.message);
log('Guard', 'nothing changed when refused', await stock(m3) === 1 && await stock(m1) === 13);
r = await call(A, 'PUT', `/purchases/${pur.id}`, { items: [line(h1c, m1), line(h3, m3, { qty: 3, supplierPrice: 25, gstRate: 18 })] });
log('Guard', 'reducing by what is still in stock is allowed', r.status === 200 && await stock(m3) === 0, r.body?.message);

// ── Payments and supplier ──
d = (await call(A, 'GET', `/purchases/${pur.id}`)).body?.data;
const total = num(d.grandTotal);
r = await call(A, 'PUT', `/purchases/${pur.id}`, { supplierId: sup2.id, items: d.histories.map((h) => line(h, h.medicineId === m1.id ? m1 : m3)) });
log('Supplier', 'wrong supplier can be changed before payment', r.status === 200 && r.body?.data?.supplierId === sup2.id);
log('Supplier', 'the invoice moves from one ledger to the other', num((await ledger(sup.id))?.totalDue) === 0 && num((await ledger(sup2.id))?.totalDue) === total, `${JSON.stringify(await ledger(sup.id))} ${JSON.stringify(await ledger(sup2.id))}`);
await call(A, 'POST', '/suppliers/payment', { supplierId: sup2.id, accountId: d.account.id, type: 'CASH', paidAmount: 100 });
d = (await call(A, 'GET', `/purchases/${pur.id}`)).body?.data;
r = await call(A, 'PUT', `/purchases/${pur.id}`, { supplierId: sup.id, items: d.histories.map((h) => line(h, h.medicineId === m1.id ? m1 : m3)) });
log('Supplier', 'after a payment the supplier cannot be changed', r.status === 400, r.body?.message);
r = await call(A, 'PUT', `/purchases/${pur.id}`, { items: [line(d.histories.find((h) => h.medicineId === m1.id), m1, { qty: 1, freeQty: 0, discount: 0 }), line(d.histories.find((h) => h.medicineId === m3.id), m3, { supplierPrice: 25, gstRate: 18 })] });
log('Supplier', 'total cannot fall below what was already paid', r.status === 400 && /already been paid/.test(r.body?.message || ''), r.body?.message);
r = await call(A, 'PUT', `/purchases/${pur.id}`, { roundOff: 0.24, items: d.histories.map((h) => line(h, h.medicineId === m1.id ? m1 : m3)) });
d = (await call(A, 'GET', `/purchases/${pur.id}`)).body?.data;
log('Supplier', 'round off corrected; due = total − paid', r.status === 200 && num(d.account.dueAmount) === Math.round((num(d.grandTotal) - 100) * 100) / 100 && num(d.roundOff) === 0.24, `${d.grandTotal} ${d.account.dueAmount}`);

// ── Duplicate invoice number ──
await call(A, 'POST', '/purchases', { supplierId: sup2.id, invoiceNo: 'ED-2', grandTotal: 10, items: [{ medicineId: m1.id, qty: 1, supplierPrice: 10, batchNo: 'X', expireDate: month(300), totalAmount: 10 }] });
r = await call(A, 'PUT', `/purchases/${pur.id}`, { invoiceNo: 'ED-2', items: d.histories.map((h) => line(h, h.medicineId === m1.id ? m1 : m3)) });
log('Invoice', 'cannot take another invoice\'s number', r.status === 409);

// ── Returned invoice is closed ──
await call(A, 'POST', '/purchases/return', { purchaseId: pur.id, items: [{ medicineId: m1.id, qty: 1, deductionAmount: 0 }] });
r = await call(A, 'PUT', `/purchases/${pur.id}`, { items: d.histories.map((h) => line(h, h.medicineId === m1.id ? m1 : m3)) });
log('Return', 'an invoice with a return cannot be edited', r.status === 400 && /returned/.test(r.body?.message || ''), r.body?.message);

const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
