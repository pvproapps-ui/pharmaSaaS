import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Landmark, CheckCircle2 } from 'lucide-react';
import { nationalDrugApi } from '@/api';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Panel, Th, Td, Empty, toastError } from '@/components/shared/PageBits';

interface Hit { medicineSctid: string; medicineName: string; brandName: string; manufacturer: string | null; genericName: string | null; lastUpdated: string | null; masterProductId: string | null; inMyList: boolean }

/**
 * Search India's national drug codes (NRCeS / C-DAC) and bring medicines into
 * the Product Master — and, for a pharmacy, straight into its own list.
 */
export function NationalDrugSearch({ forPharmacy }: { forPharmacy: boolean }) {
  const qc = useQueryClient();
  const [term, setTerm] = useState('');
  const [q, setQ] = useState('');
  const [offset, setOffset] = useState(0);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const { data, isFetching, error } = useQuery({
    queryKey: ['national', q, offset], enabled: q.length >= 3, retry: false,
    queryFn: () => nationalDrugApi.search(q, offset).then((r) => r.data as { data: Hit[]; meta: { total: number; attribution: string } }),
  });
  const add = useMutation({
    mutationFn: () => nationalDrugApi.import([...picked], forPharmacy),
    onSuccess: (r) => {
      const d = r.data.data;
      qc.invalidateQueries({ queryKey: ['national'] }); qc.invalidateQueries({ queryKey: ['master-products'] }); qc.invalidateQueries({ queryKey: ['medicines'] });
      setPicked(new Set());
      toast({ title: forPharmacy ? `${d.addedToMyList} added to your medicines` : `${d.added} added to the Product Master`, description: d.failed.length ? `${d.failed.length} could not be added` : undefined, variant: 'success' });
    },
    onError: (e) => toastError(e),
  });
  const rows = data?.data ?? [];
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const done = (h: Hit) => (forPharmacy ? h.inMyList : !!h.masterProductId);

  return (
    <div className="space-y-3">
      <form className="flex items-end gap-2" onSubmit={(e) => { e.preventDefault(); setQ(term.trim()); setOffset(0); }}>
        <div className="flex-1"><Input label="Search India's national drug codes" value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Brand or salt, e.g. dolo 650, augmentin, pantoprazole 40" /></div>
        <Button type="submit" loading={isFetching} disabled={term.trim().length < 3}>Search</Button>
      </form>
      {picked.size > 0 && (
        <div className="flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2">
          <span className="text-sm font-medium">{picked.size} selected</span>
          <Button size="sm" loading={add.isPending} onClick={() => add.mutate()}>{forPharmacy ? 'Add to my medicines' : 'Add to Product Master'}</Button>
          <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
        </div>
      )}
      <Panel>
        {error ? <Empty>{(error as { response?: { data?: { message?: string } } }).response?.data?.message ?? 'The national drug database is not reachable right now.'}</Empty>
          : !q ? <Empty>Search by brand or salt. Results come from the government's Common Drug Codes for India — brand, company and exact composition.</Empty>
            : isFetching && !data ? <Empty>Searching…</Empty>
              : rows.length === 0 ? <Empty>Nothing found for “{q}”.</Empty> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="bg-muted/50"><tr><Th /><Th>Medicine</Th><Th>Company</Th><Th>Generic (composition)</Th><Th>Updated</Th></tr></thead>
                    <tbody className="divide-y divide-border">
                      {rows.map((h) => (
                        <tr key={h.medicineSctid} className={picked.has(h.medicineSctid) ? 'bg-primary/5' : ''}>
                          <Td>{done(h) ? <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label={forPharmacy ? 'Already in your medicines' : 'Already in the master'} /> : <input type="checkbox" aria-label={`Select ${h.brandName}`} checked={picked.has(h.medicineSctid)} onChange={() => toggle(h.medicineSctid)} />}</Td>
                          <Td><p className="font-medium">{h.medicineName}</p></Td>
                          <Td className="text-xs">{h.manufacturer ?? '—'}</Td>
                          <Td className="text-xs">{h.genericName ?? '—'}</Td>
                          <Td className="text-xs whitespace-nowrap">{h.lastUpdated ?? '—'}</Td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
        {data && data.meta.total > 25 && (
          <div className="px-4 py-3 border-t border-border flex items-center justify-between text-sm text-muted-foreground">
            <span>{offset + 1}–{Math.min(offset + 25, data.meta.total)} of {data.meta.total}</span>
            <div className="flex gap-2"><Button size="sm" variant="outline" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - 25))}>Previous</Button><Button size="sm" variant="outline" disabled={offset + 25 >= Math.min(data.meta.total, 1000)} onClick={() => setOffset((o) => o + 25)}>Next</Button></div>
          </div>
        )}
      </Panel>
      <p className="text-xs text-muted-foreground flex gap-1.5"><Landmark className="h-3.5 w-3.5 flex-shrink-0 mt-0.5" />{data?.meta.attribution ?? 'Drug names and compositions: Common Drug Codes for India, NRCeS (C-DAC Pune), CC BY 4.0. Contains SNOMED CT® content used under licence.'} Prices, packs and HSN are not included — your purchases set them.</p>
    </div>
  );
}
