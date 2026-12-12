// Same-salt substitutes and the new-pharmacy setup checklist. Runs after 01–04.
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
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');

const mk = async (t, body) => (await call(t, 'POST', '/medicines', { expireDate: exp(300), ...body })).body?.data;
const asked = await mk(A, { productName: 'Brand P 650', genericName: 'Paracetamol IP', strength: '650mg', form: 'Tablet', tradePrice: 20, mrp: 30, instock: 0 });
const sub1 = await mk(A, { productName: 'Brand Q', genericName: 'paracetamol', strength: '650 mg', form: 'Tablet', tradePrice: 10, mrp: 28, instock: 40 });
const sub2 = await mk(A, { productName: 'Brand R', genericName: 'Paracetamol', strength: '650mg', form: 'Tablet', tradePrice: 22, mrp: 30, instock: 15 });
await mk(A, { productName: 'Brand S 500', genericName: 'Paracetamol', strength: '500mg', form: 'Tablet', tradePrice: 5, mrp: 20, instock: 50 });
await mk(A, { productName: 'Brand T', genericName: 'Paracetamol', strength: '650mg', form: 'Tablet', tradePrice: 5, mrp: 30, instock: 0 });
await mk(A, { productName: 'Brand U Syrup', genericName: 'Paracetamol', strength: '650mg', form: 'Syrup', tradePrice: 5, mrp: 30, instock: 9 });
await mk(B, { productName: 'Brand B-only', genericName: 'Paracetamol', strength: '650mg', form: 'Tablet', tradePrice: 1, mrp: 30, instock: 99 });

let r = await call(A, 'GET', `/medicines/${asked.id}/substitutes`);
const names = (r.body?.data || []).map((x) => x.productName);
log('Substitutes', 'same salt + strength + form, in stock only', names.includes('Brand Q') && names.includes('Brand R') && !names.some((n) => ['Brand S 500', 'Brand T', 'Brand U Syrup', 'Brand P 650'].includes(n)), JSON.stringify(names));
log('Substitutes', 'best margin first (Q: 64% before R: 27%)', names[0] === 'Brand Q' && r.body.data[0].marginPercent === 64.3, JSON.stringify(r.body?.data?.map((x) => x.marginPercent)));
log('Substitutes', 'shows how much cheaper for the customer', r.body?.data?.[0]?.cheaperBy === 2);
log('Security', "never suggests another branch's stock", !names.includes('Brand B-only'));
r = await call(S, 'GET', `/medicines/${asked.id}/substitutes`);
log('Roles', 'salesman can see substitutes at the counter', r.status === 200);
const noSalt = await mk(A, { productName: 'Mystery Tab', tradePrice: 1, mrp: 2 });
r = await call(A, 'GET', `/medicines/${noSalt.id}/substitutes`);
log('Substitutes', 'explains when the salt name is missing', r.status === 200 && !r.body?.data?.length && /generic/i.test(r.body?.meta?.reason || ''));

r = await call(A, 'GET', '/settings/onboarding');
const steps = r.body?.data?.steps || [];
log('Onboarding', 'checklist with 5 steps', r.status === 200 && steps.length === 5);
log('Onboarding', 'medicines and first-sale steps are done for an active branch', steps.find((s) => s.key === 'medicines')?.done && steps.find((s) => s.key === 'firstSale')?.done);
r = await call(S, 'GET', '/settings/onboarding');
log('Roles', 'only admins see the setup checklist', r.status === 403);
r = await call(A, 'POST', '/settings/onboarding/complete');
r = await call(A, 'GET', '/settings/onboarding');
log('Onboarding', 'dismissing records completion', !!r.body?.data?.completedAt);

// Language preference follows the user
r = await call(S, 'PUT', '/auth/language', { language: 'te' });
const me = await call(S, 'GET', '/auth/me');
log('Language', 'save Telugu as the user language', r.status === 200 && me.body?.data?.language === 'te');
r = await call(S, 'PUT', '/auth/language', { language: 'fr' });
log('Language', 'unsupported language rejected', r.status === 400);
await call(S, 'PUT', '/auth/language', { language: 'en' });

const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
