// Automatic discount slabs by product category (Ethical/Branded, Generic,
// General products), the supplier's category as a fallback, and how slabs
// combine with the cashier's own discount and the salesman discount cap.
const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const results = [];
const log = (area, name, ok, info = '') => { results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };
async function call(token, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { status: r.status, body: j };
}
const login = async (e, p) => (await call(null, 'POST', '/auth/login', { email: e, password: p })).body?.data?.accessToken;
const exp = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

const A = await login('admin@a.test', 'Branch@12345');
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');

const newMed = async (name, mrp, extra = {}) => (await call(A, 'POST', '/medicines', { productName: name, tradePrice: mrp / 2, mrp, instock: 500, expireDate: exp(400), ...extra })).body?.data;
const ethical = await newMed('Slab Ethical Tab', 100, { productType: 'BRANDED' });
const generic = await newMed('Slab Generic Tab', 100, { productType: 'GENERIC' });
const general = await newMed('Slab Soap', 31, { productType: 'GENERAL' });
const general100 = await newMed('Slab Shampoo', 100, { productType: 'GENERAL' });
const quote = async (items, token = A) => (await call(token, 'POST', '/sales/quote', { items })).body?.data;

// ── Settings ──
let r = await call(A, 'GET', '/settings');
const slabs = r.body?.data?.discountSlabs;
log('Settings', 'off by default, with the built-in slabs ready to edit', r.body?.data?.autoDiscountEnabled === false && slabs?.BRANDED?.length === 11 && slabs?.GENERIC?.length === 4 && slabs?.GENERAL?.[0]?.roundTo === 10);
let q = await quote([{ medicineId: ethical.id, qty: 5 }]);
log('Settings', 'no automatic discount while switched off', q?.totalAmount === 500 && q?.autoDiscount?.total === 0, `total ${q?.totalAmount}`);
r = await call(A, 'PUT', '/settings/receipt', { discountSlabs: { BRANDED: [{ from: 0, to: 500, percent: 5 }, { from: 400, to: null, percent: 6 }] } });
log('Settings', 'overlapping slabs are refused', r.status === 400 && /overlap/.test(r.body?.message || ''), r.body?.message);
r = await call(A, 'PUT', '/settings/receipt', { discountSlabs: { GENERIC: [{ from: 500, to: 100, percent: 5 }] } });
log('Settings', '"to" below "from" is refused', r.status === 400);
r = await call(A, 'PUT', '/settings/receipt', { autoDiscountEnabled: true });
log('Settings', 'admin switches automatic slabs on', r.status === 200 && r.body?.data?.autoDiscountEnabled === true);

// ── Ethical / branded: 10% from ₹100, +1% per ₹100 from ₹1,100, 20% from ₹2,000 ──
q = await quote([{ medicineId: ethical.id, qty: 5 }]);
log('Ethical', '₹500 → 10% → ₹450', q?.totalAmount === 450 && q?.autoDiscount?.categories?.[0]?.percent === 10, `total ${q?.totalAmount}`);
q = await quote([{ medicineId: ethical.id, qty: 12 }]);
log('Ethical', '₹1,200 → 12% → ₹1,056', q?.totalAmount === 1056, `total ${q?.totalAmount}`);
q = await quote([{ medicineId: ethical.id, qty: 19 }]);
log('Ethical', '₹1,900 → 19% → ₹1,539', q?.totalAmount === 1539, `total ${q?.totalAmount}`);
q = await quote([{ medicineId: ethical.id, qty: 25 }]);
log('Ethical', '₹2,500 → capped at 20% → ₹2,000', q?.totalAmount === 2000, `total ${q?.totalAmount}`);
q = await quote([{ medicineId: ethical.id, qty: 0 + 1 }]);
log('Ethical', '₹100 → 10% → ₹90', q?.totalAmount === 90, `total ${q?.totalAmount}`);

// ── Generic ──
q = await quote([{ medicineId: generic.id, qty: 3 }]);
log('Generic', '₹300 → 10% → ₹270', q?.totalAmount === 270, `total ${q?.totalAmount}`);
q = await quote([{ medicineId: generic.id, qty: 6 }]);
log('Generic', '₹600 → 15% → ₹510', q?.totalAmount === 510, `total ${q?.totalAmount}`);
q = await quote([{ medicineId: generic.id, qty: 15 }]);
log('Generic', '₹1,500 → 20% → ₹1,200', q?.totalAmount === 1200, `total ${q?.totalAmount}`);
q = await quote([{ medicineId: generic.id, qty: 20 }]);
log('Generic', '₹2,000 → 25% → ₹1,500', q?.totalAmount === 1500, `total ${q?.totalAmount}`);

// ── General products ──
q = await quote([{ medicineId: general.id, qty: 3 }]);
log('General', '₹93 rounds down to ₹90', q?.totalAmount === 90 && q?.totalDiscount === 3, `total ${q?.totalAmount}`);
q = await quote([{ medicineId: general100.id, qty: 3 }]);
log('General', '₹300 → 2% → ₹294', q?.totalAmount === 294, `total ${q?.totalAmount}`);
q = await quote([{ medicineId: general100.id, qty: 6 }]);
log('General', '₹600 → 3% → ₹582', q?.totalAmount === 582, `total ${q?.totalAmount}`);
q = await quote([{ medicineId: general100.id, qty: 10 }]);
log('General', '₹1,000 → 5% → ₹950', q?.totalAmount === 950, `total ${q?.totalAmount}`);

// ── Mixed bill: each category is judged on its own total ──
q = await quote([{ medicineId: ethical.id, qty: 5 }, { medicineId: generic.id, qty: 3 }, { medicineId: general.id, qty: 3 }]);
log('Mixed', 'ethical ₹500 (10%) + generic ₹300 (10%) + general ₹93 (round off) = ₹810', q?.totalAmount === 810 && q?.autoDiscount?.categories?.length === 3, `total ${q?.totalAmount}`);

// ── Cashier discount: the higher of the two, never both ──
q = await quote([{ medicineId: ethical.id, qty: 5, discount: 15 }]);
log('Cashier', 'a 15% line discount beats the 10% slab (₹425, nothing extra)', q?.totalAmount === 425 && q?.autoDiscount?.total === 0, `total ${q?.totalAmount}`);
q = await quote([{ medicineId: ethical.id, qty: 5, discount: 5 }]);
log('Cashier', 'a 5% line discount is lifted to the 10% slab (₹450)', q?.totalAmount === 450 && q?.autoDiscount?.total === 25, `total ${q?.totalAmount}`);

// ── Supplier category as fallback ──
const sup = (await call(A, 'POST', '/suppliers', { name: 'Generic Distributors', productType: 'GENERIC' })).body?.data;
log('Supplier', 'supplier saved as a generic supplier', sup?.productType === 'GENERIC');
const untyped = await newMed('Slab Untyped Tab', 100, { supplierId: sup.id });
q = await quote([{ medicineId: untyped.id, qty: 3 }]);
log('Supplier', 'medicine without a type gets its supplier’s generic slab (₹270)', q?.totalAmount === 270, `total ${q?.totalAmount}`);
r = await call(A, 'GET', '/suppliers?productType=GENERIC');
log('Supplier', 'supplier list filters by category', r.body?.data?.some((s) => s.id === sup.id) && r.body?.data?.every((s) => s.productType === 'GENERIC'));
r = await call(A, 'PUT', `/suppliers/${sup.id}`, { productType: '' });
q = await quote([{ medicineId: untyped.id, qty: 3 }]);
log('Supplier', 'clearing the supplier’s category leaves the medicine at full price', r.status === 200 && q?.totalAmount === 300, `total ${q?.totalAmount}`);
const lone = await newMed('Slab No Type', 100);
q = await quote([{ medicineId: lone.id, qty: 5 }]);
log('Supplier', 'uncategorised medicine gets no automatic discount', q?.totalAmount === 500);

// ── Billing and the salesman cap ──
await call(A, 'PUT', '/settings/receipt', { maxDiscountPercent: 5 });
r = await call(S, 'POST', '/sales', { items: [{ medicineId: ethical.id, qty: 5 }], payInFull: true, paidAmount: 450 });
log('Billing', 'salesman with a 5% cap can still bill the 10% slab', r.status === 201 && Number(r.body?.data?.totalAmount) === 450, `${r.status} ${r.body?.message || r.body?.data?.totalAmount}`);
const det = r.body?.data?.details?.[0];
log('Billing', 'invoice line records the 10% and ₹50 discount', Number(det?.discount) === 10 && Number(det?.totalDiscount) === 50);
r = await call(S, 'POST', '/sales', { items: [{ medicineId: ethical.id, qty: 5 }], extraDiscount: 40, payInFull: true, paidAmount: 410 });
log('Billing', 'salesman’s own extra discount above the cap is still blocked', r.status === 403, `${r.status}`);
await call(A, 'PUT', '/settings/receipt', { maxDiscountPercent: '' });

// ── Custom slabs and switching off ──
r = await call(A, 'PUT', '/settings/receipt', { discountSlabs: { BRANDED: [{ from: 0, to: null, percent: 7 }], GENERIC: [], GENERAL: [] } });
q = await quote([{ medicineId: ethical.id, qty: 5 }, { medicineId: generic.id, qty: 3 }]);
log('Custom', 'own slabs replace the defaults (ethical 7%, generic none)', r.status === 200 && q?.totalAmount === 765, `total ${q?.totalAmount}`);
r = await call(A, 'PUT', '/settings/receipt', { discountSlabs: null, autoDiscountEnabled: false });
q = await quote([{ medicineId: ethical.id, qty: 5 }]);
log('Custom', 'reset to defaults and switched off', r.status === 200 && q?.totalAmount === 500);

const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
