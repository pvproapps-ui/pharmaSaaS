import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Repeat, BellRing, BellOff } from 'lucide-react';
import { crmApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDate } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { PillTabs, Th, Td, Empty, toastError } from '@/components/shared/PageBits';

interface History {
  customer: { id: string; name: string; contact: string | null; whatsappOptIn: boolean; smsOptIn: boolean; marketingOptIn: boolean; consentUpdatedAt: string | null; consentSource: string | null; loyaltyPoints: number };
  sales: { id: string; invoiceNo: string; createdAt: string; totalAmount: number; dueAmount: number; status: string; details: { qty: number; medicineId: string; medicine: { productName: string; strength: string | null } }[] }[];
  loyalty: { id: string; type: string; points: number; note: string | null; createdAt: string }[];
  messages: { id: string; purpose: string; status: string; createdAt: string; body: string }[];
  reminders: { id: string; medicineId: string; intervalDays: number; nextDueAt: string }[];
  regulars: { medicineId: string; name: string; times: number; lastQty: number; lastAt: string }[];
}
type Tab = 'consent' | 'history' | 'loyalty' | 'reminders';

/** Customer CRM view: consent, purchase history (managers), loyalty and refill reminders */
export function CustomerProfileModal({ customerId, onClose }: { customerId: string | null; onClose: () => void }) {
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [tab, setTab] = useState<Tab>('consent');
  const [source, setSource] = useState('Verbal at counter');
  const { data, isLoading, error } = useQuery({
    queryKey: ['customer-history', customerId], enabled: !!customerId, retry: false,
    queryFn: () => crmApi.history(customerId!).then((r) => r.data.data as History),
  });
  const refresh = () => { qc.invalidateQueries({ queryKey: ['customer-history', customerId] }); qc.invalidateQueries({ queryKey: ['customers'] }); };
  const consent = useMutation({
    mutationFn: (patch: Partial<Pick<History['customer'], 'whatsappOptIn' | 'smsOptIn' | 'marketingOptIn'>>) => crmApi.setConsent(customerId!, { ...patch, source }),
    onSuccess: () => { refresh(); toast({ title: 'Consent recorded', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const remind = useMutation({
    mutationFn: (r: { medicineId: string; intervalDays: number }) => crmApi.createRefill({ customerId: customerId!, ...r }),
    onSuccess: () => { refresh(); toast({ title: 'Refill reminder set', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const stop = useMutation({ mutationFn: (id: string) => crmApi.stopRefill(id), onSuccess: refresh, onError: (e) => toastError(e) });

  const c = data?.customer;
  const forbidden = (error as { response?: { status?: number } } | null)?.response?.status === 403;
  const canMessage = !!c && (c.whatsappOptIn || c.smsOptIn);

  return (
    <Dialog open={!!customerId} onClose={onClose} size="xl" title={c ? c.name : 'Customer'} description={c ? `${c.contact ?? 'No phone'} · ${c.loyaltyPoints} loyalty points` : undefined}>
      {forbidden ? <Empty>Customer history is available to managers and admins.</Empty> : isLoading || !c ? <Empty>Loading…</Empty> : (
        <div className="space-y-4">
          <PillTabs<Tab> value={tab} onChange={setTab} options={[{ value: 'consent', label: 'Consent' }, { value: 'history', label: 'Purchases', count: data.sales.length }, { value: 'loyalty', label: 'Loyalty' }, { value: 'reminders', label: 'Reminders', count: data.reminders.length }]} />

          {tab === 'consent' && (
            <div className="space-y-3 text-sm">
              <p className="text-muted-foreground">Record what the customer agreed to. Reminders and offers are only prepared for customers who opted in, and they can say STOP any time.</p>
              {([['whatsappOptIn', 'WhatsApp messages (bills, reminders)'], ['smsOptIn', 'SMS messages'], ['marketingOptIn', 'Offers and promotions']] as const).map(([k, label]) => (
                <label key={k} className="flex items-center gap-3 rounded-xl border border-border p-3">
                  <input type="checkbox" checked={c[k]} disabled={consent.isPending} onChange={(e) => consent.mutate({ [k]: e.target.checked })} />
                  <span className="flex-1">{label}</span>
                  <Badge variant={c[k] ? 'success' : 'secondary'}>{c[k] ? 'agreed' : 'no'}</Badge>
                </label>
              ))}
              <label className="block"><span className="text-xs text-muted-foreground">How consent was given (saved with each change)</span>
                <input value={source} onChange={(e) => setSource(e.target.value)} className="mt-1 w-full h-9 rounded-lg border border-input bg-background px-3" /></label>
              {c.consentUpdatedAt && <p className="text-xs text-muted-foreground">Last updated {formatDate(c.consentUpdatedAt)} · {c.consentSource}</p>}
            </div>
          )}

          {tab === 'history' && (
            data.sales.length === 0 ? <Empty>No purchases yet.</Empty> : (
              <div className="max-h-[50vh] overflow-y-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 sticky top-0"><tr><Th>Invoice</Th><Th>Items</Th><Th right>Amount</Th><Th center>Action</Th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {data.sales.map((s) => (
                      <tr key={s.id} className={s.status === 'CANCELLED' ? 'opacity-50' : ''}>
                        <Td><p className="font-medium">{s.invoiceNo.split('/').pop()}</p><p className="text-xs text-muted-foreground">{formatDate(s.createdAt)}</p></Td>
                        <Td className="text-xs">{s.details.map((d) => `${d.medicine.productName}${d.medicine.strength ? ` ${d.medicine.strength}` : ''} × ${d.qty}`).join(', ')}</Td>
                        <Td right>{formatCurrency(s.totalAmount, symbol)}{s.dueAmount > 0 && <p className="text-xs text-red-600">due {formatCurrency(s.dueAmount, symbol)}</p>}</Td>
                        <Td center>{s.status === 'COMPLETED' && <Button size="sm" variant="outline" className="gap-1" onClick={() => { onClose(); navigate(`/sales/new?repeat=${s.id}`); }}><Repeat className="h-3.5 w-3.5" /> Repeat</Button>}</Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )
          )}

          {tab === 'loyalty' && (
            <div className="space-y-2">
              <p className="text-2xl font-bold">{c.loyaltyPoints} points</p>
              {data.loyalty.length === 0 ? <Empty>No loyalty activity. Points are earned only when loyalty is switched on in Settings.</Empty> : (
                <table className="w-full text-sm"><tbody className="divide-y divide-border">
                  {data.loyalty.map((l) => <tr key={l.id}><Td className="text-xs">{formatDate(l.createdAt)}</Td><Td>{l.type.toLowerCase()}{l.note ? ` · ${l.note}` : ''}</Td><Td right className={l.points < 0 ? 'text-red-600' : 'text-emerald-600'}>{l.points > 0 ? `+${l.points}` : l.points}</Td></tr>)}
                </tbody></table>
              )}
            </div>
          )}

          {tab === 'reminders' && (
            <div className="space-y-3 text-sm">
              {!canMessage && <p className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-amber-900">Record WhatsApp or SMS consent first — reminders are only for customers who agreed.</p>}
              {data.reminders.map((r) => {
                const name = data.regulars.find((x) => x.medicineId === r.medicineId)?.name ?? 'Medicine';
                return (
                  <div key={r.id} className="flex items-center gap-2 rounded-xl border border-border p-3">
                    <BellRing className="h-4 w-4 text-primary" /><span className="flex-1">{name} · every {r.intervalDays} days · next {formatDate(r.nextDueAt)}</span>
                    <Button size="sm" variant="ghost" className="gap-1" onClick={() => stop.mutate(r.id)}><BellOff className="h-3.5 w-3.5" /> Stop</Button>
                  </div>
                );
              })}
              <p className="font-medium pt-2">Bought regularly</p>
              {data.regulars.length === 0 ? <p className="text-muted-foreground">Nothing bought twice yet.</p> : data.regulars.map((g) => (
                <div key={g.medicineId} className="flex flex-wrap items-center gap-2 rounded-xl border border-border p-3">
                  <span className="flex-1">{g.name} <span className="text-muted-foreground">· {g.times} times, last {formatDate(g.lastAt)}</span></span>
                  {[15, 30].map((d) => (
                    <Button key={d} size="sm" variant="outline" disabled={!canMessage || data.reminders.some((r) => r.medicineId === g.medicineId)} onClick={() => remind.mutate({ medicineId: g.medicineId, intervalDays: d })}>Remind every {d} days</Button>
                  ))}
                </div>
              ))}
              <p className="text-xs text-muted-foreground">Reminders are a courtesy message only — they never suggest doses or treatment.</p>
            </div>
          )}
        </div>
      )}
    </Dialog>
  );
}
