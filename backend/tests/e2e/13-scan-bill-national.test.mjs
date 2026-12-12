// A supplier bill whose products are not in the pharmacy's list yet: the national
// drug list fills them in, and the purchase saves pack, free qty, month/year expiry
// and a supplier read from the bill. Uses a local stand-in for the drug database
// (DRUG_DB_BASE from scripts/test-e2e.sh). Runs after 01–12.
import http from 'node:http';
import fs from 'node:fs';

const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const PORT = Number(process.env.E2E_MOCK_DRUG_PORT || 5095);
const results = [];
const log = (area, name, ok, info = '') => { results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };
async function call(token, method, path, body) {
  const form = body instanceof FormData;
  const r = await fetch(BASE + path, { method, headers: { ...(form ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: form ? body : body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { status: r.status, body: j };
}
const login = async (e, p) => (await call(null, 'POST', '/auth/login', { email: e, password: p })).body?.data?.accessToken;
const fixture = (name, type) => { const f = new FormData(); f.append('bill', new Blob([fs.readFileSync(new URL(`../fixtures/${name}`, import.meta.url))], { type }), name); return f; };

// National medicines, in the real service's shapes (search rows use dotted keys)
const MEDS = {
  '1047201000189101': { name: 'Glyciphage SR (metformin hydrochloride) 1 g prolonged-release oral tablet', brand: 'Glyciphage SR', mfr: 'Franco-indian Pharmaceuticals Private Limited', g: '9100001', gName: 'Metformin hydrochloride 1 g prolonged-release oral tablet', form: 'Prolonged-release oral tablet' },
  '1047191000189103': { name: 'Glyciphage SR (metformin hydrochloride) 500 mg prolonged-release oral tablet', brand: 'Glyciphage SR', mfr: 'Franco-indian Pharmaceuticals Private Limited', g: '9100002', gName: 'Metformin hydrochloride 500 mg prolonged-release oral tablet', form: 'Prolonged-release oral tablet' },
  '1332461000189101': { name: 'Bandy plus (albendazole and ivermectin) 400 mg + 12 mg oral tablet', brand: 'Bandy plus', mfr: 'Mankind Pharma Limited', g: '9100003', gName: 'Albendazole 400 mg and ivermectin 12 mg oral tablet', form: 'Oral tablet' },
  '1332451000189104': { name: 'Bandy plus (albendazole and ivermectin) 400 mg + 6 mg oral tablet', brand: 'Bandy plus', mfr: 'Mankind Pharma Limited', g: '9100004', gName: 'Albendazole 400 mg and ivermectin 6 mg oral tablet', form: 'Oral tablet' },
  '1332471000189102': { name: 'Bandy-Plus (albendazole and ivermectin) 200 mg/5 ml + 1.5 mg/5 ml oral suspension', brand: 'Bandy-Plus', mfr: 'Mankind Pharma Limited', g: '9100005', gName: 'Albendazole 40 mg/1 ml and ivermectin 0.3 mg/1 ml oral suspension', form: 'Oral suspension' },
  '906071000189101': { name: 'Fepanil (paracetamol) 500 mg oral tablet', brand: 'Fepanil', mfr: 'Veritaz Healthcare Limited', g: '9100006', gName: 'Paracetamol 500 mg oral tablet', form: 'Oral tablet' },
  '906061000189108': { name: 'Fepanil (paracetamol) 650 mg oral tablet', brand: 'Fepanil', mfr: 'Veritaz Healthcare Limited', g: '9100007', gName: 'Paracetamol 650 mg oral tablet', form: 'Oral tablet' },
  '700000000189101': { name: 'Zedex Plus (phenylephrine hydrochloride and dextromethorphan hydrobromide and chlorphenamine maleate) 5 mg/5 ml + 10 mg/5 ml + 2 mg/5 ml oral syrup', brand: 'Zedex Plus', mfr: "Dr Reddy's Laboratories Limited", g: '9100008', gName: 'Phenylephrine 5 mg/5 ml oral syrup', form: 'Oral syrup' },
  '700000000189102': { name: 'Zedex AF (chlorphenamine maleate and phenylephrine hydrochloride) 2 mg/5 ml + 5 mg/5 ml oral syrup', brand: 'Zedex AF', mfr: "Dr Reddy's Laboratories Limited", g: '9100009', gName: 'Chlorphenamine 2 mg/5 ml oral syrup', form: 'Oral syrup' },
  '700000000189103': { name: 'Zedex-SF (chlorphenamine maleate and dextromethorphan hydrobromide) 2 mg/5 ml + 10 mg/5 ml oral syrup', brand: 'Zedex-SF', mfr: "Dr Reddy's Laboratories Limited", g: '9100010', gName: 'Chlorphenamine 2 mg/5 ml oral syrup', form: 'Oral syrup' },
  '700000000189104': { name: 'Ultra-D (colecalciferol) 800 iu/ml oral drops', brand: 'Ultra-D', mfr: 'Meyer Organics Private Limited', g: '9100011', gName: 'Colecalciferol 800 iu/ml oral drops', form: 'Oral drops' },
  '700000000189106': { name: 'Kordexa (dextromethorphan) 10 mg oral tablet', brand: 'Kordexa', mfr: 'Test Labs', g: '9100013', gName: 'Dextromethorphan 10 mg oral tablet', form: 'Oral tablet' },
  '700000000189105': { name: 'Ultra gel (carmellose) 10 mg/1 mL eye drops', brand: 'Ultra gel', mfr: 'Sunways (India) Private Limited', g: '9100012', gName: 'Carmellose 10 mg/1 mL eye drops', form: 'Eye drops' },
};
// Word-prefix search with the bill short forms, like the backend's local search
const words = (s) => ` ${s.toLowerCase().replace(/[^a-z0-9.%/]+/g, ' ').replace(/(\d)\s+(mg|g|ml)\b/g, '$1$2').replace(/(\d)gm\b/g, '$1g').trim()} `;
const ALIAS = { tab: ['tablet'], susp: ['suspension'], syp: ['syrup', 'suspension'] };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/search') {
    const q = words(u.searchParams.get('q') || '').trim().split(' ').filter(Boolean);
    const hits = Object.entries(MEDS).filter(([, m]) => q.every((w) => (ALIAS[w] ?? [w]).some((a) => words(`${m.brand} ${m.name}`).includes(` ${a}`))));
    return send({ total: hits.length, results: hits.map(([id, m]) => ({ medicineSctid: id, medicineName: m.name, 'brand.brandName': m.brand, 'manufacturer.manufacturerName': m.mfr, 'generic.sctid': m.g, 'generic.genericName': m.gName, lastUpdatedon: '2026-06-04' })) });
  }
  const g = u.pathname.match(/^\/dis\/generic\/(\d+)$/);
  if (g) { const x = Object.values(MEDS).find((y) => y.g === g[1]); return send([{ doseForm: x?.form, genericSctid: g[1], genericDescriptions: [{ genericName: x?.gName }] }]); }
  res.writeHead(404, { 'content-type': 'application/json' }); res.end('[]');
});
await new Promise((ok) => server.listen(PORT, '127.0.0.1', ok));

const A = await login('admin@a.test', 'Branch@12345');

// ── Read the bill: five lines found in the national list (the bare BANDY PLUS TAB by elimination) ──
let r = await call(A, 'POST', '/purchases/scan-bill', fixture('invoice-grakviss.csv', 'text/csv'));
const scan = r.body?.data;
log('Scan', 'spreadsheet bill read exactly', r.status === 200 && scan?.method === 'local:sheet', `${r.status} ${r.body?.message || scan?.method}`);
log('Scan', 'new supplier read from the bill (name + GSTIN), not matched to an existing one', !scan?.supplier && scan?.supplierName === 'GRAKVISS PHARMA' && scan?.supplierGstin === '36ABEFG8747K1ZU');
const line = (re) => scan?.items?.find((i) => re.test(i.name));
const bp12 = line(/BANDY PLUS 12/);
log('Scan', 'pack, HSN, batch, expiry, qty and free read per line', bp12?.pack === '1s' && bp12?.hsn === '30049021' && bp12?.batchNo === 'A9AGZ006' && bp12?.expiry === '2028-12-31' && bp12?.qty === 5 && bp12?.freeQty === 1, JSON.stringify(bp12 && { p: bp12.pack, h: bp12.hsn, b: bp12.batchNo, e: bp12.expiry, q: bp12.qty, f: bp12.freeQty }));
log('Auto-add', 'five unmatched lines added from the national list', scan?.autoAdded?.length === 5 && ['GLYCIPHAGE', 'BANDY PLUS 12', 'BANDY PLUS SUSP', 'BANDY PLUS TAB', 'FEPANIL'].every((n) => scan.autoAdded.some((a) => a.billName.startsWith(n))), JSON.stringify(scan?.autoAdded?.map((a) => `${a.billName} → ${a.medicineName}`)));
log('Auto-add', 'right strength picked (Glyciphage SR 1 g, Bandy plus 12 mg, Fepanil 500 mg)', /1g/.test(line(/GLYCIPHAGE/)?.match?.productName || '') && /12mg/.test(bp12?.match?.productName || '') && /500mg/.test(line(/FEPANIL/)?.match?.productName || ''), [line(/GLYCIPHAGE/), bp12, line(/FEPANIL/)].map((l) => l?.match?.productName).join(' | '));
const ambiguous = scan?.items?.find((i) => i.name === 'BANDY PLUS TAB');
log('Auto-add', 'two possible strengths, the other taken by "BANDY PLUS 12 TAB" → the 6 mg tablet', /6mg/.test(ambiguous?.match?.productName || '') && !scan.warnings.some((w) => /BANDY PLUS TAB.*no confident match/.test(w.message)), ambiguous?.match?.productName);

// ── Save: matched lines with free qty, pack, month expiry; supplier created with the purchase ──
// The bare BANDY PLUS TAB line is saved separately below (half packs), so the totals here leave it out
const matched = scan?.items?.filter((i) => i.match && i.name !== 'BANDY PLUS TAB') ?? [];
const body = (invoiceNo) => ({
  newSupplier: { name: scan?.supplierName, gstNumber: scan?.supplierGstin },
  invoiceNo, purchaseDate: '2026-11-16', grandTotal: 1, billScanId: invoiceNo === 'G001726' ? scan?.scanId : undefined,
  items: matched.map((i) => ({ medicineId: i.match.id, qty: i.qty, freeQty: i.freeQty, packSize: i.pack, supplierPrice: i.rate, mrp: i.mrp, discount: 0, batchNo: i.batchNo, expireDate: i.expiry.slice(0, 7), hsnCode: i.hsn, gstRate: i.gstPercent, totalAmount: i.amount, supplierItemName: i.name })),
});
r = await call(A, 'POST', '/purchases', body('G001726'));
const purchase = r.body?.data;
log('Save', 'one request saves the purchase and adds the supplier', r.status === 201, `${r.status} ${r.body?.message || ''}`);
const sups = (await call(A, 'GET', '/suppliers?search=GRAKVISS')).body?.data ?? [];
log('Save', 'supplier added once, with the GSTIN from the bill', sups.length === 1 && sups[0].gstNumber === '36ABEFG8747K1ZU', JSON.stringify(sups.map((s) => s.gstNumber)));
const detail = (await call(A, 'GET', `/purchases/${purchase?.id}`)).body?.data;
const h = detail?.histories?.find((x) => x.medicineId === bp12?.match?.id);
log('Save', 'purchase line keeps billed qty and free qty apart', h?.qty === 5 && h?.freeQty === 1, JSON.stringify(h && { q: h.qty, f: h.freeQty }));
// GST is worked out per rate on the bill's total (as printed) and shared over the lines: a line may differ by a paisa
log('Save', 'GST charged on billed packs only (5 × 34.19 + 5%, free pack not charged)', Math.abs(Number(h?.totalAmount) - 179.5) <= 0.01, String(h?.totalAmount));
const med = (await call(A, 'GET', `/medicines/${bp12?.match?.id}`)).body?.data;
log('Stock', 'billed + free packs go into stock (5 + 1)', med?.instock === 6, String(med?.instock));
log('Stock', 'pack from the bill kept on the medicine', med?.packSize === '1s', String(med?.packSize));
const batches = (await call(A, 'GET', `/batches/medicine/${bp12?.match?.id}`)).body?.data ?? [];
const b = batches.find((x) => x.batchNo === 'A9AGZ006');
log('Stock', 'batch holds 6 packs, expiring at the end of the printed month (12/2028)', b?.qty === 6 && String(b?.expiryDate).startsWith('2028-12-31'), JSON.stringify(b && { q: b.qty, e: b.expiryDate }));
log('Stock', 'free packs lower the unit cost (170.95 ÷ 6)', Number(b?.purchasePrice) === 28.49, String(b?.purchasePrice));

// ── Next bill from the same supplier: no second supplier, and the same invoice is refused ──
r = await call(A, 'POST', '/purchases', body('G001727'));
log('Supplier', 'same GSTIN on the next bill reuses the supplier', r.status === 201 && ((await call(A, 'GET', '/suppliers?search=GRAKVISS')).body?.data ?? []).length === 1, `${r.status} ${r.body?.message || ''}`);
r = await call(A, 'POST', '/purchases/scan-bill', fixture('invoice-grakviss.csv', 'text/csv'));
const again = r.body?.data;
log('Rescan', 'known now: supplier matched, lines matched without adding again', again?.supplier?.gstNumber === '36ABEFG8747K1ZU' && (again?.autoAdded?.length ?? 0) === 0 && again?.items?.filter((i) => i.match).length >= 4, JSON.stringify({ s: again?.supplier?.gstNumber, auto: again?.autoAdded?.length, m: again?.items?.map((i) => `${i.name}=${i.match?.productName ?? '-'}`) }));
log('Rescan', 'an invoice already entered blocks saving', again?.blocking === true && again.warnings.some((w) => /already entered/.test(w.message)));

// ── Returns: free packs can go back too ──
r = await call(A, 'POST', '/purchases/return', { purchaseId: purchase?.id, items: [{ medicineId: bp12?.match?.id, qty: 7 }] });
log('Return', 'more than billed + free is refused', r.status === 400, `${r.status} ${r.body?.message || ''}`);
r = await call(A, 'POST', '/purchases/return', { purchaseId: purchase?.id, items: [{ medicineId: bp12?.match?.id, qty: 6 }] });
log('Return', 'billed + free packs can be returned', r.status === 200 || r.status === 201, `${r.status} ${r.body?.message || ''}`);

// ── A supplier id that isn't ours, or none at all, is refused ──
r = await call(A, 'POST', '/purchases', { ...body('X-1'), newSupplier: undefined });
log('Validation', 'no supplier and no supplier from the bill → 400', r.status === 400, `${r.status} ${r.body?.message || ''}`);

// ── Half packs: billed 4.5 + 0.5 free = 5 whole packs; 4.5 alone can't be stocked ──
const half = (invoiceNo, qty, freeQty) => call(A, 'POST', '/purchases', {
  supplierId: sups[0]?.id, invoiceNo, purchaseDate: '2026-11-16', grandTotal: 1,
  items: [{ medicineId: bp12?.match?.id, qty, freeQty, packSize: '1s', supplierPrice: 26.58, mrp: 34.89, discount: 0, batchNo: 'A8AGZ047', expireDate: '2028-12', gstRate: 5, totalAmount: 125.59 }],
});
const before = (await call(A, 'GET', `/medicines/${bp12?.match?.id}`)).body?.data?.instock;
r = await half('G-HALF-1', 4.5, 0);
log('Half packs', '4.5 billed with nothing free is refused (stock is whole packs)', r.status === 400 && /whole packs/.test(r.body?.message || ''), `${r.status} ${r.body?.message || ''}`);
r = await half('G-HALF-2', 4.5, 0.5);
const hp = (await call(A, 'GET', `/purchases/${r.body?.data?.id}`)).body?.data?.histories?.[0];
const after = (await call(A, 'GET', `/medicines/${bp12?.match?.id}`)).body?.data?.instock;
log('Half packs', '4.5 + 0.5 free saves: line keeps 4.5 / 0.5, GST on 4.5 × 26.58', r.status === 201 && hp?.qty === 4.5 && hp?.freeQty === 0.5 && Number(hp?.totalAmount) === 125.59, `${r.status} ${r.body?.message || ''} ${JSON.stringify(hp && { q: hp.qty, f: hp.freeQty, t: hp.totalAmount })}`);
log('Half packs', 'five whole packs go into stock', after - before === 5, `${before} → ${after}`);

// ── Invoice discount ("Less Disc") and round off, as on the Grakviss bill ──
const dueBefore = Number(((await call(A, 'GET', `/suppliers/${sups[0]?.id}`)).body?.data?.ledger?.totalDue) ?? 0);
r = await call(A, 'POST', '/purchases', { ...body('G-DISC-1'), supplierId: sups[0]?.id, newSupplier: undefined, billDiscount: 30.07, roundOff: 0.35 });
const dp = (await call(A, 'GET', `/purchases/${r.body?.data?.id}`)).body?.data;
log('Invoice discount', 'grand total = (501.16 − 30.07) + GST 5% on 471.09 (11.78 + 11.78) + 0.35 = 495.00', r.status === 201 && Number(dp?.grandTotal) === 495 && Number(dp?.cgstAmount) === 11.78 && Number(dp?.sgstAmount) === 11.78, `${r.status} ${r.body?.message || ''} ${JSON.stringify(dp && { g: dp.grandTotal, c: dp.cgstAmount, s: dp.sgstAmount })}`);
log('Invoice discount', 'discount and round off kept on the purchase', Number(dp?.billDiscount) === 30.07 && Number(dp?.roundOff) === 0.35);
const shares = (dp?.histories ?? []).reduce((t, h) => t + Number(h.billDiscount), 0);
log('Invoice discount', 'shared over the lines by value (shares add up to 30.07)', Math.abs(shares - 30.07) < 0.001 && (dp?.histories ?? []).every((h) => Number(h.billDiscount) > 0), String(shares));
const glyc = (dp?.histories ?? []).find((h) => h.medicineId === line(/GLYCIPHAGE/)?.match?.id);
const gb = ((await call(A, 'GET', `/batches/medicine/${glyc?.medicineId}`)).body?.data ?? []).find((b) => b.purchase?.id === dp?.id);
log('Invoice discount', 'stock cost per pack is after the invoice discount ((98.46 − share) ÷ 3)', gb && Math.abs(Number(gb.purchasePrice) - (98.46 - Number(glyc.billDiscount)) / 3) < 0.006, JSON.stringify(gb && { cost: gb.purchasePrice, share: glyc?.billDiscount }));
const dueAfter = Number(((await call(A, 'GET', `/suppliers/${sups[0]?.id}`)).body?.data?.ledger?.totalDue) ?? 0);
log('Invoice discount', 'supplier owed the bill net amount (495.00)', Math.abs(dueAfter - dueBefore - 495) < 0.001, `${dueBefore} → ${dueAfter}`);
r = await call(A, 'POST', '/purchases', { ...body('G-DISC-2'), supplierId: sups[0]?.id, newSupplier: undefined, roundOff: 25 });
log('Invoice discount', 'a round off over ₹10 is refused', r.status === 400, `${r.status} ${r.body?.message || ''}`);

// ── Distributor CSV export (header row first, names only the buyer) ──
const zt = async (name, strength) => (await call(A, 'POST', '/medicines', { productName: name, strength, form: 'Tablet', tradePrice: 20, mrp: 30 })).body?.data;
const z12 = await zt('Zentrix plus 400mg + 12mg', '400mg + 12mg');
const z6 = await zt('Zentrix plus 400mg + 6mg', '400mg + 6mg');
const exportCsv = [
  'CustCode,CustName,FeedNo,FeedDate,SubTotal,DisPer,Rounding,NetAmt,ProdName,Packing,BatchNo,Qty,Free,Rate,Mrp,ProValue,IDisPer,IGstPer,Expiry,SumDis,HsnCode',
  '000053,TEST PHARMACY BUYER,G009001,16/11/2026,240.00,6.00,0.10,226.00,ZENTRIX PLUS 12 TAB,1s,ZA1,5.00,1.00,24.00,30.00,120.00,0.00,5.00,12/2028,14.40,30049021',
  '000053,TEST PHARMACY BUYER,G009001,16/11/2026,240.00,6.00,0.10,226.00,ZENTRIX PLUS TAB,1s,ZB2,5.00,0.00,24.00,30.00,120.00,0.00,5.00,7/2028,14.40,30049021',
].join('\n');
const csvForm = (supplierId) => { const f = new FormData(); f.append('bill', new Blob([exportCsv], { type: 'text/csv' }), 'G009001_GPSERVER.CSV'); if (supplierId) f.append('supplierId', supplierId); return f; };
r = await call(A, 'POST', '/purchases/scan-bill', csvForm(sups[0]?.id));
const xb = r.body?.data;
log('CSV export', 'read by column name: invoice, date, discount, round off, total', r.status === 200 && xb?.invoiceNo === 'G009001' && xb?.invoiceDate === '2026-11-16' && xb?.billDiscount === 14.4 && xb?.roundOff === 0.1 && xb?.billTotal === 226, `${r.status} ${r.body?.message || ''} ${JSON.stringify(xb && { n: xb.invoiceNo, d: xb.invoiceDate, t: xb.billTotal })}`);
log('CSV export', 'buyer name is not taken as a product or supplier', xb?.items?.every((i) => !/BUYER/.test(i.name)) && xb?.supplierName == null);
log('CSV export', 'no supplier on the file: the one picked on the form is used', xb?.supplier?.id === sups[0]?.id, JSON.stringify(xb?.supplier));
const zl = (re) => xb?.items?.find((i) => re.test(i.name));
log('CSV export', '"ZENTRIX PLUS 12 TAB" → the 12 mg tablet', zl(/PLUS 12/)?.match?.id === z12?.id);
log('CSV export', 'bare "ZENTRIX PLUS TAB" → the 6 mg tablet left over', zl(/PLUS TAB/)?.match?.id === z6?.id, zl(/PLUS TAB/)?.match?.productName);
log('CSV export', 'batch and expiry from their own columns', zl(/PLUS TAB/)?.batchNo === 'ZB2' && String(zl(/PLUS TAB/)?.expiry).startsWith('2028-07'), `${zl(/PLUS TAB/)?.batchNo} ${zl(/PLUS TAB/)?.expiry}`);

// ── Short forms on the bill: "ZEDEX P" (Zedex Plus), "ULTRA D3" (listed as Ultra-D) ──
const shortCsv = [
  'ProdName,Packing,BatchNo,Qty,Free,Rate,Mrp,IGstPer,Expiry,FeedNo,FeedDate',
  'ZEDEX P SYP,60ML,ZP1,2.00,0.00,80.00,105.00,5.00,9/2028,G001777,10/12/2026',
  'ULTRA D3 DROPS(15ML),15ML,UD1,2.50,0.50,60.00,80.00,5.00,6/2028,G001777,10/12/2026',
].join('\n');
const sf = new FormData(); sf.append('bill', new Blob([shortCsv], { type: 'text/csv' }), 'G001777.CSV'); sf.append('supplierId', sups[0]?.id);
r = await call(A, 'POST', '/purchases/scan-bill', sf);
const sb = r.body?.data;
const sl = (re) => sb?.items?.find((i) => re.test(i.name));
log('Short forms', '"ZEDEX P SYP" → Zedex Plus from the national list (not Zedex AF / SF)', /Zedex Plus/.test(sl(/ZEDEX/)?.match?.productName || ''), `${r.status} ${sl(/ZEDEX/)?.match?.productName}`);
log('Short forms', '"ULTRA D3 DROPS" → Ultra-D (colecalciferol) drops', /Ultra-D/.test(sl(/ULTRA/)?.match?.productName || ''), sl(/ULTRA/)?.match?.productName);
log('Short forms', 'both reported as added from the national list', sb?.autoAdded?.length === 2, JSON.stringify(sb?.autoAdded?.map((a) => a.medicineName)));

// ── Exact export: whatever is in neither list is created from the bill; a syrup never takes a tablet ──
const newCsv = [
  'ProdName,Packing,BatchNo,Qty,Free,Rate,Mrp,IGstPer,Expiry,FeedNo,FeedDate,HsnCode,ComName',
  'KORDEXA 10 SYP,100ML,KX1,2.00,0.00,90.00,120.00,5.00,9/2028,G001600,10/12/2026,30049069,TEST LABS**(KORDEXA)',
  'NOVIRA HAIR SHAMPOO.,30ML,NV1,2.00,0.00,97.50,127.97,18.00,5/2028,G001600,10/12/2026,33051090,AJANTA',
].join('\n');
const nf = new FormData(); nf.append('bill', new Blob([newCsv], { type: 'text/csv' }), 'G001600.CSV'); nf.append('supplierId', sups[0]?.id);
r = await call(A, 'POST', '/purchases/scan-bill', nf);
const nb = r.body?.data;
const nl = (re) => nb?.items?.find((i) => re.test(i.name));
log('New products', 'syrup line not matched to the tablet of the same brand', !/tablet|10mg/i.test(nl(/KORDEXA/)?.match?.productName || '') && !nb?.autoAdded?.some((a) => a.source === 'national'), JSON.stringify(nb?.autoAdded));
log('New products', 'both unknown lines created as new products, no picking needed', nb?.autoAdded?.filter((a) => a.source === 'new').length === 2 && nb?.items?.every((i) => i.match) && !nb?.warnings?.some((w) => /no confident match/.test(w.message)), JSON.stringify(nb?.warnings));
const kx = (await call(A, 'GET', `/medicines/${nl(/KORDEXA/)?.match?.id}`)).body?.data;
log('New products', 'created with form, pack, MRP, rate, GST, HSN, maker and supplier from the bill', kx?.productName === 'KORDEXA 10 SYP' && kx?.form === 'Syrup' && kx?.packSize === '100ML' && Number(kx?.mrp) === 120 && Number(kx?.tradePrice) === 90 && Number(kx?.gstRate) === 5 && kx?.hsnCode === '30049069' && kx?.manufacturer === 'TEST LABS' && kx?.supplierId === sups[0]?.id, JSON.stringify(kx && { n: kx.productName, f: kx.form, p: kx.packSize, m: kx.manufacturer }));
log('New products', 'trailing dot and pack noise dropped from the name', nl(/NOVIRA/)?.match?.productName === 'NOVIRA HAIR SHAMPOO');
r = await call(A, 'POST', '/purchases/scan-bill', (() => { const f = new FormData(); f.append('bill', new Blob([newCsv], { type: 'text/csv' }), 'G001600.CSV'); f.append('supplierId', sups[0]?.id); return f; })());
log('New products', 'reading the bill again reuses them, nothing created twice', (r.body?.data?.autoAdded ?? []).filter((a) => a.source === 'new').length === 0 && r.body?.data?.items?.every((i) => i.match), JSON.stringify(r.body?.data?.autoAdded));

// ── Same medicine twice on one bill (two batches, two prices) stays two lines ──
const twice = (await call(A, 'POST', '/medicines', { productName: 'Twinbatch D3 60K Tab', tradePrice: 20, mrp: 130 })).body?.data;
r = await call(A, 'POST', '/purchases', {
  supplierId: sups[0]?.id, invoiceNo: 'G002039', purchaseDate: '2026-12-10', grandTotal: 1,
  items: [
    { medicineId: twice.id, qty: 3, freeQty: 0, supplierPrice: 22, mrp: 132.38, discount: 0, batchNo: 'TB-A', expireDate: '2028-05', gstRate: 5, totalAmount: 66 },
    { medicineId: twice.id, qty: 1, freeQty: 0, supplierPrice: 61, mrp: 394.63, discount: 0, batchNo: 'TB-B', expireDate: '2028-02', gstRate: 5, totalAmount: 61 },
  ],
});
const tp = (await call(A, 'GET', `/purchases/${r.body?.data?.id}`)).body?.data;
const tb = (await call(A, 'GET', `/batches/medicine/${twice.id}`)).body?.data ?? [];
log('Same medicine twice', 'both lines saved with their own batch, rate and stock', r.status === 201 && tp?.histories?.length === 2 && tb.some((b) => b.batchNo === 'TB-A' && b.qty === 3) && tb.some((b) => b.batchNo === 'TB-B' && b.qty === 1), `${r.status} ${r.body?.message || ''} ${JSON.stringify(tb.map((b) => [b.batchNo, b.qty]))}`);
log('Same medicine twice', 'purchase total covers both lines ((66 + 61) + 5% GST)', Math.abs(Number(tp?.grandTotal) - 133.35) < 0.02, String(tp?.grandTotal));

server.close();
const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
