import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { parseExpiry, parseDate } from '../../src/utils/invoiceParser';
import { readBillLocally, shutdownOcr } from '../../src/utils/localBillReader';

after(() => shutdownOcr());

const fx = (f: string) => fs.readFileSync(path.join(__dirname, '../fixtures', f));
const pick = (b: Awaited<ReturnType<typeof readBillLocally>>['bill'], name: RegExp) => b.items.find((i) => name.test(i.name));

test('expiry and date formats', () => {
  assert.equal(parseExpiry('03-2026'), '2026-03');
  assert.equal(parseExpiry('08/27'), '2027-08');
  assert.equal(parseExpiry('JAN-28'), '2028-01');
  assert.equal(parseExpiry('11/2027'), '2027-11');
  assert.equal(parseExpiry('2.50'), null);            // a GST rate, not Feb 2050
  assert.equal(parseDate('Bill Date: 05/10/2026'), '2026-10-05');
  assert.equal(parseDate('28-Apr-2024'), '2024-04-28');
});

test('digital PDF: exact text, different column names, free qty, discount, wrapped name', async () => {
  const { bill, method } = await readBillLocally({ buffer: fx('invoice-digital.pdf'), mimetype: 'application/pdf' });
  assert.equal(method, 'pdf-text');
  assert.equal(bill.supplierGstin, '37ABCDE1234F1Z5');
  assert.equal(bill.invoiceNo, 'SSP/2425/0912');
  assert.equal(bill.invoiceDate, '2026-10-05');
  assert.equal(bill.billTotal, 2324.29);
  assert.equal(bill.items.length, 3);
  assert.deepEqual(pick(bill, /DOLO/), { name: 'DOLO 650 TAB', pack: '15S', hsn: '30049099', batchNo: 'DL4521', expiry: '2027-08', qty: 20, freeQty: 2, mrp: 33.6, rate: 24, discountPercent: 5, gstPercent: 12, amount: 510.72 });
  assert.equal(pick(bill, /PAN/)?.expiry, '2028-01');
  assert.equal(pick(bill, /AZITHRAL/)?.name, 'AZITHRAL 500 TAB');
  assert.equal(pick(bill, /AZITHRAL/)?.qty, 6);
  assert.equal(bill.notes, null);
});

test('spreadsheet invoice', async () => {
  const { bill, method } = await readBillLocally({ buffer: fx('invoice.csv'), mimetype: 'text/csv', originalname: 'invoice.csv' });
  assert.equal(method, 'sheet');
  assert.equal(bill.invoiceNo, 'INV-77');
  assert.equal(bill.supplierGstin, '37AAAAA0000A1Z5');
  assert.deepEqual(pick(bill, /CROCIN/), { name: 'CROCIN ADVANCE 500', pack: null, hsn: '30049099', batchNo: 'CR221', expiry: '2027-12', qty: 30, freeQty: 3, mrp: 30, rate: 21.43, discountPercent: 0, gstPercent: 12, amount: 720.05 });
  assert.equal(pick(bill, /ECOSPRIN/)?.expiry, '2027-05');
});

for (const [file, mimetype] of [['invoice-photo.png', 'image/png'], ['invoice-scanned.pdf', 'application/pdf']] as const) {
  test(`OCR (${file}): rows, decimals repaired by arithmetic, mismatch flagged`, { timeout: 120_000 }, async () => {
    const { bill, method } = await readBillLocally({ buffer: fx(file), mimetype });
    assert.equal(method, 'ocr');
    assert.equal(bill.supplierGstin, '24AKPPP1343N1ZK');
    assert.equal(bill.invoiceNo, '12');
    assert.equal(bill.invoiceDate, '2024-04-28');
    assert.equal(bill.billTotal, 2556.36);
    assert.equal(bill.items.length, 5);
    const c500 = pick(bill, /Ciplox 500/)!;
    assert.deepEqual([c500.batchNo, c500.expiry, c500.qty, c500.rate, c500.gstPercent, c500.amount], ['abc345', '2026-03', 1, 78.4, 12, 87.8]);
    assert.equal(pick(bill, /10 Tab/)?.batchNo, 'new batch');
    assert.equal(pick(bill, /Fabiana/)?.rate, 47);                       // amount cell unreadable: rate confirmed by the total
    assert.equal(pick(bill, /Kali/)?.name, 'Kali arsenicosum 200');       // potency stays in the name
    assert.match(bill.notes ?? '', /617\.4.*630/);                       // the sample bill's own arithmetic error is reported
  });
}

test('invoice-level discount and round off read from the totals', async () => {
  const { parseInvoice } = await import('../../src/utils/invoiceParser');
  const lines = (rows: string[]) => rows.map((t, r) => ({
    y: r * 30 + 10, height: 20,
    words: t.split(' ').map((w, k) => ({ text: w, x0: k * 120, x1: k * 120 + 100, y0: r * 30, y1: r * 30 + 20 })),
  }));
  const head = ['GRAKVISS PHARMA', 'Inv No : G001726', 'PRODUCT HSN BATCH EXPIRY QTY RATE AMOUNT', 'NEXITO 30049089 SIH1625A 07/2028 3 106.66 319.98'];
  const a = parseInvoice(lines([...head, 'SubTotal : 1109.15', 'Less Disc : 66.55', 'GST Amt : 52.12', 'Rounding : 0.29', 'Net Amount : 1095.00']), 'pdf');
  assert.equal(a.billDiscount, 66.55);
  assert.equal(a.roundOff, 0.29);
  assert.equal(a.billTotal, 1095);
  const b = parseInvoice(lines([...head, 'Cash Discount 12.50', 'Round Off (-) 0.40', 'Grand Total 307.00']), 'pdf');
  assert.equal(b.billDiscount, 12.5);
  assert.equal(b.roundOff, -0.4);
  const c = parseInvoice(lines([...head, 'Grand Total 335.98']), 'pdf');
  assert.equal(c.billDiscount, null);
  assert.equal(c.roundOff, null);
});
