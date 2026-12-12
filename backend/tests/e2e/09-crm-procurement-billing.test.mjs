// CRM (consent, loyalty, refill reminders), supplier bill scanning with
// validation, supplier codes and performance, plan entitlements, online
// subscription payment and data-import dry runs. Uses local mocks for the
// Claude API and Razorpay (ports from scripts/test-e2e.sh). Runs after 01–08.
import http from 'node:http';
import crypto from 'node:crypto';

const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const AI_PORT = Number(process.env.E2E_MOCK_AI_PORT || 5097);
const PAY_PORT = Number(process.env.E2E_MOCK_PAY_PORT || 5096);
const KEY_SECRET = 'e2e-key-secret';
const WEBHOOK_SECRET = 'e2e-webhook-secret';
const results = [];
const log = (area, name, ok, info = '') => { results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };
async function call(token, method, path, body, headers = {}) {
  const isForm = body instanceof FormData;
  const r = await fetch(BASE + path, { method, headers: { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers }, body: body ? (isForm ? body : JSON.stringify(body)) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { status: r.status, body: j, headers: r.headers };
}
const login = async (e, p) => (await call(null, 'POST', '/auth/login', { email: e, password: p })).body?.data?.accessToken;
const exp = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);
const csv = (name, text) => { const f = new FormData(); f.append('file', new Blob([text], { type: 'text/csv' }), name); return f; };

const master = await login('master@test.local', 'Master@12345');
const A = await login('admin@a.test', 'Branch@12345');
const B = await login('admin@b.test', 'Branch@12345');
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');

// ── Mocks ──
let billReply = null;
const ai = http.createServer(async (req, res) => {
  let b = ''; for await (const c of req) b += c;
  const j = JSON.parse(b || '{}');
  if (billReply === 'fail') { res.writeHead(500, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ type: 'error', error: { type: 'api_error', message: 'boom' } })); }
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ id: 'msg_bill', type: 'message', role: 'assistant', model: j.model, content: [{ type: 'text', text: JSON.stringify(billReply) }], stop_reason: 'end_turn', stop_sequence: null, usage: { input_tokens: 10, output_tokens: 10 } }));
});
const orders = [];
const pay = http.createServer(async (req, res) => {
  let b = ''; for await (const c of req) b += c;
  const auth = Buffer.from((req.headers.authorization || '').replace('Basic ', ''), 'base64').toString();
  const j = JSON.parse(b || '{}');
  orders.push({ auth, body: j });
  res.writeHead(200, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ id: `order_${orders.length}${Date.now()}`, amount: j.amount, currency: j.currency, status: 'created' }));
});
await Promise.all([new Promise((ok) => ai.listen(AI_PORT, '127.0.0.1', ok)), new Promise((ok) => pay.listen(PAY_PORT, '127.0.0.1', ok))]);

// ── Consent & loyalty ──
const settingsOn = await call(A, 'PUT', '/settings/receipt', { loyaltyEnabled: true, loyaltyEarnPer100: 2, loyaltyPointValue: 0.5, loyaltyMinRedeem: 10, reminderMaxPerWeek: 1 });
log('Loyalty', 'switch on with own rules (2 pts per ₹100, ₹0.50 per point)', settingsOn.status === 200);
const cust = (await call(A, 'POST', '/customers', { name: 'Loyal Lakshmi', contact: '9876501234' })).body?.data;
const med = (await call(A, 'POST', '/medicines', { productName: 'Loyalty Syrup', tradePrice: 50, mrp: 100, instock: 100, expireDate: exp(300) })).body?.data;
let r = await call(A, 'POST', '/sales', { customerId: cust.id, items: [{ medicineId: med.id, qty: 5 }], payInFull: true, paidAmount: 500 });
let c = (await call(A, 'GET', `/customers/${cust.id}`)).body?.data;
log('Loyalty', 'earns 10 points on a ₹500 bill', r.status === 201 && c.loyaltyPoints === 10, `points ${c?.loyaltyPoints}`);
r = await call(A, 'POST', '/sales/quote', { customerId: cust.id, items: [{ medicineId: med.id, qty: 1 }], redeemPoints: 10 });
log('Loyalty', 'quote shows the ₹5 redemption', r.body?.data?.totalAmount === 95 && r.body?.data?.loyaltyRedeemed?.value === 5, JSON.stringify(r.body?.data?.loyaltyRedeemed));
r = await call(A, 'POST', '/sales', { customerId: cust.id, items: [{ medicineId: med.id, qty: 1 }], redeemPoints: 50, payInFull: true, paidAmount: 100 });
log('Loyalty', 'cannot redeem more than the balance', r.status === 400 && /only 10 points/.test(r.body?.message || ''));
const s2 = (await call(A, 'POST', '/sales', { customerId: cust.id, items: [{ medicineId: med.id, qty: 1 }], redeemPoints: 10, payInFull: true, paidAmount: 95 })).body?.data;
c = (await call(A, 'GET', `/customers/${cust.id}`)).body?.data;
log('Loyalty', 'redeem 10 (₹5 off), earn 1 on the ₹95 paid', Number(s2?.totalAmount) === 95 && c.loyaltyPoints === 1, `total ${s2?.totalAmount} points ${c.loyaltyPoints}`);
r = await call(A, 'POST', `/sales/${s2.id}/cancel`, { reason: 'test reversal' });
c = (await call(A, 'GET', `/customers/${cust.id}`)).body?.data;
log('Loyalty', 'cancelling gives back the redeemed points and removes the earned one', r.status === 200 && c.loyaltyPoints === 10, `points ${c.loyaltyPoints}`);

r = await call(A, 'POST', '/crm/refills', { customerId: cust.id, medicineId: med.id, intervalDays: 30 });
log('Consent', 'no refill reminder without the customer’s consent', r.status === 400 && /consent/.test(r.body?.message || ''));
r = await call(S, 'PUT', `/crm/customers/${cust.id}/consent`, { whatsappOptIn: true, source: 'Verbal at counter' });
log('Consent', 'counter staff record WhatsApp consent (audited)', r.status === 200 && r.body?.data?.whatsappOptIn === true && r.body?.data?.consentSource === 'Verbal at counter');
r = await call(A, 'POST', '/crm/refills', { customerId: cust.id, medicineId: med.id, intervalDays: 30, firstDue: exp(1) });
const refill = r.body?.data;
log('Refill', 'reminder created after consent', r.status === 201);
r = await call(A, 'GET', '/crm/refills/due?days=3');
const due = (r.body?.data || []).find((x) => x.id === refill.id);
log('Refill', 'due list has a ready message with STOP option and no dose advice', !!due && /STOP/.test(due.message) && !/tablet a day|dose/i.test(due.message) && due.phone === '919876501234');
r = await call(A, 'POST', '/crm/messages', { customerId: cust.id, purpose: 'REFILL', body: due.message, refId: refill.id });
log('Messages', 'logged as PREPARED, never as delivered', r.status === 201 && r.body?.data?.status === 'PREPARED');
r = await call(A, 'POST', '/crm/messages', { customerId: cust.id, purpose: 'REFILL', body: 'again', refId: refill.id });
log('Messages', 'weekly reminder limit enforced', r.status === 429);
r = await call(A, 'POST', '/crm/messages', { customerId: cust.id, purpose: 'CAMPAIGN', body: 'Offer!' });
log('Consent', 'no promotions without marketing consent', r.status === 403 && /offers/.test(r.body?.message || ''));
r = await call(A, 'POST', '/crm/messages', { customerId: cust.id, purpose: 'DUES', body: 'Reminder of dues' });
log('Messages', 'account messages (dues) are allowed', r.status === 201);
await call(A, 'PUT', `/crm/customers/${cust.id}/consent`, { whatsappOptIn: false, smsOptIn: false });
r = await call(A, 'GET', '/crm/refills/due?days=60');
log('Consent', 'opting out stops their reminders', !(r.body?.data || []).some((x) => x.id === refill.id));
await call(A, 'POST', '/sales', { customerId: cust.id, items: [{ medicineId: med.id, qty: 1 }], payInFull: true, paidAmount: 100 });
r = await call(S, 'GET', `/crm/customers/${cust.id}/history`);
log('Roles', 'purchase history is for managers', r.status === 403);
r = await call(A, 'GET', `/crm/customers/${cust.id}/history`);
log('CRM', 'history shows invoices, loyalty, messages and regular items', r.status === 200 && r.body?.data?.sales?.length >= 2 && r.body?.data?.loyalty?.length >= 3 && r.body?.data?.regulars?.some((x) => x.medicineId === med.id));
r = await call(B, 'GET', `/crm/customers/${cust.id}/history`);
log('Security', "another branch cannot read this customer's history", r.status === 404);
r = await call(A, 'GET', '/crm/summary');
log('CRM', 'retention summary', r.status === 200 && typeof r.body?.data?.repeatRatePercent === 'number' && /cannot confirm delivery/.test(r.body?.data?.note || ''));

// ── Supplier bill scanning ──
const sup = (await call(A, 'POST', '/suppliers', { name: 'Scan Distributors', gstNumber: '37ABCDE1234F1Z5' })).body?.data;
const dolo = (await call(A, 'POST', '/medicines', { productName: 'Scanol 650', tradePrice: 20, mrp: 30 })).body?.data;
billReply = {
  supplierName: 'SCAN DISTRIBUTORS', supplierGstin: '37ABCDE1234F1Z5', invoiceNo: 'SD-901', invoiceDate: exp(0), billTotal: 999, billDiscount: null, roundOff: null,
  items: [
    { name: 'SCANOL 650 TAB 15S', pack: null, hsn: '3004', batchNo: 'DL77', expiry: exp(400).slice(0, 7), qty: 10, freeQty: 0, mrp: 30, rate: 20, discountPercent: 0, gstPercent: 12, amount: 224 },
    { name: 'MYSTERY CREAM', pack: null, hsn: null, batchNo: null, expiry: exp(-40).slice(0, 7), qty: 2, freeQty: 0, mrp: 50, rate: 60, discountPercent: 0, gstPercent: 18, amount: 141.6 },
  ],
  notes: null,
};
// A photo goes to the (mocked) AI reader when a key is configured; PDFs and spreadsheets are read on the server
const billFile = () => { const f = new FormData(); f.append('bill', new Blob([Buffer.from('%PDF-1.4 test bill')], { type: 'image/png' }), 'bill.png'); return f; };
r = await call(A, 'POST', '/purchases/scan-bill', billFile());
const scan = r.body?.data;
log('Scan', 'bill read and matched to supplier by GSTIN', r.status === 200 && scan?.supplier?.id === sup.id, `${r.status} ${r.body?.message || ''}`);
log('Scan', 'product matched', scan?.items?.[0]?.match?.id === dolo.id);
const w = (scan?.warnings || []).map((x) => x.message).join(' | ');
log('Scan', 'flags past expiry, missing batch, rate above MRP, unmatched line and total mismatch', /already past/.test(w) && /no batch number/.test(w) && /above MRP/.test(w) && /no confident match/.test(w) && /bill total reads 999/.test(w), w.slice(0, 200));
log('Scan', 'past expiry is a blocking error', scan?.blocking === true);
r = await fetch(`${BASE}/purchases/scans/${scan.scanId}/file`, { headers: { Authorization: `Bearer ${A}` } });
log('Scan', 'original bill kept and served to this branch only', r.status === 200 && (await r.text()).startsWith('%PDF'));
r = await fetch(`${BASE}/purchases/scans/${scan.scanId}/file`, { headers: { Authorization: `Bearer ${B}` } });
log('Security', 'another branch cannot open the bill', r.status === 404);
r = await fetch(BASE.replace('/api', '') + `/uploads/${scan.scanId}.png`);
log('Security', 'bill is not in the public uploads folder', r.status === 404);
// Post the good line, remembering the supplier's name for it
r = await call(A, 'POST', '/purchases', { supplierId: sup.id, invoiceNo: 'SD-901', billScanId: scan.scanId, grandTotal: 224, items: [{ medicineId: dolo.id, qty: 10, supplierPrice: 20, mrp: 30, batchNo: 'DL77', expireDate: exp(400), gstRate: 12, totalAmount: 224, supplierItemName: 'SCANOL 650 TAB 15S', supplierCode: 'D650' }] });
log('Scan', 'reviewed lines posted as a purchase linked to the scan', r.status === 201);
r = await call(A, 'POST', '/purchases', { supplierId: sup.id, invoiceNo: 'SD-902', billScanId: scan.scanId, grandTotal: 224, items: [{ medicineId: dolo.id, qty: 1, supplierPrice: 20, mrp: 30, totalAmount: 22.4 }] });
log('Scan', 'a scan cannot be posted twice', r.status === 400);
r = await call(A, 'POST', '/purchases/scan-bill', billFile());
log('Scan', 'the same invoice scanned again is flagged as a duplicate', r.body?.data?.warnings?.some((x) => x.level === 'error' && /already entered/.test(x.message)));
log('Scan', 'learned supplier name gives an exact match next time', r.body?.data?.items?.[0]?.match?.learned === true);
billReply = 'fail';
r = await call(A, 'POST', '/purchases/scan-bill', billFile());
const scans = (await call(A, 'GET', '/purchases/scans')).body?.data || [];
log('Scan', 'a failed read is recorded as FAILED, never as a purchase', r.status >= 400 && scans[0]?.status === 'FAILED' && !scans[0]?.purchaseId);
log('Scan', 'history shows posted scans', scans.some((x) => x.status === 'POSTED'));

// ── Free reading on the server: digital PDF and spreadsheet (no AI) ──
const fs = await import('node:fs');
const fixture = (name, type) => { const f = new FormData(); f.append('bill', new Blob([fs.readFileSync(new URL(`../fixtures/${name}`, import.meta.url))], { type }), name); return f; };
await call(A, 'POST', '/medicines', { productName: 'AZITHRAL 500 TAB', tradePrice: 85, mrp: 119.5 });
r = await call(A, 'POST', '/purchases/scan-bill', fixture('invoice-digital.pdf', 'application/pdf'));
const pdfScan = r.body?.data;
log('Free reader', 'digital PDF read exactly on the server', r.status === 200 && pdfScan?.method === 'local:pdf-text', `${r.status} ${r.body?.message || pdfScan?.method}`);
log('Free reader', 'supplier matched by GSTIN, invoice no/date read', pdfScan?.supplier?.gstNumber === '37ABCDE1234F1Z5' && pdfScan?.invoiceNo === 'SSP/2425/0912' && pdfScan?.invoiceDate === '2026-10-05');
const dl = pdfScan?.items?.find((i) => /DOLO/.test(i.name));
log('Free reader', 'line matched to the medicine with batch, expiry, qty, free, MRP, rate, GST', /dolo 650/i.test(dl?.match?.productName ?? '') && dl.batchNo === 'DL4521' && dl.expiry === '2027-08-31' && dl.qty === 20 && dl.freeQty === 2 && dl.mrp === 33.6 && dl.rate === 24 && dl.gstPercent === 12, JSON.stringify(dl && { m: dl.match?.productName, b: dl.batchNo, e: dl.expiry }));
log('Free reader', 'no false arithmetic warnings on a correct bill', !(pdfScan?.warnings || []).some((w) => /does not match|bill total reads/.test(w.message)), JSON.stringify(pdfScan?.warnings?.map((w) => w.message)));
r = await call(A, 'POST', '/purchases/scan-bill', fixture('invoice.csv', 'text/csv'));
log('Free reader', 'Excel/CSV invoice read', r.status === 200 && r.body?.data?.method === 'local:sheet' && r.body?.data?.items?.length === 2, `${r.status} ${r.body?.message || r.body?.data?.method}`);
r = await call(A, 'POST', '/purchases/scan-bill', (() => { const f = new FormData(); f.append('bill', new Blob([Buffer.from('not a pdf')], { type: 'application/pdf' }), 'broken.pdf'); return f; })());
log('Free reader', 'a broken file fails cleanly (and the server keeps running)', r.status === 422 && (await call(A, 'GET', '/auth/me')).status === 200, `${r.status} ${r.body?.message}`);

// ── Supplier performance & price history ──
await call(A, 'POST', '/purchases', { supplierId: sup.id, invoiceNo: 'SD-903', grandTotal: 280, items: [{ medicineId: dolo.id, qty: 10, supplierPrice: 25, mrp: 30, gstRate: 12, totalAmount: 280 }] });
r = await call(A, 'GET', `/medicines/${dolo.id}/price-history`);
log('Prices', 'purchase price history with landed cost', r.status === 200 && r.body?.data?.history?.length >= 2 && r.body.data.history[0].rate === 25);
r = await call(A, 'GET', `/suppliers/${sup.id}/performance`);
log('Supplier', 'performance from own records, with learned product codes', r.status === 200 && r.body?.data?.last12Months?.purchases >= 2 && r.body?.data?.products?.some((p) => p.supplierCode === 'D650'));

// ── Imports (dry run first) ──
r = await call(A, 'POST', '/suppliers/import?dryRun=true', csv('s.csv', 'Name,Phone,GSTIN,Lead time days\nNew Pharma Dist,9000000001,37AAAAA0000A1Z5,2\nScan Distributors,,,\n,123,,\nBad Lead,9000000002,,abc\n'));
log('Import', 'supplier dry run: 1 new, duplicate + blank + bad number explained', r.body?.data?.dryRun && r.body.data.wouldCreate === 1 && r.body.data.skipped.length === 3, JSON.stringify(r.body?.data?.skipped));
r = await call(A, 'GET', '/suppliers?search=New Pharma Dist');
log('Import', 'dry run wrote nothing', (r.body?.data || []).length === 0);
r = await call(A, 'POST', '/customers/import', csv('c.csv', 'Name,Phone,Opening due,WhatsApp consent\nRavi K,9123456780,250,Yes\nRavi K,9123456781,0,No\nLoyal Lakshmi,9876501234,,\n'));
log('Import', 'customers: same name with a different phone is a different person; same phone is a duplicate', r.body?.data?.created === 2 && r.body?.data?.skipped?.length === 1, JSON.stringify(r.body?.data));
const ravi = (await call(A, 'GET', '/customers?search=9123456780')).body?.data?.[0];
log('Import', 'opening due and consent carried over', Number(ravi?.ledger?.totalDue) === 250 && ravi?.whatsappOptIn === true);
r = await call(A, 'POST', '/medicines/import?dryRun=true', csv('m.csv', 'Product Name,Strength,Form,MRP,Purchase Price\nLoyalty Syrup,,,100,50\nTwin Tab,5mg,Syrup,20,10\nNew Tab,1mg,Tablet,10,20\n'));
log('Import', 'medicine dry run: same name in another form is a different product; cost above MRP refused', r.body?.data?.dryRun && r.body.data.wouldCreate === 1 && r.body.data.skipped.length === 2, JSON.stringify(r.body?.data?.skipped));

// ── Plan entitlements ──
const basic = (await call(master, 'POST', '/subscriptions/plans', { name: 'Basic (no AI)', monthlyPrice: 300, yearlyPrice: 2999, entitlements: ['crm'] })).body?.data;
const pro = (await call(master, 'POST', '/subscriptions/plans', { name: 'Pro', monthlyPrice: 600, yearlyPrice: 5999, entitlements: ['crm', 'ai_assistant', 'ai_bill_reading', 'purchase_planning', 'insights', 'multi_branch'] })).body?.data;
const bB = (await call(B, 'GET', '/auth/me')).body?.data?.branch;
await call(master, 'POST', `/subscriptions/branch/${bB.id}`, { planId: basic.id, interval: 'YEARLY', pricePaid: 2999 });
r = await call(B, 'POST', '/assistant/ask', { question: 'How are sales?' });
log('Plans', 'feature outside the plan is refused by the server', r.status === 403 && /PLAN_FEATURE/.test(r.body?.message || ''));
r = await call(B, 'GET', '/purchase-plan');
log('Plans', 'purchase planning also gated', r.status === 403);
r = await call(B, 'GET', '/crm/summary');
log('Plans', 'included feature works', r.status === 200);
r = await call(B, 'GET', '/auth/me');
log('Plans', '/auth/me lists the plan features for the UI', Array.isArray(r.body?.data?.subscription?.features) && r.body.data.subscription.features.includes('crm') && !r.body.data.subscription.features.includes('ai_assistant'));
r = await call(A, 'GET', '/purchase-plan');
log('Plans', 'branch without a billing plan keeps every feature', r.status === 200);

// ── Online payment (Razorpay, mocked) ──
r = await call(S, 'POST', '/billing/checkout', { planId: pro.id, interval: 'YEARLY' });
log('Roles', 'only the branch admin pays', r.status === 403);
r = await call(B, 'POST', '/billing/checkout', { planId: pro.id, interval: 'YEARLY', amount: 1 });
const order = r.body?.data;
log('Billing', 'checkout: server prices the plan with 18% GST', r.status === 200 && order?.base === 5999 && order?.total === 7078.82 && order?.amount === 707882, JSON.stringify(order && { base: order.base, total: order.total, amount: order.amount }));
log('Billing', 'gateway called with the server key, not anything from the browser', orders.at(-1)?.auth === 'rzp_test_e2e:e2e-key-secret' && orders.at(-1)?.body?.amount === 707882);
r = await call(B, 'POST', '/billing/verify', { razorpay_order_id: order.orderId, razorpay_payment_id: 'pay_fake', razorpay_signature: 'deadbeef' });
log('Billing', 'forged signature rejected, nothing activated', r.status === 400);
const sig = crypto.createHmac('sha256', KEY_SECRET).update(`${order.orderId}|pay_good1`).digest('hex');
const before = (await call(B, 'GET', '/billing')).body?.data?.current;
const [v1, v2] = await Promise.all([1, 2].map(() => call(B, 'POST', '/billing/verify', { razorpay_order_id: order.orderId, razorpay_payment_id: 'pay_good1', razorpay_signature: sig })));
log('Billing', 'valid signature activates (callback twice at once = one activation)', v1.status === 200 && v2.status === 200 && v1.body?.data?.invoiceNo === v2.body?.data?.invoiceNo && /^PS\//.test(v1.body?.data?.invoiceNo || ''));
const bill = (await call(B, 'GET', '/billing')).body?.data;
log('Billing', 'renewal continues from the current end date, on the new plan', bill?.current?.plan === 'Pro' && new Date(bill.current.endDate) > new Date(before.endDate) && bill.payments.filter((p) => p.status === 'PAID').length === 1);
r = await call(B, 'POST', '/assistant/ask', { question: 'How are sales?' });
log('Plans', 'upgrade unlocks the feature', r.status !== 403, `status ${r.status}`);
const paid = bill.payments.find((p) => p.status === 'PAID');
r = await call(B, 'GET', `/billing/invoices/${paid.id}`);
log('Billing', 'GST tax invoice with SAC and tax split', r.status === 200 && r.body?.data?.sac === '998314' && r.body?.data?.taxable === 5999 && Math.abs(r.body.data.cgst + r.body.data.sgst + r.body.data.igst - 1079.82) < 0.01);
r = await call(A, 'GET', `/billing/invoices/${paid.id}`);
log('Security', "another pharmacy cannot open this invoice", r.status === 404);

// Webhook: server-to-server, signed over the raw body
const o2 = (await call(B, 'POST', '/billing/checkout', { planId: pro.id, interval: 'MONTHLY' })).body?.data;
const event = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_hook1', order_id: o2.orderId, amount: o2.amount, status: 'captured' } } } });
r = await fetch(`${BASE}/public/razorpay/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': 'bad' }, body: event });
log('Billing', 'webhook with a bad signature rejected', r.status === 400);
const hookSig = crypto.createHmac('sha256', WEBHOOK_SECRET).update(event).digest('hex');
r = await fetch(`${BASE}/public/razorpay/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': hookSig }, body: event });
const after = (await call(B, 'GET', '/billing')).body?.data;
log('Billing', 'signed webhook activates the payment', r.status === 200 && after.payments.find((p) => p.orderId === o2.orderId)?.status === 'PAID');
const tampered = JSON.stringify({ event: 'payment.captured', payload: { payment: { entity: { id: 'pay_hook2', order_id: (await call(B, 'POST', '/billing/checkout', { planId: pro.id, interval: 'MONTHLY' })).body.data.orderId, amount: 100, status: 'captured' } } } });
r = await fetch(`${BASE}/public/razorpay/webhook`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Razorpay-Signature': crypto.createHmac('sha256', WEBHOOK_SECRET).update(tampered).digest('hex') }, body: tampered });
log('Billing', 'paid amount that does not match the order is not activated', r.status === 400);

ai.close(); pay.close();
const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
