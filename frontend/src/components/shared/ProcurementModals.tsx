import { useQuery } from '@tanstack/react-query';
import { procurementApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDate } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Dialog } from '@/components/ui/dialog';
import { Th, Td, Empty } from '@/components/shared/PageBits';

/** Supplier report card from your own purchase records */
export function SupplierPerformanceModal({ supplierId, onClose }: { supplierId: string | null; onClose: () => void }) {
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const { data } = useQuery({ queryKey: ['supplier-performance', supplierId], enabled: !!supplierId, queryFn: () => procurementApi.supplierPerformance(supplierId!).then((r) => r.data.data) });
  const k = data?.last12Months;
  const stat = (label: string, value: string) => <div className="rounded-xl border border-border p-3"><p className="text-xs text-muted-foreground">{label}</p><p className="text-lg font-bold">{value}</p></div>;
  return (
    <Dialog open={!!supplierId} onClose={onClose} size="xl" title={data ? `${data.supplier.name} — performance` : 'Supplier'} description={data?.basis}>
      {!data ? <Empty>Loading…</Empty> : (
        <div className="space-y-4">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {stat('Spend (12 months)', formatCurrency(k.spend, symbol))}
            {stat('Orders filled', k.fillRatePercent == null ? '—' : `${k.fillRatePercent}%`)}
            {stat('Avg delivery', k.avgDeliveryDays == null ? '—' : `${k.avgDeliveryDays} days${data.supplier.leadTimeDays != null ? ` (promised ${data.supplier.leadTimeDays})` : ''}`)}
            {stat('On time', k.onTimePercent == null ? '—' : `${k.onTimePercent}%`)}
            {stat('Purchases', String(k.purchases))}
            {stat('Open orders', String(k.openOrders))}
            {stat('Returns', `${k.returns} (${k.unitsReturned} units)`)}
            {stat('We owe', formatCurrency(data.supplier.due, symbol))}
          </div>
          <div className="max-h-64 overflow-y-auto border border-border rounded-lg">
            <table className="w-full text-sm"><thead className="bg-muted/50 sticky top-0"><tr><Th>Product</Th><Th>Their code</Th><Th right>Last price</Th><Th>Updated</Th></tr></thead>
              <tbody className="divide-y divide-border">{data.products.map((p: { medicineId: string; name: string; supplierCode: string | null; lastPrice: number | null; updatedAt: string }) => (
                <tr key={p.medicineId}><Td>{p.name}</Td><Td className="font-mono text-xs">{p.supplierCode ?? '—'}</Td><Td right>{p.lastPrice == null ? '—' : formatCurrency(p.lastPrice, symbol)}</Td><Td className="text-xs">{formatDate(p.updatedAt)}</Td></tr>
              ))}</tbody></table>
          </div>
        </div>
      )}
    </Dialog>
  );
}

/** Purchase price history and the cheapest recent supplier for one medicine */
export function PriceHistoryModal({ medicineId, onClose }: { medicineId: string | null; onClose: () => void }) {
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const money = (v: number | null) => (v == null ? '—' : formatCurrency(v, symbol));
  const { data } = useQuery({ queryKey: ['price-history', medicineId], enabled: !!medicineId, queryFn: () => procurementApi.priceHistory(medicineId!).then((r) => r.data.data) });
  type Row = { date: string; invoiceNo: string; supplier: { id: string; name: string }; qty: number; rate: number; discountPercent: number; netUnit: number; landedUnit: number | null; marginAtMrpPercent: number | null; cheapest?: boolean };
  return (
    <Dialog open={!!medicineId} onClose={onClose} size="xl" title={data ? `${data.medicine.productName} — purchase prices` : 'Purchase prices'} description={data?.basis}>
      {!data ? <Empty>Loading…</Empty> : data.history.length === 0 ? <Empty>Not purchased yet.</Empty> : (
        <div className="space-y-4">
          <div><p className="text-sm font-semibold mb-1">Latest price by supplier</p>
            <table className="w-full text-sm border border-border rounded-lg"><thead className="bg-muted/50"><tr><Th>Supplier</Th><Th>Last bought</Th><Th right>Rate</Th><Th right>Disc</Th><Th right>Net</Th><Th right>Margin at MRP</Th></tr></thead>
              <tbody className="divide-y divide-border">{(data.comparison as Row[]).map((r) => (
                <tr key={r.supplier.id}><Td>{r.supplier.name} {r.cheapest && <Badge variant="success">cheapest</Badge>}</Td><Td className="text-xs">{formatDate(r.date)}</Td><Td right>{money(r.rate)}</Td><Td right>{r.discountPercent}%</Td><Td right className="font-semibold">{money(r.netUnit)}</Td><Td right>{r.marginAtMrpPercent == null ? '—' : `${r.marginAtMrpPercent}%`}</Td></tr>
              ))}</tbody></table>
          </div>
          <div className="max-h-64 overflow-y-auto border border-border rounded-lg">
            <table className="w-full text-sm"><thead className="bg-muted/50 sticky top-0"><tr><Th>Date</Th><Th>Bill</Th><Th>Supplier</Th><Th right>Qty</Th><Th right>Net</Th><Th right>Landed (incl. GST)</Th></tr></thead>
              <tbody className="divide-y divide-border">{(data.history as Row[]).map((r, i) => (
                <tr key={i}><Td className="text-xs">{formatDate(r.date)}</Td><Td className="text-xs">{r.invoiceNo}</Td><Td>{r.supplier.name}</Td><Td right>{r.qty}</Td><Td right>{money(r.netUnit)}</Td><Td right>{money(r.landedUnit)}</Td></tr>
              ))}</tbody></table>
          </div>
        </div>
      )}
    </Dialog>
  );
}
