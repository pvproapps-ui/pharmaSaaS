import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Wallet, LockOpen, Lock, HandCoins, Sunrise, MinusCircle } from 'lucide-react';
import { shiftApi, dayBookApi, expenseApi } from '@/api';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { toastError } from '@/components/shared/PageBits';

interface Running { cashSales: number; cashCollections: number; cashRefunds: number; cashExpenses: number; upiSales: number; cardSales: number; mixedSales: number; expectedCash: number }
interface Shift { id: string; openedAt: string; openingCash: number; running: Running }
interface Handover { id: string; fromName: string | null; toName: string | null; closedAt: string; amount: number; status: string; ackAmount: number | null }
interface Handovers { pending: Handover[]; available: Handover[]; branchPending: Handover[] }
interface Colleague { id: string; name: string; role: string }
type CloseResult = Running & { openingCash: number; countedCash: number; variance: number; handover: { to: string; amount: number } | null };

const ROLE: Record<string, string> = { BRANCH_ADMIN: 'Admin', MANAGER: 'Manager', SALESMAN: 'Cashier' };

/**
 * Shift control in the top bar for every branch user: start a shift with a float (or the
 * cash handed over to you), end it with a count and hand the cash to the next shift or a
 * manager, and acknowledge cash handed to you.
 */
export function ShiftBar({ symbol }: { symbol: string }) {
  const qc = useQueryClient();
  const money = (v: number) => formatCurrency(v, symbol);
  const [opening, setOpening] = useState<{ cash: string; fromShiftId: string | null } | null>(null);
  const [closing, setClosing] = useState<{ counted: string; toId: string; amount: string } | null>(null);
  const [ack, setAck] = useState<{ h: Handover; received: string; notes: string } | null>(null);
  const [result, setResult] = useState<CloseResult | null>(null);
  const [expense, setExpense] = useState<{ category: string; amount: string; description: string } | null>(null);

  const { data: shift } = useQuery({ queryKey: ['shift-current'], queryFn: () => shiftApi.current().then((r) => r.data.data as Shift | null), refetchInterval: 60_000 });
  const { data: handovers } = useQuery({ queryKey: ['handovers'], queryFn: () => shiftApi.handovers().then((r) => r.data.data as Handovers), refetchInterval: 60_000 });
  const { data: day } = useQuery({ queryKey: ['day-current'], queryFn: () => dayBookApi.current().then((r) => r.data.data as { open: unknown; todayClosed: unknown; carriedForward: { amount: number } | null }), refetchInterval: 120_000 });
  const { data: colleagues = [] } = useQuery({
    queryKey: ['handover-candidates'], enabled: closing !== null,
    queryFn: () => shiftApi.handoverCandidates().then((r) => r.data.data as Colleague[]),
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['shift-current'] }); qc.invalidateQueries({ queryKey: ['handovers'] }); qc.invalidateQueries({ queryKey: ['day-current'] }); };

  const startDay = useMutation({
    mutationFn: () => dayBookApi.start({}),
    onSuccess: () => { refresh(); toast({ title: 'Day started', description: 'Opening balance carried forward from the last close.', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const open = useMutation({
    mutationFn: () => shiftApi.open(opening!.cash === '' ? null : Number(opening!.cash), opening!.fromShiftId ?? undefined),
    onSuccess: () => { refresh(); setOpening(null); toast({ title: 'Shift started', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const close = useMutation({
    mutationFn: () => shiftApi.close(shift!.id, Number(closing!.counted), undefined,
      closing!.toId ? { handoverToId: closing!.toId, handoverAmount: closing!.amount === '' ? Number(closing!.counted) : Number(closing!.amount) } : undefined),
    onSuccess: (r) => { refresh(); qc.invalidateQueries({ queryKey: ['shifts'] }); setClosing(null); setResult(r.data.data); },
    onError: (e) => toastError(e),
  });
  const payExpense = useMutation({
    mutationFn: () => expenseApi.create({
      category: expense!.category.trim(), amount: Number(expense!.amount), mode: 'CASH',
      date: new Date().toLocaleDateString('en-CA'), description: expense!.description.trim() || null,
    }),
    onSuccess: () => { refresh(); setExpense(null); toast({ title: 'Expense recorded — taken out of the shift cash', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const acknowledge = useMutation({
    mutationFn: () => shiftApi.acknowledge(ack!.h.id, Number(ack!.received), ack!.notes || undefined),
    onSuccess: (r) => {
      refresh(); qc.invalidateQueries({ queryKey: ['shifts'] }); setAck(null);
      const d = r.data.data;
      toast({ title: d.status === 'ACKNOWLEDGED' ? 'Cash received — handover acknowledged' : `Recorded as disputed (${money(d.difference)})`, variant: d.status === 'ACKNOWLEDGED' ? 'success' : 'destructive' });
    },
    onError: (e) => toastError(e),
  });

  const pending = handovers?.pending ?? [];
  const available = handovers?.available ?? [];
  const ackMismatch = ack && ack.received !== '' && Math.abs(Number(ack.received) - ack.h.amount) >= 0.005;

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        {day && !day.open && !day.todayClosed && (
          <Button size="sm" variant="outline" className="gap-1.5 border-amber-300 text-amber-700" loading={startDay.isPending} onClick={() => startDay.mutate()}
            title={day.carriedForward ? `Opening balance ${money(day.carriedForward.amount)} (carried forward)` : undefined}>
            <Sunrise className="h-3.5 w-3.5" /> Start day
          </Button>
        )}
        {pending.map((h) => (
          <button key={h.id} onClick={() => setAck({ h, received: String(h.amount), notes: '' })}
            className="flex items-center gap-1.5 text-xs rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-900/20 px-2.5 py-1.5 font-medium text-amber-800 dark:text-amber-300 hover:bg-amber-100">
            <HandCoins className="h-3.5 w-3.5" /> <span className="hidden sm:inline">{h.fromName} handed you {money(h.amount)} — acknowledge</span><span className="sm:hidden">Ack {money(h.amount)}</span>
          </button>
        ))}
        {shift ? (
          <div className="flex items-center gap-2 text-xs rounded-lg border border-emerald-200 bg-emerald-50/70 dark:bg-emerald-900/20 px-2.5 py-1.5">
            <Wallet className="h-3.5 w-3.5 text-emerald-600" />
            <span className="hidden lg:inline">On shift · cash <b>{money(shift.running.expectedCash)}</b></span>
            <button className="flex items-center gap-0.5 text-muted-foreground hover:text-foreground" title="Pay an expense from the drawer" onClick={() => setExpense({ category: '', amount: '', description: '' })}><MinusCircle className="h-3.5 w-3.5" /><span className="hidden xl:inline">Expense</span></button>
            <button className="font-semibold text-primary hover:underline" onClick={() => setClosing({ counted: '', toId: '', amount: '' })}>End shift</button>
          </div>
        ) : (
          <Button size="sm" variant="outline" className="gap-1.5" onClick={() => setOpening(available[0] ? { cash: String(available[0].ackAmount ?? available[0].amount), fromShiftId: available[0].id } : { cash: '', fromShiftId: null })}>
            <LockOpen className="h-3.5 w-3.5" /> Start shift
          </Button>
        )}
      </div>

      <Dialog open={opening !== null} onClose={() => setOpening(null)} size="sm" title="Start shift" description="Count the cash in the drawer before the first bill.">
        {opening && (
          <div className="space-y-3">
            {available.length > 0 && (
              <div className="space-y-1.5 text-sm">
                <p className="text-muted-foreground">Start with cash handed over to you:</p>
                {available.map((h) => (
                  <label key={h.id} className="flex items-center gap-2 cursor-pointer">
                    <input type="radio" checked={opening.fromShiftId === h.id} onChange={() => setOpening({ cash: String(h.ackAmount ?? h.amount), fromShiftId: h.id })} />
                    <span>{money(h.ackAmount ?? h.amount)} from {h.fromName} <span className="text-xs text-muted-foreground">({formatDateTime(h.closedAt)})</span></span>
                  </label>
                ))}
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="radio" checked={!opening.fromShiftId} onChange={() => setOpening({ cash: '', fromShiftId: null })} />
                  <span>A new float</span>
                </label>
              </div>
            )}
            <Input label={`Opening cash (${symbol})`} type="number" min={0} inputMode="decimal" value={opening.cash} onChange={(e) => setOpening({ ...opening, cash: e.target.value })} autoFocus />
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setOpening(null)}>Cancel</Button><Button loading={open.isPending} disabled={opening.cash === '' || Number(opening.cash) < 0} onClick={() => open.mutate()}>Start shift</Button></div>
          </div>
        )}
      </Dialog>

      <Dialog open={closing !== null} onClose={() => setClosing(null)} size="sm" title="End shift & hand over" description="Count the cash in the drawer. The difference from what the system expects is recorded.">
        {shift && closing && (
          <div className="space-y-3 text-sm">
            <div className="space-y-1">
              {[['Opening cash', shift.openingCash], ['+ Cash sales', shift.running.cashSales], ['+ Credit collected in cash', shift.running.cashCollections], ['− Cash refunds', shift.running.cashRefunds], ['− Cash expenses', shift.running.cashExpenses]].map(([l, v]) => (
                <div key={l as string} className="flex justify-between"><span className="text-muted-foreground">{l}</span><span>{money(v as number)}</span></div>
              ))}
              <div className="flex justify-between font-semibold border-t border-border pt-1"><span>Cash to hand over</span><span>{money(shift.running.expectedCash)}</span></div>
              <div className="grid grid-cols-2 gap-x-3 gap-y-0.5 rounded-lg bg-muted/50 px-2.5 py-2 text-xs mt-2">
                <p className="col-span-2 font-medium">Not in the drawer — check against the bank / UPI app</p>
                <span className="text-muted-foreground">UPI received</span><span className="text-right">{money(shift.running.upiSales)}</span>
                <span className="text-muted-foreground">Card received</span><span className="text-right">{money(shift.running.cardSales)}</span>
                {shift.running.mixedSales > 0 && <><span className="text-muted-foreground">Older split bills</span><span className="text-right">{money(shift.running.mixedSales)}</span></>}
              </div>
            </div>
            <Input label={`Cash counted (${symbol})`} type="number" min={0} inputMode="decimal" value={closing.counted} onChange={(e) => setClosing({ ...closing, counted: e.target.value })} autoFocus />
            <Select label="Hand the cash over to" value={closing.toId} onChange={(e) => setClosing({ ...closing, toId: e.target.value })}
              options={[
                { value: '', label: 'No handover (cash stays in the drawer / safe)' },
                ...[...colleagues].sort((a, b) => (a.role === 'SALESMAN' ? 1 : 0) - (b.role === 'SALESMAN' ? 1 : 0)).map((c) => ({ value: c.id, label: c.role === 'SALESMAN' ? `${c.name} — next shift` : `${c.name} — ${ROLE[c.role] ?? c.role} (end of day)` })),
              ]} />
            {closing.toId && (
              <Input label={`Amount handed over (${symbol})`} type="number" min={0} inputMode="decimal" placeholder={closing.counted || '0'} value={closing.amount} onChange={(e) => setClosing({ ...closing, amount: e.target.value })} />
            )}
            {closing.toId && <p className="text-xs text-muted-foreground">They will be asked to count and acknowledge what they receive.</p>}
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setClosing(null)}>Cancel</Button><Button loading={close.isPending} disabled={closing.counted === ''} onClick={() => close.mutate()}><Lock className="h-3.5 w-3.5 mr-1" /> End shift</Button></div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!ack} onClose={() => setAck(null)} size="sm" title="Acknowledge cash received" description={ack ? `${ack.h.fromName} closed their till at ${formatDateTime(ack.h.closedAt)} and handed over ${money(ack.h.amount)}. Count it before you confirm.` : ''}>
        {ack && (
          <div className="space-y-3 text-sm">
            <Input label={`Cash you received (${symbol})`} type="number" min={0} inputMode="decimal" value={ack.received} onChange={(e) => setAck({ ...ack, received: e.target.value })} autoFocus />
            {ackMismatch && <p className="text-red-600">Differs by {money(Number(ack.received) - ack.h.amount)} — this will be recorded as disputed.</p>}
            <Input label={ackMismatch ? 'What happened? (required)' : 'Note (optional)'} value={ack.notes} onChange={(e) => setAck({ ...ack, notes: e.target.value })} />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setAck(null)}>Later</Button>
              <Button loading={acknowledge.isPending} disabled={ack.received === '' || (!!ackMismatch && !ack.notes.trim())} onClick={() => acknowledge.mutate()}>{ackMismatch ? 'Record difference' : 'Confirm received'}</Button>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={expense !== null} onClose={() => setExpense(null)} size="sm" title="Cash expense" description="Money paid out of the drawer during your shift (tea, courier, cleaning…). It is subtracted from the cash you hand over.">
        {expense && (
          <div className="space-y-3 text-sm">
            <Input label="What for" list="expense-cats" value={expense.category} onChange={(e) => setExpense({ ...expense, category: e.target.value })} autoFocus />
            <datalist id="expense-cats">{['Tea / snacks', 'Courier', 'Cleaning', 'Transport', 'Stationery', 'Miscellaneous'].map((c) => <option key={c} value={c} />)}</datalist>
            <Input label={`Amount (${symbol})`} type="number" min={0} inputMode="decimal" value={expense.amount} onChange={(e) => setExpense({ ...expense, amount: e.target.value })} />
            <Input label="Note (optional)" value={expense.description} onChange={(e) => setExpense({ ...expense, description: e.target.value })} />
            <div className="flex justify-end gap-2"><Button variant="outline" onClick={() => setExpense(null)}>Cancel</Button><Button loading={payExpense.isPending} disabled={!expense.category.trim() || !(Number(expense.amount) > 0)} onClick={() => payExpense.mutate()}>Record expense</Button></div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!result} onClose={() => setResult(null)} size="sm" title="Shift ended">
        {result && (
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span>Expected</span><b>{money(result.expectedCash)}</b></div>
            <div className="flex justify-between"><span>Counted</span><b>{money(result.countedCash)}</b></div>
            <div className={`flex justify-between text-base ${result.variance === 0 ? 'text-emerald-600' : 'text-red-600'}`}><span>{result.variance === 0 ? 'Matches' : result.variance > 0 ? 'Excess' : 'Short'}</span><b>{money(Math.abs(result.variance))}</b></div>
            {result.handover && <p className="text-muted-foreground">{money(result.handover.amount)} handed over to <b>{result.handover.to}</b> — waiting for them to acknowledge.</p>}
            <div className="flex justify-end pt-2"><Button onClick={() => setResult(null)}>Done</Button></div>
          </div>
        )}
      </Dialog>
    </>
  );
}
