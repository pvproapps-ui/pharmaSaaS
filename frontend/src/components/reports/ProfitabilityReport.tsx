import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { analyticsApi } from '@/api';
import { formatCurrency } from '@/lib/utils';
import { Panel, PillTabs, Th, Td, Empty } from '@/components/shared/PageBits';

type By = 'product' | 'category' | 'manufacturer' | 'supplier' | 'type' | 'composition';
interface Row { key: string; label: string; qtySold: number; qtyReturned: number; revenue: number; cogs: number; discount: number; grossProfit: number; marginPercent: number | null; invoices: number }

/** Gross profit by product / category / brand / supplier, net of GST and returns */
export function ProfitabilityReport({ from, to, symbol }: { from: string; to: string; symbol: string }) {
  const [by, setBy] = useState<By>('product');
  const [sort, setSort] = useState<'grossProfit' | 'marginPercent' | 'revenue'>('grossProfit');
  const [low, setLow] = useState(false);
  const money = (v: number) => formatCurrency(v, symbol);
  const { data, isLoading } = useQuery({
    queryKey: ['profitability', by, from, to],
    queryFn: () => analyticsApi.profitability({ by, from: from || undefined, to: to || undefined }).then((r) => r.data.data as { rows: Row[]; total: { revenue: number; cogs: number; grossProfit: number; marginPercent: number | null }; basis: string }),
  });
  const rows = [...(data?.rows ?? [])]
    .filter((r) => !low || (r.marginPercent != null && r.marginPercent < 10))
    .sort((a, b) => (sort === 'marginPercent' ? (a.marginPercent ?? -999) - (b.marginPercent ?? -999) : b[sort] - a[sort]));

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <PillTabs<By> value={by} onChange={setBy} options={[{ value: 'product', label: 'Product' }, { value: 'category', label: 'Category' }, { value: 'manufacturer', label: 'Brand / manufacturer' }, { value: 'supplier', label: 'Supplier' }, { value: 'type', label: 'Generic vs Branded' }, { value: 'composition', label: 'Composition' }]} />
        <select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
          <option value="grossProfit">Most profit first</option><option value="revenue">Highest sales first</option><option value="marginPercent">Lowest margin first</option>
        </select>
        <label className="text-sm flex items-center gap-2"><input type="checkbox" checked={low} onChange={(e) => setLow(e.target.checked)} /> Only margin below 10%</label>
      </div>
      {data && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[['Revenue (excl. GST)', money(data.total.revenue)], ['Cost of goods', money(data.total.cogs)], ['Gross profit', money(data.total.grossProfit)], ['Margin', data.total.marginPercent != null ? `${data.total.marginPercent}%` : '—']].map(([l, v]) => (
            <div key={l} className="rounded-xl border border-border bg-card p-3"><p className="text-xs text-muted-foreground">{l}</p><p className="text-lg font-bold">{v}</p></div>
          ))}
        </div>
      )}
      <Panel subtitle={data?.basis}>
        {isLoading ? <Empty>Loading…</Empty> : !rows.length ? <Empty>No sales in this period.</Empty> : (
          <div className="overflow-x-auto max-h-[65vh]">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 sticky top-0"><tr><Th>{by === 'product' ? 'Medicine' : by === 'type' ? 'Type' : by[0].toUpperCase() + by.slice(1)}</Th><Th right>Sold</Th><Th right>Returned</Th><Th right>Revenue</Th><Th right>Cost</Th><Th right>Discount</Th><Th right>Gross profit</Th><Th right>Margin</Th></tr></thead>
              <tbody className="divide-y divide-border">
                {rows.map((r) => (
                  <tr key={r.key}>
                    <Td>{r.label}</Td><Td right>{r.qtySold}</Td><Td right>{r.qtyReturned || '—'}</Td><Td right>{money(r.revenue)}</Td><Td right>{money(r.cogs)}</Td><Td right>{money(r.discount)}</Td>
                    <Td right className={r.grossProfit < 0 ? 'text-red-600 font-semibold' : 'font-semibold'}>{money(r.grossProfit)}</Td>
                    <Td right className={r.marginPercent != null && r.marginPercent < 10 ? 'text-amber-600 font-semibold' : ''}>{r.marginPercent != null ? `${r.marginPercent}%` : '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
    </div>
  );
}
