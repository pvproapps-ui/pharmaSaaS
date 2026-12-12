import fs from 'fs';
import { toLines, findHeader } from '../../src/utils/invoiceParser';
const importESM = new Function('s', 'return import(s)') as (s: string) => Promise<any>;
(async () => {
  const lib = await importESM('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await lib.getDocument({ data: new Uint8Array(fs.readFileSync(process.argv[2])) }).promise;
  const page = await doc.getPage(1); const vp = page.getViewport({ scale: 1 });
  const c = await page.getTextContent();
  const words: any[] = [];
  for (const it of c.items as any[]) { if (!it.str?.trim()) continue; const h = Math.abs(it.transform[3]) || 8; const y = vp.height - it.transform[5] - h; const per = it.width / it.str.length; let cx = it.transform[4]; for (const part of it.str.split(/(\s+)/)) { if (part.trim()) words.push({ text: part, x0: cx, x1: cx + part.length * per, y0: y, y1: y + h }); cx += part.length * per; } }
  const lines = toLines(words);
  const h = findHeader(lines)!; console.log('full', Math.round(lines[h.index].y), h.anchors.map(a => a.col + '@' + Math.round(a.x)).join(' '));
  for (const half of [lines.map(l => ({ ...l, words: l.words.filter((w: any) => w.x0 < 325) })), lines.map(l => ({ ...l, words: l.words.filter((w: any) => w.x0 >= 325) }))]) {
    const hl = half.filter(l => l.words.length); const hh = findHeader(hl); console.log('half', hh && Math.round(hl[hh.index].y), hh?.anchors.map(a => a.col + '@' + Math.round(a.x)).join(' '));
  }
})();
import { parseInvoice, parseRow } from '../../src/utils/invoiceParser';
(async () => {
  const lib = await importESM('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await lib.getDocument({ data: new Uint8Array(fs.readFileSync(process.argv[2])) }).promise;
  const page = await doc.getPage(1); const vp = page.getViewport({ scale: 1 });
  const c = await page.getTextContent();
  const words: any[] = [];
  for (const it of c.items as any[]) { if (!it.str?.trim()) continue; const h = Math.abs(it.transform[3]) || 8; const y = vp.height - it.transform[5] - h; const per = it.width / it.str.length; let cx = it.transform[4]; for (const part of it.str.split(/(\s+)/)) { if (part.trim()) words.push({ text: part, x0: cx, x1: cx + part.length * per, y0: y, y1: y + h }); cx += part.length * per; } }
  const lines = toLines(words);
  for (const left of [true, false]) {
    const hl = lines.map(l => ({ ...l, words: l.words.filter((w: any) => (w.x0 < 325) === left) })).filter(l => l.words.length);
    const r = parseInvoice(hl, 'pdf', false); console.log('PARSE', left, JSON.stringify(r.items), r.notes);
    const hh = findHeader(hl)!; const row = hl.find(l => /METXL/.test(l.words.map((w: any) => w.text).join(' ')))!;
    console.log('ROW', JSON.stringify(parseRow(row, hh.anchors)));
  }
})();
