import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Plus, Search, Truck, Trash2, ChevronLeft, ChevronRight, Eye, Edit } from 'lucide-react';
import { supplierApi } from '@/api';
import { Supplier } from '@/types';
import { SupplierForm } from '@/components/forms/SupplierForm';
import { Card, CardContent } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { formatDate, getInitials } from '@/lib/utils';

export function SuppliersPage() {
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [formOpen, setFormOpen] = useState(false);
  const [editSupplier, setEditSupplier] = useState<Supplier | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['suppliers', { search, page }],
    queryFn: () => supplierApi.getAll({ search: search || undefined, page, limit: 20 }).then((r) => r.data),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => supplierApi.delete(id),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['suppliers'] }); toast({ title: 'Supplier deleted', variant: 'success' }); },
    onError: () => toast({ title: 'Cannot delete — supplier has purchase records', variant: 'destructive' }),
  });

  const suppliers: Supplier[] = data?.data || [];
  const meta = data?.meta;

  return (
    <>
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <div>
            <h1 className="text-xl font-bold">Suppliers</h1>
            <p className="text-sm text-muted-foreground">{meta?.total || 0} suppliers</p>
          </div>
          <Button size="sm" onClick={() => { setEditSupplier(null); setFormOpen(true); }}>
            <Plus className="h-3.5 w-3.5" />Add Supplier
          </Button>
        </div>

        <div className="relative max-w-xs">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
          <input value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="Search suppliers..."
            className="w-full h-9 pl-8 pr-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring" />
        </div>

        <Card>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40">
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Supplier</th>
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Contact</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden md:table-cell">Total Amount</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden md:table-cell">Due</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Status</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden lg:table-cell">Since</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {isLoading
                    ? Array.from({ length: 8 }).map((_, i) => <tr key={i}>{Array.from({ length: 7 }).map((_, j) => <td key={j} className="px-4 py-3"><div className="h-4 bg-muted rounded animate-pulse" /></td>)}</tr>)
                    : suppliers.map((s) => (
                      <tr key={s.id} className="hover:bg-muted/30 transition-colors">
                        <td className="px-4 py-3">
                          <div className="flex items-center gap-3">
                            {s.image ? (
                              <img src={`/uploads/${s.image}`} alt="" className="w-8 h-8 rounded-full object-cover" />
                            ) : (
                              <div className="w-8 h-8 rounded-full bg-amber-100 dark:bg-amber-900/30 flex items-center justify-center text-xs font-bold text-amber-600">
                                {getInitials(s.name)}
                              </div>
                            )}
                            <div>
                              <p className="font-medium">{s.name}</p>
                              <p className="text-xs text-muted-foreground font-mono">{s.supplierId}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-4 py-3 text-muted-foreground hidden sm:table-cell">{s.phone || '—'}</td>
                        <td className="px-4 py-3 text-right hidden md:table-cell">{Number(s.ledger?.totalAmount || 0).toFixed(2)}</td>
                        <td className="px-4 py-3 text-right text-destructive hidden md:table-cell">{Number(s.ledger?.totalDue || 0).toFixed(2)}</td>
                        <td className="px-4 py-3 text-center">
                          <Badge variant={s.status ? 'success' : 'destructive'}>{s.status ? 'Active' : 'Inactive'}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right text-xs text-muted-foreground hidden lg:table-cell">{formatDate(s.createdAt)}</td>
                        <td className="px-4 py-3 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button className="p-1 hover:text-primary"><Eye className="h-4 w-4" /></button>
                            <button className="p-1 hover:text-primary" onClick={() => { setEditSupplier(s); setFormOpen(true); }}>
                              <Edit className="h-4 w-4" />
                            </button>
                            <button onClick={() => { if (confirm('Delete supplier?')) deleteMutation.mutate(s.id); }} className="p-1 hover:text-destructive">
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))
                  }
                  {!isLoading && suppliers.length === 0 && (
                    <tr><td colSpan={7} className="text-center py-12 text-muted-foreground"><Truck className="h-12 w-12 mx-auto mb-3 opacity-30" /><p>No suppliers found</p></td></tr>
                  )}
                </tbody>
              </table>
            </div>
            {meta && meta.totalPages > 1 && (
              <div className="flex items-center justify-between px-4 py-3 border-t border-border">
                <p className="text-xs text-muted-foreground">Page {page} of {meta.totalPages}</p>
                <div className="flex gap-1">
                  <Button variant="outline" size="icon" onClick={() => setPage(p => Math.max(1, p - 1))} disabled={page === 1}><ChevronLeft className="h-4 w-4" /></Button>
                  <Button variant="outline" size="icon" onClick={() => setPage(p => p + 1)} disabled={page >= meta.totalPages}><ChevronRight className="h-4 w-4" /></Button>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      <SupplierForm
        open={formOpen}
        onClose={() => { setFormOpen(false); setEditSupplier(null); }}
        supplier={editSupplier}
      />
    </>
  );
}
