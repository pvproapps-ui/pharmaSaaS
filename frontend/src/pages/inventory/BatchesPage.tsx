import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Package2, AlertTriangle, AlertCircle, CheckCircle2, Download, Trash2, Undo2 } from 'lucide-react';
import { batchApi, exportApi, purchaseApi } from '@/api';
import { toast } from '@/hooks/use-toast';
import { MedicineBatch } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { formatCurrency } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

type BatchRow = MedicineBatch & { purchase?: { id: string; invoiceNo: string; supplier?: { id: string; name: string } | null } | null };

const STATUS_FILTERS = [
  { value: '', label: 'All Batches' },
  { value: 'active', label: 'Active' },
  { value: 'expiring', label: 'Expiring (30d)' },
  { value: 'expired', label: 'Expired' },
];

const getBatchStatus = (batch: MedicineBatch) => {
  const now = new Date();
  const expiry = new Date(batch.expiryDate);
  const in30 = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  if (expiry < now) return 'expired';
  if (expiry <= in30) return 'expiring';
  return 'active';
};

const getDaysLeft = (expiry: string) => {
  const diff = new Date(expiry).getTime() - Date.now();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
};

export function BatchesPage() {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '₹';
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  const { data, isLoading } = useQuery({
    queryKey: ['batches', statusFilter, page],
    queryFn: () => batchApi.getAll({ status: statusFilter || undefined, page, limit: 50 }).then((r) => r.data),
  });

  const { data: summaryData } = useQuery({
    queryKey: ['batch-expiry-summary'],
    queryFn: () => batchApi.getExpirySummary().then((r) => r.data.data),
  });

  const qc = useQueryClient();
  const role = useAuthStore((st) => st.user?.role || '');
  const canManage = ['MASTER_ADMIN', 'BRANCH_ADMIN', 'MANAGER'].includes(role);
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['batches'] });
    qc.invalidateQueries({ queryKey: ['batch-expiry-summary'] });
    qc.invalidateQueries({ queryKey: ['medicines'] });
  };
  const onError = (err: { response?: { data?: { message?: string } } }) => toast({ title: err.response?.data?.message || 'Action failed', variant: 'destructive' });

  const writeOffMutation = useMutation({
    mutationFn: (id: string) => batchApi.writeOff(id),
    onSuccess: () => { refresh(); toast({ title: 'Batch written off', variant: 'success' }); },
    onError,
  });
  const writeOffAllMutation = useMutation({
    mutationFn: () => batchApi.writeOffAllExpired(),
    onSuccess: (res) => { refresh(); const d = res.data.data; toast({ title: `${d.units} units written off from ${d.batches} expired batches`, variant: 'success' }); },
    onError,
  });
  // Expired stock goes back to the supplier as a debit note against the original purchase
  const returnMutation = useMutation({
    mutationFn: (b: BatchRow) =>
      purchaseApi.processReturn({ purchaseId: b.purchase!.id, items: [{ medicineId: b.medicineId, qty: b.qty, batchId: b.id }] }),
    onSuccess: (res) => { refresh(); toast({ title: 'Returned to supplier', description: `Debit note ${(res.data as { data?: { returnNo?: string } }).data?.returnNo ?? ''}`, variant: 'success' }); },
    onError,
  });

  const handleExport = async () => {
    try {
      const res = await exportApi.expiry();
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'expiry_report.xlsx';
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      // ignore
    }
  };

  const batches: BatchRow[] = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-6 page-enter">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-bold flex items-center gap-2">
            <Package2 className="h-5 w-5 sm:h-6 sm:w-6 text-primary" />
            Batch Management
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">Track medicine batches and expiry dates</p>
        </div>
        <div className="flex gap-2 self-start sm:self-auto flex-wrap">
          {canManage && (summaryData?.expired ?? 0) > 0 && (
            <Button variant="outline" className="gap-2 text-destructive" loading={writeOffAllMutation.isPending}
              onClick={() => { if (confirm(`Write off all stock in ${summaryData?.expired} expired batches?`)) writeOffAllMutation.mutate(); }}>
              <Trash2 className="h-4 w-4" /> Write off all expired
            </Button>
          )}
          <Button variant="outline" onClick={handleExport} className="gap-2">
            <Download className="h-4 w-4" /> Export Expiry Report
          </Button>
        </div>
      </div>

      {/* Summary Cards */}
      {summaryData && (
        <div className="mobile-tiles grid grid-cols-3 gap-2 sm:gap-4">
          <div className="bg-card border border-border rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-4">
            <div className="w-9 h-9 sm:w-10 sm:h-10 flex-shrink-0 rounded-xl bg-red-100 flex items-center justify-center">
              <AlertCircle className="h-5 w-5 text-red-500" />
            </div>
            <div>
              <p className="text-2xl font-bold">{summaryData.expired}</p>
              <p className="text-xs text-muted-foreground">Expired Batches (with stock)</p>
            </div>
          </div>
          <div className="bg-card border border-border rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-4">
            <div className="w-9 h-9 sm:w-10 sm:h-10 flex-shrink-0 rounded-xl bg-amber-100 flex items-center justify-center">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
            </div>
            <div>
              <p className="text-2xl font-bold">{summaryData.expiring30}</p>
              <p className="text-xs text-muted-foreground">Expiring in 30 Days</p>
            </div>
          </div>
          <div className="bg-card border border-border rounded-2xl p-3 sm:p-4 flex flex-col sm:flex-row items-start sm:items-center gap-2 sm:gap-4">
            <div className="w-9 h-9 sm:w-10 sm:h-10 flex-shrink-0 rounded-xl bg-blue-100 flex items-center justify-center">
              <AlertTriangle className="h-5 w-5 text-blue-500" />
            </div>
            <div>
              <p className="text-2xl font-bold">{summaryData.expiring60}</p>
              <p className="text-xs text-muted-foreground">Expiring in 31–60 Days</p>
            </div>
          </div>
        </div>
      )}

      {/* Filter tabs */}
      <div className="flex gap-2 flex-wrap">
        {STATUS_FILTERS.map((f) => (
          <button
            key={f.value}
            onClick={() => { setStatusFilter(f.value); setPage(1); }}
            className={`px-4 py-1.5 rounded-full text-sm font-medium transition-colors border ${
              statusFilter === f.value
                ? 'bg-primary text-primary-foreground border-primary'
                : 'bg-card border-border hover:bg-muted'
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* Batch Table */}
      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-8 text-center text-muted-foreground">Loading batches...</div>
        ) : batches.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground">No batches found</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm table-sticky-actions">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">Medicine</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">Batch No</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">Expiry Date</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground">Days Left</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground">Stock</th>
                  <th className="text-right px-4 py-3 font-medium text-muted-foreground">MRP</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground">Status</th>
                  {canManage && <th className="text-center px-4 py-3 font-medium text-muted-foreground">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {batches.map((batch) => {
                  const status = getBatchStatus(batch);
                  const days = getDaysLeft(batch.expiryDate);
                  return (
                    <tr key={batch.id} className={`transition-colors ${status === 'expired' ? 'bg-red-50/50 dark:bg-red-900/10' : status === 'expiring' ? 'bg-amber-50/50 dark:bg-amber-900/10' : 'hover:bg-muted/30'}`}>
                      <td className="px-4 py-3">
                        <p className="font-medium">{batch.medicine?.productName}</p>
                        <p className="text-xs text-muted-foreground">{batch.medicine?.genericName}</p>
                      </td>
                      <td className="px-4 py-3 font-mono text-sm">{batch.batchNo}</td>
                      <td className="px-4 py-3">{new Date(batch.expiryDate).toLocaleDateString('en-IN')}</td>
                      <td className="px-4 py-3 text-center">
                        <span className={`font-bold ${days < 0 ? 'text-red-500' : days <= 30 ? 'text-amber-500' : 'text-foreground'}`}>
                          {days < 0 ? `${Math.abs(days)}d ago` : `${days}d`}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-right font-medium">{batch.qty}</td>
                      <td className="px-4 py-3 text-right">{formatCurrency(batch.mrp, symbol)}</td>
                      <td className="px-4 py-3 text-center">
                        {status === 'expired' && <Badge variant="destructive">Expired</Badge>}
                        {status === 'expiring' && <Badge variant="warning">Expiring Soon</Badge>}
                        {status === 'active' && <Badge variant="success" className="gap-1"><CheckCircle2 className="h-3 w-3" />Active</Badge>}
                      </td>
                      {canManage && (
                        <td className="px-4 py-3 text-center whitespace-nowrap">
                          {status === 'expired' && batch.qty > 0 && (
                            <div className="flex items-center justify-center gap-1">
                              {batch.purchase && (
                                <button title={`Return to ${batch.purchase.supplier?.name ?? 'supplier'}`} className="p-1 hover:text-primary"
                                  onClick={() => { if (confirm(`Return ${batch.qty} units of batch ${batch.batchNo} to ${batch.purchase?.supplier?.name ?? 'the supplier'}?`)) returnMutation.mutate(batch); }}>
                                  <Undo2 className="h-4 w-4" />
                                </button>
                              )}
                              <button title="Write off" className="p-1 hover:text-destructive"
                                onClick={() => { if (confirm(`Write off ${batch.qty} expired units of batch ${batch.batchNo}?`)) writeOffMutation.mutate(batch.id); }}>
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {meta && meta.total > 50 && (
          <div className="px-4 py-3 border-t border-border flex items-center justify-between text-sm text-muted-foreground">
            <span>Showing {((page - 1) * 50) + 1}–{Math.min(page * 50, meta.total)} of {meta.total}</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>Previous</Button>
              <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={page * 50 >= meta.total}>Next</Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
