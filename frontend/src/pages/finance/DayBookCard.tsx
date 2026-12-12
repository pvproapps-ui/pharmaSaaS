import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { BookOpen, Sunrise, Moon, AlertTriangle, RotateCcw } from 'lucide-react';
import { dayBookApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Panel, Th, Td, Empty, toastError } from '@/components/shared/PageBits';

interface ModeLine { sales: number; collections: number; refunds: number; expenses: number; supplierPaid: number; net: number }
interface Flow { byMode: Record<string, ModeLine>; invoices: number; salesValue: number; creditGiven: number; receipts: number; refunds: number; expenses: number; supplierPaid: number; net: number }
interface Live { flow: Flow; expectedClosing: number; openShifts: { id: string; cashier: string | null; openedAt: string }[]; pendingHandovers: { id: string; from: string | null; to: string | null; amount: number }[] }
export interface Day {
  id: string; date: string; status: 'OPEN' | 'CLOSED'; openingBalance: number; carriedForward: number | null;
  openedAt: string; openedBy: string | null; openingNotes: string | null; closedAt: string | null; closedBy: string | null; closingNotes: string | null;
  receipts: number | null; refunds: number | null; expenses: number | null; supplierPaid: number | null;
  closingBalance: number | null; actualClosing: number | null; variance: number | null;
}
interface Current {
  today: string;
  open: (Day & { live: Live; isStale: boolean }) | null;
  todayClosed: Day | null;
  carriedForward: { amount: number; from: string | null; source: 'day-book' | 'daily-closing' | 'none' } | null;
}

const MODE_LABEL: Record<string, string> = { CASH: 'Cash', UPI: 'UPI', CARD: 'Card', CHEQUE: 'Cheque', BANK: 'Bank transfer', MIXED: 'Split payment', CREDIT: 'Credit' };

/** Day start → live day book → day close, with the opening balance carried from the previous close */
export function DayBookCard() {
  const user = useAuthStore((s) => s.user);
  const symbol = user?.branch?.symbol || '₹';
  const isAdmin = user?.role === 'BRANCH_ADMIN' || user?.role === 'MASTER_ADMIN';
  const money = (v: number | null | undefined) => (v == null ? '—' : formatCurrency(Number(v), symbol));
  const qc = useQueryClient();
  const refresh = () => { qc.invalidateQueries({ queryKey: ['day-current'] }); qc.invalidateQueries({ queryKey: ['day-list'] }); };

  const { data: cur, isLoading } = useQuery({ queryKey: ['day-current'], queryFn: () => dayBookApi.current().then((r) => r.data.data as Current), refetchInterval: 60_000 });
  const { data: days = [] } = useQuery({ queryKey: ['day-list'], queryFn: () => dayBookApi.list().then((r) => r.data.data as Day[]) });

  const [startForm, setStartForm] = useState<{ opening: string; notes: string } | null>(null);
  const [closeForm, setCloseForm] = useState<{ actual: string; notes: string } | null>(null);
  const [reopen, setReopen] = useState<{ id: string; date: string; reason: string } | null>(null);

  const start = useMutation({
    mutationFn: () => dayBookApi.start({ openingBalance: startForm!.opening === '' ? undefined : Number(startForm!.opening), notes: startForm!.notes || undefined }),
    onSuccess: () => { refresh(); setStartForm(null); toast({ title: 'Day started', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const close = useMutation({
    mutationFn: () => dayBookApi.close(cur!.open!.id, { actualClosing: closeForm!.actual === '' ? null : Number(closeForm!.actual), notes: closeForm!.notes || undefined }),
    onSuccess: (r) => {
      refresh(); setCloseForm(null);
      const w = (r.data.data?.warnings as string[]) ?? [];
      toast({ title: 'Day closed', description: w.join(' · ') || undefined, variant: w.length ? 'default' : 'success' });
    },
    onError: (e) => toastError(e),
  });
  const doReopen = useMutation({
    mutationFn: () => dayBookApi.reopen(reopen!.id, reopen!.reason),
    onSuccess: () => { refresh(); setReopen(null); toast({ title: 'Day reopened', variant: 'success' }); },
    onError: (e) => toastError(e),
  });

  const open = cur?.open;
  const cf = cur?.carriedForward;
  const latestClosedId = days.find((d) => d.status === 'CLOSED')?.id;
  const changedOpening = startForm && cf && cf.source !== 'none' && startForm.opening !== '' && Math.abs(Number(startForm.opening) - cf.amount) >= 0.005;

  return (
    <Panel
      title="Day book"
      subtitle={cur ? `Business date ${formatDate(cur.today)} · closing = opening + money received − refunds − expenses − paid to suppliers` : undefined}
      actions={
        open ? <Button size="sm" onClick={() => setCloseForm({ actual: '', notes: '' })}><Moon className="h-3.5 w-3.5" /> Close day</Button>
          : cur && !cur.todayClosed ? <Button size="sm" onClick={() => setStartForm({ opening: cf ? String(cf.amount) : '0', notes: '' })}><Sunrise className="h-3.5 w-3.5" /> Start day</Button>
            : <BookOpen className="h-4 w-4 text-primary" />
      }
    >
      {isLoading || !cur ? <Empty>Loading…</Empty> : (
        <div className="p-4 space-y-4">
          {open ? (
            <>
              {open.isStale && (
                <div className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-900/20 p-3 text-sm">
                  <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
                  <span>The day of <b>{formatDate(open.date)}</b> was never closed. Close it now; then start today with its closing balance.</span>
                </div>
              )}
              <div className="grid gap-4 lg:grid-cols-2">
                <Statement open={open} money={money} />
                <div className="space-y-3">
                  <ModeTable flow={open.live.flow} money={money} />
                  <p className="text-xs text-muted-foreground">
                    {open.live.flow.invoices} invoices worth {money(open.live.flow.salesValue)} today; {money(open.live.flow.creditGiven)} of it billed on credit, so it is not counted until it is collected.
                    Purchases count only when you pay the supplier.
                  </p>
                  <Blockers live={open.live} money={money} />
                </div>
              </div>
              <p className="text-xs text-muted-foreground">Started {formatDateTime(open.openedAt)} by {open.openedBy ?? '—'}{open.openingNotes ? ` — “${open.openingNotes}”` : ''}</p>
            </>
          ) : cur.todayClosed ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <Badge variant="success">Today closed</Badge>
              <span>Closing balance <b>{money(cur.todayClosed.actualClosing ?? cur.todayClosed.closingBalance)}</b> carries forward to tomorrow.</span>
              <span className="text-muted-foreground">Closed {formatDateTime(cur.todayClosed.closedAt)} by {cur.todayClosed.closedBy ?? '—'}</span>
            </div>
          ) : (
            <div className="text-sm space-y-1">
              <p><b>Today has not been started.</b> Start the day to record the opening balance.</p>
              {cf && cf.source !== 'none' && <p className="text-muted-foreground">Carried forward from {cf.source === 'day-book' ? 'the close of' : 'the daily closing of'} {formatDate(cf.from)}: <b>{money(cf.amount)}</b></p>}
            </div>
          )}

          {days.length > 0 && (
            <div className="overflow-x-auto -mx-4 border-t border-border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50"><tr><Th>Date</Th><Th right>Opening</Th><Th right>Received</Th><Th right>Paid out</Th><Th right>Closing</Th><Th right>Actual</Th><Th right>Difference</Th><Th>Closed by</Th><Th /></tr></thead>
                <tbody className="divide-y divide-border">
                  {days.slice(0, 14).map((d) => (
                    <tr key={d.id}>
                      <Td className="whitespace-nowrap">{formatDate(d.date)} {d.status === 'OPEN' && <Badge variant="warning" className="ml-1">open</Badge>}</Td>
                      <Td right>{money(d.openingBalance)}</Td>
                      <Td right className="text-emerald-600">{money(d.receipts)}</Td>
                      <Td right className="text-red-600">{d.status === 'CLOSED' ? money(Number(d.refunds) + Number(d.expenses) + Number(d.supplierPaid)) : '—'}</Td>
                      <Td right className="font-semibold">{money(d.closingBalance)}</Td>
                      <Td right>{money(d.actualClosing)}</Td>
                      <Td right className={d.variance == null ? '' : d.variance < 0 ? 'text-red-600 font-semibold' : d.variance > 0 ? 'text-amber-600 font-semibold' : 'text-emerald-600'}>{money(d.variance)}</Td>
                      <Td className="text-xs">{d.closedBy ?? '—'}</Td>
                      <Td>{isAdmin && d.id === latestClosedId && !open && (
                        <button className="text-xs text-primary hover:underline inline-flex items-center gap-1" onClick={() => setReopen({ id: d.id, date: d.date, reason: '' })}><RotateCcw className="h-3 w-3" />Reopen</button>
                      )}</Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <Dialog open={!!startForm} onClose={() => setStartForm(null)} size="sm" title="Start the day" description="Opening balance — what the business holds at the start of the day.">
        {startForm && (
          <div className="space-y-3">
            {cf && cf.source !== 'none' && <p className="text-sm text-muted-foreground">Previous close ({formatDate(cf.from)}) carried forward <b>{money(cf.amount)}</b>.</p>}
            <Input label={`Opening balance (${symbol})`} type="number" inputMode="decimal" value={startForm.opening} onChange={(e) => setStartForm({ ...startForm, opening: e.target.value })} autoFocus />
            <Input label={changedOpening ? 'Why is it different? (required)' : 'Note (optional)'} value={startForm.notes} onChange={(e) => setStartForm({ ...startForm, notes: e.target.value })} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setStartForm(null)}>Cancel</Button>
              <Button loading={start.isPending} disabled={!!changedOpening && !startForm.notes.trim()} onClick={() => start.mutate()}>Start day</Button>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!closeForm && !!open} onClose={() => setCloseForm(null)} size="md" title={open ? `Close the day — ${formatDate(open.date)}` : 'Close the day'}>
        {closeForm && open && (
          <div className="space-y-3 text-sm">
            <Statement open={open} money={money} />
            <Blockers live={open.live} money={money} />
            <Input label={`Actual closing balance (${symbol}) — optional`} type="number" inputMode="decimal" placeholder={String(open.live.expectedClosing)} value={closeForm.actual} onChange={(e) => setCloseForm({ ...closeForm, actual: e.target.value })} />
            {closeForm.actual !== '' && (() => {
              const v = Math.round((Number(closeForm.actual) - open.live.expectedClosing) * 100) / 100;
              return <p className={v === 0 ? 'text-emerald-600' : 'text-red-600'}>{v === 0 ? 'Matches the computed balance' : `${v > 0 ? 'Excess' : 'Short'} ${money(Math.abs(v))}`}</p>;
            })()}
            <Input label="Note (optional)" value={closeForm.notes} onChange={(e) => setCloseForm({ ...closeForm, notes: e.target.value })} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCloseForm(null)}>Cancel</Button>
              <Button loading={close.isPending} disabled={open.live.openShifts.length > 0} onClick={() => close.mutate()}><Moon className="h-3.5 w-3.5" /> Close day</Button>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!reopen} onClose={() => setReopen(null)} size="sm" title={reopen ? `Reopen ${formatDate(reopen.date)}?` : ''} description="Its figures are recalculated when you close it again.">
        {reopen && (
          <div className="space-y-3">
            <Input label="Reason (required)" value={reopen.reason} onChange={(e) => setReopen({ ...reopen, reason: e.target.value })} autoFocus />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setReopen(null)}>Cancel</Button>
              <Button loading={doReopen.isPending} disabled={!reopen.reason.trim()} onClick={() => doReopen.mutate()}>Reopen</Button>
            </div>
          </div>
        )}
      </Dialog>
    </Panel>
  );
}

function Statement({ open, money }: { open: Day & { live: Live }; money: (v: number | null | undefined) => string }) {
  const f = open.live.flow;
  const sales = Object.values(f.byMode).reduce((t, l) => t + l.sales, 0);
  const collected = Object.values(f.byMode).reduce((t, l) => t + l.collections, 0);
  const rows: [string, number, string?][] = [
    ['Opening balance', open.openingBalance],
    ['+ Sales received (all payment modes)', sales, 'text-emerald-600'],
    ['+ Credit dues collected', collected, 'text-emerald-600'],
    ['− Refunds (returns, cancelled bills)', f.refunds, 'text-red-600'],
    ['− Expenses', f.expenses, 'text-red-600'],
    ['− Paid to suppliers', f.supplierPaid, 'text-red-600'],
  ];
  return (
    <div className="rounded-xl border border-border p-3 space-y-1.5 text-sm">
      {rows.map(([l, v, c]) => (
        <div key={l} className="flex justify-between gap-3"><span className="text-muted-foreground">{l}</span><span className={`tabular-nums ${c ?? ''}`}>{money(v)}</span></div>
      ))}
      <div className="flex justify-between gap-3 border-t border-border pt-1.5 text-base font-semibold"><span>Closing balance</span><span className="tabular-nums">{money(open.live.expectedClosing)}</span></div>
    </div>
  );
}

function ModeTable({ flow, money }: { flow: Flow; money: (v: number | null | undefined) => string }) {
  const modes = Object.entries(flow.byMode);
  if (!modes.length) return <p className="text-sm text-muted-foreground">No money in or out yet today.</p>;
  return (
    <div className="overflow-x-auto rounded-xl border border-border">
      <table className="w-full text-xs">
        <thead className="bg-muted/50"><tr><Th>Mode</Th><Th right>Sales</Th><Th right>Collected</Th><Th right>Refunds</Th><Th right>Expenses</Th><Th right>Suppliers</Th><Th right>Net</Th></tr></thead>
        <tbody className="divide-y divide-border">
          {modes.map(([m, l]) => (
            <tr key={m}>
              <Td className="font-medium">{MODE_LABEL[m] ?? m}</Td>
              <Td right>{money(l.sales)}</Td><Td right>{money(l.collections)}</Td><Td right>{money(l.refunds)}</Td><Td right>{money(l.expenses)}</Td><Td right>{money(l.supplierPaid)}</Td>
              <Td right className="font-semibold">{money(l.net)}</Td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Blockers({ live, money }: { live: Live; money: (v: number | null | undefined) => string }) {
  if (!live.openShifts.length && !live.pendingHandovers.length) return null;
  return (
    <div className="space-y-1.5 text-sm">
      {live.openShifts.length > 0 && (
        <div className="flex gap-2 rounded-lg border border-red-200 bg-red-50 dark:bg-red-900/20 p-2.5">
          <AlertTriangle className="h-4 w-4 text-red-600 shrink-0 mt-0.5" />
          <span>Till still open: <b>{live.openShifts.map((s) => s.cashier).join(', ')}</b>. Close {live.openShifts.length > 1 ? 'these shifts' : 'this shift'} before closing the day.</span>
        </div>
      )}
      {live.pendingHandovers.length > 0 && (
        <div className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-900/20 p-2.5">
          <AlertTriangle className="h-4 w-4 text-amber-600 shrink-0 mt-0.5" />
          <span>Cash handover not yet acknowledged: {live.pendingHandovers.map((h) => `${h.from} → ${h.to} ${money(h.amount)}`).join('; ')}</span>
        </div>
      )}
    </div>
  );
}
