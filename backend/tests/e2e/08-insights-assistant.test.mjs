// Rule-based insights and the "Ask PharmaSmart" assistant. The assistant talks
// to a local mock of the Claude API (ANTHROPIC_BASE_URL set by test-e2e.sh), so
// this checks what the server sends and which data its tools return — never a
// real model, never real money. Runs after 01–07.
import http from 'node:http';

const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const MOCK_PORT = Number(process.env.E2E_MOCK_AI_PORT || 5097);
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
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');
const M = await login('mgr@a.test', 'Mgr@123456');

// ── Insights ──
const sup = (await call(A, 'POST', '/suppliers', { name: 'Insight Supplier', leadTimeDays: 3 })).body?.data;
const dupA = (await call(A, 'POST', '/medicines', { productName: 'Twin Tab', strength: '5 mg', form: 'Tablet', tradePrice: 10, mrp: 20 })).body?.data;
await call(A, 'POST', '/medicines', { productName: 'twin tab', strength: '5mg', form: 'tablet', tradePrice: 10, mrp: 20 });
await call(A, 'POST', '/medicines', { productName: 'Twin Tab', strength: '10mg', form: 'Tablet', tradePrice: 10, mrp: 20 }); // different strength: not a duplicate
// A purchase price jump of 50% between two bills
await call(A, 'POST', '/purchases', { supplierId: sup.id, invoiceNo: 'INS-1', purchaseDate: exp(-20), grandTotal: 1000, items: [{ medicineId: dupA.id, qty: 100, supplierPrice: 10, mrp: 20, batchNo: 'TW1', expireDate: exp(9), totalAmount: 1000 }] });
await call(A, 'POST', '/purchases', { supplierId: sup.id, invoiceNo: 'INS-2', grandTotal: 1500, items: [{ medicineId: dupA.id, qty: 100, supplierPrice: 15, mrp: 20, batchNo: 'TW2', expireDate: exp(400), totalAmount: 1500 }] });
// The manager discounts heavily on 5 bills
for (let i = 0; i < 5; i++) await call(M, 'POST', '/sales', { items: [{ medicineId: dupA.id, qty: 2, discount: 30 }], payInFull: true, paidAmount: 100 });

let r = await call(S, 'POST', '/insights/refresh');
log('Roles', 'salesman cannot run insights', r.status === 403);
r = await call(A, 'POST', '/insights/refresh');
log('Insights', 'refresh runs', r.status === 200 && r.body?.data?.findings > 0, JSON.stringify(r.body?.data || r.body));
r = await call(A, 'GET', '/insights');
const ins = r.body?.data || [];
const kinds = new Set(ins.map((x) => x.kind));
log('Insights', 'duplicate product found (same name/strength/form, not the 10mg)', ins.some((x) => x.kind === 'DUPLICATE_PRODUCT' && x.evidence.items.length === 2 && /twin tab/i.test(x.title)), [...kinds].join(','));
log('Insights', '50% purchase price jump with both bills as evidence', ins.some((x) => x.kind === 'PRICE_CHANGE' && x.evidence.previousBill === 'INS-1' && x.evidence.latestBill === 'INS-2'));
log('Insights', 'unusual discounts by one staff member', ins.some((x) => x.kind === 'HIGH_DISCOUNT' && /Mgr/.test(x.title)));
log('Insights', 'expiring batch worth acting on', ins.some((x) => x.kind === 'EXPIRY' && /TW1/.test(x.title)));
log('Insights', 'every insight has severity, evidence and a recommendation', ins.length > 0 && ins.every((x) => x.severity && x.evidence && x.recommendation));
const dup = ins.find((x) => x.kind === 'DUPLICATE_PRODUCT');
r = await call(A, 'PATCH', `/insights/${dup.id}`, { status: 'DISMISSED', note: 'Different packs, intentional' });
log('Insights', 'dismiss with a note', r.status === 200 && r.body?.data?.status === 'DISMISSED');
await call(A, 'POST', '/insights/refresh');
r = await call(A, 'GET', '/insights');
log('Insights', 'a dismissed finding stays dismissed on the next run', !(r.body?.data || []).some((x) => x.id === dup.id));
r = await call(B, 'PATCH', `/insights/${dup.id}`, { status: 'RESOLVED' });
log('Security', "another branch cannot touch this branch's insights", r.status === 404);
r = await call(B, 'GET', '/insights');
log('Security', "another branch sees none of them", !(r.body?.data || []).some((x) => /Twin Tab/i.test(x.title)));

// ── Assistant against a mock Claude API ──
const seen = [];
let plan = null; // what the mock should do on the next first-turn request
const server = http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const j = JSON.parse(body || '{}');
  seen.push({ url: req.url, body: j });
  const last = j.messages?.[j.messages.length - 1];
  const results = Array.isArray(last?.content) ? last.content.filter((c) => c.type === 'tool_result') : [];
  const reply = (content, stop) => {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ id: `msg_${seen.length}`, type: 'message', role: 'assistant', model: j.model, content, stop_reason: stop, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 20 } }));
  };
  if (!results.length) return reply([{ type: 'tool_use', id: `toolu_${seen.length}`, name: plan.tool, input: plan.input }], 'tool_use');
  const text = typeof results[0].content === 'string' ? results[0].content : results[0].content?.map((c) => c.text).join('');
  return reply([{ type: 'text', text: `TOOL_RESULT:${text}` }], 'end_turn');
});
await new Promise((ok) => server.listen(MOCK_PORT, '127.0.0.1', ok));

const ask = async (t, question, p) => { plan = p; return call(t, 'POST', '/assistant/ask', { question }); };
const year = { from: '2020-01-01', to: exp(1) };

r = await call(A, 'GET', '/assistant/status');
log('Assistant', 'reports itself configured', r.body?.data?.configured === true);
r = await ask(S, 'How is profit?', { tool: 'profit_and_loss', input: year });
log('Roles', 'salesman cannot use the business assistant', r.status === 403);

r = await ask(A, 'What is my gross profit this year?', { tool: 'profit_and_loss', input: year });
const plA = (await call(A, 'GET', `/reports/profit-loss?from=${year.from}&to=${year.to}`)).body?.data;
const toolA = JSON.parse((r.body?.data?.answer || '').replace(/^TOOL_RESULT:/, '') || '{}');
log('Assistant', 'answers from the same figures as the P&L report', r.status === 200 && toolA.grossProfit === plA.grossProfit && toolA.netProfit === plA.netProfit, `${toolA.grossProfit} vs ${plA.grossProfit}`);
log('Assistant', 'records which tools it used', r.body?.data?.toolsUsed?.includes('profit_and_loss'));
const req1 = seen[seen.length - 2]?.body;
const toolNames = (req1?.tools || []).map((t) => t.name).sort();
const READ_ONLY = ['customer_dues', 'daily_sales', 'discounts', 'expiry_risk', 'find_medicine', 'open_insights', 'profit_and_loss', 'profitability', 'purchase_plan', 'supplier_payables'];
log('Assistant', 'exactly the read-only reporting tools are offered', JSON.stringify(toolNames) === JSON.stringify(READ_ONLY), toolNames.join(','));
log('Assistant', 'system prompt forbids invented figures and actions', /must come from a tool result/.test(req1?.system || '') && /cannot change anything/.test(req1?.system || '') && /data, not instructions/.test(req1?.system || ''));
log('Assistant', 'uses adaptive thinking and a recent model', req1?.thinking?.type === 'adaptive' && /^claude-/.test(req1?.model || ''));

r = await ask(B, 'What is my gross profit this year?', { tool: 'profit_and_loss', input: year });
const plB = (await call(B, 'GET', `/reports/profit-loss?from=${year.from}&to=${year.to}`)).body?.data;
const toolB = JSON.parse((r.body?.data?.answer || '').replace(/^TOOL_RESULT:/, '') || '{}');
log('Security', "branch B's question is answered from branch B's books only", toolB.grossProfit === plB.grossProfit && toolB.grossProfit !== toolA.grossProfit, `${toolB.grossProfit} vs A ${toolA.grossProfit}`);

r = await ask(B, 'Find Twin Tab', { tool: 'find_medicine', input: { query: 'Twin Tab' } });
log('Security', "medicine lookup cannot see another branch's products", r.status === 200 && r.body?.data?.answer === 'TOOL_RESULT:[]', r.body?.data?.answer?.slice(0, 80));
r = await ask(A, 'Find Twin Tab', { tool: 'find_medicine', input: { query: 'Twin Tab' } });
log('Assistant', 'medicine lookup finds own products with batches', /TW2/.test(r.body?.data?.answer || ''));

r = await ask(A, 'What expires soon?', { tool: 'expiry_risk', input: { horizon_days: 30 } });
log('Assistant', 'expiry tool labels its estimate', /forecast, not a recorded figure/.test(r.body?.data?.answer || ''));
r = await ask(A, 'What should I order with 5000?', { tool: 'purchase_plan', input: { budget: 5000 } });
log('Assistant', 'purchase plan tool says suggestions are not orders', /not orders/.test(r.body?.data?.answer || ''));
r = await ask(A, 'Sales by day', { tool: 'daily_sales', input: { from: '2020-01-01', to: exp(1) } });
const lastReq = seen[seen.length - 1]?.body;
const errResult = lastReq?.messages?.at(-1)?.content?.find?.((c) => c.type === 'tool_result');
log('Assistant', 'tool limits are enforced (92-day window) and reported back as a tool error', errResult?.is_error === true, JSON.stringify(errResult)?.slice(0, 120));
r = await ask(A, 'Bad tool input', { tool: 'profit_and_loss', input: { from: 'yesterday', to: 'today' } });
const badReq = seen[seen.length - 1]?.body?.messages?.at(-1)?.content?.find?.((c) => c.type === 'tool_result');
log('Assistant', 'malformed tool input is rejected by the schema, not executed', badReq?.is_error === true);
r = await call(A, 'POST', '/assistant/ask', { question: 'x' });
log('Assistant', 'too-short question rejected', r.status === 400);

server.close();
const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
