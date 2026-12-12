import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Calculator, FileText, Lock, Undo2, Banknote, Trash2 } from 'lucide-react';
import { hrApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDate } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { StatsCard } from '@/components/shared/StatsCard';
import { Panel, Th, Td, Empty, toastError } from '@/components/shared/PageBits';
import { PAY_MODES, Payslip, monthLabel, prevMonth, thisMonth } from './hrShared';

interface Payroll { month: string; payslips: Payslip[]; missing: { id: string; name: string; reason: string }[]; totals: { gross: number; deductions: number; net: number; paid: number } }

/** Admins: generate → review → finalize → pay, month by month */
export function PayrollTab() {
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const money = (v: number) => formatCurrency(v, symbol);
  const qc = useQueryClient();
  const [month, setMonth] = useState(prevMonth());
  const [unmarkedAs, setUnmarkedAs] = useState<'PRESENT' | 'ABSENT'>('PRESENT');
  const [pay, setPay] = useState<{ slip: Payslip; mode: string; reference: string } | null>(null);
  const { data, isLoading } = useQuery({ queryKey: ['hr-payroll', month], queryFn: () => hrApi.payroll(month).then((r) => r.data.data as Payroll) });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['hr-payroll'] }); qc.invalidateQueries({ queryKey: ['hr-advances'] }); };

  const generate = useMutation({
    mutationFn: () => hrApi.generate(month, unmarkedAs),
    onSuccess: (r) => {
      refresh();
      const d = r.data.data as { generated: string[]; skipped: { name: string; reason: string }[] };
      toast({ title: `${d.generated.length} draft payslip(s) ready`, description: d.skipped.length ? `Skipped: ${d.skipped.map((s) => `${s.name} (${s.reason})`).join(', ')}` : undefined, variant: 'success' });
    },
    onError: (e) => toastError(e),
  });
  const act = useMutation({
    mutationFn: ({ id, what }: { id: string; what: 'finalize' | 'revert' | 'delete' }) => (what === 'finalize' ? hrApi.finalize(id) : what === 'revert' ? hrApi.revert(id) : hrApi.deletePayslip(id)),
    onSuccess: (r) => { refresh(); toast({ title: r.data.message, variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const doPay = useMutation({
    mutationFn: () => hrApi.pay(pay!.slip.id, pay!.mode, pay!.reference || undefined),
    onSuccess: () => { refresh(); qc.invalidateQueries({ queryKey: ['day-current'] }); setPay(null); toast({ title: 'Salary paid — recorded as an expense', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const drafts = data?.payslips.filter((p) => p.status === 'DRAFT') ?? [];
  const finalizeAll = async () => {
    for (const p of drafts) await act.mutateAsync({ id: p.id, what: 'finalize' }).catch(() => undefined);
  };

  return (
    <div className="space-y-4">
      <Panel title="Run payroll" subtitle="Payslips are drafts until you finalize them. Finalizing locks attendance and adjustments for that month and recovers advances.">
        <div className="p-4 flex flex-wrap items-end gap-3">
          <div className="w-44"><Input label="Month" type="month" max={thisMonth()} value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} /></div>
          <div className="w-64"><Select label="Days with no attendance marked" value={unmarkedAs} onChange={(e) => setUnmarkedAs(e.target.value as 'PRESENT' | 'ABSENT')}
            options={[{ value: 'PRESENT', label: 'Count as present (paid)' }, { value: 'ABSENT', label: 'Count as absent (loss of pay)' }]} /></div>
          <Button loading={generate.isPending} onClick={() => generate.mutate()}><Calculator className="h-4 w-4" /> Generate payslips</Button>
          {drafts.length > 1 && <Button variant="outline" loading={act.isPending} onClick={finalizeAll}><Lock className="h-4 w-4" /> Finalize all drafts ({drafts.length})</Button>}
        </div>
      </Panel>

      {data && data.payslips.length > 0 && (
        <div className="mobile-tiles grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatsCard title="Gross" value={money(data.totals.gross)} subtitle={monthLabel(month)} icon={Calculator} />
          <StatsCard title="Deductions" value={money(data.totals.deductions)} icon={Calculator} iconBg="bg-red-100" iconColor="text-red-600" />
          <StatsCard title="Net payable" value={money(data.totals.net)} icon={Banknote} iconBg="bg-emerald-100" iconColor="text-emerald-600" />
          <StatsCard title="Paid so far" value={money(data.totals.paid)} subtitle={`${money(data.totals.net - data.totals.paid)} to pay`} icon={Banknote} iconBg="bg-sky-100" iconColor="text-sky-600" />
        </div>
      )}

      <Panel title={`Payslips — ${monthLabel(month)}`}>
        {isLoading || !data ? <Empty>Loading…</Empty> : data.payslips.length === 0 ? <Empty>No payslips for this month yet — generate them above.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50"><tr><Th>Employee</Th><Th right>Paid days</Th><Th right>Gross</Th><Th right>Deductions</Th><Th right>Net pay</Th><Th>Status</Th><Th>Actions</Th></tr></thead>
              <tbody className="divide-y divide-border">
                {data.payslips.map((p) => (
                  <tr key={p.id}>
                    <Td><p className="font-medium">{p.user?.name}</p><p className="text-xs text-muted-foreground">{p.user?.empId}</p></Td>
                    <Td right>{p.paidDays}/{p.daysInMonth}{p.attendance.unmarked > 0 && <span className="block text-[11px] text-amber-600">{p.attendance.unmarked} unmarked</span>}</Td>
                    <Td right>{money(p.grossEarnings)}</Td><Td right className="text-red-600">{money(p.totalDeductions)}</Td><Td right className="font-semibold">{money(p.netPay)}</Td>
                    <Td>{p.status === 'DRAFT' ? <Badge variant="secondary">draft</Badge> : p.status === 'FINALIZED' ? <Badge variant="warning">to pay</Badge> : <Badge variant="success">paid {formatDate(p.paidAt)}</Badge>}</Td>
                    <Td>
                      <div className="flex flex-wrap gap-1.5">
                        <Link to={`/hr/payslips/${p.id}`} className="inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-xs hover:bg-muted"><FileText className="h-3 w-3" />View</Link>
                        {p.status === 'DRAFT' && <>
                          <Button size="sm" onClick={() => act.mutate({ id: p.id, what: 'finalize' })}><Lock className="h-3 w-3" />Finalize</Button>
                          <Button size="sm" variant="ghost" title="Delete draft" onClick={() => act.mutate({ id: p.id, what: 'delete' })}><Trash2 className="h-3 w-3 text-destructive" /></Button>
                        </>}
                        {p.status === 'FINALIZED' && <>
                          <Button size="sm" onClick={() => setPay({ slip: p, mode: 'BANK', reference: '' })}><Banknote className="h-3 w-3" />Pay</Button>
                          <Button size="sm" variant="outline" onClick={() => act.mutate({ id: p.id, what: 'revert' })}><Undo2 className="h-3 w-3" />Revert</Button>
                        </>}
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && data.missing.length > 0 && (
          <p className="px-4 py-2 border-t border-border text-xs text-muted-foreground">No payslip: {data.missing.map((m) => `${m.name} (${m.reason.toLowerCase()})`).join(', ')}</p>
        )}
      </Panel>

      <Dialog open={!!pay} onClose={() => setPay(null)} size="sm" title={pay ? `Pay ${pay.slip.user?.name}` : ''} description={pay ? `Net pay ${money(pay.slip.netPay)} for ${monthLabel(pay.slip.month)}. It is recorded as a Salaries expense today.` : ''}>
        {pay && (
          <div className="space-y-3">
            <Select label="Paid by" value={pay.mode} onChange={(e) => setPay({ ...pay, mode: e.target.value })} options={PAY_MODES} />
            <Input label="Reference (UTR / cheque no.)" value={pay.reference} onChange={(e) => setPay({ ...pay, reference: e.target.value })} />
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setPay(null)}>Cancel</Button><Button loading={doPay.isPending} onClick={() => doPay.mutate()}>Mark paid</Button></div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
