import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Library, Plus, Upload, CheckCircle2, Link2 } from 'lucide-react';
import { catalogApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency } from '@/lib/utils';
import { toast } from '@/hooks/use-toast';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { PageHeader, Panel, PillTabs, Th, Td, Empty, toastError } from '@/components/shared/PageBits';
import { CompositionPicker, CompositionRef } from '@/components/catalog/CompositionPicker';
import { NationalDrugSearch } from '@/components/catalog/NationalDrugSearch';

interface MasterProduct {
  id: string; brandName: string; form: string | null; packSize: string | null; manufacturer: string | null; productType: 'GENERIC' | 'BRANDED' | 'GENERAL' | null;
  schedule: string; hsnCode: string | null; gstRate: number | null; mrp: number | null; ptr: number | null; composition: { id: string; name: string } | null; inMyList: boolean;
}
interface Unlinked { id: string; productName: string; genericName: string | null; strength: string | null; form: string | null; instock: number; suggestion: { text: string; known: boolean; compositionId: string | null; parts: { name?: string; strength?: string }[] } | null }

const TypeBadge = ({ t }: { t: MasterProduct['productType'] }) => (t === 'GENERIC' ? <Badge variant="success">Generic</Badge> : t === 'BRANDED' ? <Badge>Ethical / Branded</Badge> : t === 'GENERAL' ? <Badge variant="secondary">General</Badge> : null);

/**
 * Product Master: one catalogue for every pharmacy. Pick what you sell and add
 * it to your list in one go (stock starts at zero; your purchases set your prices).
 */
export function ProductMasterPage() {
  const role = useAuthStore((s) => s.user?.role) || '';
  const isMaster = role === 'MASTER_ADMIN';
  const canAdopt = ['BRANCH_ADMIN', 'MANAGER'].includes(role);
  const qc = useQueryClient();
  const [tab, setTab] = useState<'master' | 'national' | 'link'>('master');
  const [search, setSearch] = useState('');
  const [type, setType] = useState('');
  const [comp, setComp] = useState<CompositionRef | null>(null);
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [form, setForm] = useState<{ brandName: string; form: string; packSize: string; manufacturer: string; productType: string; schedule: string; hsnCode: string; gstRate: string; mrp: string; ptr: string } | null>(null);
  const [formComp, setFormComp] = useState<CompositionRef | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ['master-products', search, type, comp?.id, page],
    queryFn: () => catalogApi.products({ search: search || undefined, type: type || undefined, compositionId: comp?.id, page, limit: 50 }).then((r) => r.data as { data: MasterProduct[]; meta: { total: number; totalPages: number } }),
  });
  const rows = data?.data ?? [];

  const adopt = useMutation({
    mutationFn: () => catalogApi.adopt([...picked]),
    onSuccess: (r) => {
      const d = r.data.data as { added: unknown[]; skipped: { reason: string }[] };
      qc.invalidateQueries({ queryKey: ['master-products'] }); qc.invalidateQueries({ queryKey: ['medicines'] });
      setPicked(new Set());
      toast({ title: `${d.added.length} added to your medicines`, description: d.skipped.length ? `${d.skipped.length} skipped: ${[...new Set(d.skipped.map((s) => s.reason))].join('; ')}` : 'Stock starts at zero — your first purchase sets batch, expiry and cost.', variant: 'success' });
    },
    onError: (e) => toastError(e),
  });
  const save = useMutation({
    mutationFn: () => catalogApi.createProduct({ ...form!, compositionId: formComp?.id, gstRate: form!.gstRate || null, mrp: form!.mrp || null, ptr: form!.ptr || null }),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['master-products'] }); setForm(null); setFormComp(null); toast({ title: 'Added to the Product Master', variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  return (
    <div className="space-y-5 page-enter">
      <PageHeader icon={Library} title="Product Master" subtitle="One medicine catalogue for every pharmacy — pick what you sell instead of creating each medicine"
        actions={isMaster && <>
          <Button variant="outline" className="gap-2" onClick={() => setImportOpen(true)}><Upload className="h-4 w-4" /> Import</Button>
          <Button className="gap-2" onClick={() => { setForm({ brandName: '', form: 'Tablet', packSize: '', manufacturer: '', productType: 'BRANDED', schedule: 'OTC', hsnCode: '', gstRate: '12', mrp: '', ptr: '' }); setFormComp(null); }}><Plus className="h-4 w-4" /> Add product</Button>
        </>} />

      {(canAdopt || isMaster) && <PillTabs value={tab} onChange={setTab} options={[
        { value: 'master', label: 'Browse & add' },
        { value: 'national', label: 'National drug database' },
        ...(canAdopt ? [{ value: 'link' as const, label: 'Link my medicines to compositions' }] : []),
      ]} />}

      {tab === 'national' && <NationalDrugSearch forPharmacy={canAdopt} />}

      {tab === 'master' && (
        <>
          <div className="grid gap-3 sm:grid-cols-[1fr_260px_160px] items-end">
            <Input label="Search brand, composition, company or barcode" value={search} onChange={(e) => { setSearch(e.target.value); setPage(1); }} placeholder="e.g. augmentin, amoxicillin clav, cipla" />
            <CompositionPicker label="Same composition as" value={comp} onChange={(c) => { setComp(c); setPage(1); }} />
            <label className="text-sm"><span className="block font-medium mb-1.5">Type</span>
              <select value={type} onChange={(e) => { setType(e.target.value); setPage(1); }} className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="">All</option><option value="BRANDED">Ethical / Branded</option><option value="GENERIC">Generic</option><option value="GENERAL">General products</option>
              </select></label>
          </div>
          {canAdopt && picked.size > 0 && (
            <div className="sticky top-0 z-10 flex items-center gap-3 rounded-xl border border-primary/30 bg-primary/5 px-4 py-2">
              <span className="text-sm font-medium">{picked.size} selected</span>
              <Button size="sm" loading={adopt.isPending || adding} onClick={() => { setAdding(true); adopt.mutate(undefined, { onSettled: () => setAdding(false) }); }}>Add to my medicines</Button>
              <Button size="sm" variant="ghost" onClick={() => setPicked(new Set())}>Clear</Button>
            </div>
          )}
          <Panel>
            {isLoading ? <Empty>Loading…</Empty> : rows.length === 0 ? <Empty>{search || comp || type ? 'Nothing matches.' : 'The Product Master is empty — the PharmaSmart team adds products here.'}</Empty> : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50"><tr>{canAdopt && <Th />}<Th>Product</Th><Th>Composition</Th><Th>Form / pack</Th><Th>Company</Th><Th center>Type</Th><Th right>MRP</Th><Th right>PTR</Th><Th right>Margin</Th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {rows.map((p) => (
                      <tr key={p.id} className={picked.has(p.id) ? 'bg-primary/5' : ''}>
                        {canAdopt && <Td>{p.inMyList ? <CheckCircle2 className="h-4 w-4 text-emerald-600" aria-label="Already in your list" /> : <input type="checkbox" aria-label={`Select ${p.brandName}`} checked={picked.has(p.id)} onChange={() => toggle(p.id)} />}</Td>}
                        <Td><p className="font-medium">{p.brandName}</p>{p.schedule !== 'OTC' && <span className="text-xs text-red-600">Sch {p.schedule}</span>}</Td>
                        <Td className="text-xs">{p.composition ? <button className="text-left hover:text-primary hover:underline" onClick={() => { setComp(p.composition); setPage(1); }} title="Show all brands of this composition">{p.composition.name}</button> : '—'}</Td>
                        <Td className="text-xs">{[p.form, p.packSize].filter(Boolean).join(' · ') || '—'}</Td>
                        <Td className="text-xs">{p.manufacturer ?? '—'}</Td>
                        <Td center><TypeBadge t={p.productType} /></Td>
                        <Td right>{p.mrp != null ? formatCurrency(p.mrp, '₹') : '—'}</Td>
                        <Td right>{p.ptr != null ? formatCurrency(p.ptr, '₹') : '—'}</Td>
                        <Td right>{p.mrp && p.ptr ? `${Math.round((1 - p.ptr / (p.mrp / (1 + (p.gstRate ?? 0) / 100))) * 1000) / 10}%` : '—'}</Td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {data && data.meta.totalPages > 1 && (
              <div className="px-4 py-3 border-t border-border flex items-center justify-between text-sm text-muted-foreground">
                <span>Page {page} of {data.meta.totalPages} · {data.meta.total} products</span>
                <div className="flex gap-2"><Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage((x) => x - 1)}>Previous</Button><Button size="sm" variant="outline" disabled={page >= data.meta.totalPages} onClick={() => setPage((x) => x + 1)}>Next</Button></div>
              </div>
            )}
          </Panel>
          <p className="text-xs text-muted-foreground">MRP/PTR here are indicative. Margin = (MRP without GST − PTR) ÷ (MRP without GST). Your own purchases set your real cost and selling price.</p>
        </>
      )}

      {tab === 'link' && canAdopt && <LinkMedicines />}

      <Dialog open={!!form} onClose={() => setForm(null)} size="xl" title="Add to the Product Master">
        {form && (
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2"><Input label="Brand / product name *" value={form.brandName} onChange={(e) => setForm({ ...form, brandName: e.target.value })} /></div>
            <div className="sm:col-span-2"><CompositionPicker value={formComp} onChange={setFormComp} /></div>
            <Input label="Form" value={form.form} onChange={(e) => setForm({ ...form, form: e.target.value })} />
            <Input label="Pack" value={form.packSize} onChange={(e) => setForm({ ...form, packSize: e.target.value })} placeholder="e.g. 10 tablets" />
            <Input label="Manufacturer" value={form.manufacturer} onChange={(e) => setForm({ ...form, manufacturer: e.target.value })} />
            <label className="text-sm"><span className="block font-medium mb-1.5">Type</span><select value={form.productType} onChange={(e) => setForm({ ...form, productType: e.target.value })} className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm"><option value="BRANDED">Ethical / Branded</option><option value="GENERIC">Generic</option><option value="GENERAL">General products</option></select></label>
            <label className="text-sm"><span className="block font-medium mb-1.5">Schedule</span><select value={form.schedule} onChange={(e) => setForm({ ...form, schedule: e.target.value })} className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm">{['OTC', 'G', 'H', 'H1', 'X', 'NARCOTIC'].map((s) => <option key={s}>{s}</option>)}</select></label>
            <Input label="HSN" value={form.hsnCode} onChange={(e) => setForm({ ...form, hsnCode: e.target.value })} />
            <Input label="GST %" type="number" value={form.gstRate} onChange={(e) => setForm({ ...form, gstRate: e.target.value })} />
            <Input label="MRP (per unit)" type="number" value={form.mrp} onChange={(e) => setForm({ ...form, mrp: e.target.value })} />
            <Input label="PTR (per unit)" type="number" value={form.ptr} onChange={(e) => setForm({ ...form, ptr: e.target.value })} />
            <div className="sm:col-span-2 flex justify-end gap-2"><Button variant="outline" onClick={() => setForm(null)}>Cancel</Button><Button loading={save.isPending} disabled={form.brandName.trim().length < 2} onClick={() => save.mutate()}>Save</Button></div>
          </div>
        )}
      </Dialog>
      {isMaster && <MasterImport open={importOpen} onClose={() => setImportOpen(false)} />}
    </div>
  );
}

/** Pharmacy's own medicines without a composition: accept the suggestion or pick one */
function LinkMedicines() {
  const qc = useQueryClient();
  const [chosen, setChosen] = useState<Record<string, CompositionRef | null>>({});
  const { data, isLoading } = useQuery({ queryKey: ['unlinked'], queryFn: () => catalogApi.unlinked().then((r) => r.data as { data: Unlinked[]; meta: { total: number } }) });
  const link = useMutation({
    mutationFn: (links: { medicineId: string; compositionId?: string; parts?: { name?: string; strength?: string }[] }[]) => catalogApi.link(links),
    onSuccess: (r) => { qc.invalidateQueries({ queryKey: ['unlinked'] }); qc.invalidateQueries({ queryKey: ['medicines'] }); toast({ title: `${r.data.data.linked} linked`, variant: 'success' }); },
    onError: (e) => toastError(e),
  });
  const rows = data?.data ?? [];
  const ready = rows.filter((m) => m.suggestion?.known);
  return (
    <Panel title={`Medicines without a composition (${data?.meta.total ?? 0})`} subtitle="Linking lets the POS show same-composition brands when one is out of stock. Suggestions come from the generic name you typed, using the universal salt list."
      actions={ready.length > 0 && <Button size="sm" className="gap-1" loading={link.isPending} onClick={() => link.mutate(ready.map((m) => ({ medicineId: m.id, ...(m.suggestion!.compositionId ? { compositionId: m.suggestion!.compositionId } : { parts: m.suggestion!.parts }) })))}><Link2 className="h-3.5 w-3.5" /> Accept all {ready.length} suggestions</Button>}>
      {isLoading ? <Empty>Loading…</Empty> : rows.length === 0 ? <Empty>Every medicine has a composition. 👍</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50"><tr><Th>Medicine</Th><Th>Typed generic / strength</Th><Th>Composition</Th><Th center>Link</Th></tr></thead>
            <tbody className="divide-y divide-border">
              {rows.map((m) => {
                const pick = chosen[m.id];
                return (
                  <tr key={m.id}>
                    <Td><p className="font-medium">{m.productName}</p><p className="text-xs text-muted-foreground">{m.form ?? ''} · {m.instock} in stock</p></Td>
                    <Td className="text-xs">{[m.genericName, m.strength].filter(Boolean).join(' · ') || '—'}</Td>
                    <Td className="min-w-[260px]">
                      {pick === undefined && m.suggestion?.known ? <span className="text-xs">Suggested: <b>{m.suggestion.text}</b> <button className="text-primary underline ml-1" onClick={() => setChosen({ ...chosen, [m.id]: null })}>change</button></span>
                        : <CompositionPicker label="" value={pick ?? null} onChange={(c) => setChosen({ ...chosen, [m.id]: c })} />}
                    </Td>
                    <Td center>
                      <Button size="sm" variant="outline" disabled={!(pick || (pick === undefined && m.suggestion?.known))} loading={link.isPending}
                        onClick={() => link.mutate([pick ? { medicineId: m.id, compositionId: pick.id } : { medicineId: m.id, ...(m.suggestion!.compositionId ? { compositionId: m.suggestion!.compositionId } : { parts: m.suggestion!.parts }) }])}>Link</Button>
                    </Td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

/** Master admin: bulk-load products from Excel/CSV, checking the file first */
function MasterImport({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<{ wouldCreate?: number; created?: number; total: number; skipped: { line: number; name: string; reason: string }[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (dry: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const r = (await catalogApi.importProducts(file, dry)).data.data;
      if (dry) setCheck(r);
      else { qc.invalidateQueries({ queryKey: ['master-products'] }); toast({ title: `${r.created} products added`, description: r.skipped.length ? `${r.skipped.length} skipped` : undefined, variant: 'success' }); setCheck(null); setFile(null); onClose(); }
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} size="lg" title="Import to the Product Master" description="Columns: Brand (required), Composition (e.g. Amoxicillin 500mg + Clavulanic Acid 125mg), Form, Pack, Manufacturer, Type (Generic/Branded), Schedule, HSN, GST, MRP, PTR, Barcode. Compositions written in any order are merged into one.">
      <div className="space-y-3 text-sm">
        <input type="file" accept=".csv,.xlsx" aria-label="Choose file" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setCheck(null); }} />
        {check && (
          <div className="space-y-2">
            <p><b>{check.wouldCreate}</b> of {check.total} rows will be added.{check.skipped.length > 0 && <span className="text-amber-700"> {check.skipped.length} will be skipped:</span>}</p>
            {check.skipped.length > 0 && (
              <div className="max-h-56 overflow-y-auto border border-border rounded-lg"><table className="w-full text-sm"><thead className="bg-muted/50"><tr><Th>Row</Th><Th>Brand</Th><Th>Reason</Th></tr></thead>
                <tbody className="divide-y divide-border">{check.skipped.map((s) => <tr key={s.line}><Td>{s.line}</Td><Td>{s.name}</Td><Td>{s.reason}</Td></tr>)}</tbody></table></div>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {!check ? <Button disabled={!file} loading={busy} onClick={() => run(true)}>Check file</Button> : <Button disabled={!check.wouldCreate} loading={busy} onClick={() => run(false)}>Import {check.wouldCreate} products</Button>}
        </div>
      </div>
    </Dialog>
  );
}
