import { useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Ban, Printer, Stethoscope } from 'lucide-react';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { ShareBillButton } from '@/components/shared/ShareBillButton';
import { saleApi } from '@/api';
import { Sale } from '@/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

export function SaleDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '$';

  const { data: sale, isLoading } = useQuery({
    queryKey: ['sale', id],
    queryFn: () => saleApi.getById(id!).then((r) => r.data.data as Sale),
    enabled: !!id,
  });

  const handlePrint = () => window.print();
  const qc = useQueryClient();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState('');
  const canCancel = ['MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'].includes(user?.role || '');
  const cancelMutation = useMutation({
    mutationFn: () => saleApi.cancel(id!, reason),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['sale', id] });
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['medicines'] });
      toast({ title: 'Invoice cancelled', description: (res.data as { message?: string }).message, variant: 'success' });
      setCancelOpen(false);
    },
    onError: (err: { response?: { data?: { message?: string } } }) =>
      toast({ title: err.response?.data?.message || 'Could not cancel', variant: 'destructive' }),
  });

  if (isLoading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-8 bg-muted rounded w-48" />
        <div className="h-64 bg-muted rounded" />
      </div>
    );
  }

  if (!sale) {
    return (
      <div className="text-center py-12 text-muted-foreground">
        <p>Sale not found.</p>
        <Link to="/sales"><Button variant="outline" className="mt-4">Back to Sales</Button></Link>
      </div>
    );
  }

  const payVariant = sale.payStatus === 'PAID' ? 'success' : sale.payStatus === 'DUE' ? 'destructive' : 'warning';

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between print:hidden">
        <div className="flex items-center gap-3">
          <Link to="/sales">
            <Button variant="outline" size="icon"><ArrowLeft className="h-4 w-4" /></Button>
          </Link>
          <div>
            <h1 className="text-xl font-bold">Invoice #{sale.invoiceNo}</h1>
            <p className="text-sm text-muted-foreground">{formatDateTime(sale.createdAt)}</p>
          </div>
        </div>
        <div className="flex gap-2">
          {canCancel && sale.status !== 'CANCELLED' && !sale.returns?.length && (
            <Button size="sm" variant="outline" className="text-destructive" onClick={() => { setReason(''); setCancelOpen(true); }}>
              <Ban className="h-3.5 w-3.5" />Cancel invoice
            </Button>
          )}
          <ShareBillButton saleId={sale.id} />
          <Button size="sm" onClick={handlePrint}><Printer className="h-3.5 w-3.5" />Print</Button>
        </div>
      </div>

      {sale.status === 'CANCELLED' && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 px-4 py-3 text-sm print:hidden">
          <p className="font-semibold text-destructive">This invoice was cancelled{sale.cancelledAt ? ` on ${formatDateTime(sale.cancelledAt)}` : ''}.</p>
          {sale.cancelReason && <p className="text-muted-foreground">Reason: {sale.cancelReason}</p>}
        </div>
      )}

      {/* Invoice Card */}
      <Card className="print:shadow-none print:border-none">
        <CardContent className="p-6 space-y-6">
          {/* Branch & Invoice info */}
          <div className="flex flex-col sm:flex-row justify-between gap-4 pb-4 border-b border-border">
            <div>
              <p className="text-lg font-bold text-primary">{user?.branch?.name || 'PharmaSmart'}</p>
              <p className="text-sm text-muted-foreground">{user?.branch?.address}</p>
              <p className="text-sm text-muted-foreground">{user?.branch?.contact}</p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-mono font-bold">{sale.invoiceNo}</p>
              {sale.status === 'CANCELLED'
                ? <Badge variant="destructive" className="mt-1">CANCELLED</Badge>
                : <Badge variant={payVariant} className="mt-1">{sale.payStatus}</Badge>}
              <p className="text-xs text-muted-foreground mt-1">{formatDateTime(sale.createdAt)}</p>
            </div>
          </div>

          {/* Customer & Served by */}
          <div className="grid grid-cols-2 gap-4 text-sm">
            <div>
              <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide mb-1">Customer</p>
              <p className="font-semibold">{sale.customer?.name || 'Walk-in Customer'}</p>
              {sale.customer?.type && (
                <Badge variant={sale.customer.type === 'WHOLESALE' ? 'default' : 'secondary'} className="mt-1 text-xs">
                  {sale.customer.type}
                </Badge>
              )}
            </div>
            <div className="text-right">
              <p className="text-xs text-muted-foreground font-medium uppercase tracking-wide mb-1">Served By</p>
              <p className="font-semibold">{sale.user?.name || '—'}</p>
              {sale.counter && <p className="text-xs text-muted-foreground">Counter: {sale.counter}</p>}
            </div>
          </div>

          {(sale.patientName || sale.doctorName || sale.prescriptionNo) && (
            <div className="rounded-xl bg-muted/40 px-4 py-3 text-sm grid grid-cols-1 sm:grid-cols-3 gap-2">
              <div><p className="text-[11px] uppercase text-muted-foreground">Patient</p><p className="font-medium">{sale.patientName || '—'}{sale.patientAge ? `, ${sale.patientAge}` : ''}</p>{sale.patientContact && <p className="text-xs text-muted-foreground">{sale.patientContact}</p>}</div>
              <div><p className="text-[11px] uppercase text-muted-foreground flex items-center gap-1"><Stethoscope className="h-3 w-3" />Doctor</p><p className="font-medium">{sale.doctorName || '—'}</p></div>
              <div><p className="text-[11px] uppercase text-muted-foreground">Prescription</p><p className="font-medium">{sale.prescriptionNo || '—'}</p>{sale.prescriptionDate && <p className="text-xs text-muted-foreground">{formatDate(sale.prescriptionDate)}</p>}</div>
            </div>
          )}

          {/* Items Table */}
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b-2 border-border bg-muted/40">
                  <th className="text-left py-2.5 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">#</th>
                  <th className="text-left py-2.5 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Medicine</th>
                  <th className="text-center py-2.5 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Qty</th>
                  <th className="text-right py-2.5 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Rate</th>
                  <th className="text-right py-2.5 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Discount</th>
                  <th className="text-right py-2.5 px-3 text-xs font-semibold text-muted-foreground uppercase tracking-wide">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sale.details?.map((item, idx) => (
                  <tr key={item.id} className="hover:bg-muted/20">
                    <td className="py-3 px-3 text-muted-foreground">{idx + 1}</td>
                    <td className="py-3 px-3">
                      <p className="font-medium">{item.medicine?.productName}</p>
                      {item.medicine?.genericName && (
                        <p className="text-xs text-muted-foreground">{item.medicine.genericName} {item.medicine.form}</p>
                      )}
                    </td>
                    <td className="py-3 px-3 text-center font-mono">{item.qty}</td>
                    <td className="py-3 px-3 text-right">{formatCurrency(item.rate, symbol)}</td>
                    <td className="py-3 px-3 text-right text-muted-foreground">
                      {item.totalDiscount ? formatCurrency(item.totalDiscount, symbol) : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-semibold">{formatCurrency(item.totalPrice, symbol)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Totals */}
          <div className="flex justify-end">
            <div className="w-64 space-y-2 text-sm">
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Subtotal</span>
                <span>{formatCurrency(sale.totalAmount + sale.totalDiscount, symbol)}</span>
              </div>
              {sale.totalDiscount > 0 && (
                <div className="flex justify-between py-1 border-b border-border">
                  <span className="text-muted-foreground">Discount</span>
                  <span className="text-destructive">- {formatCurrency(sale.totalDiscount, symbol)}</span>
                </div>
              )}
              <div className="flex justify-between py-1 border-b border-border font-semibold">
                <span>Total</span>
                <span>{formatCurrency(sale.totalAmount, symbol)}</span>
              </div>
              <div className="flex justify-between py-1 border-b border-border">
                <span className="text-muted-foreground">Paid</span>
                <span className="text-emerald-600 font-medium">{formatCurrency(sale.paidAmount, symbol)}</span>
              </div>
              {(sale.tenders?.length ?? 0) > 1 && (
                <div className="py-1 border-b border-border text-xs text-muted-foreground">
                  Paid as {sale.tenders!.map((tn) => `${tn.mode.charAt(0) + tn.mode.slice(1).toLowerCase()} ${formatCurrency(Number(tn.amount), symbol)}${tn.reference ? ` (ref. ${tn.reference})` : ''}`).join(' + ')}
                </div>
              )}
              {sale.dueAmount > 0 && (
                <div className="flex justify-between py-1 border-b border-border">
                  <span className="text-muted-foreground">Due</span>
                  <span className="text-destructive font-medium">{formatCurrency(sale.dueAmount, symbol)}</span>
                </div>
              )}
              <div className="flex justify-between py-2 font-bold text-base">
                <span>Balance</span>
                <Badge variant={payVariant}>{sale.payStatus}</Badge>
              </div>
            </div>
          </div>

          {/* Footer note */}
          <p className="text-xs text-muted-foreground text-center pt-4 border-t border-border print:block">
            Thank you for your purchase! — {user?.branch?.name}
          </p>
        </CardContent>
      </Card>
      <Dialog open={cancelOpen} onClose={() => setCancelOpen(false)} title={`Cancel invoice ${sale.invoiceNo}?`}
        description="Stock goes back to its batches and the customer's account is reversed. The invoice number is kept for your records." size="sm">
        <Input label="Reason *" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Billed to wrong patient" />
        {Number(sale.paidAmount) > 0 && (
          <p className="text-xs text-amber-600 mt-2">Refund {formatCurrency(Number(sale.paidAmount), symbol)} to the customer if it was collected.</p>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={() => setCancelOpen(false)}>Keep invoice</Button>
          <Button variant="destructive" disabled={reason.trim().length < 3} loading={cancelMutation.isPending} onClick={() => cancelMutation.mutate()}>Cancel invoice</Button>
        </DialogFooter>
      </Dialog>
    </div>
  );
}
