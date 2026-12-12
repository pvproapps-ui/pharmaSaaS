import { useNavigate, useParams } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { hrApi } from '@/api';
import { formatDate } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Payslip, monthLabel } from './hrShared';

interface Branch { name: string; address: string | null; contact: string | null; email: string | null; gstNumber: string | null; logo: string | null; symbol: string }

const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
const two = (n: number) => (n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`);
const three = (n: number) => [n >= 100 ? `${ONES[Math.floor(n / 100)]} Hundred` : '', two(n % 100)].filter(Boolean).join(' ');
/** Indian numbering: crore, lakh, thousand */
export function inWords(amount: number): string {
  const rupees = Math.floor(Math.abs(amount));
  const paise = Math.round((Math.abs(amount) - rupees) * 100);
  if (!rupees && !paise) return 'Zero Rupees Only';
  const parts: string[] = [];
  const crore = Math.floor(rupees / 1e7), lakh = Math.floor((rupees % 1e7) / 1e5), thousand = Math.floor((rupees % 1e5) / 1e3), rest = rupees % 1e3;
  if (crore) parts.push(`${three(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (rest) parts.push(three(rest));
  return `${parts.join(' ')}${rupees ? ' Rupees' : ''}${paise ? `${rupees ? ' and' : ''} ${two(paise)} Paise` : ''} Only`.trim();
}

/** Printable payslip (A4). Employees see their own finalized/paid ones; admins any. */
export function PayslipPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: p, isLoading, isError } = useQuery({ queryKey: ['payslip', id], queryFn: () => hrApi.payslip(id!).then((r) => r.data.data as Payslip & { branch: Branch }) });
  const money = (v: number) => `${p?.branch.symbol ?? '₹'}${Number(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  if (isLoading) return <div className="p-8 text-center text-sm text-muted-foreground">Loading…</div>;
  if (isError || !p) return <div className="p-8 text-center text-sm">Payslip not found. <button className="text-primary underline" onClick={() => navigate(-1)}>Go back</button></div>;

  const s = p.snapshot;
  const a = p.attendance;
  const rows = Math.max(p.earnings.length, p.deductions.length);
  const info: [string, string | null | undefined][] = [
    ['Employee', s.name], ['Employee ID', s.empId], ['Designation', s.designation ?? s.role?.replace('_', ' ').toLowerCase()], ['Date of joining', s.dateOfJoining ? formatDate(s.dateOfJoining) : null],
    ['Bank', [s.bankName, s.bankAccountNo].filter(Boolean).join(' · ') || null], ['IFSC', s.ifsc], ['PAN', s.pan], ['UAN / ESI no.', [s.uan, s.esiNo].filter(Boolean).join(' / ') || null],
  ];

  return (
    <div className="min-h-screen bg-muted/40 print:bg-white py-6 print:py-0">
      <div className="mx-auto max-w-3xl px-4 print:px-0">
        <div className="mb-4 flex justify-between print:hidden">
          <Button variant="outline" size="sm" onClick={() => navigate(-1)}><ArrowLeft className="h-3.5 w-3.5" /> Back</Button>
          <Button size="sm" onClick={() => window.print()}><Printer className="h-3.5 w-3.5" /> Print / save PDF</Button>
        </div>

        <div className="bg-white text-slate-900 rounded-xl border border-slate-200 p-8 print:border-0 print:rounded-none print:p-0 text-sm">
          <div className="flex items-start justify-between gap-4 border-b border-slate-300 pb-4">
            <div>
              <h1 className="text-xl font-bold">{p.branch.name}</h1>
              {p.branch.address && <p className="text-xs text-slate-600 whitespace-pre-line">{p.branch.address}</p>}
              <p className="text-xs text-slate-600">{[p.branch.contact, p.branch.email, p.branch.gstNumber && `GSTIN ${p.branch.gstNumber}`].filter(Boolean).join(' · ')}</p>
            </div>
            <div className="text-right">
              <p className="text-lg font-semibold">Payslip</p>
              <p className="text-slate-600">{monthLabel(p.month)}</p>
              {p.status === 'DRAFT' && <p className="mt-1 text-xs font-bold text-amber-600 uppercase">Draft — not final</p>}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-8 gap-y-1 py-4 border-b border-slate-300">
            {info.filter(([, v]) => v).map(([l, v]) => (
              <div key={l} className="flex justify-between gap-3"><span className="text-slate-500">{l}</span><span className="font-medium text-right">{v}</span></div>
            ))}
          </div>

          <div className="grid grid-cols-4 gap-2 py-3 text-center border-b border-slate-300 text-xs">
            <div><p className="text-slate-500">Days in month</p><p className="font-semibold text-sm">{p.daysInMonth}</p></div>
            <div><p className="text-slate-500">Paid days</p><p className="font-semibold text-sm">{p.paidDays}</p></div>
            <div><p className="text-slate-500">Loss of pay days</p><p className="font-semibold text-sm">{p.lopDays}</p></div>
            <div><p className="text-slate-500">Present / leave / off</p><p className="font-semibold text-sm">{a.present + a.halfDay / 2 + (a.unmarkedAs === 'PRESENT' ? a.unmarked : 0)} / {a.paidLeave + a.unpaidLeave} / {a.weekOff + a.holiday}</p></div>
          </div>

          <table className="w-full my-4 border border-slate-300">
            <thead className="bg-slate-100">
              <tr><th className="text-left px-3 py-2">Earnings</th><th className="text-right px-3 py-2">Amount</th><th className="text-left px-3 py-2 border-l border-slate-300">Deductions</th><th className="text-right px-3 py-2">Amount</th></tr>
            </thead>
            <tbody>
              {Array.from({ length: rows }, (_, i) => (
                <tr key={i}>
                  <td className="px-3 py-1.5">{p.earnings[i]?.label}</td><td className="px-3 py-1.5 text-right tabular-nums">{p.earnings[i] ? money(p.earnings[i].amount) : ''}</td>
                  <td className="px-3 py-1.5 border-l border-slate-300">{p.deductions[i]?.label}</td><td className="px-3 py-1.5 text-right tabular-nums">{p.deductions[i] ? money(p.deductions[i].amount) : ''}</td>
                </tr>
              ))}
              <tr className="border-t border-slate-300 font-semibold bg-slate-50">
                <td className="px-3 py-2">Gross earnings</td><td className="px-3 py-2 text-right tabular-nums">{money(p.grossEarnings)}</td>
                <td className="px-3 py-2 border-l border-slate-300">Total deductions</td><td className="px-3 py-2 text-right tabular-nums">{money(p.totalDeductions)}</td>
              </tr>
            </tbody>
          </table>

          <div className="flex items-center justify-between rounded-lg bg-slate-100 px-4 py-3">
            <span className="font-semibold">Net pay</span>
            <span className="text-xl font-bold tabular-nums">{money(p.netPay)}</span>
          </div>
          <p className="mt-1 text-xs text-slate-600">{inWords(p.netPay)}</p>

          <div className="mt-4 text-xs text-slate-600 space-y-0.5">
            {p.status === 'PAID' && <p>Paid on {formatDate(p.paidAt)} by {p.paymentMode?.toLowerCase()}{p.paymentRef ? ` (ref. ${p.paymentRef})` : ''}.</p>}
            {a.unmarked > 0 && <p>{a.unmarked} day(s) without attendance were counted as {a.unmarkedAs === 'PRESENT' ? 'present' : 'absent'}.</p>}
            <p>This is a computer-generated payslip.</p>
          </div>

          <div className="mt-12 grid grid-cols-2 gap-8 text-xs text-slate-600">
            <div className="border-t border-slate-400 pt-1">Employee signature</div>
            <div className="border-t border-slate-400 pt-1 text-right">For {p.branch.name}</div>
          </div>
        </div>
      </div>
    </div>
  );
}
