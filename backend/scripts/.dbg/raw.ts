import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { createWorker } from 'tesseract.js';
import { toLines } from '/home/sysadmin/pharmaSaaS/backend/src/utils/invoiceParser';
(async () => {
  const [f, psm = '6', width = '3000', mode = 'a', angle = '0'] = process.argv.slice(2);
  let img = sharp(await sharp(fs.readFileSync(f)).rotate().rotate(Number(angle), { background: '#ffffff' }).png().toBuffer()).grayscale().resize({ width: Number(width) });
  img = mode === 'a' ? img.normalize().linear(1.3, -30) : mode === 'b' ? img.normalize().sharpen() : img.normalize().threshold(150);
  const buf = await img.png().toBuffer();
  
  const langPath = path.dirname(require.resolve('@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'));
  const w = await createWorker('eng', 1, { langPath, cacheMethod: 'none', gzip: true });
  await w.setParameters({ tessedit_pageseg_mode: psm as never, preserve_interword_spaces: '1', user_defined_dpi: '300' });
  const r = await w.recognize(buf, {}, { blocks: true });
  const words: any[] = [];
  for (const b of r.data.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) for (const wd of l.words) words.push({ text: wd.text, x0: wd.bbox.x0, x1: wd.bbox.x1, y0: wd.bbox.y0, y1: wd.bbox.y1, c: wd.confidence });
  for (const l of toLines(words)) console.log(Math.round(l.y), '|', l.words.map((x) => x.text).join(' '));
  await w.terminate();
})();
