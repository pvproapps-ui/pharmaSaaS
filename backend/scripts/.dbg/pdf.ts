import fs from 'fs';
import { toLines } from '../../src/utils/invoiceParser';
const importESM = new Function('s', 'return import(s)') as (s: string) => Promise<any>;
(async () => {
  const lib = await importESM('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await lib.getDocument({ data: new Uint8Array(fs.readFileSync(process.argv[2])) }).promise;
  const page = await doc.getPage(1); const vp = page.getViewport({ scale: 1 });
  const c = await page.getTextContent();
  const words: any[] = [];
  for (const it of c.items as any[]) { if (!it.str?.trim()) continue; const h = Math.abs(it.transform[3]) || 8; const y = vp.height - it.transform[5] - h; const per = it.width / it.str.length; let cx = it.transform[4]; for (const part of it.str.split(/(\s+)/)) { if (part.trim()) words.push({ text: part, x0: cx, x1: cx + part.length * per, y0: y, y1: y + h }); cx += part.length * per; } }
  console.log('page', vp.width, vp.height);
  for (const l of toLines(words)) console.log(Math.round(l.y), '|', l.words.map((w: any) => `${w.text}@${Math.round(w.x0)}`).join(' '));
})();
