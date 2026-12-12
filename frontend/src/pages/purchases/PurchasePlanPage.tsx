import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Brain, ClipboardList, TrendingDown, AlertTriangle, Info } from 'lucide-react';
import { planningApi, purchaseOrderApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { StatsCard } from '@/components/shared/StatsCard';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader, Panel, PillTabs, Th, Td, Empty, EstimateTag, toastError } from '@/components/shared/PageBits';

interface PlanLine {
  medicineId: string; name: string; supplier: { id: string; name: string } | null; leadTimeDays: number; leadTimeKnown: boolean;
  saleable: number; onOrder: number; sold90: number; ratePerDay: number | null; confidence: string; warnings: string[];
  daysOfCover: number | null; suggestedQty: number; basis: string; unitCost: number; lineCost: number; stockOutInDays: number | null; withinBudget: boolean;
}
interface Plan {
  settings: { budget: number | null; safetyDays: number; coverDays: number; defaultLeadTimeDays: number; historyWindowDays: number };
  totals: { lines: number; totalCost: number; withinBudgetCost: number; atRiskOfStockOut: number; insufficientHistory: number };
  groups: { supplier: { id: string; name: string } | null; lines: PlanLine[]; total: number }[];
  deadStock: { medicineId: string; name: string; instock: number; costValue: number }[];
  slowMoving: { medicineId: string; name: string; instock: number; ratePerDay: number; daysOfCover: number; costValue: number }[];
  overstock: { medicineId: string; name: string; instock: number; ratePerDay: number; daysOfCover: number; costValue: number }[];
  note: string;
}

const CONF: Record<string, 'success' | 'default' | 'warning' | 'secondary'> = { high: 'success', medium: 'default', low: 'warning', insufficient: 'secondary' };
type Tab = 'order' | 'dead' | 'slow' | 'over';

export function PurchasePlanPage() {
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const money = (v: number) => formatCurrency(v, symbol);
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [budgetText, setBudgetText] = useState('');
  const [budget, setBudget] = useState<number | null>(null);
  const [tab, setTab] = useState<Tab>('order');
  const [qty, setQty] = useState<Record<string, number>>({});
  const [picked, setPicked] = useState<Record<string, boolean>>({});

  const { data, isLoading } = useQuery({ queryKey: ['purchase-plan', budget], queryFn: () => planningApi.get(budget).then((r) => r.data.data as Plan) });

  // Default selection: what the budget covers, at the suggested quantity
  useEffect(() => {
    if (!data) return;
    const q: Record<string, number> = {}; const p: Record<string, boolean> = {};
    data.groups.forEach((g) => g.lines.forEach((l) => { q[l.medicineId] = l.suggestedQty; p[l.medicineId] = l.withinBudget; }));
    setQty(q); setPicked(p);
    if (budget == null && data.settings.budget != null) setBudgetText(String(data.settings.budget));
  }, [data, budget]);

  const selectedCost = useMemo(() => (data?.groups ?? []).flatMap((g) => g.lines).filter((l) => picked[l.medicineId]).reduce((s, l) => s + (qty[l.medicineId] ?? 0) * l.unitCost, 0), [data, qty, picked]);

  const approve = useMutation({
    mutationFn: async () => {
      const made: string[] = [];
      for (const g of data!.groups) {
        if (!g.supplier) continue;
        const items = g.lines.filter((l) => picked[l.medicineId] && (qty[l.medicineId] ?? 0) > 0).map((l) => ({ medicineId: l.medicineId, qty: qty[l.medicineId], estimatedPrice: l.unitCost }));
        if (!items.length) continue;
        const r = await purchaseOrderApi.create({ supplierId: g.supplier.id, items, notes: 'From purchase plan (reviewed)' });
        made.push(r.data.data.poNo);
      }
      return made;
    },
    onSuccess: (made) => {
      qc.invalidateQueries({ queryKey: ['purchase-plan'] });
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      if (!made.length) { toast({ title: 'Nothing selected with a supplier' }); return; }
      toast({ title: `${made.length} draft purchase order(s) created`, description: 'Review and mark them as sent from Purchase Orders.', variant: 'success' });
      navigate('/purchases/orders');
    },
    onError: (e) => toastError(e),
  });

  const noSupplier = data?.groups.find((g) => !g.supplier);

  return (
    <div className="space-y-6 page-enter">
      <PageHeader icon={Brain} title="Purchase Plan" subtitle="What to reorder, based on your own sales history, stock on hand and orders already placed" />

      {data && (
        <div className="mobile-tiles grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatsCard title="To reorder" value={data.totals.lines} subtitle={`${data.totals.atRiskOfStockOut} out within 7 days`} icon={AlertTriangle} iconBg="bg-amber-100" iconColor="text-amber-600" />
          <StatsCard title="Selected" value={money(selectedCost)} subtitle={`Full plan ${money(data.totals.totalCost)}`} icon={ClipboardList} />
          <StatsCard title="Dead stock" value={money(data.deadStock.reduce((s, d) => s + d.costValue, 0))} subtitle={`${data.deadStock.length} items, no sale 90d`} icon={TrendingDown} iconBg="bg-red-100" iconColor="text-red-600" />
          <StatsCard title="New / rare items" value={data.totals.insufficientHistory} subtitle="Too little history" icon={Info} iconBg="bg-slate-100" iconColor="text-slate-600" />
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <div className="w-48"><Input label={`Budget for this order (${symbol})`} type="number" min={0} value={budgetText} onChange={(e) => setBudgetText(e.target.value)} placeholder="No limit" /></div>
        <Button variant="outline" onClick={() => setBudget(budgetText === '' ? null : Number(budgetText))}>Apply</Button>
        {data && <p className="text-xs text-muted-foreground pb-2">Cover {data.settings.coverDays} days + {data.settings.safetyDays} safety days + supplier lead time (default {data.settings.defaultLeadTimeDays}). Change in Settings.</p>}
      </div>

      {data && <p className="text-xs text-muted-foreground -mt-3"><EstimateTag title="Forecast" /> {data.note}</p>}

      <PillTabs<Tab> value={tab} onChange={setTab} options={[
        { value: 'order', label: 'Reorder', count: data?.totals.lines },
        { value: 'dead', label: 'Dead stock', count: data?.deadStock.length },
        { value: 'slow', label: 'Slow moving', count: data?.slowMoving.length },
        { value: 'over', label: 'Overstock', count: data?.overstock.length },
      ]} />

      {isLoading && <Empty>Working out the plan…</Empty>}

      {data && tab === 'order' && (
        <>
          {data.groups.length === 0 && <Panel><Empty>Nothing needs reordering right now.</Empty></Panel>}
          {data.groups.map((g) => (
            <Panel key={g.supplier?.id ?? 'none'} title={g.supplier?.name ?? 'No supplier on record'}
              subtitle={g.supplier ? `Within budget: ${money(g.total)}` : 'Set a supplier on these medicines (or buy them once) to include them in an order'}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50"><tr>
                    <Th /><Th>Medicine</Th><Th right>Saleable</Th><Th right>On order</Th><Th right>Sold 90d</Th><Th right>Per day<EstimateTag title="fcst" /></Th><Th right>Runs out in</Th><Th>Confidence</Th><Th right>Order qty</Th><Th right>Cost</Th>
                  </tr></thead>
                  <tbody className="divide-y divide-border">
                    {g.lines.map((l) => (
                      <tr key={l.medicineId} className={!l.withinBudget ? 'opacity-60' : ''}>
                        <Td><input type="checkbox" aria-label={`Include ${l.name}`} checked={!!picked[l.medicineId]} disabled={!g.supplier} onChange={(e) => setPicked({ ...picked, [l.medicineId]: e.target.checked })} /></Td>
                        <Td><p className="font-medium">{l.name}</p>{l.warnings.length > 0 && <p className="text-xs text-amber-600">{l.warnings.join(' · ')}</p>}{!l.withinBudget && <p className="text-xs text-muted-foreground">Beyond budget</p>}</Td>
                        <Td right>{l.saleable}</Td><Td right>{l.onOrder || '—'}</Td><Td right>{l.sold90}</Td>
                        <Td right>{l.ratePerDay ?? '—'}</Td>
                        <Td right className={l.stockOutInDays != null && l.stockOutInDays <= 7 ? 'text-red-600 font-semibold' : ''}>{l.stockOutInDays != null ? `${l.stockOutInDays} d` : '—'}</Td>
                        <Td><Badge variant={CONF[l.confidence]}>{l.basis === 'reorder-level' ? 'your reorder level' : l.confidence}</Badge></Td>
                        <Td right><input type="number" min={0} aria-label={`Order quantity for ${l.name}`} value={qty[l.medicineId] ?? 0}
                          onChange={(e) => setQty({ ...qty, [l.medicineId]: Math.max(0, Math.floor(Number(e.target.value) || 0)) })}
                          className="w-20 h-8 rounded-md border border-input bg-background px-2 text-right" /></Td>
                        <Td right>{money((qty[l.medicineId] ?? 0) * l.unitCost)}</Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Panel>
          ))}
          {data.groups.length > 0 && (
            <div className="flex flex-wrap items-center justify-end gap-3">
              {noSupplier && <p className="text-xs text-muted-foreground">{noSupplier.lines.length} line(s) without a supplier are not included.</p>}
              <p className="text-sm">Selected: <b>{money(selectedCost)}</b>{budget != null && selectedCost > budget && <span className="text-red-600"> · over budget</span>}</p>
              <Button loading={approve.isPending} onClick={() => approve.mutate()}>Create draft purchase orders</Button>
            </div>
          )}
        </>
      )}

      {data && tab !== 'order' && (
        <Panel subtitle={tab === 'dead' ? 'In stock, not sold in 90 days. Consider returning to the supplier or offering it.' : tab === 'slow' ? 'More than 180 days of stock at the current sales rate.' : `More than ${data.settings.coverDays * 3} days of stock — money tied up on the shelf.`}>
          {(tab === 'dead' ? data.deadStock : tab === 'slow' ? data.slowMoving : data.overstock).length === 0 ? <Empty>None. 👍</Empty> : (
            <table className="w-full text-sm">
              <thead className="bg-muted/50"><tr><Th>Medicine</Th><Th right>In stock</Th>{tab !== 'dead' && <><Th right>Sells/day</Th><Th right>Days of stock</Th></>}<Th right>Value at cost</Th></tr></thead>
              <tbody className="divide-y divide-border">
                {(tab === 'dead' ? data.deadStock : tab === 'slow' ? data.slowMoving : data.overstock).map((r: { medicineId: string; name: string; instock: number; costValue: number; ratePerDay?: number; daysOfCover?: number }) => (
                  <tr key={r.medicineId}>
                    <Td>{r.name}</Td><Td right>{r.instock}</Td>
                    {tab !== 'dead' && <><Td right>{r.ratePerDay}</Td><Td right>{r.daysOfCover}</Td></>}
                    <Td right>{money(r.costValue)}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Panel>
      )}
    </div>
  );
}
