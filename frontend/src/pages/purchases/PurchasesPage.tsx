import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, Search, PackageOpen, ChevronLeft, ChevronRight, RotateCcw, Eye } from 'lucide-react';
import { Link, useNavigate } from 'react-router-dom';
import { purchaseApi } from '@/api';
import { Purchase } from '@/types';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { PurchaseReturnModal } from '@/components/forms/PurchaseReturnModal';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { ScannedBillsCard } from '@/components/purchases/ScannedBillsCard';

export function PurchasesPage() {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '$';
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [returnPurchaseId, setReturnPurchaseId] = useState<string | null>(null);
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ['purchases', { search, page }],
    queryFn: () => purchaseApi.getAll({ search: search || undefined, page, limit: 20 }).then((r) => r.data),
  });

  const purchases: Purchase[] = data?.data || [];
  const meta = data?.meta;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Purchases</h1>
          <p className="text-sm text-muted-foreground">{meta?.total || 0} total records</p>
        </div>
        <Link to="/purchases/new">
          <Button size="sm"><Plus className="h-3.5 w-3.5" />New Purchase</Button>
        </Link>
      </div>

      <div className="relative sm:max-w-xs">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
        <input
          value={search}
          onChange={(e) => { setSearch(e.target.value); setPage(1); }}
          placeholder="Invoice no, supplier..."
          className="w-full h-9 pl-8 pr-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
        />
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm table-sticky-actions">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Invoice</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Supplier</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs hidden md:table-cell">Items</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Total</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden lg:table-cell">Date</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading
                  ? Array.from({ length: 8 }).map((_, i) => (
                    <tr key={i}>{Array.from({ length: 6 }).map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-muted rounded animate-pulse" /></td>)}</tr>
                  ))
                  : purchases.map((p) => (
                    <tr key={p.id} className="hover:bg-muted/30 transition-colors cursor-pointer" onClick={() => navigate(`/purchases/${p.id}`)}>
                      <td className="px-4 py-3 font-mono text-xs text-primary underline-offset-2 hover:underline">{p.invoiceNo}</td>
                      <td className="px-4 py-3 hidden sm:table-cell text-muted-foreground">{p.supplier?.name}</td>
                      <td className="px-4 py-3 text-center hidden md:table-cell">{p.histories?.length || 0} items</td>
                      <td className="px-4 py-3 text-right font-semibold">{formatCurrency(p.grandTotal, symbol)}</td>
                      <td className="px-4 py-3 text-right text-xs text-muted-foreground hidden lg:table-cell">{formatDate(p.purchaseDate)}</td>
                      <td className="px-4 py-3 text-center whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                        <button className="p-1 hover:text-primary transition-colors" title="Open invoice — check or edit lines" onClick={() => navigate(`/purchases/${p.id}`)}>
                          <Eye className="h-4 w-4" />
                        </button>
                        <button
                          className="p-1 hover:text-orange-500 transition-colors"
                          title="Process Return"
                          onClick={() => setReturnPurchaseId(p.id)}
                        >
                          <RotateCcw className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  ))
                }
                {!isLoading && purchases.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center py-12 text-muted-foreground">
                      <PackageOpen className="h-12 w-12 mx-auto mb-3 opacity-30" />
                      <p>No purchases found</p>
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
      <PurchaseReturnModal
        open={!!returnPurchaseId}
        onClose={() => setReturnPurchaseId(null)}
        purchaseId={returnPurchaseId}
      />
      <ScannedBillsCard />
    </div>
  );
}
