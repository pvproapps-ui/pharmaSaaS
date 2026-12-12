import { useQuery } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, FileText, PackageOpen, Pencil } from 'lucide-react';
import api from '@/api/client';
import { procurementApi, purchaseApi } from '@/api';
import { Purchase } from '@/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { toastError } from '@/components/shared/PageBits';

const r2 = (n: number) => Math.round(n * 100) / 100;
const monthYear = (d?: string | null) => (d ? new Date(d).toLocaleDateString('en-IN', { month: '2-digit', year: 'numeric', timeZone: 'UTC' }) : '—');

/** One saved purchase invoice, line by line as entered, to check against the supplier's bill */
export function PurchaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '₹';
  const money = (n: number) => formatCurrency(n, symbol);

  const { data: p, isLoading } = useQuery({
    queryKey: ['purchase', id],
    queryFn: () => purchaseApi.getById(id!).then((r) => r.data.data as Purchase),
    enabled: !!id,
  });

  const openBill = async (scanId: string) => {
    try {
      const r = await api.get(procurementApi.scanFileUrl(scanId), { responseType: 'blob' });
      window.open(URL.createObjectURL(r.data as Blob), '_blank', 'noopener');
    } catch (e) { toastError(e); }
  };

  if (isLoading) return <div className="h-64 rounded-xl bg-muted animate-pulse" />;
  if (!p) return <p className="text-muted-foreground">Purchase not found.</p>;

  const lines = (p.histories ?? []).map((h) => {
    const batch = p.batches?.find((b) => b.id === h.batchId);
    const qty = Number(h.qty), rate = Number(h.supplierPrice), disc = Number(h.discount ?? 0);
    const gross = r2(qty * rate);
    const net = r2(gross * (1 - disc / 100));
    const taxable = r2(net - Number(h.billDiscount ?? 0));
    const gst = r2(Number(h.cgstAmount ?? 0) + Number(h.sgstAmount ?? 0));
    return { h, batch, qty, rate, disc, gross, taxable, gst, mrp: Number(batch?.mrp ?? h.medicine?.mrp ?? 0), total: Number(h.totalAmount) };
  });
  const gross = r2(lines.reduce((t, l) => t + l.gross, 0));
  const lineDisc = Number(p.totalDiscount ?? 0);
  const billDisc = Number(p.billDiscount ?? 0);
  const taxable = r2(lines.reduce((t, l) => t + l.taxable, 0));
  const roundOff = Number(p.roundOff ?? 0);
  const paid = Number(p.account?.paidAmount ?? 0);
  const returned = (p.returns?.length ?? 0) > 0;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-bold flex items-center gap-2"><PackageOpen className="h-5 w-5 text-primary" />Purchase invoice {p.invoiceNo}</h1>
          <p className="text-sm text-muted-foreground">
            {p.supplier?.name} · {formatDate(p.purchaseDate)} · {lines.length} line{lines.length === 1 ? '' : 's'} · ref {p.purchaseId}{p.user?.name ? ` · entered by ${p.user.name}` : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate('/purchases')}><ArrowLeft className="h-3.5 w-3.5" />Back</Button>
          {p.billScanId && <Button variant="outline" size="sm" onClick={() => openBill(p.billScanId!)}><FileText className="h-3.5 w-3.5" />Supplier's bill</Button>}
          <Button size="sm" disabled={returned} title={returned ? 'Goods from this invoice were returned — it can no longer be edited' : undefined}
            onClick={() => navigate(`/purchases/${p.id}/edit`)}><Pencil className="h-3.5 w-3.5" />Edit</Button>
        </div>
      </div>
      {returned && (
        <p className="rounded-lg border border-amber-300 bg-amber-50 dark:bg-amber-950/30 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          A return was made against this invoice ({p.returns!.map((r) => r.returnId).join(', ')}), so it can no longer be edited.
        </p>
      )}

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                  <th className="text-left px-3 py-2 font-medium">#</th>
                  <th className="text-left px-3 py-2 font-medium">Product</th>
                  <th className="text-left px-2 py-2 font-medium">HSN</th>
                  <th className="text-left px-2 py-2 font-medium">Batch</th>
                  <th className="text-center px-2 py-2 font-medium">Expiry</th>
                  <th className="text-right px-2 py-2 font-medium">Qty</th>
                  <th className="text-right px-2 py-2 font-medium">Free</th>
                  <th className="text-right px-2 py-2 font-medium">Rate</th>
                  <th className="text-right px-2 py-2 font-medium">MRP</th>
                  <th className="text-right px-2 py-2 font-medium">Disc %</th>
                  <th className="text-right px-2 py-2 font-medium">Taxable</th>
                  <th className="text-right px-2 py-2 font-medium">GST %</th>
                  <th className="text-right px-2 py-2 font-medium">GST</th>
                  <th className="text-right px-3 py-2 font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((l, k) => (
                  <tr key={l.h.id} className="hover:bg-muted/30">
                    <td className="px-3 py-2 text-xs text-muted-foreground">{k + 1}</td>
                    <td className="px-3 py-2">
                      <p className="font-medium">{l.h.medicine?.productName}</p>
                      {l.h.medicine?.packSize && <p className="text-xs text-muted-foreground">{l.h.medicine.packSize}</p>}
                    </td>
                    <td className="px-2 py-2 text-xs">{l.h.hsnCode || '—'}</td>
                    <td className="px-2 py-2 font-mono text-xs">{l.h.batchNo || '—'}</td>
                    <td className="px-2 py-2 text-center text-xs">{monthYear(l.h.expireDate ?? l.batch?.expiryDate)}</td>
                    <td className="px-2 py-2 text-right">{l.qty}</td>
                    <td className="px-2 py-2 text-right">{Number(l.h.freeQty ?? 0) || '—'}</td>
                    <td className="px-2 py-2 text-right">{l.rate.toFixed(2)}</td>
                    <td className="px-2 py-2 text-right">{l.mrp.toFixed(2)}</td>
                    <td className="px-2 py-2 text-right">{l.disc ? l.disc : '—'}</td>
                    <td className="px-2 py-2 text-right">{l.taxable.toFixed(2)}</td>
                    <td className="px-2 py-2 text-right">{Number(l.h.gstRate ?? 0)}%</td>
                    <td className="px-2 py-2 text-right">{l.gst.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right font-semibold">{l.total.toFixed(2)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardContent className="p-4 space-y-1.5 text-sm">
            <p className="font-semibold mb-2">Payment</p>
            <div className="flex justify-between"><span className="text-muted-foreground">Invoice total</span><span>{money(Number(p.grandTotal))}</span></div>
            <div className="flex justify-between"><span className="text-muted-foreground">Paid</span><span>{money(paid)}</span></div>
            <div className="flex justify-between font-semibold"><span>Due</span><span>{money(Number(p.account?.dueAmount ?? p.grandTotal))}</span></div>
            {Number(p.account?.dueAmount ?? 1) <= 0 && <Badge variant="success">Paid</Badge>}
            {p.details && <p className="text-xs text-muted-foreground pt-2">{p.details}</p>}
          </CardContent>
        </Card>
        <Card>
          <CardContent className="p-4 space-y-1.5 text-sm">
            <p className="font-semibold mb-2">Totals</p>
            <div className="flex justify-between"><span className="text-muted-foreground">Gross (qty × rate)</span><span>{money(gross)}</span></div>
            {lineDisc > 0 && <div className="flex justify-between text-red-500"><span>Line discounts</span><span>−{money(lineDisc)}</span></div>}
            {billDisc > 0 && <div className="flex justify-between text-red-500"><span>Invoice discount</span><span>−{money(billDisc)}</span></div>}
            <div className="flex justify-between"><span className="text-muted-foreground">Taxable value</span><span>{money(taxable)}</span></div>
            <div className="flex justify-between text-blue-600"><span>CGST</span><span>+{money(Number(p.cgstAmount))}</span></div>
            <div className="flex justify-between text-blue-600"><span>SGST</span><span>+{money(Number(p.sgstAmount))}</span></div>
            {roundOff !== 0 && <div className="flex justify-between"><span className="text-muted-foreground">Round off</span><span>{roundOff > 0 ? '+' : ''}{roundOff.toFixed(2)}</span></div>}
            <div className="flex justify-between font-bold text-base border-t border-border pt-2"><span>Grand total</span><span>{money(Number(p.grandTotal))}</span></div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
