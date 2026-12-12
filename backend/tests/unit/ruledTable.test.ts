import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ruledTable, cleanName, Column, Cell } from '../../src/utils/ruledTable';

const col = (kind: Column['kind'], x0: number, texts: (string | null)[], y0 = 600, pitch = 47, headerY: number | null = 550): Column => ({
  kind, x0, x1: x0 + 100, headerY,
  cells: texts.map((t, i) => (t == null ? null : { text: t, y: y0 + i * pitch })).filter((c): c is Cell => !!c),
});

test('headings as OCR reads them on photos; manufacturer and old MRP columns are not products or prices', () => {
  assert.equal(ruledTable.headingKind('PRODUCT NAME'), 'name');
  assert.equal(ruledTable.headingKind('“MOUNT'), 'amount');
  assert.equal(ruledTable.headingKind('Ory'), 'qty');
  assert.equal(ruledTable.headingKind('M.R.P'), 'mrp');
  assert.equal(ruledTable.headingKind('P.T.R'), 'ptr');
  assert.equal(ruledTable.headingKind('MFG'), 'ignore');
  assert.equal(ruledTable.headingKind('OLDMRP'), 'ignore');
  assert.equal(ruledTable.headingKind('Gst No :'), null, 'a GST number label is not the GST % column');
  assert.equal(ruledTable.headingKind('r'), null, 'a speck is not P.T.R');
});

test('manufacturer column read without its heading never becomes the product name', () => {
  const strip = ruledTable.stripColumn({ x0: 138, x1: 315, cells: [{ text: 'I MFG 1', y: 520 }, { text: 'FRANC', y: 600 }, { text: 'MANKI (', y: 647 }] }, 500);
  assert.equal(strip.kind, 'ignore');
  const { items } = ruledTable.rowsFromColumns([
    col('name', 138, ['FRANC 0.0', 'MANKI 0.0'], 600, 47, null),
    col('name', 323, ['0 GLYCIPHAGE SR 1GM TAB', '0 BANDY PLUS 12 TAB']),
    col('exp', 1369, ['12/2027', '12/2028']),
    col('rate', 2047, ['32.82', '34.19']),
    col('amount', 2255, ['98.46', '170.95']),
  ]);
  assert.deepEqual(items.map((i) => i.name), ['GLYCIPHAGE SR 1GM TAB', 'BANDY PLUS 12 TAB']);
});

test('a strip spanning several columns is split at its headings', () => {
  const parts = ruledTable.splitStrip({
    x0: 2466, x1: 2726,
    cells: [
      { text: 'M.R.P GST%', y: 520, words: [{ text: 'M.R.P', x0: 2500, x1: 2580 }, { text: 'GST%', x0: 2650, x1: 2710 }] },
      { text: '43.07 5.0', y: 600, words: [{ text: '43.07', x0: 2530, x1: 2610 }, { text: '5.0', x0: 2650, x1: 2700 }] },
    ],
  }, 500);
  assert.equal(parts.length, 2);
  assert.deepEqual(parts.map((p) => ruledTable.stripColumn(p, 500)).map((c) => [c.kind, c.cells.map((x) => x.text)]), [['mrp', ['43.07']], ['gst', ['5.0']]]);
});

test('qty ticked over with a pen: worked out from amount ÷ rate; P.T.R fixes a misread rate; "08.46" repaired', () => {
  const { items, confirmed, problems } = ruledTable.rowsFromColumns([
    col('name', 323, ['GLYCIPHAGE SR 1GM TAB', 'BANDY PLUS 12 TAB', 'BANDY PLUS TAB']),
    col('pack', 1091, ['10s', 'Is', 'ls']),
    col('hsn', 1190, ['30043190', '30049021', '130049021']),
    col('exp', 1369, ['12/2027', '12/2028', '12/2028']),
    col('batch', 1515, ['TP0346003', 'A9AGZ006', 'A8AGZ047']),
    col('qty', 1778, ['AT', 'WV', 'Gs']),
    col('rate', 2047, ['E 32.82', '2419', '96.58']),
    col('amount', 2255, ['08.46', '170.95', '119.61']),
    col('mrp', 2466, ['43.07', '44.87', '34.89']),
    col('gst', 2626, ['5:0', '150', '5.0']),
    // P.T.R heading not read, cells shifted up by the page curl
    col('ignore', 2734, ['32.82', '34.19', '26.58'], 540, 52, null),
  ]);
  assert.equal(confirmed, 3);
  assert.deepEqual(items.map((i) => [i.qty, i.rate, i.amount, i.gstPercent, i.pack, i.hsn, i.expiry]), [
    [3, 32.82, 98.46, 5, '10s', '30043190', '2027-12'],
    [5, 34.19, 170.95, 5, '1s', '30049021', '2028-12'],
    [4.5, 26.58, 119.61, 5, '1s', '30049021', '2028-12'],
  ]);
  assert.ok(problems.every((p) => p.problems.some((x) => /worked out as/.test(x))));
});

test('a free-qty column scribbled over is not trusted', () => {
  const { items, problems } = ruledTable.rowsFromColumns([
    col('name', 323, ['AAA TAB', 'BBB TAB', 'CCC TAB', 'DDD TAB']),
    col('exp', 1369, ['12/2027', '12/2028', '07/2028', '07/2029']),
    col('qty', 1778, ['3', '5', '5', '5']),
    col('free', 1932, ['0.0', '_ 40', '5', '~ 0']),
    col('rate', 2047, ['10.00', '10.00', '10.00', '10.00']),
    col('amount', 2255, ['30.00', '50.00', '50.00', '50.00']),
  ]);
  assert.deepEqual(items.map((i) => i.freeQty), [0, 0, 0, 0]);
  assert.ok(problems.every((p) => p.problems.some((x) => /free qty column not readable/.test(x))));
});

test('rows line up across columns lifted and stretched by the curl', () => {
  const rows = [614, 662, 709, 756, 803, 850, 897];
  const ptr = [529, 580, 632, 685, 738, 791, 846].map((y, i) => ({ text: String(i), y }));
  assert.deepEqual(ruledTable.alignToRows(ptr, rows), [0, 1, 2, 3, 4, 5, 6]);
  // a missing cell (row 3) and one extra speck far below
  const gappy = [626, 673, 760, 809, 857, 903, 1100].map((y, i) => ({ text: String(i), y }));
  assert.deepEqual(ruledTable.alignToRows(gappy, rows), [0, 1, 3, 4, 5, 6, -1]);
});

test('OCR slips in names and packs', () => {
  assert.equal(cleanName('0 FEPANIL S00MG TAB'), 'FEPANIL 500MG TAB');
  assert.equal(cleanName('GLYCIPHAGE SR IGM TAR'), 'GLYCIPHAGE SR 1GM TAB');
  assert.equal(cleanName('AMOXY SOOMG CAP'), 'AMOXY 500MG CAP');
  assert.equal(cleanName('SIG DROPS'), 'SIG DROPS');
  assert.equal(ruledTable.cleanPack('Is'), '1s');
  assert.equal(ruledTable.cleanPack('10m'), '10ml');
  assert.equal(ruledTable.cleanPack('60M.'), '60ml');
  assert.equal(ruledTable.cleanPack('15S'), '15S');
});

test('manufacturer code and discount read into the name are dropped; real names untouched', async () => {
  const { stripMfgPrefix } = await import('../../src/utils/invoiceParser');
  assert.equal(stripMfgPrefix('FRANC 0.0 GLYCIPHAGE TAB'), 'GLYCIPHAGE TAB');
  assert.equal(stripMfgPrefix('GENER 00 ALMOX 500'), 'ALMOX 500');
  assert.equal(stripMfgPrefix('SUN P 0.0 NEXITO PLUS TAB'), 'NEXITO PLUS TAB');
  assert.equal(stripMfgPrefix('ROCT 0.0  CLOBETAMIL G CREAM(30GM)'), 'CLOBETAMIL G CREAM(30GM)');
  for (const keep of ['ZINC 20 MG TAB', 'DOLO 650 TAB', 'CALPOL 500 SUSP', 'VITAMIN D3 60K']) assert.equal(stripMfgPrefix(keep), keep);
});

test('stray punctuation, lost decimal points and empty packs', () => {
  const { items } = ruledTable.rowsFromColumns([
    col('name', 323, ['FLAGYL 400MG TAB', 'GLYCIPHAGE TAB']),
    col('pack', 1091, ['0S', '20S']),
    col('exp', 1369, ['12/2028', '07/2029!']),
    col('batch', 1515, ['"LA26002.', 'G0376159']),
    col('rate', 2047, ['24.74', '30.44']),
    col('amount', 2255, ['247.40', '152.20']),
    col('mrp', 2466, ['3247', '39.95']),
    col('gst', 2626, ['50', '5.0']),
  ]);
  assert.deepEqual(items.map((i) => [i.pack, i.expiry, i.batchNo, i.mrp, i.gstPercent, i.qty]), [
    [null, '2028-12', 'LA26002', 32.47, 5, 10],
    ['20S', '2029-07', 'G0376159', 39.95, 5, 5],
  ]);
});

test('bill names: old MRP in brackets and item codes dropped, pack brackets kept', async () => {
  const { cleanBillName } = await import('../../src/utils/invoiceParser');
  assert.equal(cleanBillName('COFSTOP CDX SYP 100 ML(76.40) 0275'), 'COFSTOP CDX SYP 100 ML');
  assert.equal(cleanBillName('CLAMP XL SYP(0.00)'), 'CLAMP XL SYP');
  assert.equal(cleanBillName('CLOBETAMIL G CREAM(30GM)'), 'CLOBETAMIL G CREAM(30GM)');
  assert.equal(cleanBillName('GENER 00 ALMOX 500'), 'ALMOX 500');
});

test('MRP and GST in one strip (headings unread) are split at their shared gap', () => {
  const cell = (y: number, a: string, b: string) => ({ text: `${a} ${b}`, y, words: [{ text: a, x0: 2500, x1: 2600 }, { text: b, x0: 2660, x1: 2700 }] });
  const parts = ruledTable.splitByGap({ x0: 2466, x1: 2727, cells: [cell(600, '43.07', '5:0'), cell(647, '44.87', '5.0'), cell(694, '46.49', '5.0')] });
  assert.equal(parts.length, 2);
  assert.deepEqual(parts.map((p) => p.cells.map((c) => c.text)), [['43.07', '44.87', '46.49'], ['5:0', '5.0', '5.0']]);
});

test('number columns without readable headings: qty × rate = amount names them; MRP and Dis. by content', () => {
  const { items, problems } = ruledTable.rowsFromColumns([
    col('name', 323, ['COFSTOP CDX SYP', 'CLAMP XL SYP', 'ELTROXIN 50 MG TAB']),
    col('exp', 1537, ['10/27', '11/27', '6/28']),
    col('ignore', 1647, ['25', '1.0', '2.0'], 600, 47, null),
    col('ignore', 1881, ['78.66', '343.12', '114.77'], 600, 47, null),
    col('ignore', 2025, ['59.93', '261.42', '87.40'], 600, 47, null),
    col('ignore', 2158, ['6.0', '6.0', '6.0'], 600, 47, null),
    col('ignore', 2266, ['149.83', '261.42', '174.80'], 600, 47, null),
  ]);
  assert.deepEqual(items.map((i) => [i.qty, i.rate, i.amount, i.mrp, i.discountPercent]), [[2.5, 59.93, 149.83, 78.66, 0], [1, 261.42, 261.42, 343.12, 0], [2, 87.4, 174.8, 114.77, 0]]);
  assert.ok(problems.some((p) => p.problems.some((x) => /Dis\. 6% .* invoice discount/.test(x))));
});
