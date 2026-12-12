import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { LogIn, LogOut, FileText } from 'lucide-react';
import { hrApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDate } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Panel, Th, Td, Empty, toastError } from '@/components/shared/PageBits';
import { ATTENDANCE, daysOf, monthLabel, thisMonth, timeOf } from './hrShared';

interface Att { date: string; status: string; checkIn: string | null; checkOut: string | null }
interface Me {
  today: string; month: string;
  profile: { designation: string | null; dateOfJoining: string | null; weeklyOff: number | null } | null;
  todayAttendance: Att | null; attendance: Att[];
  payslips: { id: string; month: string; status: string; netPay: number; paidAt: string | null }[];
  advances: { id: string; amount: number; recovered: number; monthlyRecovery: number; issuedOn: string; status: string; reason: string | null }[];
}

/** Every employee: check in / out, my month, my payslips and advances */
export function MyHrTab() {
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const money = (v: number) => formatCurrency(v, symbol);
  const qc = useQueryClient();
  const [month, setMonth] = useState(thisMonth());
  const { data: me, isLoading } = useQuery({ queryKey: ['hr-me', month], queryFn: () => hrApi.me(month).then((r) => r.data.data as Me) });
  const done = (title: string) => () => { qc.invalidateQueries({ queryKey: ['hr-me'] }); toast({ title, variant: 'success' }); };
  const checkIn = useMutation({ mutationFn: hrApi.checkIn, onSuccess: done('Checked in'), onError: (e) => toastError(e) });
  const checkOut = useMutation({ mutationFn: hrApi.checkOut, onSuccess: done('Checked out'), onError: (e) => toastError(e) });

  if (isLoading || !me) return <Empty>Loading…</Empty>;
  const t = me.todayAttendance;
  const byDate = new Map(me.attendance.map((a) => [a.date, a]));
  const counts = me.attendance.reduce<Record<string, number>>((c, a) => ({ ...c, [a.status]: (c[a.status] ?? 0) + 1 }), {});

  return (
    <div className="space-y-4">
      <Panel title={`Today — ${formatDate(me.today)}`} subtitle={me.profile?.designation ?? undefined}>
        <div className="p-4 flex flex-wrap items-center gap-3">
          {t?.checkIn ? <span className="text-sm">Checked in at <b>{timeOf(t.checkIn)}</b>{t.checkOut && <> · out at <b>{timeOf(t.checkOut)}</b></>}</span>
            : t ? <Badge className={ATTENDANCE[t.status]?.cls}>{ATTENDANCE[t.status]?.label}</Badge>
              : <span className="text-sm text-muted-foreground">You have not checked in today.</span>}
          <div className="ml-auto flex gap-2">
            {!t?.checkIn && <Button size="sm" loading={checkIn.isPending} onClick={() => checkIn.mutate()}><LogIn className="h-3.5 w-3.5" /> Check in</Button>}
            {t?.checkIn && !t.checkOut && <Button size="sm" variant="outline" loading={checkOut.isPending} onClick={() => checkOut.mutate()}><LogOut className="h-3.5 w-3.5" /> Check out</Button>}
          </div>
        </div>
      </Panel>

      <Panel title={`My attendance — ${monthLabel(month)}`} subtitle={Object.entries(counts).map(([k, v]) => `${ATTENDANCE[k]?.label ?? k}: ${v}`).join(' · ') || 'Nothing marked yet'}
        actions={<div className="w-40"><Input type="month" value={month} max={thisMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} className="h-8" /></div>}>
        <div className="p-4 grid grid-cols-7 gap-1.5 text-center text-xs">
          {['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => <div key={d} className="text-muted-foreground font-medium">{d}</div>)}
          {Array.from({ length: new Date(`${month}-01T00:00:00`).getDay() }, (_, i) => <div key={`pad${i}`} />)}
          {daysOf(month).map((d) => {
            const a = byDate.get(d);
            return (
              <div key={d} title={a ? `${ATTENDANCE[a.status]?.label}${a.checkIn ? ` · in ${timeOf(a.checkIn)}` : ''}${a.checkOut ? ` · out ${timeOf(a.checkOut)}` : ''}` : undefined}
                className={`rounded-md py-1.5 ${a ? ATTENDANCE[a.status]?.cls : 'bg-card border border-border'} ${d === me.today ? 'ring-2 ring-primary' : ''}`}>
                <div className="font-semibold">{Number(d.slice(8))}</div>
                <div className="text-[10px]">{a ? ATTENDANCE[a.status]?.short : ''}</div>
              </div>
            );
          })}
        </div>
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="My payslips">
          {me.payslips.length === 0 ? <Empty>No payslips yet.</Empty> : (
            <table className="w-full text-sm">
              <thead className="bg-muted/50"><tr><Th>Month</Th><Th right>Net pay</Th><Th>Status</Th><Th /></tr></thead>
              <tbody className="divide-y divide-border">
                {me.payslips.map((p) => (
                  <tr key={p.id}>
                    <Td>{monthLabel(p.month)}</Td><Td right className="font-semibold">{money(p.netPay)}</Td>
                    <Td>{p.status === 'PAID' ? <Badge variant="success">paid {formatDate(p.paidAt)}</Badge> : <Badge variant="warning">payable</Badge>}</Td>
                    <Td><Link to={`/hr/payslips/${p.id}`} className="text-primary text-xs hover:underline inline-flex items-center gap-1"><FileText className="h-3 w-3" />View</Link></Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
        <Panel title="My salary advances">
          {me.advances.length === 0 ? <Empty>No advances.</Empty> : (
            <table className="w-full text-sm">
              <thead className="bg-muted/50"><tr><Th>Taken</Th><Th right>Amount</Th><Th right>Balance</Th><Th right>Per month</Th></tr></thead>
              <tbody className="divide-y divide-border">
                {me.advances.map((a) => (
                  <tr key={a.id}><Td>{formatDate(a.issuedOn)}</Td><Td right>{money(a.amount)}</Td><Td right className="font-semibold">{money(a.amount - a.recovered)}</Td><Td right>{money(a.monthlyRecovery)}</Td></tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      </div>
    </div>
  );
}
