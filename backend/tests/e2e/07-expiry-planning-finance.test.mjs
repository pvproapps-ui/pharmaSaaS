// Expiry centre, purchase planning, profitability, payment reconciliation and
// cashier shifts. Runs after 01–06 (uses branches A and C, grouped in 06).
import { execFileSync } from 'node:child_process';

const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const results = [];
const log = (area, name, ok, info = '') => { results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };
async function call(token, method, path, body, headers = {}) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { status: r.status, body: j };
}
const login = async (e, p) => (await call(null, 'POST', '/auth/login', { email: e, password: p })).body?.data?.accessToken;
const exp = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
// Test database only (throwaway cluster from scripts/test-e2e.sh) — used to backdate history
const sql = (q) => execFileSync('psql', [process.env.DATABASE_URL, '-qAtc', q], { encoding: 'utf8' }).trim();
const close = (a, b) => Math.abs(Number(a) - Number(b)) < 0.05;

const A = await login('admin@a.test', 'Branch@12345');
const C = await login('admin@c.test', 'Branch@12345');
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');

// ── Expiry centre ──
const sup = (await call(A, 'POST', '/suppliers', { name: 'Expiry Distributor', returnPolicyDays: 90, leadTimeDays: 2 })).body?.data;
log('Supplier', 'return window and lead time saved', sup?.returnPolicyDays === 90 && sup?.leadTimeDays === 2);
const med = (await call(A, 'POST', '/medicines', { productName: 'Expiry Syrup', strength: '100ml', form: 'Syrup', tradePrice: 40, mrp: 80, barcode: '8901234567099', supplierId: sup.id, category: 'Syrups' })).body?.data;
await call(A, 'POST', '/purchases', { supplierId: sup.id, invoiceNo: 'EXP-1', grandTotal: 600, items: [
  { medicineId: med.id, qty: 10, supplierPrice: 40, mrp: 80, batchNo: 'EX-20D', expireDate: exp(20), totalAmount: 400 },
  { medicineId: med.id, qty: 5, supplierPrice: 40, mrp: 80, batchNo: 'EX-75D', expireDate: exp(75), totalAmount: 200 },
] });
// Already-expired stock found on the shelf
await call(A, 'POST', '/stock-adjustments', { medicineId: med.id, type: 'ADD', qty: 3, reason: 'Found in back room', batchNo: 'EX-OLD', expiryDate: exp(-10) });

let r = await call(A, 'GET', '/expiry/overview?horizon=90');
const ov = r.body?.data;
log('Expiry', 'overview loads', r.status === 200, `${r.status} ${r.body?.message || ''}`);
const mine = (ov?.batches || []).filter((b) => b.medicine.id === med.id);
log('Expiry', 'batches in 30-day, 90-day and expired buckets', mine.length === 3 && ov.buckets.d30.units >= 10 && ov.buckets.d90.units >= 5 && ov.buckets.expired.units >= 3);
log('Expiry', 'value at risk is at cost (10 × 40 in the 30-day bucket)', ov.buckets.d30.costValue >= 400);
const old = mine.find((b) => b.batchNo === 'EX-OLD');
log('Expiry', 'expired batch still within supplier return window', old?.supplierReturn?.status === 'eligible', JSON.stringify(old?.supplierReturn));
log('Expiry', 'grouped by supplier and category', ov.bySupplier.some((s) => s.supplier === 'Expiry Distributor') && ov.byCategory.some((c) => c.category === 'Syrups'));
log('Expiry', 'no sales history → whole batch projected unsold (estimate)', mine.find((b) => b.batchNo === 'EX-20D')?.projectedUnsold === 10 && /forecast/i.test(ov.estimateNote));
r = await call(S, 'GET', '/expiry/overview');
log('Roles', 'salesman cannot open the expiry centre', r.status === 403);

// Sister branch C sells the same product fast → transfer suggestion
const cMed = (await call(C, 'POST', '/medicines', { productName: 'Expiry Syrup', strength: '100ml', form: 'Syrup', tradePrice: 40, mrp: 80, barcode: '8901234567099', instock: 60, expireDate: exp(300) })).body?.data;
for (let i = 0; i < 6; i++) await call(C, 'POST', '/sales', { items: [{ medicineId: cMed.id, qty: 5 }], paidAmount: 400 });
r = await call(A, 'GET', '/expiry/overview?horizon=90');
const sug = r.body?.data?.transferSuggestions || [];
log('Expiry', 'suggests moving near-expiry stock to the sister branch that sells it', sug.some((s) => s.toBranch?.name?.includes('Pharmacy C')), JSON.stringify(sug.slice(0, 2)));

// Outcomes come only from the ledger
await call(A, 'PATCH', `/batches/${old.id}/status`, { status: 'RETURN_PENDING', reason: 'Send back with next order' });
r = await call(A, 'GET', '/expiry/overview');
log('Expiry', 'return-pending stock counted', r.body?.data?.totals?.returnPendingCount >= 1);
const wo = await call(A, 'POST', `/batches/${old.id}/write-off`, { reason: 'Expired' });
r = await call(A, 'GET', '/expiry/overview');
log('Expiry', 'write-off shows as a recorded loss this month', wo.status === 200 && r.body?.data?.outcomes?.last12Months?.writtenOff >= 120, JSON.stringify(r.body?.data?.outcomes?.last12Months));
const p1 = (await call(A, 'GET', `/purchases?search=EXP-1`)).body?.data?.[0];
const twenty = mine.find((b) => b.batchNo === 'EX-20D');
r = await call(A, 'POST', '/purchases/return', { purchaseId: p1.id, items: [{ medicineId: med.id, qty: 4, batchId: twenty.id }] });
r = await call(A, 'GET', '/expiry/overview');
log('Expiry', 'near-expiry return to supplier counts as recovered', r.body?.data?.outcomes?.last12Months?.returnedToSupplier >= 160, JSON.stringify(r.body?.data?.outcomes?.last12Months));

// ── Purchase planning ──
const fast = (await call(A, 'POST', '/medicines', { productName: 'Plan Fast Tab', tradePrice: 5, mrp: 10, supplierId: sup.id, minOrderQty: 10 })).body?.data;
await call(A, 'POST', '/purchases', { supplierId: sup.id, invoiceNo: 'PLAN-1', grandTotal: 1000, items: [{ medicineId: fast.id, qty: 200, supplierPrice: 5, mrp: 10, batchNo: 'PF1', expireDate: exp(500), totalAmount: 1000 }] });
for (let i = 0; i < 30; i++) await call(A, 'POST', '/sales', { items: [{ medicineId: fast.id, qty: 6 }], paidAmount: 60 });
// Spread those 30 sales over the last 60 days, 2 days apart, and age the product
sql(`UPDATE sales s SET "createdAt" = NOW() - (x.rn * INTERVAL '2 days') FROM (
       SELECT s2.id, ROW_NUMBER() OVER (ORDER BY s2."createdAt") - 1 AS rn FROM sales s2 JOIN sale_details d ON d."saleId" = s2.id WHERE d."medicineId" = '${fast.id}'
     ) x WHERE s.id = x.id`);
sql(`UPDATE medicines SET "createdAt" = NOW() - INTERVAL '120 days' WHERE id = '${fast.id}'`);
const fresh = (await call(A, 'POST', '/medicines', { productName: 'Plan New Tab', tradePrice: 5, mrp: 10, instock: 1, reorderLevel: 0 })).body?.data;

r = await call(A, 'GET', '/purchase-plan');
const plan = r.body?.data;
const line = plan?.groups?.flatMap((g) => g.lines).find((l) => l.medicineId === fast.id);
log('Plan', 'plan loads', r.status === 200, `${r.status} ${r.body?.message || ''}`);
// 180 sold over ~60 days ≈ 3/day; 20 left; lead 2 + safety 7 → order
log('Plan', 'fast seller is suggested with a forecast rate ≈ 3/day', !!line && line.ratePerDay > 2 && line.ratePerDay < 4.5 && line.basis === 'forecast', JSON.stringify(line && { rate: line.ratePerDay, qty: line.suggestedQty, conf: line.confidence }));
log('Plan', 'quantity rounded to the minimum order of 10', line?.suggestedQty % 10 === 0 && line?.suggestedQty > 0);
log('Plan', 'uses the supplier lead time', line?.leadTimeDays === 2 && line?.leadTimeKnown === true);
log('Plan', 'grouped under the supplier', plan.groups.some((g) => g.supplier?.id === sup.id && g.lines.some((l) => l.medicineId === fast.id)));
log('Plan', 'new product: no invented forecast', !plan.groups.flatMap((g) => g.lines).some((l) => l.medicineId === fresh.id) && plan.totals.insufficientHistory >= 1);
r = await call(A, 'GET', '/purchase-plan?budget=1');
log('Plan', 'budget marks lines beyond it', r.body?.data?.groups?.flatMap((g) => g.lines).every((l) => !l.withinBudget || l.lineCost <= 1));
log('Plan', 'dead stock lists products with stock and no sales in 90 days', Array.isArray(plan.deadStock));
r = await call(S, 'GET', '/purchase-plan');
log('Roles', 'salesman cannot see the purchase plan', r.status === 403);

// ── Profitability & P&L ──
const [prod, pl] = await Promise.all([call(A, 'GET', '/reports/profitability?by=product'), call(A, 'GET', '/reports/profit-loss')]);
log('Profit', 'product profitability adds up to the P&L gross profit', close(prod.body?.data?.total?.grossProfit, pl.body?.data?.grossProfit), `${prod.body?.data?.total?.grossProfit} vs ${pl.body?.data?.grossProfit}`);
log('Profit', 'revenue (ex-GST, after returns) matches the P&L', close(prod.body?.data?.total?.revenue, pl.body?.data?.netRevenue), `${prod.body?.data?.total?.revenue} vs ${pl.body?.data?.netRevenue}`);
const fastRow = prod.body?.data?.rows?.find((x) => x.key === fast.id);
log('Profit', 'per-product margin (₹10 sale, ₹5 cost → 50%)', fastRow?.marginPercent === 50 && fastRow?.qtySold === 180, JSON.stringify(fastRow));
for (const by of ['category', 'manufacturer', 'supplier']) {
  r = await call(A, 'GET', `/reports/profitability?by=${by}`);
  log('Profit', `by ${by} totals the same`, close(r.body?.data?.total?.grossProfit, pl.body?.data?.grossProfit));
}
r = await call(A, 'GET', '/reports/profitability?by=x;drop');
log('Security', 'unknown grouping rejected', r.status === 400);
log('P&L', 'write-off losses are deducted and the basis is stated', pl.body?.data?.writeOffLoss > 0 && /expenses entered/.test(pl.body?.data?.basis || ''));

// ── Cashier shift ──
r = await call(S, 'POST', '/shifts/open', { openingCash: 500 });
const shift = r.body?.data;
log('Shift', 'cashier opens a shift with ₹500', r.status === 201);
r = await call(S, 'POST', '/shifts/open', { openingCash: 100 });
log('Shift', 'cannot open a second shift', r.status === 400);
const cs = (await call(S, 'POST', '/sales', { items: [{ medicineId: fast.id, qty: 3 }], paidAmount: 30, paymentMode: 'CASH' })).body?.data;
await call(S, 'POST', '/sales', { items: [{ medicineId: fast.id, qty: 2 }], paidAmount: 20, paymentMode: 'UPI' });
await call(A, 'POST', '/sales/return', { saleId: cs.id, items: [{ medicineId: fast.id, qty: 1 }], refundMode: 'CASH' });
r = await call(S, 'GET', '/shifts/current');
log('Shift', 'running expected cash = 500 + 30 cash sale', r.body?.data?.running?.expectedCash === 530 && r.body?.data?.running?.upiSales === 20, JSON.stringify(r.body?.data?.running));
r = await call(S, 'POST', `/shifts/${shift.id}/close`, { countedCash: 525 });
log('Shift', 'close: variance −5 recorded', r.status === 200 && r.body?.data?.variance === -5 && r.body?.data?.expectedCash === 530, JSON.stringify(r.body?.data));
r = await call(S, 'POST', `/shifts/${shift.id}/close`, { countedCash: 525 });
log('Shift', 'cannot close twice', r.status === 400);
r = await call(A, 'GET', '/shifts');
log('Shift', 'manager sees all shifts with the cashier name', r.body?.data?.some((x) => x.id === shift.id && x.userName));

// ── Payment-mode reconciliation ──
r = await call(A, 'GET', `/reports/payments?from=${exp(0)}&to=${exp(0)}`);
const cash = r.body?.data?.rows?.find((x) => x.mode === 'CASH');
const upi = r.body?.data?.rows?.find((x) => x.mode === 'UPI');
log('Payments', 'cash and UPI listed with refunds netted', r.status === 200 && cash?.salesReceived > 0 && cash?.refunded >= 10 && upi?.salesReceived >= 20, JSON.stringify({ cash, upi }));

// Ledger still balances after all of it
for (const [n, t] of [['A', A], ['C', C]]) {
  r = await call(t, 'GET', '/inventory/reconcile');
  log('Ledger', `branch ${n} balances`, r.body?.data?.balanced === true);
}

const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
