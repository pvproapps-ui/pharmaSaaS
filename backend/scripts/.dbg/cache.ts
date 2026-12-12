import fs from 'fs';
import { ocrWords, shutdownOcr } from '../../src/utils/localBillReader';
(async () => {
  const [f, out] = process.argv.slice(2);
  const res: Record<string, unknown> = {};
  for (const psm of ['4', '6'] as const) res[psm] = await ocrWords(fs.readFileSync(f), 0, psm);
  fs.writeFileSync(out, JSON.stringify(res));
  await shutdownOcr();
})();
