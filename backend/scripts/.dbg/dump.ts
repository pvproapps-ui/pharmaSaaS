import fs from 'fs';
import { readBillLocally, shutdownOcr } from '../../src/utils/localBillReader';
(async () => {
  const f = process.argv[2];
  const mt = f.endsWith('.pdf') ? 'application/pdf' : f.endsWith('.jpg') ? 'image/jpeg' : 'image/png';
  const t = Date.now();
  const r = await readBillLocally({ buffer: fs.readFileSync(f), mimetype: mt });
  const { items, ...h } = r.bill;
  console.log(r.method, (Date.now() - t) + 'ms', JSON.stringify(h));
  for (const i of items) console.log(JSON.stringify(i));
  await shutdownOcr();
})();
