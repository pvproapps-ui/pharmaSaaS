import fs from 'fs';
import { parseInvoice, toLines } from '../../src/utils/invoiceParser';
const [f, psm = '4', show] = process.argv.slice(2);
const words = JSON.parse(fs.readFileSync(f, 'utf8'))[psm];
const lines = toLines(words);
if (show) for (const l of lines) console.log(Math.round(l.y), '|', l.words.map((w: any) => show === 'x' ? `${w.text}@${Math.round(w.x0)}` : w.text).join(' '));
const { items, lineProblems, ...h } = parseInvoice(lines, 'ocr');
console.log(JSON.stringify(h));
for (const i of items) console.log(JSON.stringify(i));
