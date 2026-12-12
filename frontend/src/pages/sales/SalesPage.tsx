import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search, ShoppingCart, ChevronLeft, ChevronRight, RotateCcw, Printer } from 'lucide-react';
import { Link } from 'react-router-dom';
import { saleApi } from '@/api';
import { Sale } from '@/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { SaleReturnModal } from '@/components/forms/SaleReturnModal';
import { PrintReceiptModal } from '@/components/shared/PrintReceiptModal';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

export function SalesPage() {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '$';
  const [search, setSearch] = useState('');
  const [payStatus, setPayStatus] = useState('');
  const [page, setPage] = useState(1);
  const [returnSaleId, setReturnSaleId] = useState<string | null>(null);
  const [printSaleId, setPrintSaleId] = useState<string | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['sales', { search, payStatus, page }],
    queryFn: () => saleApi.getAll({
      search: search || undefined,
      payStatus: payStatus || undefined,
      page, limit: 20,
    }).then((r) => r.data),
  });

  const { data: todayData } = useQuery({
    queryKey: ['sales-today'],
    queryFn: () => saleApi.getToday().then((r) => r.data.data),
  });

  const sales: Sale[] = data?.data || [];
  const meta = data?.meta;
  const totals = todayData?.totals;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Sales</h1>
          <p className="text-sm text-muted-foreground">{meta?.total || 0} total records</p>
        </div>
        <Link to="/sales/new">
          <Button size="sm"><Plus className="h-3.5 w-3.5" />New Sale</Button>
        </Link>
      </div>

      {/* Today's summary */}
      {totals && (
        <div className="mobile-tiles grid grid-cols-2 sm:grid-cols-4 gap-3">
          {[
            { label: "Today's Sales", value: formatCurrency(totals._sum?.totalAmount || 0, symbol), color: 'text-blue-600' },
            { label: 'Collected', value: formatCurrency(totals._sum?.paidAmount || 0, symbol), color: 'text-emerald-600' },
            { label: 'Due Amount', value: formatCurrency(totals._sum?.dueAmount || 0, symbol), color: 'text-red-600' },
            { label: 'Invoices', value: totals._count || 0, color: 'text-violet-600' },
          ].map((s) => (
            <div key={s.label} className="bg-card border border-border rounded-xl p-4">
              <p className="text-xs text-muted-foreground">{s.label}</p>
              <p className={`text-xl font-bold mt-1 ${s.color}`}>{s.value}</p>
            </div>
          ))}
        </div>
      )}

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1 sm:max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <input
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Invoice no, customer..."
            className="w-full h-9 pl-8 pr-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
          />
        </div>
        <select
          value={payStatus}
          onChange={(e) => { setPayStatus(e.target.value); setPage(1); }}
          className="h-9 px-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
        >
          <option value="">All Status</option>
          <option value="PAID">Paid</option>
          <option value="DUE">Due</option>
          <option value="PARTIAL">Partial</option>
        </select>
      </div>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm table-sticky-actions">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Invoice</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Customer</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Total</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Paid</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden md:table-cell">Due</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Status</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden lg:table-cell">Date</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading
                  ? Array.from({ length: 8 }).map((_, i) => (
                    <tr key={i}>{Array.from({ length: 8 }).map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-muted rounded animate-pulse" /></td>)}</tr>
                  ))
                  : sales.map((s) => (
                    <tr key={s.id} className="hover:bg-muted/30 transition-colors">
                      <td className="px-4 py-3">
                        <Link to={`/sales/${s.id}`} className="font-mono text-xs text-primary hover:underline">{s.invoiceNo}</Link>
                      </td>
                      <td className="px-4 py-3 hidden sm:table-cell text-muted-foreground">{s.customer?.name || 'Walk-in'}</td>
                      <td className="px-4 py-3 text-right font-semibold">{formatCurrency(s.totalAmount, symbol)}</td>
                      <td className="px-4 py-3 text-right text-emerald-600 hidden sm:table-cell">{formatCurrency(s.paidAmount, symbol)}</td>
                      <td className="px-4 py-3 text-right text-destructive hidden md:table-cell">{formatCurrency(s.dueAmount, symbol)}</td>
                      <td className="px-4 py-3 text-center">
                        <Badge variant={s.status === 'CANCELLED' ? 'secondary' : s.payStatus === 'PAID' ? 'success' : s.payStatus === 'DUE' ? 'destructive' : 'warning'}>
                          {s.status === 'CANCELLED' ? 'CANCELLED' : s.payStatus}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-right text-xs text-muted-foreground hidden lg:table-cell">{formatDateTime(s.createdAt)}</td>
                      <td className="px-4 py-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            className="p-1 hover:text-primary transition-colors"
                            title="Print Receipt"
                            onClick={() => setPrintSaleId(s.id)}
                          >
                            <Printer className="h-4 w-4" />
                          </button>
                          <button
                            className="p-1 hover:text-orange-500 transition-colors"
                            title="Process Return"
                            onClick={() => setReturnSaleId(s.id)}
                          >
                            <RotateCcw className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                }
                {!isLoading && sales.length === 0 && (
                  <tr>
                    <td colSpan={8} className="text-center py-12 text-muted-foreground">
                      <ShoppingCart className="h-12 w-12 mx-auto mb-3 opacity-30" />
                      <p>No sales found</p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          {meta && (meta.totalPages ?? 1) > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-border">
              <p className="text-xs text-muted-foreground">Page {page} of {meta.totalPages}</p>
              <div className="flex gap-1">
                <Button variant="outline" size="icon" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}><ChevronLeft className="h-4 w-4" /></Button>
                <Button variant="outline" size="icon" onClick={() => setPage(p => p + 1)} disabled={page >= (meta.totalPages ?? 1)}><ChevronRight className="h-4 w-4" /></Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      <SaleReturnModal
        open={!!returnSaleId}
        onClose={() => setReturnSaleId(null)}
        saleId={returnSaleId}
      />
      <PrintReceiptModal
        open={!!printSaleId}
        saleId={printSaleId}
        onClose={() => setPrintSaleId(null)}
      />
    </div>
  );
}
