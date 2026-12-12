import fs from 'fs';
import { toLines, findHeader, parseRow } from '../../src/utils/invoiceParser';
const [f, psm = '4'] = process.argv.slice(2);
const lines = toLines(JSON.parse(fs.readFileSync(f, 'utf8'))[psm]);
const h = findHeader(lines);
console.log(h && lines[h.index].words.map((w) => w.text).join(' '));
console.log(h?.anchors.map((a) => `${a.col}@${Math.round(a.x)}`).join(' '));
