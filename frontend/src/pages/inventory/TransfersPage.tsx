import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, Plus, Trash2, PackageCheck, Undo2 } from 'lucide-react';
import { transferApi, medicineApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PageHeader, Panel, PillTabs, Th, Td, Empty, toastError, newKey } from '@/components/shared/PageBits';

interface Transfer {
  id: string; transferNo: string; status: string; notes: string | null; dispatchedAt: string; receivedAt: string | null;
  fromBranch: { id: string; name: string }; toBranch: { id: string; name: string };
  items: { id: string; qty: number; batchNo: string | null; unitCost: number; medicine: { productName: string; strength: string | null } | null }[];
}
interface Line { medicineId: string; name: string; instock: number; qty: number }

export function TransfersPage() {
  const user = useAuthStore((s) => s.user);
  const symbol = user?.branch?.symbol || '₹';
  const myBranch = user?.branchId;
  const canManage = ['BRANCH_ADMIN', 'MANAGER', 'MASTER_ADMIN'].includes(user?.role || '');
  const qc = useQueryClient();
  const [dir, setDir] = useState<'in' | 'out'>('in');
  const [creating, setCreating] = useState(false);
  const [toBranchId, setTo] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [search, setSearch] = useState('');
  const [key, setKey] = useState(newKey);

  const { data: targets = [] } = useQuery({ queryKey: ['transfer-targets'], queryFn: () => transferApi.targets().then((r) => r.data.data) });
  const { data: list = [], isLoading } = useQuery({ queryKey: ['transfers', dir], queryFn: () => transferApi.getAll(dir).then((r) => r.data.data as Transfer[]) });
  const { data: found = [] } = useQuery({
    queryKey: ['transfer-med-search', search], enabled: search.trim().length >= 2,
    queryFn: () => medicineApi.getAll({ search, limit: 8, activeOnly: true }).then((r) => r.data.data),
  });

  const refresh = () => { qc.invalidateQueries({ queryKey: ['transfers'] }); qc.invalidateQueries({ queryKey: ['medicines'] }); };
  const create = useMutation({
    mutationFn: () => transferApi.create({ toBranchId, notes: notes || undefined, items: lines.map((l) => ({ medicineId: l.medicineId, qty: l.qty })) }, key),
    onSuccess: (r) => { refresh(); setCreating(false); setLines([]); setNotes(''); setKey(newKey()); setDir('out'); toast({ title: `Transfer ${r.data.data.transferNo} dispatched`, description: 'Stock left this branch. The receiving branch confirms on arrival.', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const receive = useMutation({ mutationFn: (id: string) => transferApi.receive(id), onSuccess: () => { refresh(); toast({ title: 'Received — stock added with the same batch and expiry', variant: 'success' }); }, onError: (e) => toastError(e) });
  const cancel = useMutation({ mutationFn: (id: string) => transferApi.cancel(id), onSuccess: () => { refresh(); toast({ title: 'Transfer cancelled — stock returned', variant: 'success' }); }, onError: (e) => toastError(e) });

  const total = useMemo(() => list.reduce((s, t) => s + (t.status === 'DISPATCHED' ? 1 : 0), 0), [list]);
  const add = (m: { id: string; productName: string; strength?: string | null; instock: number }) => {
    if (lines.some((l) => l.medicineId === m.id)) return;
    setLines([...lines, { medicineId: m.id, name: `${m.productName}${m.strength ? ` ${m.strength}` : ''}`, instock: m.instock, qty: 1 }]);
    setSearch('');
  };

  return (
    <div className="space-y-6 page-enter">
      <PageHeader icon={ArrowRightLeft} title="Branch Transfers" subtitle="Move stock between branches of your own organisation — dispatched here, confirmed on arrival there"
        actions={canManage && targets.length > 0 && <Button className="gap-2" onClick={() => { setCreating(true); setTo(targets[0]?.id ?? ''); }}><Plus className="h-4 w-4" /> Send stock</Button>} />

      {targets.length === 0 && (
        <div className="rounded-xl border border-dashed border-border p-4 text-sm text-muted-foreground">
          This branch is not grouped with other branches yet. Ask PharmaSmart support to link your branches into one organisation to enable transfers and consolidated reports.
        </div>
      )}

      <PillTabs value={dir} onChange={setDir} options={[{ value: 'in', label: 'Incoming', count: dir === 'in' ? total : undefined }, { value: 'out', label: 'Sent' }]} />

      <Panel>
        {isLoading ? <Empty>Loading…</Empty> : list.length === 0 ? <Empty>No {dir === 'in' ? 'incoming' : 'outgoing'} transfers.</Empty> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50"><tr><Th>Transfer</Th><Th>{dir === 'in' ? 'From' : 'To'}</Th><Th>Items</Th><Th right>Value at cost</Th><Th center>Status</Th><Th center>Action</Th></tr></thead>
              <tbody className="divide-y divide-border">
                {list.map((t) => (
                  <tr key={t.id}>
                    <Td><p className="font-medium">{t.transferNo.split('/').pop()}</p><p className="text-xs text-muted-foreground">{formatDateTime(t.dispatchedAt)}</p></Td>
                    <Td>{dir === 'in' ? t.fromBranch.name : t.toBranch.name}</Td>
                    <Td className="text-xs">{t.items.map((i) => `${i.medicine?.productName ?? '?'} × ${i.qty}${i.batchNo ? ` (${i.batchNo})` : ''}`).join(', ')}</Td>
                    <Td right>{formatCurrency(t.items.reduce((s, i) => s + i.qty * i.unitCost, 0), symbol)}</Td>
                    <Td center><Badge variant={t.status === 'RECEIVED' ? 'success' : t.status === 'CANCELLED' ? 'secondary' : 'warning'}>{t.status === 'DISPATCHED' ? 'In transit' : t.status.toLowerCase()}</Badge></Td>
                    <Td center>
                      {t.status === 'DISPATCHED' && canManage && t.toBranch.id === myBranch && (
                        <Button size="sm" className="gap-1" loading={receive.isPending} onClick={() => { if (confirm('Confirm these items arrived?')) receive.mutate(t.id); }}><PackageCheck className="h-3.5 w-3.5" /> Receive</Button>
                      )}
                      {t.status === 'DISPATCHED' && canManage && t.fromBranch.id === myBranch && (
                        <Button size="sm" variant="outline" className="gap-1" loading={cancel.isPending} onClick={() => { if (confirm('Cancel and take the stock back?')) cancel.mutate(t.id); }}><Undo2 className="h-3.5 w-3.5" /> Cancel</Button>
                      )}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>

      <Dialog open={creating} onClose={() => setCreating(false)} size="xl" title="Send stock to another branch" description="Earliest-expiring sellable stock goes first. Expired or blocked stock is never sent.">
        <div className="space-y-3">
          <label className="block text-sm">
            <span className="block font-medium mb-1.5">To branch</span>
            <select value={toBranchId} onChange={(e) => setTo(e.target.value)} className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm">
              {targets.map((b: { id: string; name: string }) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
          <div className="relative">
            <Input label="Add medicine" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search by name or barcode" />
            {found.length > 0 && search.trim().length >= 2 && (
              <ul className="absolute z-10 mt-1 w-full bg-card border border-border rounded-lg shadow-lg max-h-56 overflow-y-auto">
                {found.map((m: { id: string; productName: string; strength?: string | null; instock: number }) => (
                  <li key={m.id}><button className="w-full text-left px-3 py-2 hover:bg-muted text-sm flex justify-between" onClick={() => add(m)} disabled={m.instock <= 0}>
                    <span>{m.productName}{m.strength ? ` ${m.strength}` : ''}</span><span className="text-muted-foreground">{m.instock} in stock</span>
                  </button></li>
                ))}
              </ul>
            )}
          </div>
          {lines.length > 0 && (
            <table className="w-full text-sm border border-border rounded-lg overflow-hidden">
              <thead className="bg-muted/50"><tr><Th>Medicine</Th><Th right>In stock</Th><Th right>Send</Th><Th /></tr></thead>
              <tbody className="divide-y divide-border">
                {lines.map((l, i) => (
                  <tr key={l.medicineId}>
                    <Td>{l.name}</Td><Td right>{l.instock}</Td>
                    <Td right><input type="number" min={1} max={l.instock} value={l.qty} aria-label={`Quantity of ${l.name}`}
                      onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, qty: Math.max(1, Math.floor(Number(e.target.value) || 1)) } : x)))}
                      className="w-20 h-8 rounded-md border border-input bg-background px-2 text-right" /></Td>
                    <Td center><button aria-label="Remove" onClick={() => setLines(lines.filter((_, j) => j !== i))} className="p-1 hover:text-destructive"><Trash2 className="h-4 w-4" /></button></Td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <Input label="Note" value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="e.g. Sent with delivery boy Ravi" />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setCreating(false)}>Cancel</Button>
            <Button loading={create.isPending} disabled={!toBranchId || !lines.length || lines.some((l) => l.qty > l.instock)} onClick={() => create.mutate()}>Dispatch</Button>
          </div>
        </div>
      </Dialog>
    </div>
  );
}
