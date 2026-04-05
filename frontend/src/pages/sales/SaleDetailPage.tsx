import { useParams, Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, Printer } from 'lucide-react';
import { saleApi } from '@/api';
import { Sale } from '@/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, formatDateTime } from '@/lib/utils';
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
        <Button size="sm" onClick={handlePrint}><Printer className="h-3.5 w-3.5" />Print</Button>
      </div>

      {/* Invoice Card */}
      <Card className="print:shadow-none print:border-none">
        <CardContent className="p-6 space-y-6">
          {/* Branch & Invoice info */}
          <div className="flex flex-col sm:flex-row justify-between gap-4 pb-4 border-b border-border">
            <div>
              <p className="text-lg font-bold text-primary">{user?.branch?.name || 'VizagSmart'}</p>
              <p className="text-sm text-muted-foreground">{user?.branch?.address}</p>
              <p className="text-sm text-muted-foreground">{user?.branch?.contact}</p>
            </div>
            <div className="text-right">
              <p className="text-2xl font-mono font-bold">{sale.invoiceNo}</p>
              <Badge variant={payVariant} className="mt-1">{sale.payStatus}</Badge>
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
    </div>
  );
}
