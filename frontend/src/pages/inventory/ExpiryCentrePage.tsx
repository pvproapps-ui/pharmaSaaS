import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CalendarClock, AlertTriangle, ShieldAlert, Undo2, Trash2, Ban, CheckCircle2, Truck, PackageX, ArrowRightLeft, Download } from 'lucide-react';
import { expiryApi, inventoryApi, batchApi, purchaseApi, transferApi, exportApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDate } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { StatsCard } from '@/components/shared/StatsCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PageHeader, Panel, PillTabs, Th, Td, Empty, EstimateTag, toastError, newKey } from '@/components/shared/PageBits';

interface ExpiryBatch {
  id: string; batchNo: string; expiryDate: string; daysLeft: number; qty: number; status: string; statusReason: string | null;
  costValue: number; mrpValue: number; unitCost: number; salesPerDay: number; projectedUnsold: number;
  medicine: { id: string; productName: string; strength: string | null; category: string | null };
  supplier: { id: string; name: string } | null; purchase: { id: string; invoiceNo: string } | null;
  supplierReturn: { status: 'eligible' | 'lapsed' | 'unknown'; deadline: string | null };
}
interface Overview {
  horizon: number;
  totals: { atRiskCostValue: number; estimatedLossCost: number; expiredOnHandCost: number; returnPendingCount: number; returnPendingCost: number; supplierReturnEligibleCost: number };
  buckets: Record<string, { batches: number; units: number; costValue: number; mrpValue: number }>;
  bySupplier: { supplier: string; costValue: number; units: number }[];
  byCategory: { category: string; costValue: number; units: number }[];
  batches: ExpiryBatch[];
  transferSuggestions: { batchId: string; medicine: string; qty: number; daysLeft: number; toBranch: { id: string; name: string }; theirSalesPerDay: number }[];
  outcomes: { last12Months: { writtenOff: number; returnedToSupplier: number; transferred: number }; monthly: { month: string; writtenOff: number; returnedToSupplier: number; transferred: number }[]; basis: string };
  estimateNote: string;
}

const HORIZONS = [30, 60, 90, 180] as const;
const STATUS_LABEL: Record<string, string> = { ACTIVE: 'Sellable', QUARANTINED: 'Quarantined', RECALLED: 'Recalled', RETURN_PENDING: 'Return pending' };

type Tab = 'batches' | 'supplier' | 'category' | 'transfers' | 'outcomes';

export function ExpiryCentrePage() {
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const role = useAuthStore((s) => s.user?.role) || '';
  const isAdmin = role === 'BRANCH_ADMIN' || role === 'MASTER_ADMIN';
  const money = (v: number) => formatCurrency(v, symbol);
  const qc = useQueryClient();
  const [horizon, setHorizon] = useState<number>(90);
  const [tab, setTab] = useState<Tab>('batches');
  const [statusFor, setStatusFor] = useState<{ batch: ExpiryBatch; status: string } | null>(null);
  const [reason, setReason] = useState('');
  const [recallOpen, setRecallOpen] = useState(false);
  const [recall, setRecall] = useState({ batchNo: '', reason: '' });
  const [recallResult, setRecallResult] = useState<{ batches: number; unitsOnHand: number; soldTo: { qty: number; sale: { invoiceNo: string; createdAt: string; patientName: string | null; patientContact: string | null; customer: { name: string; contact: string | null } | null } }[] } | null>(null);

  const { data, isLoading } = useQuery({ queryKey: ['expiry-overview', horizon], queryFn: () => expiryApi.overview(horizon).then((r) => r.data.data as Overview) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['expiry-overview'] });
    qc.invalidateQueries({ queryKey: ['batches'] });
    qc.invalidateQueries({ queryKey: ['medicines'] });
  };

  const statusMut = useMutation({
    mutationFn: ({ id, status, why }: { id: string; status: string; why: string }) => inventoryApi.setBatchStatus(id, status, why),
    onSuccess: () => { refresh(); setStatusFor(null); setReason(''); toast({ title: 'Batch status updated', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const writeOff = useMutation({
    mutationFn: (b: ExpiryBatch) => batchApi.writeOff(b.id),
    onSuccess: () => { refresh(); toast({ title: 'Written off — recorded as an expiry loss', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const supplierReturn = useMutation({
    mutationFn: (b: ExpiryBatch) => purchaseApi.processReturn({ purchaseId: b.purchase!.id, items: [{ medicineId: b.medicine.id, qty: b.qty, batchId: b.id }] }),
    onSuccess: () => { refresh(); toast({ title: 'Returned to supplier — debit note created', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const transfer = useMutation({
    mutationFn: (s: Overview['transferSuggestions'][number]) => {
      const b = data!.batches.find((x) => x.id === s.batchId)!;
      return transferApi.create({ toBranchId: s.toBranch.id, items: [{ medicineId: b.medicine.id, batchId: b.id, qty: Math.min(s.qty, b.qty) }], notes: 'Near-expiry stock (Expiry Centre suggestion)' }, newKey());
    },
    onSuccess: () => { refresh(); toast({ title: 'Transfer dispatched — the other branch confirms on arrival', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const recallMut = useMutation({
    mutationFn: () => inventoryApi.recall(recall),
    onSuccess: (r) => { refresh(); setRecallResult(r.data.data); toast({ title: 'Batch blocked from sale', variant: 'success' }); },
    onError: (e) => toastError(e),
  });

  const download = async () => {
    try {
      const res = await exportApi.expiry();
      const url = URL.createObjectURL(res.data);
      Object.assign(document.createElement('a'), { href: url, download: 'expiry_report.xlsx' }).click();
      URL.revokeObjectURL(url);
    } catch (e) { toastError(e); }
  };

  const t = data?.totals;
  const name = (b: ExpiryBatch) => `${b.medicine.productName}${b.medicine.strength ? ` ${b.medicine.strength}` : ''}`;

  return (
    <div className="space-y-6 page-enter">
      <PageHeader
        icon={CalendarClock}
        title="Expiry Centre"
        subtitle="Stock at risk of expiring, what to do with it, and what was actually lost or recovered"
        actions={<>
          <Button variant="outline" className="gap-2" onClick={() => { setRecallOpen(true); setRecallResult(null); }}><ShieldAlert className="h-4 w-4" /> Recall a batch</Button>
          <Button variant="outline" className="gap-2" onClick={download}><Download className="h-4 w-4" /> Excel</Button>
        </>}
      />

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="text-muted-foreground">Look ahead:</span>
        <PillTabs value={String(horizon)} onChange={(v) => setHorizon(Number(v))} options={HORIZONS.map((h) => ({ value: String(h), label: `${h} days` }))} />
      </div>

      {t && (
        <div className="mobile-tiles grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatsCard title="Value at risk" value={money(t.atRiskCostValue)} subtitle={`At cost · next ${horizon} days`} icon={AlertTriangle} iconBg="bg-amber-100" iconColor="text-amber-600" />
          <StatsCard title="Estimated loss" value={money(t.estimatedLossCost)} subtitle="Forecast, not recorded" icon={PackageX} iconBg="bg-red-100" iconColor="text-red-600" />
          <StatsCard title="Returnable" value={money(t.supplierReturnEligibleCost)} subtitle="Within supplier window" icon={Undo2} iconBg="bg-emerald-100" iconColor="text-emerald-600" />
          <StatsCard title="Return pending" value={`${t.returnPendingCount} batches`} subtitle={money(t.returnPendingCost)} icon={Truck} iconBg="bg-blue-100" iconColor="text-blue-600" />
        </div>
      )}
      {data && <p className="text-xs text-muted-foreground -mt-3"><EstimateTag /> {data.estimateNote}</p>}

      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          {[['expired', 'Expired'], ['d30', '≤ 30 days'], ['d60', '31–60 days'], ['d90', '61–90 days'], ['d180', '91–180 days']].map(([k, label]) => {
            const b = data.buckets[k];
            return (
              <div key={k} className={`rounded-xl border p-3 ${k === 'expired' ? 'border-red-200 bg-red-50/60' : k === 'd30' ? 'border-amber-200 bg-amber-50/60' : 'border-border bg-card'}`}>
                <p className="text-xs font-semibold text-muted-foreground">{label}</p>
                <p className="text-lg font-bold">{money(b?.costValue ?? 0)}</p>
                <p className="text-xs text-muted-foreground">{b?.batches ?? 0} batches · {b?.units ?? 0} units</p>
              </div>
            );
          })}
        </div>
      )}

      <PillTabs<Tab> value={tab} onChange={setTab} options={[
        { value: 'batches', label: 'Batches', count: data?.batches.length },
        { value: 'supplier', label: 'By supplier' },
        { value: 'category', label: 'By category' },
        { value: 'transfers', label: 'Transfer suggestions', count: data?.transferSuggestions.length },
        { value: 'outcomes', label: 'Losses & recoveries' },
      ]} />

      {isLoading && <Empty>Loading…</Empty>}

      {data && tab === 'batches' && (
        <Panel>
          {data.batches.length === 0 ? <Empty>Nothing expires in the next {horizon} days. 🎉</Empty> : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm table-sticky-actions">
                <thead className="bg-muted/50"><tr>
                  <Th>Medicine / batch</Th><Th>Expiry</Th><Th right>Qty</Th><Th right>Cost value</Th><Th right>Sells/day</Th><Th right>Likely unsold<EstimateTag title="est." /></Th><Th>Supplier return</Th><Th center>Status</Th><Th center>Action</Th>
                </tr></thead>
                <tbody className="divide-y divide-border">
                  {data.batches.map((b) => (
                    <tr key={b.id} className={b.daysLeft < 0 ? 'bg-red-50/50' : b.daysLeft <= 30 ? 'bg-amber-50/40' : ''}>
                      <Td><p className="font-medium">{name(b)}</p><p className="text-xs text-muted-foreground font-mono">{b.batchNo}{b.purchase ? ` · bill ${b.purchase.invoiceNo}` : ''}</p></Td>
                      <Td><p>{formatDate(b.expiryDate)}</p><p className={`text-xs font-semibold ${b.daysLeft < 0 ? 'text-red-600' : b.daysLeft <= 30 ? 'text-amber-600' : 'text-muted-foreground'}`}>{b.daysLeft < 0 ? `expired ${-b.daysLeft}d ago` : `${b.daysLeft} days left`}</p></Td>
                      <Td right>{b.qty}</Td>
                      <Td right>{money(b.costValue)}</Td>
                      <Td right>{b.salesPerDay || '—'}</Td>
                      <Td right className={b.projectedUnsold > 0 ? 'text-red-600 font-semibold' : ''}>{b.projectedUnsold}</Td>
                      <Td>
                        {b.supplierReturn.status === 'eligible' && <Badge variant="success">Until {formatDate(b.supplierReturn.deadline)}</Badge>}
                        {b.supplierReturn.status === 'lapsed' && <Badge variant="destructive">Window passed</Badge>}
                        {b.supplierReturn.status === 'unknown' && <span className="text-xs text-muted-foreground">{b.supplier ? 'Set return days on supplier' : 'No supplier'}</span>}
                      </Td>
                      <Td center><Badge variant={b.status === 'ACTIVE' ? 'success' : b.status === 'RECALLED' ? 'destructive' : 'warning'} title={b.statusReason ?? undefined}>{STATUS_LABEL[b.status]}</Badge></Td>
                      <Td center className="whitespace-nowrap">
                        <div className="flex items-center justify-center gap-1">
                          {b.status === 'ACTIVE' && b.daysLeft >= 0 && (
                            <button title="Quarantine (stop selling)" className="p-1 hover:text-amber-600" onClick={() => setStatusFor({ batch: b, status: 'QUARANTINED' })}><Ban className="h-4 w-4" /></button>
                          )}
                          {b.status !== 'ACTIVE' && (b.status !== 'RECALLED' || isAdmin) && (
                            <button title="Release back to sale" className="p-1 hover:text-emerald-600" onClick={() => statusMut.mutate({ id: b.id, status: 'ACTIVE', why: 'Released' })}><CheckCircle2 className="h-4 w-4" /></button>
                          )}
                          {b.status !== 'RETURN_PENDING' && b.supplierReturn.status !== 'lapsed' && (
                            <button title="Mark for return to supplier" className="p-1 hover:text-blue-600" onClick={() => setStatusFor({ batch: b, status: 'RETURN_PENDING' })}><Truck className="h-4 w-4" /></button>
                          )}
                          {b.purchase && (
                            <button title={`Return to ${b.supplier?.name ?? 'supplier'} now (debit note)`} className="p-1 hover:text-primary"
                              onClick={() => { if (confirm(`Return ${b.qty} units of ${name(b)} batch ${b.batchNo} to ${b.supplier?.name ?? 'the supplier'}?`)) supplierReturn.mutate(b); }}>
                              <Undo2 className="h-4 w-4" />
                            </button>
                          )}
                          <button title="Write off (recorded loss)" className="p-1 hover:text-destructive"
                            onClick={() => { if (confirm(`Write off ${b.qty} units of batch ${b.batchNo}? This is recorded as a loss of ${money(b.costValue)}.`)) writeOff.mutate(b); }}>
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </Td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      )}

      {data && (tab === 'supplier' || tab === 'category') && (
        <Panel>
          {(tab === 'supplier' ? data.bySupplier : data.byCategory).length === 0 ? <Empty>No stock at risk.</Empty> : (
            <table className="w-full text-sm">
              <thead className="bg-muted/50"><tr><Th>{tab === 'supplier' ? 'Supplier' : 'Category'}</Th><Th right>Units</Th><Th right>Cost value at risk</Th></tr></thead>
              <tbody className="divide-y divide-border">
                {(tab === 'supplier' ? data.bySupplier.map((r) => ({ k: r.supplier, ...r })) : data.byCategory.map((r) => ({ k: r.category, ...r }))).map((r) => (
                  <tr key={r.k}><Td>{r.k}</Td><Td right>{r.units}</Td><Td right>{money(r.costValue)}</Td></tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      {data && tab === 'transfers' && (
        <Panel subtitle="Your other branches that sell the same product faster. Only shown for branches of your own organisation.">
          {data.transferSuggestions.length === 0 ? <Empty>No suggestions. They appear when another branch of yours sells a near-expiry product faster than this branch.</Empty> : (
            <table className="w-full text-sm">
              <thead className="bg-muted/50"><tr><Th>Medicine</Th><Th right>Days left</Th><Th right>Suggested qty<EstimateTag title="est." /></Th><Th>Send to</Th><Th right>They sell/day</Th><Th center>Action</Th></tr></thead>
              <tbody className="divide-y divide-border">
                {data.transferSuggestions.map((s) => (
                  <tr key={s.batchId}>
                    <Td>{s.medicine}</Td><Td right>{s.daysLeft}</Td><Td right>{s.qty}</Td><Td>{s.toBranch.name}</Td><Td right>{s.theirSalesPerDay}</Td>
                    <Td center><Button size="sm" variant="outline" className="gap-1" loading={transfer.isPending}
                      onClick={() => { if (confirm(`Send ${s.qty} × ${s.medicine} to ${s.toBranch.name}?`)) transfer.mutate(s); }}><ArrowRightLeft className="h-3.5 w-3.5" /> Send</Button></Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      {data && tab === 'outcomes' && (
        <Panel subtitle={data.outcomes.basis}>
          <div className="grid grid-cols-3 gap-3 p-4">
            <div><p className="text-xs text-muted-foreground">Written off (12 months)</p><p className="text-lg font-bold text-red-600">{money(data.outcomes.last12Months.writtenOff)}</p></div>
            <div><p className="text-xs text-muted-foreground">Returned to suppliers</p><p className="text-lg font-bold text-emerald-600">{money(data.outcomes.last12Months.returnedToSupplier)}</p></div>
            <div><p className="text-xs text-muted-foreground">Sent to other branches</p><p className="text-lg font-bold text-emerald-600">{money(data.outcomes.last12Months.transferred)}</p></div>
          </div>
          {data.outcomes.monthly.length > 0 && (
            <table className="w-full text-sm border-t border-border">
              <thead className="bg-muted/50"><tr><Th>Month</Th><Th right>Written off</Th><Th right>Returned</Th><Th right>Transferred</Th></tr></thead>
              <tbody className="divide-y divide-border">
                {data.outcomes.monthly.map((m) => <tr key={m.month}><Td>{m.month}</Td><Td right>{money(m.writtenOff)}</Td><Td right>{money(m.returnedToSupplier)}</Td><Td right>{money(m.transferred)}</Td></tr>)}
              </tbody>
            </table>
          )}
        </Panel>
      )}

      <Dialog open={!!statusFor} onClose={() => setStatusFor(null)} title={statusFor?.status === 'QUARANTINED' ? 'Quarantine batch' : 'Mark for supplier return'}
        description={statusFor ? `${name(statusFor.batch)} · batch ${statusFor.batch.batchNo} · ${statusFor.batch.qty} units. It will not be sold until released.` : ''}>
        <div className="space-y-3">
          <Input label="Reason" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={statusFor?.status === 'QUARANTINED' ? 'e.g. damaged carton, under inspection' : 'e.g. return with next order'} autoFocus />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setStatusFor(null)}>Cancel</Button>
            <Button loading={statusMut.isPending} disabled={reason.trim().length < 3} onClick={() => statusFor && statusMut.mutate({ id: statusFor.batch.id, status: statusFor.status, why: reason })}>Confirm</Button>
          </div>
        </div>
      </Dialog>

      <Dialog open={recallOpen} onClose={() => setRecallOpen(false)} size="lg" title="Recall a batch" description="Blocks every batch with this number from sale and lists the invoices it was sold on, so customers can be contacted.">
        {recallResult ? (
          <div className="space-y-3 text-sm">
            <p><b>{recallResult.batches}</b> batch row(s) blocked · <b>{recallResult.unitsOnHand}</b> units on hand.</p>
            {recallResult.soldTo.length === 0 ? <p className="text-muted-foreground">No units from this batch were sold.</p> : (
              <div className="max-h-72 overflow-y-auto border border-border rounded-lg">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50"><tr><Th>Invoice</Th><Th>Date</Th><Th>Customer / patient</Th><Th>Contact</Th><Th right>Qty</Th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {recallResult.soldTo.map((s, i) => (
                      <tr key={i}><Td>{s.sale.invoiceNo}</Td><Td>{formatDate(s.sale.createdAt)}</Td><Td>{s.sale.customer?.name ?? s.sale.patientName ?? 'Walk-in'}</Td><Td>{s.sale.customer?.contact ?? s.sale.patientContact ?? '—'}</Td><Td right>{s.qty}</Td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="flex justify-end"><Button onClick={() => setRecallOpen(false)}>Done</Button></div>
          </div>
        ) : (
          <div className="space-y-3">
            <Input label="Batch number" value={recall.batchNo} onChange={(e) => setRecall({ ...recall, batchNo: e.target.value })} autoFocus />
            <Input label="Reason / recall notice" value={recall.reason} onChange={(e) => setRecall({ ...recall, reason: e.target.value })} placeholder="e.g. CDSCO NSQ alert, manufacturer letter no." />
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setRecallOpen(false)}>Cancel</Button>
              <Button variant="destructive" loading={recallMut.isPending} disabled={!recall.batchNo.trim() || recall.reason.trim().length < 3} onClick={() => recallMut.mutate()}>Block batch</Button>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
}
