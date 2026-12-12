import fs from 'fs';
import { toLines, findHeader, parseRow } from '../../src/utils/invoiceParser';
const [f, psm, pat] = process.argv.slice(2);
const lines = toLines(JSON.parse(fs.readFileSync(f, 'utf8'))[psm]);
const h = findHeader(lines)!;
const row = lines.find((l) => new RegExp(pat).test(l.words.map((w) => w.text).join(' ')))!;
console.log(row.words.map((w) => w.text).join(' '));
console.log('cols', JSON.stringify(parseRow(row, h.anchors)));
console.log('free', JSON.stringify(parseRow(row, null)));
