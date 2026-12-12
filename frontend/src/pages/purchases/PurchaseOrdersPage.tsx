import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { ClipboardList, Lightbulb, PackageCheck, Send, X, Printer } from 'lucide-react';
import { purchaseOrderApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { formatCurrency, formatDate } from '@/lib/utils';

interface PoItem { id: string; qty: number; receivedQty: number; estimatedPrice?: number | null; medicine: { id: string; productName: string; strength?: string | null; instock: number } }
interface PurchaseOrder {
  id: string; poNo: string; status: 'DRAFT' | 'SENT' | 'PARTIAL' | 'RECEIVED' | 'CANCELLED'; createdAt: string; expectedDate?: string | null; notes?: string | null;
  supplier: { id: string; name: string; phone?: string | null; email?: string | null }; createdBy?: { name: string } | null; items: PoItem[];
}
interface Suggestion { id: string; productName: string; strength?: string | null; instock: number; shortStock: number; sold30: number; onOrder: number; suggestedQty: number; tradePrice: number }
interface SuggestionGroup { supplier: { id: string; name: string } | null; items: Suggestion[] }

const STATUS_VARIANT: Record<PurchaseOrder['status'], 'secondary' | 'default' | 'warning' | 'success' | 'destructive'> = {
  DRAFT: 'secondary', SENT: 'default', PARTIAL: 'warning', RECEIVED: 'success', CANCELLED: 'destructive',
};
const errMsg = (e: unknown) => (e as { response?: { data?: { message?: string } } }).response?.data?.message || 'Action failed';

/** Purchase orders: reorder suggestions → draft → sent → received (via New Purchase) */
export function PurchaseOrdersPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const symbol = user?.branch?.symbol || '₹';
  const [status, setStatus] = useState('');
  const [qtyEdits, setQtyEdits] = useState<Record<string, number>>({});

  const { data: orders = [], isLoading } = useQuery<PurchaseOrder[]>({
    queryKey: ['purchase-orders', status],
    queryFn: () => purchaseOrderApi.getAll({ status: status || undefined }).then((r) => r.data.data),
  });
  const { data: suggestions = [] } = useQuery<SuggestionGroup[]>({
    queryKey: ['reorder-suggestions'],
    queryFn: () => purchaseOrderApi.suggestions().then((r) => r.data.data),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['purchase-orders'] });
    qc.invalidateQueries({ queryKey: ['reorder-suggestions'] });
  };

  const createMutation = useMutation({
    mutationFn: (g: SuggestionGroup) => purchaseOrderApi.create({
      supplierId: g.supplier!.id,
      items: g.items.map((i) => ({ medicineId: i.id, qty: qtyEdits[i.id] ?? i.suggestedQty, estimatedPrice: i.tradePrice })).filter((i) => i.qty > 0),
    }),
    onSuccess: (res) => { refresh(); toast({ title: `Purchase order ${res.data.data.poNo} created`, variant: 'success' }); },
    onError: (e) => toast({ title: errMsg(e), variant: 'destructive' }),
  });
  const statusMutation = useMutation({
    mutationFn: ({ id, s }: { id: string; s: 'SENT' | 'CANCELLED' }) => purchaseOrderApi.setStatus(id, s),
    onSuccess: () => refresh(),
    onError: (e) => toast({ title: errMsg(e), variant: 'destructive' }),
  });

  const printPo = (po: PurchaseOrder) => {
    const rows = po.items.map((i, n) => `<tr><td>${n + 1}</td><td>${i.medicine.productName}${i.medicine.strength ? ` ${i.medicine.strength}` : ''}</td><td style="text-align:right">${i.qty}</td></tr>`).join('');
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(`<html><head><title>${po.poNo}</title><style>body{font-family:Arial;font-size:12px;padding:24px}table{width:100%;border-collapse:collapse}td,th{border-bottom:1px solid #ddd;padding:6px;text-align:left}</style></head><body>
      <h2>${user?.branch?.name ?? ''}</h2><h3>Purchase Order ${po.poNo}</h3>
      <p>To: <b>${po.supplier.name}</b>${po.supplier.phone ? ` · ${po.supplier.phone}` : ''}<br/>Date: ${formatDate(po.createdAt)}${po.expectedDate ? ` · Expected by ${formatDate(po.expectedDate)}` : ''}</p>
      <table><thead><tr><th>#</th><th>Item</th><th style="text-align:right">Qty</th></tr></thead><tbody>${rows}</tbody></table>
      ${po.notes ? `<p>Notes: ${po.notes}</p>` : ''}</body></html>`);
    w.document.close();
    w.print();
  };

  const withSupplier = suggestions.filter((g) => g.supplier);
  const noSupplier = suggestions.find((g) => !g.supplier);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2"><ClipboardList className="h-5 w-5 text-primary" />Purchase Orders</h1>
          <p className="text-sm text-muted-foreground">Reorder what is running low, send orders to suppliers, receive goods against them.</p>
        </div>
      </div>

      {suggestions.length > 0 && (
        <Card className="border-amber-300 dark:border-amber-700">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2"><Lightbulb className="h-4 w-4 text-amber-500" />Reorder suggestions</CardTitle>
            <p className="text-xs text-muted-foreground">Medicines at or below their reorder level. Quantity covers about 45 days of last month's sales, less what is already on order.</p>
          </CardHeader>
          <CardContent className="space-y-4">
            {withSupplier.map((g) => (
              <div key={g.supplier!.id} className="border border-border rounded-xl">
                <div className="flex items-center justify-between gap-2 px-3 py-2 border-b border-border">
                  <p className="text-sm font-semibold">{g.supplier!.name} <span className="text-xs font-normal text-muted-foreground">· {g.items.length} items</span></p>
                  <Button size="sm" loading={createMutation.isPending} onClick={() => createMutation.mutate(g)}>Create PO</Button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead><tr className="text-xs text-muted-foreground"><th className="text-left px-3 py-1.5 font-medium">Medicine</th><th className="text-right px-3 py-1.5 font-medium">In stock</th><th className="text-right px-3 py-1.5 font-medium hidden sm:table-cell">Sold (30d)</th><th className="text-right px-3 py-1.5 font-medium">Order qty</th></tr></thead>
                    <tbody className="divide-y divide-border">
                      {g.items.map((i) => (
                        <tr key={i.id}>
                          <td className="px-3 py-1.5">{i.productName}{i.strength ? ` ${i.strength}` : ''}{i.onOrder > 0 && <span className="text-[11px] text-muted-foreground"> · {i.onOrder} on order</span>}</td>
                          <td className={`px-3 py-1.5 text-right ${i.instock === 0 ? 'text-destructive font-semibold' : ''}`}>{i.instock}</td>
                          <td className="px-3 py-1.5 text-right hidden sm:table-cell">{i.sold30}</td>
                          <td className="px-3 py-1.5 text-right">
                            <input type="number" min={0} value={qtyEdits[i.id] ?? i.suggestedQty}
                              onChange={(e) => setQtyEdits({ ...qtyEdits, [i.id]: Math.max(0, parseInt(e.target.value) || 0) })}
                              className="w-20 h-7 px-2 text-right text-sm rounded-lg border border-input bg-background" />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
            {noSupplier && (
              <p className="text-xs text-muted-foreground">
                {noSupplier.items.length} low-stock medicine(s) have no supplier yet ({noSupplier.items.slice(0, 5).map((i) => i.productName).join(', ')}{noSupplier.items.length > 5 ? '…' : ''}).
                Set a supplier on the medicine, or record a purchase from one, to include them here.
              </p>
            )}
          </CardContent>
        </Card>
      )}

      <div className="flex gap-2 flex-wrap">
        {['', 'DRAFT', 'SENT', 'PARTIAL', 'RECEIVED', 'CANCELLED'].map((s) => (
          <button key={s} onClick={() => setStatus(s)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium border ${status === s ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:bg-muted'}`}>
            {s ? s.charAt(0) + s.slice(1).toLowerCase() : 'All'}
          </button>
        ))}
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm table-sticky-actions">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                  <th className="text-left px-4 py-3 font-medium">PO</th>
                  <th className="text-left px-4 py-3 font-medium">Supplier</th>
                  <th className="text-right px-4 py-3 font-medium hidden md:table-cell">Items</th>
                  <th className="text-right px-4 py-3 font-medium hidden md:table-cell">Est. value</th>
                  <th className="text-center px-4 py-3 font-medium">Status</th>
                  <th className="text-center px-4 py-3 font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading && <tr><td colSpan={6} className="text-center py-8 text-muted-foreground">Loading…</td></tr>}
                {!isLoading && orders.length === 0 && <tr><td colSpan={6} className="text-center py-10 text-muted-foreground">No purchase orders yet</td></tr>}
                {orders.map((po) => {
                  const value = po.items.reduce((t, i) => t + i.qty * Number(i.estimatedPrice ?? 0), 0);
                  const received = po.items.reduce((t, i) => t + i.receivedQty, 0);
                  const ordered = po.items.reduce((t, i) => t + i.qty, 0);
                  return (
                    <tr key={po.id}>
                      <td className="px-4 py-3"><p className="font-mono text-xs font-medium">{po.poNo}</p><p className="text-[11px] text-muted-foreground">{formatDate(po.createdAt)}</p></td>
                      <td className="px-4 py-3">{po.supplier.name}</td>
                      <td className="px-4 py-3 text-right hidden md:table-cell">{po.items.length}{received > 0 && <span className="text-[11px] text-muted-foreground"> · {received}/{ordered} recd</span>}</td>
                      <td className="px-4 py-3 text-right hidden md:table-cell">{value ? formatCurrency(value, symbol) : '—'}</td>
                      <td className="px-4 py-3 text-center"><Badge variant={STATUS_VARIANT[po.status]}>{po.status}</Badge></td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-center gap-1">
                          <button title="Print / share" className="p-1 hover:text-primary" onClick={() => printPo(po)}><Printer className="h-4 w-4" /></button>
                          {po.status === 'DRAFT' && (
                            <button title="Mark as sent" className="p-1 hover:text-primary" onClick={() => statusMutation.mutate({ id: po.id, s: 'SENT' })}><Send className="h-4 w-4" /></button>
                          )}
                          {['DRAFT', 'SENT', 'PARTIAL'].includes(po.status) && (
                            <button title="Receive goods" className="p-1 hover:text-emerald-600" onClick={() => navigate(`/purchases/new?po=${po.id}`)}><PackageCheck className="h-4 w-4" /></button>
                          )}
                          {['DRAFT', 'SENT'].includes(po.status) && (
                            <button title="Cancel order" className="p-1 hover:text-destructive" onClick={() => { if (confirm(`Cancel ${po.poNo}?`)) statusMutation.mutate({ id: po.id, s: 'CANCELLED' }); }}><X className="h-4 w-4" /></button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
