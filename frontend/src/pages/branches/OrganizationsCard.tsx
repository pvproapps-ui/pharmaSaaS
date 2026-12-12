import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Network, Plus } from 'lucide-react';
import { organizationApi } from '@/api';
import { Branch } from '@/types';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Panel, Empty, toastError } from '@/components/shared/PageBits';

interface Org { id: string; name: string; branches: { id: string; name: string; code: string; isActive: boolean }[] }

/** Group one owner's branches: enables stock transfers and a consolidated view between them */
export function OrganizationsCard({ branches }: { branches: Branch[] }) {
  const qc = useQueryClient();
  const [edit, setEdit] = useState<{ id?: string; name: string; branchIds: string[] } | null>(null);
  const { data: orgs = [] } = useQuery({ queryKey: ['organizations'], queryFn: () => organizationApi.getAll().then((r) => r.data.data as Org[]) });
  const save = useMutation({
    mutationFn: async () => {
      if (edit!.id) await organizationApi.update(edit!.id, { name: edit!.name, branchIds: edit!.branchIds });
      else await organizationApi.create({ name: edit!.name, branchIds: edit!.branchIds });
    },
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['organizations'] }); setEdit(null); toast({ title: 'Organisation saved', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const owner = (branchId: string) => orgs.find((o) => o.branches.some((b) => b.id === branchId));

  return (
    <Panel title="Organisations (multi-branch owners)" subtitle="Branches in one organisation can transfer stock to each other and see consolidated figures. Never group different owners."
      actions={<Button size="sm" className="gap-1" onClick={() => setEdit({ name: '', branchIds: [] })}><Plus className="h-3.5 w-3.5" /> New</Button>}>
      {orgs.length === 0 ? <Empty>No organisations yet.</Empty> : (
        <ul className="divide-y divide-border">
          {orgs.map((o) => (
            <li key={o.id} className="px-4 py-3 flex flex-wrap items-center gap-2">
              <Network className="h-4 w-4 text-primary" /><span className="font-medium">{o.name}</span>
              <span className="text-sm text-muted-foreground flex-1">{o.branches.map((b) => b.name).join(', ') || 'no branches'}</span>
              <Button size="sm" variant="outline" onClick={() => setEdit({ id: o.id, name: o.name, branchIds: o.branches.map((b) => b.id) })}>Edit</Button>
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!edit} onClose={() => setEdit(null)} title={edit?.id ? 'Edit organisation' : 'New organisation'}>
        {edit && (
          <div className="space-y-3">
            <Input label="Owner / organisation name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} autoFocus />
            <div className="max-h-64 overflow-y-auto border border-border rounded-lg divide-y divide-border">
              {branches.map((b) => {
                const other = owner(b.id);
                const taken = other && other.id !== edit.id;
                return (
                  <label key={b.id} className={`flex items-center gap-2 px-3 py-2 text-sm ${taken ? 'opacity-50' : ''}`}>
                    <input type="checkbox" disabled={!!taken} checked={edit.branchIds.includes(b.id)}
                      onChange={(e) => setEdit({ ...edit, branchIds: e.target.checked ? [...edit.branchIds, b.id] : edit.branchIds.filter((x) => x !== b.id) })} />
                    {b.name} <span className="text-muted-foreground">({b.code})</span>{taken && <span className="text-xs ml-auto">in {other!.name}</span>}
                  </label>
                );
              })}
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setEdit(null)}>Cancel</Button>
              <Button loading={save.isPending} disabled={edit.name.trim().length < 2} onClick={() => save.mutate()}>Save</Button>
            </div>
          </div>
        )}
      </Dialog>
    </Panel>
  );
}
