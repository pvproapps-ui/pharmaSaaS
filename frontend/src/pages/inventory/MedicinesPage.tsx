import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Barcode, AlertTriangle, Calendar, Package, Trash2, Edit, ChevronLeft, ChevronRight, FileUp, IndianRupee, History } from 'lucide-react';
import { PriceHistoryModal } from '@/components/shared/ProcurementModals';
import { MedicineImportModal } from '@/components/forms/MedicineImportModal';
import { Link, useSearchParams } from 'react-router-dom';
import { medicineApi } from '@/api';
import api from '@/api/client';
import { Medicine } from '@/types';
import { MedicineForm } from '@/components/forms/MedicineForm';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { StatsCard } from '@/components/shared/StatsCard';
import { toast } from '@/hooks/use-toast';
import { cn, formatCurrency, formatDate, isExpired, isExpiringSoon } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

type StatusFilter = 'all' | 'low' | 'out' | 'expired' | 'expiring' | 'inactive';

export function MedicinesPage() {
  const qc = useQueryClient();
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '$';
  const [searchParams, setSearchParams] = useSearchParams();
  const [productType, setProductType] = useState('');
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
  const [importOpen, setImportOpen] = useState(false);
  const role = useAuthStore((st) => st.user?.role || '');
  const canManage = ['MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'].includes(role);
  const [priceId, setPriceId] = useState<string | null>(null);
  const isAdmin = ['MASTER_ADMIN', 'BRANCH_ADMIN'].includes(role);
  const limit = 20;

  const { data: stockSummary } = useQuery({
    queryKey: ['medicine-stock-summary'],
    queryFn: () => medicineApi.getStockSummary().then((r) => r.data.data),
  });

  const { data, isLoading } = useQuery({
    queryKey: ['medicines', { search, status, page, productType }],
    queryFn: () => medicineApi.getAll({
      search: search || undefined,
      productType: productType || undefined,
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
    onError: (err: { response?: { data?: { message?: string } } }) => toast({ title: err.response?.data?.message || 'Could not delete medicine', description: 'Edit it and untick Active to stop selling it instead.', variant: 'destructive' }),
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
    { key: 'inactive', label: 'Inactive', color: 'text-muted-foreground' },
  ];

  return (
    <>
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-xl font-bold">Inventory</h1>
          <p className="text-sm text-muted-foreground">{meta?.total || 0} medicines</p>
        </div>
        {canManage && (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" aria-label="Import medicines" title="Import medicines" onClick={() => setImportOpen(true)}>
              <FileUp className="h-3.5 w-3.5" /><span className="hidden sm:inline">Import</span>
            </Button>
            <Button size="sm" onClick={() => { setEditMedicine(null); setFormOpen(true); }}>
              <Plus className="h-3.5 w-3.5" />Add Medicine
            </Button>
          </div>
        )}
      </div>

      {/* Stats */}
      {stockSummary && (
        <div className="mobile-tiles grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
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
                placeholder="Search by name, composition, barcode..."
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
              <select aria-label="Generic or branded" value={productType} onChange={(e) => { setProductType(e.target.value); setPage(1); }} className="h-8 px-2 text-xs rounded-lg border border-border bg-background">
                <option value="">All categories</option><option value="BRANDED">Ethical / Branded</option><option value="GENERIC">Generic</option><option value="GENERAL">General products</option><option value="NONE">Category not set</option>
              </select>
            </div>
          </div>
        </CardContent>
      </Card>

      {/* Table */}
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm table-sticky-actions">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Medicine</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden md:table-cell">Generic / Form</th>
                  {canManage && <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs" title="Cost price: rate per pack on the last purchase bill, before GST">CP</th>}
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
                      {Array.from({ length: canManage ? 8 : 7 }).map((_, j) => (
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
                          <p className="font-medium flex items-center gap-1.5 flex-wrap">
                            {m.productName}
                            {m.schedule && m.schedule !== 'OTC' && <Badge variant={['H', 'H1', 'X', 'NARCOTIC'].includes(m.schedule) ? 'destructive' : 'secondary'} className="text-[9px]">Sch {m.schedule}</Badge>}
                            {m.isActive === false && <Badge variant="secondary" className="text-[9px]">Inactive</Badge>}
                          </p>
                          <p className="text-xs text-muted-foreground font-mono">{m.productId}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 hidden md:table-cell">
                      <p className="text-muted-foreground">{m.composition?.name ?? m.genericName ?? '—'}{m.productType && <Badge variant={m.productType === 'GENERIC' ? 'success' : m.productType === 'GENERAL' ? 'secondary' : 'default'} className="ml-1 text-[9px]">{m.productType === 'GENERIC' ? 'Generic' : m.productType === 'GENERAL' ? 'General' : 'Ethical'}</Badge>}</p>
                      <p className="text-xs text-muted-foreground">{m.form}{m.strength ? ` · ${m.strength}` : ''}</p>
                    </td>
                    {canManage && (() => {
                      const cp = Number(m.tradePrice) || 0;
                      const mrp = Number(m.mrp) || 0;
                      // MRP includes GST, the bill rate does not: compare like with like
                      const landed = cp * (1 + Number(m.gstRate || 0) / 100);
                      const margin = cp > 0 && mrp > 0 ? ((mrp - landed) / mrp) * 100 : null;
                      return (
                        <td className="px-4 py-3 text-right" title={cp > 0 ? `Last purchase rate ${formatCurrency(cp, symbol)} per pack${Number(m.gstRate) ? ` + ${Number(m.gstRate)}% GST = ${formatCurrency(landed, symbol)}` : ''}; margin on MRP` : 'Set by the first purchase'}>
                          <p>{cp > 0 ? formatCurrency(cp, symbol) : '—'}</p>
                          {margin != null && <p className={cn('text-[10px]', margin < 0 ? 'text-destructive' : margin < 10 ? 'text-amber-600' : 'text-emerald-600')}>{margin.toFixed(1)}% margin</p>}
                        </td>
                      );
                    })()}
                    <td className="px-4 py-3 text-right font-semibold" title={Number(m.mrp) > 0 ? undefined : "Set by the first purchase"}>{Number(m.mrp) > 0 ? formatCurrency(m.mrp, symbol) : "—"}</td>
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
                        {canManage && <button className="p-1 hover:text-primary transition-colors" title="Purchase prices by supplier" onClick={() => setPriceId(m.id)}><IndianRupee className="h-4 w-4" /></button>}
                        <Link className="p-1 hover:text-primary transition-colors" title="Stock movements" to={`/inventory/ledger?medicineId=${m.id}`}><History className="h-4 w-4" /></Link>
                        {canManage && <button className="p-1 hover:text-primary transition-colors" title="Edit" onClick={() => { setEditMedicine(m); setFormOpen(true); }}><Edit className="h-4 w-4" /></button>}
                        {isAdmin && (<button
                          onClick={() => { if (confirm('Delete this medicine?')) deleteMutation.mutate(m.id); }}
                          className="p-1 hover:text-destructive transition-colors"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>)}
                      </div>
                    </td>
                  </tr>
                ))}
                {!isLoading && medicines.length === 0 && (
                  <tr>
                    <td colSpan={canManage ? 8 : 7} className="text-center py-12 text-muted-foreground">
                      <Package className="h-12 w-12 mx-auto mb-3 opacity-30" />
                      <p>No medicines found</p>
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          {meta && (meta.totalPages ?? 1) > 1 && (
            <div className="flex items-center justify-between px-4 py-3 border-t border-border">
              <p className="text-xs text-muted-foreground">
                {((page - 1) * limit) + 1}–{Math.min(page * limit, meta.total)} of {meta.total}
              </p>
              <div className="flex gap-1">
                <Button variant="outline" size="icon" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}>
                  <ChevronLeft className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" onClick={() => setPage(p => p + 1)} disabled={page >= (meta.totalPages ?? 1)}>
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
    <MedicineImportModal open={importOpen} onClose={() => setImportOpen(false)} />
    <PriceHistoryModal medicineId={priceId} onClose={() => setPriceId(null)} />
    </>
  );
}
