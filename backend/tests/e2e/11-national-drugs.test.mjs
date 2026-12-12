// National drug codes (NRCeS) → Product Master → a pharmacy's list. Uses a local
// stand-in for the drug database (DRUG_DB_BASE from scripts/test-e2e.sh). Runs after 01–10.
import http from 'node:http';

const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const PORT = Number(process.env.E2E_MOCK_DRUG_PORT || 5095);
const results = [];
const log = (area, name, ok, info = '') => { results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };
async function call(token, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { status: r.status, body: j };
}
const login = async (e, p) => (await call(null, 'POST', '/auth/login', { email: e, password: p })).body?.data?.accessToken;

// Shapes copied from the real service's responses
const MEDS = {
  '111111000189101': { medicineName: 'Dolo (acetaminophen) 650 mg oral tablet', brand: 'Dolo', mfr: 'Micro Labs Limited', g: '322280009', gName: 'Acetaminophen 650 mg oral tablet' },
  '222222000189102': { medicineName: 'Calpol (acetaminophen) 650 mg oral tablet', brand: 'Calpol', mfr: 'GlaxoSmithKline Pharmaceuticals Limited', g: '322280009', gName: 'Acetaminophen 650 mg oral tablet' },
  '333333000189103': { medicineName: 'Pan (pantoprazole sodium) 40 mg gastro-resistant oral tablet', brand: 'Pan', mfr: 'Alkem Laboratories Limited', g: '9999001', gName: 'Pantoprazole (as pantoprazole sodium) 40 mg gastro-resistant oral tablet' },
};
const seen = [];
const server = http.createServer((req, res) => {
  seen.push(req.url);
  const u = new URL(req.url, 'http://x');
  const send = (o) => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  if (u.pathname === '/search' && /^htmlpage/i.test(u.searchParams.get('q') || '')) {
    res.writeHead(200, { 'content-type': 'text/html' }); return res.end('<!doctype html><html></html>');
  }
  if (u.pathname === '/search') {
    const q = (u.searchParams.get('q') || '').toLowerCase();
    const hits = Object.entries(MEDS).filter(([, m]) => m.medicineName.toLowerCase().includes(q.split(' ')[0]));
    return send({ query: q, total: hits.length, results: hits.map(([id, m]) => ({ medicineSctid: id, medicineName: m.medicineName, 'brand.brandName': m.brand, 'manufacturer.manufacturerName': m.mfr, 'generic.sctid': m.g, 'generic.genericName': m.gName, lastUpdatedon: '2025-12-11' })) });
  }
  let m = u.pathname.match(/^\/dis\/medicine\/(\d+)$/);
  if (m && MEDS[m[1]]) { const x = MEDS[m[1]]; return send([{ medicineName: x.medicineName, medicineSctid: m[1], brand: { name: x.brand }, manufacturer: { manufacturerName: x.mfr }, generic: { sctid: x.g, genericName: x.gName } }]); }
  m = u.pathname.match(/^\/dis\/generic\/(\d+)$/);
  if (m) { const x = Object.values(MEDS).find((y) => y.g === m[1]); return send([{ doseForm: 'Oral tablet', genericSctid: m[1], genericDescriptions: [{ genericName: x?.gName }] }]); }
  res.writeHead(404); res.end('[]');
});
await new Promise((ok) => server.listen(PORT, '127.0.0.1', ok));

const master = await login('master@test.local', 'Master@12345');
const A = await login('admin@a.test', 'Branch@12345');
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');

let r = await call(S, 'GET', '/catalog/national?search=dolo');
log('Roles', 'counter staff do not import from the national database', r.status === 403);
r = await call(A, 'GET', '/catalog/national?search=acetaminophen 650');
log('Search', 'national search returns brands with attribution', r.status === 200 && r.body?.data?.length === 2 && /NRCeS.*CC BY 4\.0/.test(r.body?.meta?.attribution || ''), JSON.stringify(r.body?.meta));
r = await call(A, 'GET', '/catalog/national?search=htmlpage');
log('Search', 'source answering with a web page gives a clear 502, not a 500', r.status === 502 && /not answering/.test(r.body?.message || ''), `${r.status} ${r.body?.message}`);
r = await call(A, 'POST', '/catalog/national/import', { sctIds: ['111111000189101', '222222000189102', '333333000189103'], addToMyList: true });
log('Import', 'three brands into the master and into my list', r.status === 200 && r.body?.data?.added === 3 && r.body?.data?.addedToMyList === 3, JSON.stringify(r.body?.data));
const firstImport = r.body?.data?.medicines || [];
log('Import', 'returns the new medicine ids with their codes (bill lines pick them)', firstImport.length === 3 && firstImport.every((m) => m.medicineId && m.sctid), JSON.stringify(firstImport));
r = await call(master, 'GET', '/catalog/products?search=dolo');
const dolo = (r.body?.data || []).find((p) => p.brandName === 'Dolo 650mg');
log('Import', 'counter-friendly name, company, form and Indian salt name', !!dolo && dolo.manufacturer === 'Micro Labs Limited' && dolo.form === 'Tablet' && dolo.composition?.name === 'Paracetamol 650mg', JSON.stringify(dolo && { b: dolo.brandName, c: dolo.composition?.name }));
const calpol = (await call(master, 'GET', '/catalog/products?search=calpol')).body?.data?.[0];
log('Compositions', 'Dolo 650 and Calpol 650 share one composition (same national generic code)', calpol?.compositionId === dolo?.compositionId);
const pan = (await call(master, 'GET', '/catalog/products?search=pan 40mg')).body?.data?.find((p) => p.brandName === 'Pan 40mg');
log('Compositions', '"pantoprazole sodium" files under Pantoprazole', pan?.composition?.name === 'Pantoprazole 40mg', pan?.composition?.name);
r = await call(A, 'POST', '/catalog/compositions', { text: 'Paracetamol 650 mg' });
log('Compositions', 'a hand-typed "Paracetamol 650 mg" is the same composition', r.body?.data?.id === dolo?.compositionId);
r = await call(A, 'GET', '/catalog/national?search=dolo');
log('Search', 'search shows it is now in my list', r.body?.data?.[0]?.inMyList === true && !!r.body?.data?.[0]?.masterProductId);
r = await call(A, 'POST', '/catalog/national/import', { sctIds: ['111111000189101'] });
log('Import', 'importing again does not duplicate', r.body?.data?.added === 0 && r.body?.data?.alreadyInMaster === 1);
r = await call(A, 'POST', '/catalog/national/import', { sctIds: ['abc; drop'] });
log('Security', 'bad codes rejected, nothing fetched for them', r.status === 200 && r.body?.data?.added === 0 && r.body?.data?.failed?.[0]?.reason === 'Invalid drug code');
log('Security', 'details re-read from the source by code (not trusted from the browser)', seen.some((u) => u.startsWith('/dis/medicine/111111000189101')));
const myDolo = (await call(A, 'GET', '/medicines?search=Dolo 650mg')).body?.data?.find((m) => m.productName === 'Dolo 650mg');
r = await call(A, 'POST', '/catalog/national/import', { sctIds: ['111111000189101'], addToMyList: true });
log('Import', 'already in my list: hands back the existing medicine id, no duplicate', r.body?.data?.addedToMyList === 0 && r.body?.data?.medicines?.[0]?.medicineId === myDolo?.id, JSON.stringify(r.body?.data?.medicines));
r = await call(A, 'GET', `/medicines/${myDolo?.id}/substitutes`);
log('POS', 'same-composition brands are substitutes (Calpol for Dolo, once in stock)', r.status === 200 && r.body?.meta?.basis === 'composition');

server.close();
const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
