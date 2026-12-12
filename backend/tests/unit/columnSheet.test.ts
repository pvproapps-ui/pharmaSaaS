import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readColumnSheet } from '../../src/utils/columnSheet';
import type { Line } from '../../src/utils/invoiceParser';

// Sheet rows the way the sheet reader hands them over: one word per cell, x = column × 100
const sheet = (rows: string[][]): Line[] => rows.map((r, y) => ({
  y: y * 20 + 5, height: 10,
  words: r.map((text, c) => ({ text, x0: (c + 1) * 100, x1: (c + 1) * 100 + 90, y0: y * 20, y1: y * 20 + 10 })).filter((w) => w.text !== ''),
}));

const H = ['CustCode', 'CustName', 'FeedNo', 'FeedDate', 'SubTotal', 'DisPer', 'Rounding', 'NetAmt', 'ProdName', 'Packing', 'BatchNo', 'Qty', 'Free', 'Rate', 'Mrp', 'ProValue', 'IDisPer', 'IGstPer', 'Expiry', 'SumDis', 'MfgName', 'HsnCode'];
const row = (name: string, pack: string, batch: string, qty: string, free: string, rate: string, mrp: string, value: string, exp: string, gst = '5.00') =>
  ['000001', 'TEST PHARMACY', 'INV123', '05/12/2026', '500.00', '6.00', '-0.20', '497.00', name, pack, batch, qty, free, rate, mrp, value, '0.00', gst, exp, '30.00', 'TEST MFG', '30049099'];

test('distributor export is read by column name', () => {
  const bill = readColumnSheet(sheet([H, row('ALPHA 500 TAB', '10s', 'B1', '3.00', '0.00', '50.00', '65.00', '150.00', '12/2027'), row('BETA SYP', '60ML', 'B2', '4.50', '0.50', '20.00', '26.00', '90.00', '7/2028', '12.00')]));
  assert.ok(bill);
  assert.equal(bill.invoiceNo, 'INV123');
  assert.equal(bill.invoiceDate, '2026-12-05');
  assert.equal(bill.billTotal, 497);
  assert.equal(bill.billDiscount, 30);
  assert.equal(bill.roundOff, -0.2);
  assert.equal(bill.supplierName, null, 'the customer (pharmacy) name is not the supplier');
  assert.equal(bill.items.length, 2);
  assert.deepEqual(bill.items[1], { name: 'BETA SYP', pack: '60ML', hsn: '30049099', batchNo: 'B2', expiry: '2028-07', qty: 4.5, freeQty: 0.5, mrp: 26, rate: 20, discountPercent: 0, gstPercent: 12, amount: 90, manufacturer: 'TEST MFG' });
  assert.equal(bill.items[0].expiry, '2027-12');
});

test('bill discount worked out from % when no amount column', () => {
  const h = H.filter((x) => x !== 'SumDis');
  const r = row('ALPHA 500 TAB', '10s', 'B1', '2', '0', '100', '130', '200', '01/2028');
  r.splice(H.indexOf('SumDis'), 1);
  assert.equal(readColumnSheet(sheet([h, r]))?.billDiscount, 30);
});

test('a sheet without product / qty / rate headers is left to the layout reader', () => {
  assert.equal(readColumnSheet(sheet([['Invoice', 'No 55'], ['DOLO 650', '10', '30.5']])), null);
});
