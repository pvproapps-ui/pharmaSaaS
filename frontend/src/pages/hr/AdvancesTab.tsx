import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
import { hrApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDate } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Panel, Th, Td, Empty, toastError } from '@/components/shared/PageBits';
import { PAY_MODES, monthLabel, thisMonth, todayStr } from './hrShared';

interface Advance { id: string; user: { name: string; empId: string }; amount: number; recovered: number; balance: number; monthlyRecovery: number; issuedOn: string; reason: string | null; mode: string; status: 'ACTIVE' | 'CLOSED' }
interface Adjustment { id: string; user: { name: string }; month: string; type: 'EARNING' | 'DEDUCTION'; label: string; amount: number }
interface Emp { id: string; name: string; status: boolean }

/** Admins: salary advances (recovered through payroll) and one-off earnings / deductions */
export function AdvancesTab() {
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const money = (v: number) => formatCurrency(v, symbol);
  const qc = useQueryClient();
  const [month, setMonth] = useState(thisMonth());
  const { data: staff = [] } = useQuery({ queryKey: ['hr-employees'], queryFn: () => hrApi.employees().then((r) => r.data.data as Emp[]) });
  const { data: advances = [], isLoading } = useQuery({ queryKey: ['hr-advances'], queryFn: () => hrApi.advances().then((r) => r.data.data as Advance[]) });
  const { data: adjustments = [] } = useQuery({ queryKey: ['hr-adjustments', month], queryFn: () => hrApi.adjustments(month).then((r) => r.data.data as Adjustment[]) });
  const people = staff.filter((s) => s.status).map((s) => ({ value: s.id, label: s.name }));

  const [adv, setAdv] = useState<{ userId: string; amount: string; monthlyRecovery: string; mode: string; reason: string; issuedOn: string } | null>(null);
  const [adj, setAdj] = useState<{ userId: string; type: 'EARNING' | 'DEDUCTION'; label: string; amount: string } | null>(null);
  const ok = (title: string, after: () => void) => () => { after(); toast({ title, variant: 'success' }); };

  const createAdv = useMutation({
    mutationFn: () => hrApi.createAdvance({ ...adv!, amount: Number(adv!.amount), monthlyRecovery: adv!.monthlyRecovery === '' ? undefined : Number(adv!.monthlyRecovery) }),
    onSuccess: ok('Advance recorded and booked as an expense', () => { qc.invalidateQueries({ queryKey: ['hr-advances'] }); qc.invalidateQueries({ queryKey: ['day-current'] }); setAdv(null); }),
    onError: (e) => toastError(e),
  });
  const delAdv = useMutation({ mutationFn: (id: string) => hrApi.deleteAdvance(id), onSuccess: ok('Advance deleted', () => qc.invalidateQueries({ queryKey: ['hr-advances'] })), onError: (e) => toastError(e) });
  const createAdj = useMutation({
    mutationFn: () => hrApi.createAdjustment({ ...adj!, month, amount: Number(adj!.amount) }),
    onSuccess: ok('Added — regenerate the payslip to include it', () => { qc.invalidateQueries({ queryKey: ['hr-adjustments'] }); setAdj(null); }),
    onError: (e) => toastError(e),
  });
  const delAdj = useMutation({ mutationFn: (id: string) => hrApi.deleteAdjustment(id), onSuccess: ok('Removed', () => qc.invalidateQueries({ queryKey: ['hr-adjustments'] })), onError: (e) => toastError(e) });

  return (
    <div className="space-y-4">
      <Panel title="Salary advances" subtitle="Paid out now (recorded as an expense), recovered from payslips in monthly instalments."
        actions={<Button size="sm" onClick={() => setAdv({ userId: people[0]?.value ?? '', amount: '', monthlyRecovery: '', mode: 'CASH', reason: '', issuedOn: todayStr() })}><Plus className="h-3.5 w-3.5" /> New advance</Button>}>
        {isLoading ? <Empty>Loading…</Empty> : advances.length === 0 ? <Empty>No advances given.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50"><tr><Th>Employee</Th><Th>Given</Th><Th right>Amount</Th><Th right>Recovered</Th><Th right>Balance</Th><Th right>Per month</Th><Th>Status</Th><Th /></tr></thead>
              <tbody className="divide-y divide-border">
                {advances.map((a) => (
                  <tr key={a.id}>
                    <Td><p className="font-medium">{a.user.name}</p>{a.reason && <p className="text-xs text-muted-foreground">{a.reason}</p>}</Td>
                    <Td className="whitespace-nowrap">{formatDate(a.issuedOn)} <span className="text-xs text-muted-foreground">{a.mode}</span></Td>
                    <Td right>{money(a.amount)}</Td><Td right>{money(a.recovered)}</Td><Td right className="font-semibold">{money(a.balance)}</Td><Td right>{money(a.monthlyRecovery)}</Td>
                    <Td>{a.status === 'ACTIVE' ? <Badge variant="warning">recovering</Badge> : <Badge variant="success">cleared</Badge>}</Td>
                    <Td>{a.recovered === 0 && <button className="text-destructive hover:opacity-70" title="Delete (entered by mistake)" onClick={() => confirm(`Delete the ${money(a.amount)} advance to ${a.user.name}? Its expense entry is removed too.`) && delAdv.mutate(a.id)}><Trash2 className="h-4 w-4" /></button>}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Panel title={`Earnings & deductions — ${monthLabel(month)}`} subtitle="One-off items for this month's payslip: bonus, incentive, overtime, late fine, damage…"
        actions={<div className="flex gap-2 items-center">
          <div className="w-40"><Input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="h-8" /></div>
          <Button size="sm" onClick={() => setAdj({ userId: people[0]?.value ?? '', type: 'EARNING', label: '', amount: '' })}><Plus className="h-3.5 w-3.5" /> Add</Button>
        </div>}>
        {adjustments.length === 0 ? <Empty>Nothing added for this month.</Empty> : (
          <table className="w-full text-sm">
            <thead className="bg-muted/50"><tr><Th>Employee</Th><Th>Item</Th><Th right>Amount</Th><Th /></tr></thead>
            <tbody className="divide-y divide-border">
              {adjustments.map((a) => (
                <tr key={a.id}>
                  <Td>{a.user.name}</Td>
                  <Td>{a.label} <Badge variant={a.type === 'EARNING' ? 'success' : 'destructive'} className="ml-1">{a.type === 'EARNING' ? 'earning' : 'deduction'}</Badge></Td>
                  <Td right className={a.type === 'EARNING' ? 'text-emerald-600' : 'text-red-600'}>{a.type === 'EARNING' ? '+' : '−'}{money(a.amount)}</Td>
                  <Td><button className="text-destructive hover:opacity-70" onClick={() => delAdj.mutate(a.id)}><Trash2 className="h-4 w-4" /></button></Td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <Dialog open={!!adv} onClose={() => setAdv(null)} size="sm" title="New salary advance">
        {adv && (
          <div className="space-y-3">
            <Select label="Employee" value={adv.userId} onChange={(e) => setAdv({ ...adv, userId: e.target.value })} options={people} />
            <div className="grid grid-cols-2 gap-3">
              <Input label={`Amount (${symbol})`} type="number" min={0} value={adv.amount} onChange={(e) => setAdv({ ...adv, amount: e.target.value })} autoFocus />
              <Input label="Recover per month" type="number" min={0} placeholder={adv.amount || 'full amount'} value={adv.monthlyRecovery} onChange={(e) => setAdv({ ...adv, monthlyRecovery: e.target.value })} />
              <Select label="Paid by" value={adv.mode} onChange={(e) => setAdv({ ...adv, mode: e.target.value })} options={PAY_MODES} />
              <Input label="Date" type="date" max={todayStr()} value={adv.issuedOn} onChange={(e) => setAdv({ ...adv, issuedOn: e.target.value })} />
            </div>
            <Input label="Reason" value={adv.reason} onChange={(e) => setAdv({ ...adv, reason: e.target.value })} />
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setAdv(null)}>Cancel</Button><Button loading={createAdv.isPending} disabled={!adv.userId || !(Number(adv.amount) > 0)} onClick={() => createAdv.mutate()}>Pay advance</Button></div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!adj} onClose={() => setAdj(null)} size="sm" title={`Add to ${monthLabel(month)} payslip`}>
        {adj && (
          <div className="space-y-3">
            <Select label="Employee" value={adj.userId} onChange={(e) => setAdj({ ...adj, userId: e.target.value })} options={people} />
            <Select label="Type" value={adj.type} onChange={(e) => setAdj({ ...adj, type: e.target.value as 'EARNING' | 'DEDUCTION' })} options={[{ value: 'EARNING', label: 'Earning (bonus, incentive, overtime)' }, { value: 'DEDUCTION', label: 'Deduction (fine, damage, other)' }]} />
            <div className="grid grid-cols-2 gap-3">
              <Input label="Description" value={adj.label} onChange={(e) => setAdj({ ...adj, label: e.target.value })} placeholder={adj.type === 'EARNING' ? 'Festival bonus' : 'Late fine'} />
              <Input label={`Amount (${symbol})`} type="number" min={0} value={adj.amount} onChange={(e) => setAdj({ ...adj, amount: e.target.value })} />
            </div>
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setAdj(null)}>Cancel</Button><Button loading={createAdj.isPending} disabled={!adj.userId || !adj.label.trim() || !(Number(adj.amount) > 0)} onClick={() => createAdj.mutate()}>Add</Button></div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
