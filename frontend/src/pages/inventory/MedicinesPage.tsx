import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Barcode, AlertTriangle, Calendar, Package, Trash2, Edit, ChevronLeft, ChevronRight } from 'lucide-react';
import { useSearchParams } from 'react-router-dom';
import { medicineApi } from '@/api';
import api from '@/api/client';
import { Medicine } from '@/types';
import { MedicineForm } from '@/components/forms/MedicineForm';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StatsCard } from '@/components/shared/StatsCard';
import { toast } from '@/hooks/use-toast';
import { formatCurrency, formatDate, isExpired, isExpiringSoon } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

type StatusFilter = 'all' | 'low' | 'out' | 'expired' | 'expiring';

export function MedicinesPage() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '$';
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const status: StatusFilter = (searchParams.get('status') as StatusFilter) || 'all';

  const openBarcode = async (id: string, name: string) => {
    try {
      const res = await api.get(`/medicines/${id}/barcode`, { responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const win = window.open('', '_blank');
      if (win) {
        win.document.write(`<!DOCTYPE html><html><head><title>Barcode - ${name}</title>
<style>
  body { margin: 0; font-family: sans-serif; background: #f5f5f5; display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 100vh; gap: 20px; }
  .card { background: #fff; border-radius: 12px; padding: 32px 40px; box-shadow: 0 4px 24px rgba(0,0,0,0.10); display: flex; flex-direction: column; align-items: center; gap: 16px; }
  h2 { margin: 0; font-size: 16px; color: #333; text-align: center; }
  img { display: block; max-width: 320px; }
  .actions { display: flex; gap: 10px; }
  button { padding: 8px 24px; border-radius: 8px; border: none; cursor: pointer; font-size: 14px; font-weight: 600; }
  .btn-print { background: #4A3FB5; color: #fff; }
  .btn-print:hover { background: #3730a3; }
  .btn-close { background: #e5e7eb; color: #374151; }
  .btn-close:hover { background: #d1d5db; }
  @media print { .actions { display: none; } body { background: #fff; } .card { box-shadow: none; padding: 0; } }
</style></head><body>
<div class="card">
  <h2>${name}</h2>
  <img src="${url}" />
  <div class="actions">
    <button class="btn-print" onclick="window.print()">Print</button>
    <button class="btn-close" onclick="window.close()">Close</button>
  </div>
</div>
</body></html>`);
        win.document.close();
      }
    } catch {
      toast({ title: 'Failed to load barcode', variant: 'destructive' });
    }
  };

  const setStatus = (s: StatusFilter) => {
    const p = new URLSearchParams(searchParams);
    if (s === 'all') p.delete('status');
    else p.set('status', s);
    setSearchParams(p, { replace: true });
  };
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editMedicine, setEditMedicine] = useState<Medicine | null>(null);
  const limit = 20;

  const { data: stockSummary } = useQuery({
    queryKey: ['medicine-stock-summary'],
    queryFn: () => medicineApi.getStockSummary().then((r) => r.data.data),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['medicines', { search, status, page }],
    queryFn: () => medicineApi.getAll({
      search: search || undefined,
      status: status !== 'all' ? status : undefined,
      page,
      limit,
    }).then((r) => r.data),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => medicineApi.delete(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['medicines'] });
      toast({ title: 'Medicine deleted', variant: 'success' });
    },
    onError: () => toast({ title: 'Cannot delete — medicine has sales records', variant: 'destructive' }),
  });

  const medicines: Medicine[] = data?.data || [];
  const meta = data?.meta;

  const getStockBadge = (m: Medicine) => {
    if (m.instock === 0) return <Badge variant="destructive">Out of Stock</Badge>;
    if (m.instock <= m.shortStock) return <Badge variant="warning">Low Stock</Badge>;
    return <Badge variant="success">In Stock</Badge>;
  };

  const getExpiryBadge = (m: Medicine) => {
    if (!m.expireDate) return null;
    if (isExpired(m.expireDate)) return <Badge variant="destructive">Expired</Badge>;
    if (isExpiringSoon(m.expireDate, 7)) return <Badge variant="destructive">{formatDate(m.expireDate)}</Badge>;
    if (isExpiringSoon(m.expireDate)) return <Badge variant="warning">{formatDate(m.expireDate)}</Badge>;
    return <span className="text-xs text-muted-foreground">{formatDate(m.expireDate)}</span>;
  };

  const statusTabs: { key: StatusFilter; label: string; color: string }[] = [
    { key: 'all', label: 'All', color: 'text-foreground' },
    { key: 'low', label: `Low Stock (${stockSummary?.shortStock || 0})`, color: 'text-amber-600' },
    { key: 'out', label: `Out of Stock (${stockSummary?.outOfStock || 0})`, color: 'text-red-600' },
    { key: 'expired', label: `Expired (${stockSummary?.expired || 0})`, color: 'text-destructive' },
    { key: 'expiring', label: `Expiring Soon (${stockSummary?.expiringSoon || 0})`, color: 'text-orange-600' },
  ];

  return (
    <>
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Inventory</h1>
          <p className="text-sm text-muted-foreground">{meta?.total || 0} medicines</p>
        </div>
        <Button size="sm" onClick={() => { setEditMedicine(null); setFormOpen(true); }}>
          <Plus className="h-3.5 w-3.5" />Add Medicine
        </Button>
      </div>

      {/* Stats */}
      {stockSummary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          <StatsCard title="Total" value={stockSummary.total} icon={Package} iconColor="text-blue-600" iconBg="bg-blue-100 dark:bg-blue-900/30" />
          <StatsCard title="In Stock" value={stockSummary.inStock} icon={Package} iconColor="text-emerald-600" iconBg="bg-emerald-100 dark:bg-emerald-900/30" />
          <StatsCard title="Low Stock" value={stockSummary.shortStock} icon={AlertTriangle} iconColor="text-amber-600" iconBg="bg-amber-100 dark:bg-amber-900/30" />
          <StatsCard title="Out of Stock" value={stockSummary.outOfStock} icon={AlertTriangle} iconColor="text-red-600" iconBg="bg-red-100 dark:bg-red-900/30" />
          <StatsCard title="Expired" value={stockSummary.expired} icon={Calendar} iconColor="text-destructive" iconBg="bg-red-100 dark:bg-red-900/30" />
          <StatsCard title="Expiring Soon" value={stockSummary.expiringSoon} icon={Calendar} iconColor="text-orange-600" iconBg="bg-orange-100 dark:bg-orange-900/30" />
        </div>
      )}

      {/* Filters */}
      <Card>
        <CardContent className="p-4">
          <div className="flex flex-col sm:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
              <input
                value={search}
                onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                placeholder="Search by name, generic, product ID..."
                className="w-full h-9 pl-8 pr-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
              />
            </div>
            <div className="flex gap-1 flex-wrap">
              {statusTabs.map((t) => (
                <button
                  key={t.key}
                  onClick={() => { setStatus(t.key); setPage(1); }}
                  className={`px-3 py-1.5 text-xs rounded-lg border transition-colors ${
                    status === t.key ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-muted'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Medicine</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden md:table-cell">Generic / Form</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">MRP</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Stock</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Status</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs hidden lg:table-cell">Expiry</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {isLoading ? (
                  Array.from({ length: 8 }).map((_, i) => (
                    <tr key={i}>
                      {Array.from({ length: 7 }).map((_, j) => (
                        <td key={j} className="px-4 py-3"><div className="h-4 bg-muted rounded animate-pulse" /></td>
                      ))}
                    </tr>
                  ))
                ) : medicines.map((m) => (
                  <tr key={m.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {m.productImage ? (
                          <img src={`/uploads/${m.productImage}`} alt="" className="w-8 h-8 rounded object-cover flex-shrink-0" />
                        ) : (
                          <div className="w-8 h-8 rounded bg-muted flex items-center justify-center flex-shrink-0">
                            <Package className="h-4 w-4 text-muted-foreground" />
                          </div>
                        )}
                        <div>
                          <p className="font-medium">{m.productName}</p>
                          <p className="text-xs text-muted-foreground font-mono">{m.productId}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell">
                      <p className="text-muted-foreground">{m.genericName || '—'}</p>
                      <p className="text-xs text-muted-foreground">{m.form}{m.strength ? ` · ${m.strength}` : ''}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold">{formatCurrency(m.mrp, symbol)}</td>
                    <td className="px-4 py-3 text-center">
                      <span className={m.instock === 0 ? 'text-destructive font-bold' : m.instock <= m.shortStock ? 'text-amber-600 font-semibold' : ''}>
                        {m.instock}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center hidden sm:table-cell">{getStockBadge(m)}</td>
                    <td className="px-4 py-3 text-center hidden lg:table-cell">{getExpiryBadge(m)}</td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={() => openBarcode(m.id, m.productName)}
                          className="p-1 hover:text-primary transition-colors"
                          title="View Barcode"
                        >
                          <Barcode className="h-4 w-4" />
                        </button>
                        <button className="p-1 hover:text-primary transition-colors" onClick={() => { setEditMedicine(m); setFormOpen(true); }}><Edit className="h-4 w-4" /></button>
                        <button
                          onClick={() => { if (confirm('Delete this medicine?')) deleteMutation.mutate(m.id); }}
                          className="p-1 hover:text-destructive transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {!isLoading && medicines.length === 0 && (
                  <tr>
                    <td colSpan={7} className="text-center py-12 text-muted-foreground">
                      <Package className="h-12 w-12 mx-auto mb-3 opacity-30" />
                      <p>No medicines found</p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-border">
              <p className="text-xs text-muted-foreground">
                {((page - 1) * limit) + 1}–{Math.min(page * limit, meta.total)} of {meta.total}
              </p>
              <div className="flex gap-1">
                <Button variant="outline" size="icon" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" onClick={() => setPage(p => p + 1)} disabled={page >= meta.totalPages}>
                  <ChevronRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
    </div>

    <MedicineForm
      open={formOpen}
      onClose={() => { setFormOpen(false); setEditMedicine(null); }}
      medicine={editMedicine}
    />
    </>
  );
}
