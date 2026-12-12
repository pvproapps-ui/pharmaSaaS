// Inventory ledger, concurrency, idempotency, quarantine/recall, stock counts,
// inter-branch transfers and read-only subscriptions. Runs after 01–05.
const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const results = [];
const log = (area, name, ok, info = '') => { results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };
async function call(token, method, path, body, headers = {}) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { status: r.status, body: j, headers: r.headers };
}
const login = async (e, p) => (await call(null, 'POST', '/auth/login', { email: e, password: p })).body?.data?.accessToken;
const exp = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const num = Number;

const master = await login('master@test.local', 'Master@12345');
const A = await login('admin@a.test', 'Branch@12345');
const B = await login('admin@b.test', 'Branch@12345');
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');

// Every earlier suite sold, returned, cancelled, adjusted, imported and wrote off stock
let r = await call(A, 'GET', '/inventory/reconcile');
log('Ledger', 'books balance after every workflow in suites 01–05', r.status === 200 && r.body?.data?.balanced === true,
  JSON.stringify({ meds: r.body?.data?.medicines?.slice(0, 3), batches: r.body?.data?.batches?.slice(0, 3) }));
r = await call(B, 'GET', '/inventory/reconcile');
log('Ledger', 'other branch balances too', r.body?.data?.balanced === true);

// ── One medicine through its whole life ──
const sup = (await call(A, 'POST', '/suppliers', { name: 'Ledger Supplier' })).body?.data;
const med = (await call(A, 'POST', '/medicines', { productName: 'Ledger Tab', strength: '10mg', form: 'Tablet', tradePrice: 10, mrp: 20, barcode: '8901234567001' })).body?.data;
r = await call(A, 'POST', '/purchases', { supplierId: sup.id, invoiceNo: 'LED-1', grandTotal: 840, items: [
  { medicineId: med.id, qty: 50, supplierPrice: 10, discount: 10, mrp: 20, batchNo: 'LB-EARLY', expireDate: exp(60), gstRate: 12, totalAmount: 504 },
  { medicineId: med.id, qty: 30, supplierPrice: 10, mrp: 20, batchNo: 'LB-LATE', expireDate: exp(400), gstRate: 12, totalAmount: 336 },
] });
log('Purchase', 'purchase two batches', r.status === 201, `status ${r.status} ${r.body?.message || ''}`);
const batches = (await call(A, 'GET', `/batches/medicine/${med.id}`)).body?.data || [];
const early = batches.find((b) => b.batchNo === 'LB-EARLY');
const late = batches.find((b) => b.batchNo === 'LB-LATE');
log('Costing', 'batch cost is after discount, excluding GST (10 − 10% = 9)', num(early?.purchasePrice) === 9 && num(late?.purchasePrice) === 10, `${early?.purchasePrice} / ${late?.purchasePrice}`);

const sale = (await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 4 }], paidAmount: 80, paymentMode: 'CASH' })).body?.data;
log('Sale', 'sell 4 (earliest expiry first)', !!sale?.id && sale.details?.[0]?.batchId === early?.id);
r = await call(A, 'GET', `/inventory/movements?medicineId=${med.id}&limit=20`);
const mv = r.body?.data || [];
const saleMv = mv.find((m) => m.type === 'SALE');
log('Ledger', 'sale movement: −4, cost 9, linked to the invoice, balance after 76', saleMv?.qty === -4 && saleMv?.unitCost === 9 && saleMv?.refId === sale.id && saleMv?.balanceAfter === 76,
  JSON.stringify(saleMv && { qty: saleMv.qty, unitCost: saleMv.unitCost, balanceAfter: saleMv.balanceAfter }));
log('Ledger', 'purchase movements carry the supplier bill number', mv.filter((m) => m.type === 'PURCHASE' && m.refNo === 'LED-1').length === 2);
log('Ledger', 'records who did it', !!saleMv?.userName);

// ── Concurrency: the same return / cancel twice at once ──
const s2 = (await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 2 }], paidAmount: 40 })).body?.data;
const rets = await Promise.all([1, 2].map(() => call(A, 'POST', '/sales/return', { saleId: s2.id, items: [{ medicineId: med.id, qty: 2 }] })));
log('Concurrency', 'two simultaneous returns of the same items: only one succeeds', rets.filter((x) => x.status === 201).length === 1, rets.map((x) => x.status).join(','));
const s3 = (await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 3 }], paidAmount: 60 })).body?.data;
const cans = await Promise.all([1, 2].map(() => call(A, 'POST', `/sales/${s3.id}/cancel`, { reason: 'double click test' })));
log('Concurrency', 'two simultaneous cancels: stock restored once', cans.filter((x) => x.status === 200).length === 1, cans.map((x) => x.status).join(','));
let m = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data;
log('Concurrency', 'stock is 76 after return + cancel', m?.instock === 76, `instock ${m?.instock}`);

// ── Idempotency ──
const key = `test-${Date.now()}-abcdef`;
const i1 = await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 1 }], paidAmount: 20 }, { 'Idempotency-Key': key });
const i2 = await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 1 }], paidAmount: 20 }, { 'Idempotency-Key': key });
log('Idempotency', 'retry with the same key returns the same invoice', i1.status === 201 && i2.status === 201 && i1.body?.data?.id === i2.body?.data?.id && i2.headers.get('idempotent-replay') === 'true');
const key2 = `test-${Date.now()}-parallel`;
const par = await Promise.all([1, 2, 3].map(() => call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 1 }], paidAmount: 20 }, { 'Idempotency-Key': key2 })));
const ids = new Set(par.filter((x) => x.status === 201).map((x) => x.body?.data?.id));
log('Idempotency', 'three parallel copies create one invoice', ids.size === 1 && par.every((x) => x.status === 201 || x.status === 409), par.map((x) => x.status).join(','));
m = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data;
log('Idempotency', 'stock deducted once per key (74)', m?.instock === 74, `instock ${m?.instock}`);
const bad = await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 99999 }], paidAmount: 0 }, { 'Idempotency-Key': `${key}-fail` });
const badRetry = await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 1 }], paidAmount: 20 }, { 'Idempotency-Key': `${key}-fail` });
log('Idempotency', 'a failed request frees its key for a corrected retry', bad.status === 400 && badRetry.status === 201);

// ── Quarantine & recall ──
r = await call(S, 'PATCH', `/batches/${early.id}/status`, { status: 'QUARANTINED', reason: 'Damaged carton' });
log('Roles', 'salesman cannot quarantine', r.status === 403);
r = await call(A, 'PATCH', `/batches/${early.id}/status`, { status: 'QUARANTINED' });
log('Quarantine', 'reason required', r.status === 400);
r = await call(A, 'PATCH', `/batches/${early.id}/status`, { status: 'QUARANTINED', reason: 'Damaged carton' });
log('Quarantine', 'quarantine a batch', r.status === 200 && r.body?.data?.status === 'QUARANTINED');
const s4 = (await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 2 }], paidAmount: 40 })).body?.data;
log('Quarantine', 'billing skips the quarantined batch (sold from the later one)', s4?.details?.[0]?.batchId === late.id);
r = await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, batchId: early.id, qty: 1 }], paidAmount: 20 });
log('Quarantine', 'quarantined batch cannot be picked explicitly', r.status === 400 && /quarantined/i.test(r.body?.message || ''));
r = await call(A, 'PATCH', `/batches/${early.id}/status`, { status: 'ACTIVE' });
log('Quarantine', 'release back to sale', r.status === 200);
r = await call(A, 'POST', '/batches/recall', { batchNo: 'lb-early', reason: 'CDSCO alert 12/2026' });
log('Recall', 'recall by batch number lists who bought it', r.status === 200 && r.body?.data?.batches === 1 && r.body?.data?.soldTo?.length >= 1, `${r.status} sold=${r.body?.data?.soldTo?.length}`);
r = await call(B, 'POST', '/batches/recall', { batchNo: 'LB-EARLY', reason: 'other branch' });
log('Security', "recall cannot reach another branch's batches", r.status === 404);
const mgrCheck = await call(A, 'PATCH', `/batches/${early.id}/status`, { status: 'ACTIVE' });
log('Recall', 'branch admin can release a recalled batch (audited)', mgrCheck.status === 200);
await call(A, 'PATCH', `/batches/${early.id}/status`, { status: 'RETURN_PENDING', reason: 'Near expiry — return to supplier' });

// ── Write-off through the ledger ──
r = await call(A, 'POST', `/batches/${early.id}/write-off`, { reason: 'Damaged' });
log('Write-off', 'write off a batch', r.status === 200);
r = await call(A, 'GET', `/inventory/movements?medicineId=${med.id}&type=WRITE_OFF`);
log('Write-off', 'WRITE_OFF movement valued at batch cost', r.body?.data?.[0]?.unitCost === 9 && r.body?.data?.[0]?.value < 0);

// ── Stock count ──
r = await call(A, 'POST', '/stock-counts', { medicineIds: [med.id], notes: 'Shelf A' });
const cnt = r.body?.data;
log('Count', 'start a count', r.status === 201 && !!cnt?.countNo);
const detail = (await call(A, 'GET', `/stock-counts/${cnt.id}`)).body?.data;
const lateLine = detail?.items?.find((i) => i.batchId === late.id);
log('Count', 'snapshot per batch', !!lateLine && lateLine.systemQty > 0, JSON.stringify(detail?.items?.map((i) => [i.batch?.batchNo, i.systemQty])));
r = await call(S, 'PUT', `/stock-counts/${cnt.id}/items`, { items: [{ id: lateLine.id, countedQty: lateLine.systemQty - 3 }] });
log('Count', 'salesman can enter counted quantities', r.status === 200);
r = await call(S, 'POST', `/stock-counts/${cnt.id}/post`);
log('Roles', 'salesman cannot post a count', r.status === 403);
const before = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data?.instock;
r = await call(A, 'POST', `/stock-counts/${cnt.id}/post`);
log('Count', 'post: 3 units short removed', r.status === 200 && r.body?.data?.unitsRemoved === 3, JSON.stringify(r.body?.data));
const after = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data?.instock;
log('Count', 'stock reduced by the variance only', before - after === 3, `${before} → ${after}`);
r = await call(A, 'POST', `/stock-counts/${cnt.id}/post`);
log('Count', 'cannot post twice', r.status === 400);

// ── Inter-branch transfers ──
r = await call(A, 'GET', '/transfers/targets');
log('Transfer', 'no targets before branches are grouped', r.status === 200 && r.body?.data?.length === 0);
const bC = (await call(master, 'POST', '/branches', { name: 'Pharmacy C (A owner)', code: 'BRC', currency: 'INR', symbol: '₹', adminName: 'Admin C', adminEmail: 'admin@c.test', adminPassword: 'Branch@12345' })).body?.data;
const C = await login('admin@c.test', 'Branch@12345');
const bA = (await call(A, 'GET', '/auth/me')).body?.data?.branch;
r = await call(A, 'POST', '/transfers', { toBranchId: bC.id, items: [{ medicineId: med.id, qty: 5 }] });
log('Security', 'cannot send stock to a branch outside the organisation', r.status === 403);
r = await call(A, 'POST', '/organizations', { name: 'Own org' });
log('Roles', 'only the master admin manages organisations', r.status === 403);
r = await call(master, 'POST', '/organizations', { name: 'Owner of A and C', branchIds: [bA.id, bC.id] });
log('Org', 'group branches A and C', r.status === 201);
r = await call(A, 'GET', '/transfers/targets');
log('Transfer', 'C is now a target', r.body?.data?.some((x) => x.id === bC.id));
const aBefore = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data?.instock;
r = await call(A, 'POST', '/transfers', { toBranchId: bC.id, items: [{ medicineId: med.id, qty: 5 }], notes: 'Top up' });
const trf = r.body?.data;
log('Transfer', 'dispatch 5 units', r.status === 201 && !!trf?.transferNo, `${r.status} ${r.body?.message || ''}`);
const aAfter = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data?.instock;
log('Transfer', 'stock leaves the sender at dispatch', aBefore - aAfter === 5);
r = await call(B, 'POST', `/transfers/${trf.id}/receive`);
log('Security', 'another pharmacy cannot receive it', r.status === 404);
r = await call(A, 'POST', `/transfers/${trf.id}/receive`);
log('Security', 'the sender cannot receive its own transfer', r.status === 404);
r = await call(C, 'POST', `/transfers/${trf.id}/receive`);
log('Transfer', 'receiver confirms arrival', r.status === 200 && r.body?.data?.status === 'RECEIVED', `${r.status} ${r.body?.message || ''}`);
const cMed = (await call(C, 'GET', '/medicines?search=8901234567001')).body?.data?.[0];
log('Transfer', 'product created in C with the stock, same batch & cost', cMed?.instock === 5, `instock ${cMed?.instock}`);
const cBatch = (await call(C, 'GET', `/batches/medicine/${cMed?.id}`)).body?.data?.[0];
log('Transfer', 'batch number, expiry and cost travel with the stock', cBatch?.batchNo === 'LB-LATE' && num(cBatch?.purchasePrice) === 10);
r = await call(A, 'POST', `/transfers/${trf.id}/cancel`);
log('Transfer', 'a received transfer cannot be cancelled', r.status === 400);
const trf2 = (await call(A, 'POST', '/transfers', { toBranchId: bC.id, items: [{ medicineId: med.id, qty: 2 }] })).body?.data;
r = await call(A, 'POST', `/transfers/${trf2.id}/cancel`);
const aBack = (await call(A, 'GET', `/medicines/${med.id}`)).body?.data?.instock;
log('Transfer', 'cancel before receipt puts the stock back', r.status === 200 && aBack === aAfter, `${aAfter} → ${aBack}`);
r = await call(A, 'GET', '/organizations/summary');
log('Org', 'consolidated branch summary for the owner', r.status === 200 && r.body?.data?.branches?.length === 2);
r = await call(B, 'GET', '/organizations/summary');
log('Security', 'branch outside an organisation gets no consolidated view', r.status === 400);

for (const [name, t] of [['A', A], ['C', C]]) {
  r = await call(t, 'GET', '/inventory/reconcile');
  log('Ledger', `branch ${name} still balances after all of the above`, r.body?.data?.balanced === true, JSON.stringify(r.body?.data?.medicines?.slice(0, 2)));
}
r = await call(A, 'GET', '/inventory/valuation');
log('Valuation', 'stock valued at cost with blocked/expired split', r.status === 200 && r.body?.data?.costValue > 0 && 'blockedCostValue' in r.body.data);

// ── Expired subscription = read-only, never locked out ──
const plan = (await call(master, 'POST', '/subscriptions/plans', { name: 'E2E Plan', monthlyPrice: 500, yearlyPrice: 5000 })).body?.data;
const twoYearsAgo = new Date(Date.now() - 730 * 864e5).toISOString();
r = await call(master, 'POST', `/subscriptions/branch/${bC.id}`, { planId: plan?.id, interval: 'MONTHLY', startDate: twoYearsAgo, pricePaid: 500 });
log('Subscription', 'old subscription on C', r.status < 300, `${r.status} ${r.body?.message || ''}`);
const c2Login = await call(null, 'POST', '/auth/login', { email: 'admin@c.test', password: 'Branch@12345' });
const C2 = c2Login.body?.data?.accessToken;
log('Subscription', 'expired pharmacy can still sign in', !!C2, `${c2Login.status} ${c2Login.body?.message || ''}`);
r = await call(C2, 'GET', '/auth/me');
log('Subscription', '/auth/me says read-only', r.body?.data?.subscription?.level === 'read-only');
r = await call(C2, 'GET', '/medicines');
log('Subscription', 'can read its data', r.status === 200 && r.headers.get('x-subscription-access') === 'read-only');
r = await fetch(BASE + '/export/inventory', { headers: { Authorization: `Bearer ${C2}` } });
log('Subscription', 'can export its data', r.status === 200);
r = await call(C2, 'POST', '/medicines', { productName: 'Blocked', tradePrice: 1, mrp: 2 });
log('Subscription', 'cannot record new business (402)', r.status === 402 && /SUBSCRIPTION_READ_ONLY/.test(r.body?.message || ''));
r = await call(master, 'POST', `/subscriptions/branch/${bC.id}`, { planId: plan?.id, interval: 'YEARLY', pricePaid: 5000 });
r = await call(C2, 'POST', '/medicines', { productName: 'After renewal', tradePrice: 1, mrp: 2 });
log('Subscription', 'renewal restores full access', r.status === 201, `${r.status} ${r.body?.message || ''}`);

const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
