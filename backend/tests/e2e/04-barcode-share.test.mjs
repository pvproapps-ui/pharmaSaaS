// Barcodes and shareable WhatsApp bill links. Runs after 01–03 on the same database.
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
const B = await login('admin@b.test', 'Branch@12345');

let r = await call(A, 'POST', '/medicines', { productName: 'Combiflam', barcode: '8901234567890', tradePrice: 20, mrp: 35, instock: 30, expireDate: exp(300) });
const med = r.body?.data;
log('Barcode', 'save medicine with barcode', r.status === 201 && med?.barcode === '8901234567890', `status ${r.status} ${r.body?.message || ''}`);
r = await call(A, 'POST', '/medicines', { productName: 'Other', barcode: '8901234567890', tradePrice: 1, mrp: 2 });
log('Barcode', 'duplicate barcode in same branch refused', r.status === 409, r.body?.message);
r = await call(B, 'POST', '/medicines', { productName: 'Combiflam B', barcode: '8901234567890', tradePrice: 1, mrp: 2 });
log('Barcode', 'another branch can reuse the same barcode', r.status === 201);
r = await call(A, 'GET', '/medicines/barcode/8901234567890');
log('Barcode', 'lookup by barcode', r.status === 200 && r.body?.data?.id === med.id);
r = await call(B, 'GET', `/medicines/barcode/8901234567890`);
log('Security', "lookup only finds the caller's own branch", r.body?.data?.productName === 'Combiflam B');
r = await call(A, 'GET', '/medicines/barcode/0000000000000');
log('Barcode', 'unknown barcode → 404', r.status === 404);
r = await call(A, 'GET', '/medicines?search=8901234567890');
log('Barcode', 'search box finds a medicine by barcode', (r.body?.data || []).some((m) => m.id === med.id));
r = await call(A, 'POST', '/medicines', { productName: 'Bad', barcode: 'abc def', tradePrice: 1, mrp: 2 });
log('Validation', 'barcode with spaces rejected', r.status === 400);

// Share link
const cust = (await call(A, 'POST', '/customers', { name: 'Lakshmi', contact: '98480 22334' })).body?.data;
const sale = (await call(A, 'POST', '/sales', { customerId: cust.id, items: [{ medicineId: med.id, qty: 2 }], paidAmount: 50 })).body?.data;
r = await call(A, 'GET', `/sales/${sale.id}/share`);
const share = r.body?.data;
log('Share', 'share link and WhatsApp message', r.status === 200 && share?.url?.includes('/i/') && share?.message?.includes(sale.invoiceNo), share?.url);
log('Share', 'customer mobile formatted for WhatsApp', share?.phone === '919848022334', share?.phone);
const token = share.url.split('/i/')[1];
r = await call(null, 'GET', `/public/invoices/${token}`);
const pub = r.body?.data;
log('Public', 'bill opens without login', r.status === 200 && pub?.invoiceNo === sale.invoiceNo && pub?.items?.[0]?.qty === 2);
log('Public', 'shows balance due (70 − 50 = 20)', Number(pub?.totals?.due) === 20, String(pub?.totals?.due));
const raw = JSON.stringify(pub);
log('Privacy', 'no staff, ledger or internal ids exposed', !raw.includes('entryId') && !raw.includes('ledger') && !raw.includes('suppRate') && !raw.includes(cust.id));
r = await call(null, 'GET', `/public/invoices/${token.slice(0, -2)}xx`);
log('Security', 'tampered signature rejected', r.status === 404);
const otherSale = (await call(A, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 1 }], paidAmount: 35 })).body?.data;
r = await call(null, 'GET', `/public/invoices/${otherSale.id}.${token.split('.')[1]}`);
log('Security', "one bill's signature can't open another bill", r.status === 404);
r = await call(B, 'GET', `/sales/${sale.id}/share`);
log('Security', "branch B can't get a share link for branch A's sale", r.status === 404);

const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
