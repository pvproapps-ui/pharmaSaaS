import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { BookOpenCheck, CheckCircle2, AlertTriangle, Wallet } from 'lucide-react';
import { inventoryApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { StatsCard } from '@/components/shared/StatsCard';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { PageHeader, Panel, Th, Td, Empty } from '@/components/shared/PageBits';

interface Movement {
  id: string; type: string; qty: number; balanceAfter: number | null; unitCost: number | null; value: number | null;
  refType: string | null; refId: string | null; refNo: string | null; reason: string | null; userName: string | null; createdAt: string;
  medicine: { productName: string; strength: string | null }; batch: { batchNo: string; expiryDate: string } | null;
}

const TYPES: Record<string, string> = {
  OPENING: 'Opening', PURCHASE: 'Purchase', SALE: 'Sale', SALE_RETURN: 'Customer return', SALE_CANCEL: 'Invoice cancelled',
  PURCHASE_RETURN: 'Return to supplier', ADJUSTMENT: 'Adjustment', WRITE_OFF: 'Write-off', TRANSFER_OUT: 'Sent to branch',
  TRANSFER_IN: 'Received from branch', COUNT: 'Stock count', IMPORT: 'Import',
};

export function StockLedgerPage() {
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const role = useAuthStore((s) => s.user?.role) || '';
  const canSeeValue = ['BRANCH_ADMIN', 'MANAGER', 'MASTER_ADMIN'].includes(role);
  const money = (v: number | null) => (v == null ? '—' : v < 0 ? `−${formatCurrency(-v, symbol)}` : formatCurrency(v, symbol));
  const [params] = useSearchParams();
  const [type, setType] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [page, setPage] = useState(1);
  const medicineId = params.get('medicineId') || undefined;

  const { data, isLoading } = useQuery({
    queryKey: ['movements', type, from, to, page, medicineId],
    queryFn: () => inventoryApi.movements({ type: type || undefined, from: from || undefined, to: to || undefined, page, limit: 50, medicineId }).then((r) => r.data),
  });
  const { data: valuation } = useQuery({ queryKey: ['valuation'], enabled: canSeeValue, queryFn: () => inventoryApi.valuation().then((r) => r.data.data) });
  const { data: recon, refetch, isFetching } = useQuery({ queryKey: ['reconcile'], enabled: canSeeValue, queryFn: () => inventoryApi.reconcile().then((r) => r.data.data) });

  const rows: Movement[] = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-6 page-enter">
      <PageHeader icon={BookOpenCheck} title="Stock Ledger" subtitle="Every change to stock: what, when, who, why and the document behind it" />

      {canSeeValue && (
        <div className="mobile-tiles grid grid-cols-2 lg:grid-cols-4 gap-3">
          <StatsCard title="Stock at cost" value={money(valuation?.costValue ?? null)} subtitle={valuation ? `MRP value ${money(valuation.retailValue)}` : ''} icon={Wallet} />
          <StatsCard title="Saleable at cost" value={money(valuation?.saleableCostValue ?? null)} subtitle="Excludes expired & blocked" icon={CheckCircle2} iconBg="bg-emerald-100" iconColor="text-emerald-600" />
          <StatsCard title="Expired / blocked" value={money(valuation ? valuation.expiredCostValue + valuation.blockedCostValue : null)} subtitle="Quarantined, recalled, return pending" icon={AlertTriangle} iconBg="bg-amber-100" iconColor="text-amber-600" />
          <div className={`rounded-2xl border p-4 ${recon?.balanced ? 'border-emerald-200 bg-emerald-50/60' : recon ? 'border-red-200 bg-red-50/60' : 'border-border bg-card'}`}>
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Books balance?</p>
            <p className="text-lg font-bold mt-1">{recon ? (recon.balanced ? 'Yes — ledger = stock' : `${recon.medicines.length + recon.batches.length} differences`) : '…'}</p>
            <Button size="sm" variant="outline" className="mt-2" loading={isFetching} onClick={() => refetch()}>Check again</Button>
          </div>
        </div>
      )}
      {valuation && <p className="text-xs text-muted-foreground -mt-3">{valuation.policy}</p>}

      {recon && !recon.balanced && (
        <Panel title="Differences between stock and ledger" subtitle="Usually stock edited outside the app. Correct with a stock count.">
          <table className="w-full text-sm">
            <thead className="bg-muted/50"><tr><Th>Item</Th><Th right>On record</Th><Th right>Ledger total</Th><Th right>Difference</Th></tr></thead>
            <tbody className="divide-y divide-border">
              {recon.medicines.map((m: { id: string; productName: string; instock: number; ledger: number; difference: number }) => (
                <tr key={m.id}><Td>{m.productName}</Td><Td right>{m.instock}</Td><Td right>{m.ledger}</Td><Td right className="text-red-600 font-semibold">{m.difference}</Td></tr>
              ))}
              {recon.batches.map((b: { id: string; batchNo: string; qty: number; ledger: number; difference: number }) => (
                <tr key={b.id}><Td>Batch {b.batchNo}</Td><Td right>{b.qty}</Td><Td right>{b.ledger}</Td><Td right className="text-red-600 font-semibold">{b.difference}</Td></tr>
              ))}
            </tbody>
          </table>
        </Panel>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <label className="text-sm">
          <span className="block font-medium mb-1.5">Type</span>
          <select value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} className="h-9 rounded-lg border border-input bg-background px-3 text-sm">
            <option value="">All movements</option>
            {Object.entries(TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <div className="w-40"><Input label="From" type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPage(1); }} /></div>
        <div className="w-40"><Input label="To" type="date" value={to} onChange={(e) => { setTo(e.target.value); setPage(1); }} /></div>
        {medicineId && <span className="text-xs text-muted-foreground pb-2">Filtered to one medicine</span>}
      </div>

      <Panel>
        {isLoading ? <Empty>Loading…</Empty> : rows.length === 0 ? <Empty>No stock movements for this filter.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50"><tr>
                <Th>When</Th><Th>Medicine</Th><Th>Batch</Th><Th>Movement</Th><Th right>Qty</Th><Th right>Balance</Th>{canSeeValue && <Th right>Value at cost</Th>}<Th>Document</Th><Th>By</Th>
              </tr></thead>
              <tbody className="divide-y divide-border">
                {rows.map((m) => (
                  <tr key={m.id}>
                    <Td className="whitespace-nowrap text-xs">{formatDateTime(m.createdAt)}</Td>
                    <Td>{m.medicine.productName}{m.medicine.strength ? ` ${m.medicine.strength}` : ''}</Td>
                    <Td className="font-mono text-xs">{m.batch?.batchNo ?? <span className="text-muted-foreground">not batched</span>}</Td>
                    <Td><p>{TYPES[m.type] ?? m.type}</p>{m.reason && <p className="text-xs text-muted-foreground line-clamp-1" title={m.reason}>{m.reason}</p>}</Td>
                    <Td right className={m.qty < 0 ? 'text-red-600 font-semibold' : 'text-emerald-600 font-semibold'}>{m.qty > 0 ? `+${m.qty}` : m.qty}</Td>
                    <Td right>{m.balanceAfter ?? '—'}</Td>
                    {canSeeValue && <Td right>{money(m.value)}</Td>}
                    <Td className="text-xs">{m.refNo ?? m.refType ?? '—'}</Td>
                    <Td className="text-xs">{m.userName ?? '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {meta && meta.total > 50 && (
          <div className="px-4 py-3 border-t border-border flex items-center justify-between text-sm text-muted-foreground">
            <span>Page {meta.page} of {meta.totalPages} · {meta.total} movements</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page === 1} onClick={() => setPage((p) => p - 1)}>Previous</Button>
              <Button variant="outline" size="sm" disabled={page >= meta.totalPages} onClick={() => setPage((p) => p + 1)}>Next</Button>
            </div>
          </div>
        )}
      </Panel>
    </div>
  );
}
