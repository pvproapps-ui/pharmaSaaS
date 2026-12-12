// Day book (day start / day close), till handover with acknowledgement, and HR:
// attendance, salary structure, advances, adjustments, payslips.
// Runs after 01–11 on branch A (admin, manager "Mgr", salesman "Sam").

import { execFileSync } from 'node:child_process';

const BASE = process.env.E2E_API_URL || 'http://localhost:5099/api';
const results = [];
const log = (area, name, ok, info = '') => { results.push({ ok }); console.log(`${ok ? 'PASS' : 'FAIL'} [${area}] ${name}${info ? ' — ' + info : ''}`); };
async function call(token, method, path, body) {
  const r = await fetch(BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch { /* empty */ }
  return { status: r.status, body: j };
}
const login = async (e, p) => (await call(null, 'POST', '/auth/login', { email: e, password: p })).body?.data?.accessToken;
const close = (a, b) => Math.abs(Number(a) - Number(b)) < 0.05;
const exp = (d) => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10);

const A = await login('admin@a.test', 'Branch@12345');
const M = await login('mgr@a.test', 'Mgr@123456');
const S = await login('sales@a.test', 'Sales@12345') || await login('sales@a.test', 'Branch@12345');
log('Setup', 'admin, manager and salesman log in', !!A && !!M && !!S);
const staff = (await call(A, 'GET', '/employees?limit=100')).body?.data ?? [];
const sam = staff.find((e) => e.email === 'sales@a.test');
const mgr = staff.find((e) => e.email === 'mgr@a.test');

// ════════════ Day start ════════════
let r = await call(S, 'GET', '/day-book/current');
log('Day', 'anyone can see today’s status', r.status === 200 && r.body?.data?.today?.length === 10, JSON.stringify(r.body?.data?.carriedForward));
const cf = r.body?.data?.carriedForward;
if (r.body?.data?.open) {
  // Earlier suites never start a day, but be safe on reruns
  await call(A, 'POST', `/day-book/${r.body.data.open.id}/close`, {});
}
if (cf?.source !== 'none') {
  r = await call(A, 'POST', '/day-book/start', { openingBalance: 1000 });
  log('Day', 'opening different from the carried-forward balance needs a note', r.status === 400, r.body?.message);
}
r = await call(A, 'POST', '/day-book/start', { openingBalance: 1000, notes: 'Float counted at open' });
const day = r.body?.data;
log('Day', 'day started with opening balance 1000', r.status === 201 && Number(day?.openingBalance) === 1000, r.body?.message);
r = await call(M, 'POST', '/day-book/start', { openingBalance: 1000 });
log('Day', 'cannot start the day twice', r.status === 400);
r = await call(S, 'GET', `/day-book/${day.id}`);
log('Roles', 'salesman cannot open the day book detail', r.status === 403);

const live = async () => (await call(A, 'GET', `/day-book/${day.id}`)).body?.data?.live;
const L0 = await live();
log('Day', 'live figures load', L0 && typeof L0.expectedClosing === 'number', JSON.stringify(L0?.flow?.byMode));

// ════════════ Money in / out during the day ════════════
const med = (await call(A, 'POST', '/medicines', { productName: 'Daybook Tab', tradePrice: 5, mrp: 10, instock: 200, expireDate: exp(400) })).body?.data;
const cust = (await call(A, 'POST', '/customers', { name: 'Daybook Credit', contact: '7777000011' })).body?.data;
const cashSale = (await call(S, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 10 }], paidAmount: 100, paymentMode: 'CASH' })).body?.data;
await call(S, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 5 }], paidAmount: 50, paymentMode: 'UPI' });
const credit = (await call(A, 'POST', '/sales', { customerId: cust.id, items: [{ medicineId: med.id, qty: 8 }], paidAmount: 0 })).body?.data;
log('Setup', 'cash, UPI and credit sales billed', !!cashSale?.id && !!credit?.id && Number(credit.totalAmount) === 80, `credit total ${credit?.totalAmount}`);
r = await call(A, 'POST', '/sale-payments', { customerId: cust.id, saleId: credit.id, amount: 40, mode: 'CASH' });
log('Setup', 'part of the credit collected in cash', r.status === 201, r.body?.message);
await call(A, 'POST', '/sales/return', { saleId: cashSale.id, items: [{ medicineId: med.id, qty: 1 }], refundMode: 'CASH' });
await call(A, 'POST', '/expenses', { category: 'Electricity', amount: 30, mode: 'CASH', date: exp(0) });
const sup = (await call(A, 'POST', '/suppliers', { name: 'Daybook Distributor' })).body?.data;
await call(A, 'POST', '/purchases', { supplierId: sup.id, invoiceNo: 'DB-1', grandTotal: 500, items: [{ medicineId: med.id, qty: 100, supplierPrice: 5, mrp: 10, batchNo: 'DB1', expireDate: exp(500), totalAmount: 500 }] });
const pur = (await call(A, 'GET', '/purchases?search=DB-1')).body?.data?.[0];
const pAcc = (await call(A, 'GET', `/purchases/${pur?.id}`)).body?.data?.account;
const L1 = await live();
log('Day', 'credit purchase is not money out', close(L1.flow.supplierPaid, L0.flow.supplierPaid), `${L0.flow.supplierPaid} → ${L1.flow.supplierPaid}`);
r = await call(A, 'POST', '/suppliers/payment', { supplierId: sup.id, accountId: pAcc?.id, type: 'CASH', paidAmount: 200 });
log('Setup', 'paid 200 of the purchase to the supplier', r.status === 200, r.body?.message);

const L2 = await live();
const d = (k) => Math.round((L2.flow[k] - L0.flow[k]) * 100) / 100;
log('Day', 'received = 100 cash + 50 UPI + 40 collected (credit sale itself and the collection not double counted)', d('receipts') === 190, `${d('receipts')}`);
log('Day', 'credit given 80 shown separately', d('creditGiven') === 80, `${d('creditGiven')}`);
log('Day', 'refund 10, expense 30, supplier payment 200', d('refunds') === 10 && d('expenses') === 30 && d('supplierPaid') === 200, JSON.stringify({ r: d('refunds'), e: d('expenses'), s: d('supplierPaid') }));
log('Day', 'closing = opening + received − refunds − expenses − supplier payments', close(L2.expectedClosing - L0.expectedClosing, 190 - 10 - 30 - 200) && close(L2.expectedClosing, 1000 + L2.flow.net));
log('Day', 'broken down by payment mode', L2.flow.byMode.UPI?.sales >= 50 && L2.flow.byMode.CASH?.supplierPaid >= 200);

// ════════════ HR ════════════
r = await call(S, 'GET', '/hr/me');
log('HR', 'employee sees own HR page', r.status === 200 && Array.isArray(r.body?.data?.payslips));
r = await call(S, 'POST', '/hr/me/check-in');
log('HR', 'employee checks in', r.status === 201 && r.body?.data?.status === 'PRESENT' && !!r.body?.data?.checkIn, r.body?.message);
r = await call(S, 'POST', '/hr/me/check-in');
log('HR', 'cannot check in twice', r.status === 400);
r = await call(S, 'POST', '/hr/me/check-out');
log('HR', 'employee checks out', r.status === 200 && !!r.body?.data?.checkOut);
r = await call(S, 'GET', '/hr/attendance');
log('Roles', 'salesman cannot see everyone’s attendance', r.status === 403);
r = await call(M, 'GET', '/hr/attendance');
log('HR', 'manager sees today’s attendance with check-in', r.status === 200 && r.body?.data?.rows?.find((x) => x.user.id === sam.id)?.attendance?.checkIn);
r = await call(M, 'GET', '/hr/employees');
log('Roles', 'salary details are admin-only', r.status === 403);

r = await call(A, 'PUT', `/hr/employees/${sam.id}/profile`, { basicSalary: 15000, ifsc: 'BADIFSC' });
log('HR', 'invalid IFSC rejected', r.status === 400, r.body?.message);
r = await call(A, 'PUT', `/hr/employees/${sam.id}/profile`, {
  designation: 'Pharmacy assistant', dateOfJoining: '2025-01-15', basicSalary: 15000, hra: 3000, otherAllowance: 2000,
  pfEnabled: true, esiEnabled: true, professionalTax: 200, weeklyOff: '', bankName: 'SBI', bankAccountNo: '1234567890', ifsc: 'sbin0001234', pan: 'abcde1234f',
});
log('HR', 'salary structure saved (IFSC/PAN normalised)', r.status === 200 && r.body?.data?.ifsc === 'SBIN0001234' && r.body?.data?.pan === 'ABCDE1234F', r.body?.message);
r = await call(A, 'GET', '/hr/employees');
log('HR', 'monthly gross shown', r.body?.data?.find((x) => x.id === sam.id)?.monthlyGross === 20000);

// Previous month: two marked absences
const now = new Date(); const pm = new Date(now.getFullYear(), now.getMonth() - 1, 1);
const month = `${pm.getFullYear()}-${String(pm.getMonth() + 1).padStart(2, '0')}`;
const dim = new Date(pm.getFullYear(), pm.getMonth() + 1, 0).getDate();
r = await call(M, 'PUT', '/hr/attendance', { date: exp(3), entries: [{ userId: sam.id, status: 'PRESENT' }] });
log('HR', 'future attendance rejected', r.status === 400);
r = await call(M, 'PUT', '/hr/attendance', { date: `${month}-03`, entries: [{ userId: sam.id, status: 'BUSY' }] });
log('HR', 'unknown status rejected', r.status === 400);
r = await call(M, 'PUT', '/hr/attendance', { date: `${month}-03`, entries: [{ userId: 'not-a-user', status: 'ABSENT' }] });
log('Security', 'cannot mark someone outside the branch', r.status === 400);
r = await call(M, 'PUT', '/hr/attendance', { date: `${month}-03`, entries: [{ userId: sam.id, status: 'ABSENT' }, { userId: mgr.id, status: 'PRESENT' }] });
await call(M, 'PUT', '/hr/attendance', { date: `${month}-04`, entries: [{ userId: sam.id, status: 'HALF_DAY' }] });
log('HR', 'manager marks attendance', r.status === 200);
r = await call(M, 'GET', `/hr/attendance/month?month=${month}`);
log('HR', 'monthly register', r.body?.data?.grid?.[sam.id]?.[`${month}-03`] === 'ABSENT' && r.body?.data?.grid?.[sam.id]?.[`${month}-04`] === 'HALF_DAY');

r = await call(A, 'POST', '/hr/advances', { userId: sam.id, amount: 5000, monthlyRecovery: 6000 });
log('HR', 'monthly recovery above the advance rejected', r.status === 400);
r = await call(A, 'POST', '/hr/advances', { userId: sam.id, amount: 5000, monthlyRecovery: 2000, mode: 'CASH', reason: 'Medical', issuedOn: `${month}-10` });
const adv = r.body?.data;
log('HR', 'advance paid', r.status === 201, r.body?.message);
r = await call(A, 'GET', '/expenses?category=Salary%20Advance');
log('HR', 'advance booked as an expense', r.body?.data?.some((e) => e.id === adv.expenseId && Number(e.amount) === 5000));
r = await call(A, 'POST', '/hr/adjustments', { userId: sam.id, month, type: 'EARNING', label: 'Festival bonus', amount: 1000 });
log('HR', 'bonus added for the month', r.status === 201);

r = await call(A, 'POST', '/hr/payroll/generate', { month: exp(40).slice(0, 7) });
log('HR', 'future month payroll rejected', r.status === 400);
r = await call(A, 'POST', '/hr/payroll/generate', { month });
log('HR', 'payroll generated', r.status === 200 && r.body?.data?.generated?.includes('Sam'), JSON.stringify(r.body?.data));
r = await call(A, 'GET', `/hr/payroll?month=${month}`);
const slip = r.body?.data?.payslips?.find((p) => p.userId === sam.id);
const paid = dim - 1.5;
const basic = Math.round(15000 * paid / dim), hra = Math.round(3000 * paid / dim), oth = Math.round(2000 * paid / dim);
const gross = basic + hra + oth + 1000;
const ded = (l) => slip?.deductions?.find((x) => x.label === l)?.amount;
log('Payslip', `paid days ${paid} of ${dim} (1 absent + ½ day)`, Number(slip?.paidDays) === paid && Number(slip?.lopDays) === 1.5, `${slip?.paidDays}/${slip?.lopDays}`);
log('Payslip', 'earnings pro-rated plus bonus', close(slip?.grossEarnings, gross), `${slip?.grossEarnings} vs ${gross}`);
log('Payslip', 'PF 12% of earned basic, PT 200, advance instalment 2000', ded('Provident fund (PF)') === Math.round(basic * 0.12) && ded('Professional tax') === 200 && ded('Salary advance recovery') === 2000, JSON.stringify(slip?.deductions));
log('Payslip', 'ESI 0.75% of gross (within the limit)', ded('ESI') === Math.ceil(Math.round(gross * 0.0075 * 100) / 100));
log('Payslip', 'net = gross − deductions', close(slip?.netPay, slip?.grossEarnings - slip?.totalDeductions) && slip?.status === 'DRAFT');
r = await call(S, 'GET', `/hr/payslips/${slip.id}`);
log('Roles', 'employee cannot see a draft payslip', r.status === 404);

r = await call(A, 'POST', `/hr/payslips/${slip.id}/pay`, { mode: 'BANK' });
log('Payslip', 'cannot pay before finalizing', r.status === 400);
r = await call(A, 'POST', `/hr/payslips/${slip.id}/finalize`);
log('Payslip', 'finalized', r.status === 200);
let advs = (await call(A, 'GET', '/hr/advances')).body?.data;
log('Payslip', 'advance recovery applied on finalize (balance 3000)', advs?.find((a) => a.id === adv.id)?.balance === 3000);
r = await call(M, 'PUT', '/hr/attendance', { date: `${month}-05`, entries: [{ userId: sam.id, status: 'ABSENT' }] });
log('Payslip', 'attendance locked for a finalized month', r.status === 400, r.body?.message);
r = await call(A, 'POST', '/hr/adjustments', { userId: sam.id, month, type: 'DEDUCTION', label: 'Late', amount: 50 });
log('Payslip', 'adjustments locked for a finalized month', r.status === 400);
r = await call(A, 'DELETE', `/hr/advances/${adv.id}`);
log('Payslip', 'partly recovered advance cannot be deleted', r.status === 400);
r = await call(A, 'POST', `/hr/payslips/${slip.id}/revert`);
advs = (await call(A, 'GET', '/hr/advances')).body?.data;
log('Payslip', 'revert to draft undoes the recovery', r.status === 200 && advs?.find((a) => a.id === adv.id)?.balance === 5000);
await call(A, 'POST', `/hr/payslips/${slip.id}/finalize`);
const beforePay = await live();
r = await call(A, 'POST', `/hr/payslips/${slip.id}/pay`, { mode: 'BANK', reference: 'NEFT123' });
log('Payslip', 'salary paid', r.status === 200, r.body?.message);
r = await call(A, 'POST', `/hr/payslips/${slip.id}/pay`, { mode: 'BANK' });
log('Payslip', 'cannot pay twice', r.status === 400);
r = await call(A, 'POST', `/hr/payslips/${slip.id}/revert`);
log('Payslip', 'paid payslip cannot be reverted', r.status === 400);
const afterPay = await live();
log('Day', 'salary payout shows in the day book as a BANK expense', close(afterPay.flow.expenses - beforePay.flow.expenses, slip.netPay) && afterPay.flow.byMode.BANK?.expenses >= slip.netPay);
r = await call(S, 'GET', '/hr/me');
log('HR', 'employee sees the paid payslip', r.body?.data?.payslips?.some((p) => p.id === slip.id && p.status === 'PAID'));
r = await call(S, 'GET', `/hr/payslips/${slip.id}`);
log('HR', 'employee opens own payslip with branch header', r.status === 200 && r.body?.data?.snapshot?.name === 'Sam' && !!r.body?.data?.branch?.name);
r = await call(A, 'DELETE', `/employees/${sam.id}`);
log('HR', 'employee with payroll history cannot be deleted', r.status === 409);

// ════════════ Till shift with handover ════════════
r = await call(S, 'POST', '/shifts/open', { openingCash: 300 });
const sh = r.body?.data;
log('Shift', 'cashier opens till', r.status === 201);
await call(S, 'POST', '/sales', { items: [{ medicineId: med.id, qty: 2 }], paidAmount: 20, paymentMode: 'CASH' });
r = await call(A, 'POST', `/day-book/${day.id}/close`, {});
log('Day', 'cannot close the day while a till is open', r.status === 400 && /Sam/.test(r.body?.message || ''), r.body?.message);
r = await call(S, 'GET', '/shifts/handover-candidates');
log('Shift', 'handover candidates exclude me', r.status === 200 && r.body?.data?.some((u) => u.id === mgr.id) && !r.body?.data?.some((u) => u.id === sam.id));
r = await call(S, 'POST', `/shifts/${sh.id}/close`, { countedCash: 320, handoverToId: sam.id });
log('Shift', 'cannot hand over to myself', r.status === 400);
r = await call(S, 'POST', `/shifts/${sh.id}/close`, { countedCash: 320, handoverToId: mgr.id, handoverAmount: 400 });
log('Shift', 'cannot hand over more than counted', r.status === 400);
r = await call(S, 'POST', `/shifts/${sh.id}/close`, { countedCash: 320, handoverToId: mgr.id });
log('Shift', 'closed with handover of the counted cash to the manager', r.status === 200 && r.body?.data?.variance === 0 && r.body?.data?.handover?.amount === 320 && r.body?.data?.handover?.status === 'PENDING', JSON.stringify(r.body?.data));
r = await call(S, 'POST', `/shifts/${sh.id}/acknowledge`, { receivedAmount: 320 });
log('Shift', 'giver cannot acknowledge their own handover', r.status === 403);
r = await call(M, 'GET', '/shifts/handovers');
log('Shift', 'receiver sees the pending handover', r.body?.data?.pending?.some((h) => h.id === sh.id && h.fromName === 'Sam' && h.amount === 320));
r = await call(M, 'POST', '/shifts/open', { fromShiftId: sh.id });
log('Shift', 'cannot start from an unacknowledged handover', r.status === 400);
r = await call(M, 'POST', `/shifts/${sh.id}/acknowledge`, { receivedAmount: 310 });
log('Shift', 'short receipt needs a note', r.status === 400);
r = await call(M, 'POST', `/shifts/${sh.id}/acknowledge`, { receivedAmount: 310, notes: 'One 10 note missing' });
log('Shift', 'short receipt recorded as DISPUTED with the difference', r.status === 200 && r.body?.data?.status === 'DISPUTED' && r.body?.data?.difference === -10);
r = await call(M, 'POST', `/shifts/${sh.id}/acknowledge`, { receivedAmount: 320 });
log('Shift', 'cannot acknowledge twice', r.status === 400);
r = await call(M, 'GET', '/shifts/handovers');
log('Shift', 'acknowledged handover is available to start from', r.body?.data?.available?.some((h) => h.id === sh.id && h.ackAmount === 310));
r = await call(M, 'POST', '/shifts/open', { fromShiftId: sh.id });
const msh = r.body?.data;
log('Shift', 'manager starts a shift with the received 310', r.status === 201 && Number(msh?.openingCash) === 310, r.body?.message);
await call(M, 'POST', `/shifts/${msh.id}/close`, { countedCash: 310 });
r = await call(M, 'POST', '/shifts/open', { fromShiftId: sh.id });
log('Shift', 'a handover seeds only one shift', r.status === 400);
r = await call(S, 'GET', '/shifts');
log('Shift', 'list shows who received the cash', r.body?.data?.some((x) => x.id === sh.id && x.handoverToName === 'Mgr' && x.handoverStatus === 'DISPUTED'));

// Pending handover warning at day close
r = await call(M, 'POST', '/shifts/open', { openingCash: 0 });
await call(M, 'POST', `/shifts/${r.body?.data?.id}/close`, { countedCash: 0, handoverToId: sam.id });

// ════════════ Day close ════════════
const LC = await live();
log('Day', 'pending handovers listed before close', LC.pendingHandovers.length >= 1 && LC.openShifts.length === 0);
r = await call(S, 'POST', `/day-book/${day.id}/close`, {});
log('Roles', 'salesman cannot close the day', r.status === 403);
r = await call(M, 'POST', `/day-book/${day.id}/close`, { actualClosing: LC.expectedClosing - 5, notes: 'Short 5' });
const closed = r.body?.data;
log('Day', 'manager closes the day; variance −5 against the computed balance', r.status === 200 && closed?.status === 'CLOSED' && close(closed?.closingBalance, LC.expectedClosing) && closed?.variance === -5, r.body?.message);
log('Day', 'warning about the unacknowledged handover', closed?.warnings?.length === 1);
log('Day', 'snapshot stored by payment mode', !!closed?.summary?.byMode?.CASH && close(closed.receipts, LC.flow.receipts));
r = await call(M, 'POST', `/day-book/${day.id}/close`, {});
log('Day', 'cannot close twice', r.status === 400);
r = await call(A, 'POST', '/day-book/start', {});
log('Day', 'today cannot be started again once closed', r.status === 400 && /reopen/i.test(r.body?.message || ''), r.body?.message);
r = await call(A, 'GET', '/day-book/current');
log('Day', 'next day will carry forward the actual closing', close(r.body?.data?.carriedForward?.amount, LC.expectedClosing - 5) && r.body?.data?.todayClosed?.id === day.id);

r = await call(M, 'POST', `/day-book/${day.id}/reopen`, { reason: 'x' });
log('Roles', 'manager cannot reopen a day', r.status === 403);
r = await call(A, 'POST', `/day-book/${day.id}/reopen`, {});
log('Day', 'reopen needs a reason', r.status === 400);
r = await call(A, 'POST', `/day-book/${day.id}/reopen`, { reason: 'Late UPI refund to record' });
log('Day', 'admin reopens the day', r.status === 200);
await call(A, 'POST', '/expenses', { category: 'Miscellaneous', amount: 15, mode: 'UPI', date: exp(0) });
r = await call(A, 'POST', `/day-book/${day.id}/close`, {});
log('Day', 'closed again including the late expense', r.status === 200 && close(r.body?.data?.closingBalance, LC.expectedClosing - 15) && r.body?.data?.actualClosing === null);
r = await call(A, 'GET', '/day-book');
log('Day', 'history lists the day', r.body?.data?.some((x) => x.id === day.id && x.status === 'CLOSED'));
r = await call(A, 'GET', `/day-book/${day.id}`);
log('Day', 'closed day has nothing changed since close', r.status === 200 && r.body?.data?.changedSinceClose === null);

// Migration backfill: the formula that rebuilt paidAtSale for existing invoices must give back what
// billing recorded, for every sale whose collections are attributable to it (test database only)
const sql = (q) => execFileSync('psql', [process.env.DATABASE_URL, '-qAtc', q], { encoding: 'utf8' }).trim();
const [checked, wrong] = sql(`
  SELECT COUNT(*), COUNT(*) FILTER (WHERE ABS(s."paidAtSale" - GREATEST(0, LEAST(s."totalAmount", s."paidAmount" + COALESCE(rr.ref, 0) - COALESCE(pp.amt, 0)))) > 0.005)
  FROM sales s
  LEFT JOIN (SELECT "saleId", SUM(COALESCE("refundAmount", 0)) AS ref FROM sale_returns GROUP BY 1) rr ON rr."saleId" = s.id
  LEFT JOIN (SELECT "saleId", SUM(amount) AS amt FROM sale_payments WHERE "saleId" IS NOT NULL GROUP BY 1) pp ON pp."saleId" = s.id
  WHERE s.status <> 'CANCELLED'
    AND NOT EXISTS (SELECT 1 FROM sale_payments x WHERE x."customerId" = s."customerId" AND x."saleId" IS NULL)`).split('|').map(Number);
log('Migration', `paidAtSale backfill formula reproduces billing for ${checked} invoices`, checked > 50 && wrong === 0, `${wrong} differ`);

// Branch isolation
const C = await login('admin@c.test', 'Branch@12345');
r = await call(C, 'GET', `/day-book/${day.id}`);
log('Security', 'other branch cannot see this day', r.status === 404);
r = await call(C, 'GET', `/hr/payslips/${slip.id}`);
log('Security', 'other branch cannot see this payslip', r.status === 404);

const fails = results.filter((x) => !x.ok).length;
console.log(`\n${results.length - fails}/${results.length} passed`);
process.exitCode = fails ? 1 : 0;
