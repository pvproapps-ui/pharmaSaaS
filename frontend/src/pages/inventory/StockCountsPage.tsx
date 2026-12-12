import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ClipboardCheck, Plus, Save, Send, X } from 'lucide-react';
import { stockCountApi, settingsApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDate, formatDateTime } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PageHeader, Panel, Th, Td, Empty, toastError } from '@/components/shared/PageBits';

interface CountItem {
  id: string; medicineId: string; batchId: string | null; systemQty: number; countedQty: number | null; variance: number | null;
  medicine: { productName: string; strength: string | null; barcode: string | null; rack: { rowName: string; colName: string | null } | null } | null;
  batch: { batchNo: string; expiryDate: string } | null;
}

export function StockCountsPage() {
  const role = useAuthStore((s) => s.user?.role) || '';
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const canPost = ['BRANCH_ADMIN', 'MANAGER', 'MASTER_ADMIN'].includes(role);
  const qc = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [scope, setScope] = useState({ category: '', rackId: '', notes: '' });
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [filter, setFilter] = useState('');

  const { data: counts = [] } = useQuery({ queryKey: ['stock-counts'], queryFn: () => stockCountApi.getAll().then((r) => r.data.data) });
  const { data: racks = [] } = useQuery({ queryKey: ['racks'], queryFn: () => settingsApi.getRacks().then((r) => r.data.data) });
  const { data: count } = useQuery({ queryKey: ['stock-count', openId], enabled: !!openId, queryFn: () => stockCountApi.getById(openId!).then((r) => r.data.data) });

  const create = useMutation({
    mutationFn: () => stockCountApi.create({ category: scope.category || undefined, rackId: scope.rackId || undefined, notes: scope.notes || undefined }),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['stock-counts'] }); setCreating(false); setOpenId(r.data.data.id); setEdits({}); toast({ title: `Count ${r.data.data.countNo} started`, variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const save = useMutation({
    mutationFn: () => stockCountApi.saveItems(openId!, Object.entries(edits).map(([id, v]) => ({ id, countedQty: v === '' ? null : Number(v) }))),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['stock-count', openId] }); setEdits({}); toast({ title: 'Counts saved', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const post = useMutation({
    mutationFn: async () => { if (Object.keys(edits).length) await stockCountApi.saveItems(openId!, Object.entries(edits).map(([id, v]) => ({ id, countedQty: v === '' ? null : Number(v) }))); return stockCountApi.post(openId!); },
    onSuccess: (r) => {
      const d = r.data.data;
      qc.invalidateQueries({ queryKey: ['stock-counts'] }); qc.invalidateQueries({ queryKey: ['stock-count', openId] }); qc.invalidateQueries({ queryKey: ['medicines'] });
      setEdits({});
      toast({ title: `Posted: ${d.lines} lines changed`, description: `+${d.unitsAdded} / −${d.unitsRemoved} units, value change ${formatCurrency(d.valueChange, symbol)}`, variant: 'success' });
    },
    onError: (e) => toastError(e),
  });
  const cancel = useMutation({
    mutationFn: () => stockCountApi.cancel(openId!),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['stock-counts'] }); qc.invalidateQueries({ queryKey: ['stock-count', openId] }); },
    onError: (e) => toastError(e),
  });

  const items: CountItem[] = useMemo(() => {
    const all: CountItem[] = count?.items ?? [];
    const f = filter.trim().toLowerCase();
    return f ? all.filter((i) => `${i.medicine?.productName} ${i.medicine?.barcode ?? ''} ${i.batch?.batchNo ?? ''}`.toLowerCase().includes(f)) : all;
  }, [count, filter]);
  const counted = (count?.items ?? []).filter((i: CountItem) => i.countedQty != null || edits[i.id] != null && edits[i.id] !== '').length;
  const isOpen = count?.status === 'OPEN';

  return (
    <div className="space-y-6 page-enter">
      <PageHeader icon={ClipboardCheck} title="Stock Counts" subtitle="Count the shelves; differences are posted to stock with a full audit trail"
        actions={canPost && <Button className="gap-2" onClick={() => setCreating(true)}><Plus className="h-4 w-4" /> New count</Button>} />

      <div className="grid lg:grid-cols-[280px_1fr] gap-4">
        <Panel title="Counts">
          {counts.length === 0 ? <Empty>No counts yet.</Empty> : (
            <ul className="divide-y divide-border">
              {counts.map((c: { id: string; countNo: string; status: string; createdAt: string; notes: string | null; _count: { items: number } }) => (
                <li key={c.id}>
                  <button onClick={() => { setOpenId(c.id); setEdits({}); }} className={`w-full text-left px-4 py-3 hover:bg-muted/40 ${openId === c.id ? 'bg-primary/5' : ''}`}>
                    <div className="flex items-center gap-2"><span className="font-medium text-sm">{c.countNo.split('/').pop()}</span>
                      <Badge variant={c.status === 'OPEN' ? 'warning' : c.status === 'POSTED' ? 'success' : 'secondary'}>{c.status.toLowerCase()}</Badge></div>
                    <p className="text-xs text-muted-foreground">{formatDate(c.createdAt)} · {c._count.items} lines{c.notes ? ` · ${c.notes}` : ''}</p>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel title={count ? `Count ${count.countNo}` : 'Select a count'}
          subtitle={count ? `${counted} of ${count.items.length} lines counted${count.postedAt ? ` · posted ${formatDateTime(count.postedAt)}` : ''}` : 'Start a count, print or walk the shelves, enter what you find.'}
          actions={count && isOpen && (
            <div className="flex gap-2 flex-wrap">
              <Button size="sm" variant="outline" className="gap-1" disabled={!Object.keys(edits).length} loading={save.isPending} onClick={() => save.mutate()}><Save className="h-3.5 w-3.5" /> Save</Button>
              {canPost && <Button size="sm" className="gap-1" loading={post.isPending} onClick={() => { if (confirm('Post this count? Counted lines that differ will change stock now.')) post.mutate(); }}><Send className="h-3.5 w-3.5" /> Post differences</Button>}
              {canPost && <Button size="sm" variant="ghost" className="gap-1 text-destructive" onClick={() => { if (confirm('Cancel this count? Stock will not change.')) cancel.mutate(); }}><X className="h-3.5 w-3.5" /> Cancel</Button>}
            </div>
          )}>
          {!count ? <Empty>—</Empty> : (
            <>
              <div className="p-3 border-b border-border"><Input placeholder="Find medicine, barcode or batch…" value={filter} onChange={(e) => setFilter(e.target.value)} /></div>
              <div className="overflow-x-auto max-h-[60vh]">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 sticky top-0"><tr><Th>Medicine</Th><Th>Batch</Th><Th>Rack</Th><Th right>System</Th><Th right>Counted</Th><Th right>Difference</Th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {items.map((i) => {
                      const v = edits[i.id] ?? (i.countedQty == null ? '' : String(i.countedQty));
                      const diff = isOpen ? (v === '' ? null : Number(v) - i.systemQty) : i.variance;
                      return (
                        <tr key={i.id}>
                          <Td>{i.medicine?.productName}{i.medicine?.strength ? ` ${i.medicine.strength}` : ''}</Td>
                          <Td className="font-mono text-xs">{i.batch ? `${i.batch.batchNo} · ${formatDate(i.batch.expiryDate)}` : <span className="text-muted-foreground">not batched</span>}</Td>
                          <Td className="text-xs">{i.medicine?.rack ? `${i.medicine.rack.rowName}${i.medicine.rack.colName ? `-${i.medicine.rack.colName}` : ''}` : '—'}</Td>
                          <Td right>{i.systemQty}</Td>
                          <Td right>
                            {isOpen ? (
                              <input type="number" min={0} inputMode="numeric" aria-label={`Counted ${i.medicine?.productName}`} value={v}
                                onChange={(e) => setEdits({ ...edits, [i.id]: e.target.value })}
                                className="w-20 h-8 rounded-md border border-input bg-background px-2 text-right" />
                            ) : (i.countedQty ?? '—')}
                          </Td>
                          <Td right className={diff ? (diff < 0 ? 'text-red-600 font-semibold' : 'text-emerald-600 font-semibold') : ''}>{diff == null ? '—' : diff > 0 ? `+${diff}` : diff}</Td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {isOpen && <p className="text-xs text-muted-foreground p-3 border-t border-border">Leave a line empty if you did not count it — only counted lines change stock. Differences are taken against stock at the moment you post, so sales made while counting are allowed for.</p>}
            </>
          )}
        </Panel>
      </div>

      <Dialog open={creating} onClose={() => setCreating(false)} title="New stock count" description="Snapshots current stock per batch. Leave filters empty to count everything.">
        <div className="space-y-3">
          <Input label="Category (optional)" value={scope.category} onChange={(e) => setScope({ ...scope, category: e.target.value })} placeholder="e.g. Tablet" />
          <label className="block text-sm">
            <span className="block font-medium mb-1.5">Rack (optional)</span>
            <select value={scope.rackId} onChange={(e) => setScope({ ...scope, rackId: e.target.value })} className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm">
              <option value="">All racks</option>
              {racks.map((r) => <option key={r.id} value={r.id}>{r.rowName}{r.colName ? `-${r.colName}` : ''}</option>)}
            </select>
          </label>
          <Input label="Note" value={scope.notes} onChange={(e) => setScope({ ...scope, notes: e.target.value })} placeholder="e.g. Month-end count" />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
            <Button loading={create.isPending} onClick={() => create.mutate()}>Start count</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
