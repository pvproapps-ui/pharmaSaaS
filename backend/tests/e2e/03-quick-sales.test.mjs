// Quick sale notes (voice → pending sales → invoices). Runs after 01/02 on the same database.
const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const results = [];
const log = (area, name, ok, info = '') => { results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };
async function call(token, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { status: r.status, body: j };
}
const login = async (e, p) => (await call(null, 'POST', '/auth/login', { email: e, password: p })).body?.data?.accessToken;
const num = (v) => Number(v);
const exp = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

const A = await login('admin@a.test', 'Branch@12345');
const B = await login('admin@b.test', 'Branch@12345');
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');

// Catalogue with a number inside the brand name
const dolo = (await call(A, 'POST', '/medicines', { productName: 'Dolo 650', genericName: 'Paracetamol', tradePrice: 2, mrp: 3, instock: 100, expireDate: exp(300), gstRate: 12 })).body?.data;
const pan = (await call(A, 'POST', '/medicines', { productName: 'Pan 40', genericName: 'Pantoprazole', tradePrice: 8, mrp: 15, instock: 40, expireDate: exp(300) })).body?.data;
log('Setup', 'catalogue ready', !!dolo?.id && !!pan?.id);

let r = await call(A, 'POST', '/pending-sales/parse', { text: 'Dollo six fifty ten qty sold and Pan 40 2 strips' });
const lines = r.body?.data || [];
log('Parse', 'two items split on "and"', lines.length === 2, JSON.stringify(lines.map((l) => [l.match?.productName, l.qty])));
log('Parse', 'misheard "Dollo six fifty" → Dolo 650 × 10', lines[0]?.match?.id === dolo.id && lines[0]?.qty === 10);
log('Parse', '"Pan 40 2 strips" → Pan 40 × 2', lines[1]?.match?.id === pan.id && lines[1]?.qty === 2);

r = await call(S, 'POST', '/pending-sales/parse', { text: 'dolo 650 5' });
log('Roles', 'salesman cannot use quick sale notes', r.status === 403);
r = await call(B, 'POST', '/pending-sales/parse', { text: 'dolo 650 5' });
log('Security', "branch B can't match branch A's medicines", r.status === 200 && !r.body?.data?.[0]?.match, JSON.stringify(r.body?.data?.[0]?.match?.productName ?? null));

const stockBefore = (await call(A, 'GET', `/medicines/${dolo.id}`)).body?.data?.instock;
r = await call(A, 'POST', '/pending-sales', {
  transcript: 'Dollo six fifty ten qty sold and Pan 40 2 strips',
  items: lines.map((l) => ({ spokenText: l.spokenText, medicineId: l.match?.id, qty: l.qty, matchScore: l.match?.score })),
});
const p1 = r.body?.data;
log('Save', 'pending sale saved with 2 items', r.status === 201 && p1?.items?.length === 2, `status ${r.status} ${r.body?.message || ''}`);
const stockMid = (await call(A, 'GET', `/medicines/${dolo.id}`)).body?.data?.instock;
log('Save', 'stock untouched until acknowledged', stockMid === stockBefore, `${stockBefore} → ${stockMid}`);

r = await call(A, 'POST', '/pending-sales', { transcript: 'something unknown 3', items: [{ spokenText: 'something unknown 3', medicineId: null, qty: 3 }] });
const p2 = r.body?.data;
r = await call(A, 'POST', '/pending-sales', { transcript: 'pan 40 one', items: [{ spokenText: 'pan 40 one', medicineId: pan.id, qty: 1 }] });
const p3 = r.body?.data;

r = await call(A, 'GET', '/pending-sales');
const listed = r.body?.data || [];
const est = listed.find((x) => x.id === p1.id)?.estimate;
log('List', 'pending list with estimated bill (10×3 + 2×15 = 60)', num(est) === 60, `estimate=${est} pendingCount=${r.body?.meta?.pendingCount}`);
log('List', 'unmatched note flagged', listed.find((x) => x.id === p2.id)?.problem?.includes('Pick a medicine'));

r = await call(A, 'POST', `/pending-sales/${p2.id}/confirm`);
log('Confirm', 'unmatched note cannot be acknowledged', r.status === 400, r.body?.message);
r = await call(A, 'PUT', `/pending-sales/${p2.id}`, { items: [{ spokenText: 'something unknown 3', medicineId: dolo.id, qty: 3 }] });
log('Edit', 'admin fixes the match', r.status === 200 && r.body?.data?.items?.[0]?.medicineId === dolo.id);

r = await call(A, 'POST', `/pending-sales/${p1.id}/confirm`, { paymentMode: 'UPI' });
log('Confirm', 'acknowledge one → invoice', r.status === 200 && num(r.body?.data?.totalAmount) === 60 && r.body?.data?.invoiceNo?.startsWith('INV/'), JSON.stringify(r.body?.data || r.body?.message));
const saleId = r.body?.data?.saleId;
const sale = (await call(A, 'GET', `/sales/${saleId}`)).body?.data;
log('Confirm', 'invoice is paid in full by UPI and dated when noted', sale?.payStatus === 'PAID' && sale?.paymentMode === 'UPI' && new Date(sale.createdAt).getTime() === new Date(p1.createdAt).getTime(), `${sale?.payStatus}/${sale?.paymentMode} ${sale?.createdAt} vs ${p1.createdAt}`);
const stockAfter = (await call(A, 'GET', `/medicines/${dolo.id}`)).body?.data?.instock;
log('Confirm', 'stock deducted on acknowledgement', stockAfter === stockBefore - 10, `${stockBefore} → ${stockAfter}`);
r = await call(A, 'POST', `/pending-sales/${p1.id}/confirm`);
log('Confirm', 'cannot acknowledge twice', r.status === 400, r.body?.message);

r = await call(A, 'POST', '/pending-sales/confirm-all');
log('Confirm', 'acknowledge all remaining', r.status === 200 && r.body?.data?.confirmed?.length === 2 && !r.body?.data?.failed?.length, JSON.stringify(r.body?.data));
r = await call(A, 'GET', '/pending-sales/count');
log('List', 'nothing left pending', r.body?.data?.count === 0);

r = await call(A, 'POST', '/pending-sales', { transcript: 'pan 40 1', items: [{ spokenText: 'pan 40 1', medicineId: pan.id, qty: 1 }] });
const p4 = r.body?.data;
r = await call(A, 'POST', `/pending-sales/${p4.id}/discard`, { reason: 'Customer returned it' });
log('Discard', 'discard a note', r.status === 200);
r = await call(A, 'GET', '/pending-sales?status=DISCARDED');
log('Discard', 'shows under discarded', (r.body?.data || []).some((x) => x.id === p4.id));

r = await call(B, 'POST', `/pending-sales/${p3.id}/confirm`);
log('Security', "branch B can't acknowledge branch A's note", r.status === 404);
r = await call(A, 'POST', '/pending-sales', { transcript: 'x', items: [{ spokenText: 'x', medicineId: 'nope', qty: 1 }] });
log('Validation', 'rejects foreign/unknown medicine ids', r.status === 400);

// Double click: two acknowledgements at once must give one invoice
r = await call(A, 'POST', '/pending-sales', { transcript: 'pan 40 1', items: [{ spokenText: 'pan 40 1', medicineId: pan.id, qty: 1 }] });
const p5 = r.body?.data;
const [c1, c2] = await Promise.all([call(A, 'POST', `/pending-sales/${p5.id}/confirm`), call(A, 'POST', `/pending-sales/${p5.id}/confirm`)]);
log('Concurrency', 'simultaneous acknowledgements create one invoice', [c1.status, c2.status].filter((s) => s === 200).length === 1, `${c1.status}/${c2.status}`);

const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
