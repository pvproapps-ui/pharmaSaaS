// Universal compositions, the platform Product Master, adding master products to a
// pharmacy, composition search/substitutes and Generic vs Branded margins. Runs after 01–09.
const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const results = [];
const log = (area, name, ok, info = '') => { results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };
async function call(token, method, path, body) {
  const isForm = body instanceof FormData;
  const r = await fetch(BASE + path, { method, headers: { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { status: r.status, body: j };
}
const login = async (e, p) => (await call(null, 'POST', '/auth/login', { email: e, password: p })).body?.data?.accessToken;
const exp = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const csv = (name, text) => { const f = new FormData(); f.append('file', new Blob([text], { type: 'text/csv' }), name); return f; };

const master = await login('master@test.local', 'Master@12345');
const A = await login('admin@a.test', 'Branch@12345');
const B = await login('admin@b.test', 'Branch@12345');
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');

// ── Salts & compositions ──
let r = await call(A, 'GET', '/catalog/molecules?search=amoxi');
log('Salts', 'starter salt list is searchable', r.status === 200 && r.body?.data?.some((m) => m.name === 'Amoxicillin'));
const amox = r.body.data.find((m) => m.name === 'Amoxicillin');
r = await call(A, 'POST', '/catalog/compositions', { parts: [{ moleculeId: amox.id, strength: '500 mg' }, { name: 'clavulanic acid', strength: '125MG' }] });
const coAmox = r.body?.data;
log('Compositions', 'create from picked salt + typed salt', r.status === 201 && coAmox?.name === 'Amoxicillin 500mg + Clavulanic Acid 125mg', coAmox?.name);
r = await call(B, 'POST', '/catalog/compositions', { text: 'Clavulanic Acid 125mg + Amoxicillin 500 MG' });
log('Compositions', 'same salts in another order/spacing → the same universal composition', r.body?.data?.id === coAmox.id);
r = await call(A, 'GET', '/catalog/compositions?search=clav amox');
log('Compositions', 'search by any words', r.body?.data?.some((c) => c.id === coAmox.id));
r = await call(S, 'POST', '/catalog/compositions', { text: 'Paracetamol 650mg' });
log('Roles', 'counter staff search but do not create compositions', r.status === 403);

// ── Product Master (master admin) ──
r = await call(A, 'POST', '/catalog/products', { brandName: 'Augmentin 625 Duo' });
log('Roles', 'only the master admin edits the Product Master', r.status === 403);
const mk = (body) => call(master, 'POST', '/catalog/products', body);
const augm = (await mk({ brandName: 'Augmentin 625 Duo', compositionId: coAmox.id, form: 'Tablet', packSize: '10', manufacturer: 'GSK', productType: 'BRANDED', schedule: 'H', hsnCode: '30042019', gstRate: 12, mrp: 22.4, ptr: 16 })).body?.data;
const mox = (await mk({ brandName: 'Moxikind-CV 625', composition: 'Amoxicillin 500mg + Clavulanic Acid 125mg', form: 'Tablet', packSize: '10', manufacturer: 'Mankind', productType: 'branded', schedule: 'H', gstRate: 12, mrp: 18.9, ptr: 12 })).body?.data;
const gen = (await mk({ brandName: 'Amoxycillin & Potassium Clavulanate Tab (JA)', composition: 'Amoxicillin 500mg + Clavulanic Acid 125mg', form: 'tablet', packSize: '10', productType: 'Generic', schedule: 'H', gstRate: 12, mrp: 8.5, ptr: 5 })).body?.data;
const syrup = (await mk({ brandName: 'Augmentin Syrup', composition: 'Amoxicillin 500mg + Clavulanic Acid 125mg', form: 'Syrup', productType: 'BRANDED', schedule: 'H', mrp: 150, ptr: 110 })).body?.data;
log('Master', 'products added; composition text resolves to the same composition', !!augm?.id && mox?.compositionId === coAmox.id && gen?.compositionId === coAmox.id && gen?.productType === 'GENERIC' && mox?.productType === 'BRANDED');
r = await mk({ brandName: 'augmentin 625 duo', compositionId: coAmox.id, form: 'Tablet', packSize: '10' });
log('Master', 'duplicate master product refused', r.status === 409);
r = await call(A, 'GET', '/catalog/products?search=amoxicillin clav');
log('Master', 'pharmacy searches the master by composition', r.status === 200 && [augm.id, mox.id, gen.id].every((id) => r.body.data.some((p) => p.id === id)));
r = await call(A, 'GET', `/catalog/products?compositionId=${coAmox.id}&type=GENERIC`);
log('Master', 'filter by composition and Generic', r.body?.data?.length === 1 && r.body.data[0].id === gen.id);

// ── Add to my pharmacy ──
r = await call(S, 'POST', '/catalog/adopt', { productIds: [augm.id] });
log('Roles', 'salesman cannot change the medicine list', r.status === 403);
r = await call(A, 'POST', '/catalog/adopt', { productIds: [augm.id, mox.id, gen.id, syrup.id] });
log('Adopt', 'four master products added to the pharmacy', r.status === 200 && r.body?.data?.added?.length === 4, JSON.stringify(r.body?.data?.skipped));
const myAugm = r.body.data.added.find((a) => a.productId === augm.id).medicineId;
r = await call(A, 'POST', '/catalog/adopt', { productIds: [augm.id] });
log('Adopt', 'adding again is skipped, not duplicated', r.body?.data?.added?.length === 0 && /Already/.test(r.body?.data?.skipped?.[0]?.reason || ''));
log('Adopt', 'skipped row hands back the existing medicine id', r.body?.data?.skipped?.[0]?.medicineId === myAugm);
let m = (await call(A, 'GET', `/medicines/${myAugm}`)).body?.data;
log('Adopt', 'own medicine: zero stock, composition, type, schedule, indicative prices', m?.instock === 0 && m?.compositionId === coAmox.id && m?.productType === 'BRANDED' && m?.schedule === 'H' && Number(m?.mrp) === 22.4 && m?.genericName === 'Amoxicillin + Clavulanic Acid');
r = await call(A, 'GET', '/catalog/products?search=augmentin 625');
log('Adopt', 'master shows it is already in my list', r.body?.data?.find((p) => p.id === augm.id)?.inMyList === true);
r = await call(B, 'GET', '/catalog/products?search=augmentin 625');
log('Security', "another pharmacy's list is separate", r.body?.data?.find((p) => p.id === augm.id)?.inMyList === false);
r = await call(B, 'GET', `/medicines/${myAugm}`);
log('Security', 'and cannot open this pharmacy\'s medicine', r.status === 404);

// ── Buy and sell ──
const sup = (await call(A, 'POST', '/suppliers', { name: 'Master Test Distributor' })).body?.data;
const myMox = (await call(A, 'GET', `/medicines?search=Moxikind`)).body?.data?.[0];
const myGen = (await call(A, 'GET', `/medicines?search=JA)`)).body?.data?.[0] ?? (await call(A, 'GET', `/medicines?productType=GENERIC&compositionId=${coAmox.id}`)).body?.data?.[0];
r = await call(A, 'POST', '/purchases', { supplierId: sup.id, invoiceNo: 'PM-1', grandTotal: 1000, items: [
  { medicineId: myMox.id, qty: 30, supplierPrice: 12, mrp: 18.9, batchNo: 'MX1', expireDate: exp(400), totalAmount: 360 },
  { medicineId: myGen.id, qty: 50, supplierPrice: 5, mrp: 8.5, batchNo: 'GN1', expireDate: exp(400), totalAmount: 250 },
] });
log('Purchase', 'added products can be purchased straight away', r.status === 201, r.body?.message);
r = await call(S, 'GET', '/medicines?search=amoxicillin 500');
log('POS', 'counter search by composition finds every brand', ['Augmentin 625 Duo', 'Moxikind-CV 625'].every((nm) => (r.body?.data || []).some((x) => x.productName === nm)), (r.body?.data || []).map((x) => x.productName).join(', '));
r = await call(S, 'GET', `/medicines/${myAugm}/substitutes`);
const subs = r.body?.data || [];
log('POS', 'out-of-stock brand → in-stock brands with the same composition and form', r.body?.meta?.basis === 'composition' && subs.some((x) => x.productName === 'Moxikind-CV 625') && subs.some((x) => x.id === myGen.id) && !subs.some((x) => x.productName === 'Augmentin Syrup'), subs.map((x) => x.productName).join(', '));
log('POS', 'substitutes carry the pharmacist-review note and the Generic/Branded type', /pharmacist/i.test(r.body?.meta?.note || '') && subs.some((x) => x.productType === 'GENERIC'));
await call(A, 'POST', '/sales', { items: [{ medicineId: myMox.id, qty: 2 }, { medicineId: myGen.id, qty: 4 }], paidAmount: 100, patientName: 'Test', doctorName: 'Dr Y' });
r = await call(A, 'GET', '/reports/profitability?by=type');
const rows = r.body?.data?.rows || [];
log('Margins', 'profitability by Generic vs Branded', r.status === 200 && rows.some((x) => x.label === 'Generic') && rows.some((x) => x.label === 'Ethical / Branded'), rows.map((x) => `${x.label} ${x.marginPercent}%`).join(' | '));
r = await call(A, 'GET', '/medicines?productType=GENERIC');
log('Margins', 'medicine list filter by type', (r.body?.data || []).every((x) => x.productType === 'GENERIC') && r.body.data.length >= 1);

// ── Own medicines: create with a composition, link old ones ──
r = await call(A, 'POST', '/medicines', { productName: 'Clavam 625', compositionId: coAmox.id, productType: 'BRANDED', form: 'Tablet', tradePrice: 14, mrp: 20 });
log('Medicine', 'create a medicine by picking the composition', r.status === 201 && r.body?.data?.compositionId === coAmox.id && r.body?.data?.genericName === 'Amoxicillin + Clavulanic Acid' && r.body?.data?.strength === '500mg + 125mg');
await call(A, 'POST', '/medicines', { productName: 'Old Paracip', genericName: 'Paracetamol', strength: '650 mg', tradePrice: 1, mrp: 2 });
r = await call(A, 'GET', '/catalog/unlinked');
const old = (r.body?.data || []).find((x) => x.productName === 'Old Paracip');
log('Link', 'unlinked medicines listed with a suggestion from known salts', old?.suggestion?.known === true && /Paracetamol 650/.test(old?.suggestion?.text || ''));
r = await call(A, 'POST', '/catalog/link', { links: [{ medicineId: old.id, parts: old.suggestion.parts }] });
m = (await call(A, 'GET', `/medicines/${old.id}`)).body?.data;
log('Link', 'linked to the universal composition', r.body?.data?.linked === 1 && !!m?.compositionId);
r = await call(B, 'POST', '/catalog/link', { links: [{ medicineId: old.id, compositionId: coAmox.id }] });
log('Security', "cannot link another pharmacy's medicine", r.body?.data?.linked === 0);

// ── Master import (dry run first) ──
const file = 'Brand,Composition,Form,Pack,Manufacturer,Type,Schedule,HSN,GST,MRP,PTR\nDolo 650,Paracetamol 650mg,Tablet,15,Micro Labs,Branded,OTC,3004,12,2.2,1.6\nCrocin 650,Paracetamol 650 MG,Tablet,15,GSK,Branded,OTC,3004,12,2.4,1.7\n,Paracetamol 500mg,Tablet,10,,Generic,,,,,\nDolo 650,Paracetamol 650mg,Tablet,15,Micro Labs,Branded,OTC,3004,12,2.2,1.6\n';
r = await call(master, 'POST', '/catalog/products/import?dryRun=true', csv('m.csv', file));
log('Import', 'dry run: 2 good rows; blank brand and repeat explained; nothing saved', r.body?.data?.dryRun === true && r.body.data.wouldCreate === 2 && r.body.data.skipped.length === 2, JSON.stringify(r.body?.data?.skipped));
r = await call(master, 'POST', '/catalog/products/import', csv('m.csv', file));
log('Import', 'import adds them, both Paracetamol 650mg brands share one composition', r.body?.data?.created === 2);
const p650 = (await call(master, 'GET', '/catalog/products?search=paracetamol 650')).body?.data || [];
log('Import', 'Dolo 650 and Crocin 650 are substitutes in the master', p650.length >= 2 && new Set(p650.filter((x) => /Dolo 650|Crocin 650/.test(x.brandName)).map((x) => x.compositionId)).size === 1);
r = await call(A, 'POST', '/catalog/products/import', csv('m.csv', file));
log('Roles', 'pharmacies cannot import into the master', r.status === 403);

const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
