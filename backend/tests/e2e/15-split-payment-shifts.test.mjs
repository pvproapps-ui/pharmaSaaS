// Split payments at the counter (cash + UPI + card) and how they flow into a
// shift's cash count: shift 1 hands over to shift 2, shift 2 hands the day's
// cash to the manager, each receiver acknowledges.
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
const M = await login('mgr@a.test', 'Mgr@123456');
const S1 = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');
await call(A, 'POST', '/employees', { name: 'Second Shift Sita', email: 'sita@a.test', password: 'Sita@12345', role: 'SALESMAN' });
const S2 = await login('sita@a.test', 'Sita@12345');
const me = async (t) => (await call(t, 'GET', '/auth/me')).body?.data;
const [u1, u2, mgr] = [await me(S1), await me(S2), await me(M)];
log('Setup', 'two salesmen and a manager can log in', !!(S1 && S2 && M && u2?.id && mgr?.id));

// Close anything earlier suites left open for these people
for (const t of [S1, S2, M]) {
  const cur = (await call(t, 'GET', '/shifts/current')).body?.data;
  if (cur) await call(t, 'POST', `/shifts/${cur.id}/close`, { countedCash: 0 });
}

const med = (await call(A, 'POST', '/medicines', { productName: 'Split Pay Syrup', tradePrice: 50, mrp: 100, instock: 500, expireDate: exp(400) })).body?.data;
const item = (qty) => [{ medicineId: med.id, qty }];

// ── Split payment validation ──
let r = await call(S1, 'POST', '/sales', { items: item(10), paidAmount: 1000, paymentMode: 'MIXED' });
log('Split', 'a split bill must say how much was paid in each mode', r.status === 400, r.body?.message);
r = await call(S1, 'POST', '/sales', { items: item(2), paidAmount: 200, paymentMode: 'MIXED', payments: [{ mode: 'UPI', amount: 150 }, { mode: 'CARD', amount: 100 }] });
log('Split', 'UPI + card above the bill is refused', r.status === 400 && /more than the bill/.test(r.body?.message || ''), r.body?.message);

// ── Shift 1 ──
r = await call(S1, 'POST', '/shifts/open', { openingCash: 1000 });
const sh1 = r.body?.data;
log('Shift 1', 'salesman starts a shift with ₹1,000', r.status === 201);
r = await call(S1, 'POST', '/sales', { items: item(2), paidAmount: 200, paymentMode: 'CASH' });
log('Shift 1', 'cash bill ₹200', r.status === 201);
r = await call(S1, 'POST', '/sales', { items: item(10), paidAmount: 1000, paymentMode: 'MIXED', payments: [{ mode: 'CASH', amount: 500 }, { mode: 'UPI', amount: 500, reference: 'UPI123' }] });
const splitSale = r.body?.data;
log('Split', '₹1,000 bill paid ₹500 cash + ₹500 UPI', r.status === 201 && splitSale?.paymentMode === 'MIXED' && splitSale?.tenders?.length === 2, `${r.status} ${r.body?.message || ''}`);
r = await call(S1, 'GET', `/sales/${splitSale.id}`);
log('Split', 'invoice keeps each part with the UPI reference', r.body?.data?.tenders?.some((t) => t.mode === 'UPI' && Number(t.amount) === 500 && t.reference === 'UPI123'));
r = await call(S1, 'POST', '/sales', { items: item(3), paidAmount: 300, paymentMode: 'MIXED', payments: [{ mode: 'CARD', amount: 100 }, { mode: 'CASH', amount: 500 }] });
log('Split', 'cash beyond the bill is change: ₹100 card + ₹200 cash kept', r.status === 201 && Number(r.body?.data?.paidAmount) === 300 && r.body?.data?.tenders?.some((t) => t.mode === 'CASH' && Number(t.amount) === 200), JSON.stringify(r.body?.data?.tenders));
r = await call(S1, 'POST', '/sales', { items: item(1), paidAmount: 100, paymentMode: 'MIXED', payments: [{ mode: 'UPI', amount: 100 }] });
log('Split', 'a "split" paid in one mode is saved as that mode', r.status === 201 && r.body?.data?.paymentMode === 'UPI' && !r.body?.data?.tenders?.length);
await call(S1, 'POST', '/expenses', { category: 'Tea', amount: 50, mode: 'CASH', date: exp(0) });

r = await call(S1, 'GET', '/shifts/current');
const run = r.body?.data?.running;
// 1000 opening + 200 cash + 500 (split cash) + 200 (split cash after change) − 50 tea = 1850
log('Shift 1', 'cash expected counts the cash part of split bills', run?.expectedCash === 1850, JSON.stringify(run));
log('Shift 1', 'UPI 600 and card 100 shown separately, nothing left as "split"', run?.upiSales === 600 && run?.cardSales === 100 && run?.mixedSales === 0);

r = await call(S1, 'POST', `/shifts/${sh1.id}/close`, { countedCash: 1850, handoverToId: u2.id });
log('Shift 1', 'ends shift and hands ₹1,850 to the next salesman', r.status === 200 && r.body?.data?.handover?.amount === 1850 && r.body?.data?.variance === 0, JSON.stringify(r.body?.data?.handover));
r = await call(S2, 'GET', '/shifts/handovers');
log('Handover', 'next salesman sees it waiting for acknowledgement', r.body?.data?.pending?.some((h) => h.id === sh1.id && h.amount === 1850));
r = await call(S2, 'POST', '/shifts/open', { fromShiftId: sh1.id });
log('Handover', 'cannot start from cash not yet acknowledged', r.status === 400);
r = await call(S2, 'POST', `/shifts/${sh1.id}/acknowledge`, { receivedAmount: 1850 });
log('Handover', 'next salesman acknowledges ₹1,850', r.status === 200 && r.body?.data?.status === 'ACKNOWLEDGED');

// ── Shift 2 ──
r = await call(S2, 'POST', '/shifts/open', { fromShiftId: sh1.id });
const sh2 = r.body?.data;
log('Shift 2', 'starts with the ₹1,850 handed over', r.status === 201 && Number(sh2?.openingCash) === 1850);
await call(S2, 'POST', '/sales', { items: item(4), paidAmount: 400, paymentMode: 'MIXED', payments: [{ mode: 'CASH', amount: 150 }, { mode: 'UPI', amount: 250 }] });
await call(S2, 'POST', '/expenses', { category: 'Courier', amount: 100, mode: 'CASH', date: exp(0) });
r = await call(S2, 'GET', '/shifts/current');
log('Shift 2', 'expected = 1,850 handed over + 150 cash sales − 100 expenses = 1,900', r.body?.data?.running?.expectedCash === 1900, JSON.stringify(r.body?.data?.running));
r = await call(S2, 'GET', '/shifts/handover-candidates');
log('Shift 2', 'manager is offered for the end-of-day handover', r.body?.data?.some((c) => c.id === mgr.id && c.role === 'MANAGER'));
r = await call(S2, 'POST', `/shifts/${sh2.id}/close`, { countedCash: 1900, handoverToId: mgr.id });
log('Shift 2', 'hands ₹1,900 to the manager', r.status === 200 && r.body?.data?.handover?.amount === 1900);
r = await call(M, 'POST', `/shifts/${sh2.id}/acknowledge`, { receivedAmount: 1890, notes: 'Short by 10' });
log('Handover', 'manager records a ₹10 shortfall as disputed', r.status === 200 && r.body?.data?.status === 'DISPUTED' && r.body?.data?.difference === -10);
r = await call(A, 'GET', '/shifts');
const rows = r.body?.data || [];
log('Handover', 'admin sees both shifts with who handed what to whom', rows.some((s) => s.id === sh1.id && s.handoverToName === 'Second Shift Sita' && s.handoverStatus === 'ACKNOWLEDGED') && rows.some((s) => s.id === sh2.id && s.handoverStatus === 'DISPUTED' && Number(s.handoverAckAmount) === 1890));

// ── Cancelling a split bill refunds each mode ──
r = await call(A, 'POST', `/sales/${splitSale.id}/cancel`, { reason: 'customer changed mind' });
log('Cancel', 'split bill cancelled', r.status === 200);

const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
