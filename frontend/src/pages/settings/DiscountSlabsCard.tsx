import { useEffect, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Percent, Plus, Trash2 } from 'lucide-react';
import { settingsApi } from '@/api';
import { BranchSettings, DiscountSlab, DiscountSlabs, PRODUCT_TYPE_LABELS, ProductType } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { cn } from '@/lib/utils';

const CATS: ProductType[] = ['BRANDED', 'GENERIC', 'GENERAL'];
const cell = 'h-8 w-full rounded-md border border-input bg-background px-2 text-sm';

/** Automatic discount slabs per product category, applied by the server when a bill is priced */
export function DiscountSlabsCard({ settings }: { settings: BranchSettings }) {
  const qc = useQueryClient();
  const [enabled, setEnabled] = useState(false);
  const [slabs, setSlabs] = useState<DiscountSlabs | null>(null);
  const [cat, setCat] = useState<ProductType>('BRANDED');
  const [dirty, setDirty] = useState(false);

  useEffect(() => {
    setEnabled(!!settings.autoDiscountEnabled);
    setSlabs(settings.discountSlabs ?? null);
    setDirty(false);
  }, [settings]);

  const save = useMutation({
    mutationFn: (body: Record<string, unknown>) => settingsApi.updateReceiptSettings(body),
    onSuccess: () => { qc.invalidateQueries({ queryKey: ['settings'] }); toast({ title: 'Discount slabs saved', variant: 'success' }); setDirty(false); },
    onError: (e: { response?: { data?: { message?: string } } }) => toast({ title: e.response?.data?.message || 'Failed to save', variant: 'destructive' }),
  });

  if (!slabs) return null;
  const rows = slabs[cat] ?? [];
  const setRows = (next: DiscountSlab[]) => { setSlabs({ ...slabs, [cat]: next }); setDirty(true); };
  const setRow = (i: number, patch: Partial<DiscountSlab>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  const n = (v: string) => (v === '' ? 0 : Number(v));

  return (
    <Card>
      <CardHeader><CardTitle className="text-sm flex items-center gap-2"><Percent className="h-4 w-4 text-primary" />Automatic discounts by category</CardTitle></CardHeader>
      <CardContent className="space-y-4">
        <label className="flex items-start gap-3 cursor-pointer">
          <input type="checkbox" className="mt-1 h-4 w-4 accent-primary" checked={enabled} onChange={(e) => { setEnabled(e.target.checked); setDirty(true); }} />
          <span>
            <span className="block text-sm font-medium">Apply discount slabs automatically at billing</span>
            <span className="block text-xs text-muted-foreground">Each category on a bill is totalled at MRP and gets the % of its slab. If the cashier or the customer's regular discount is already higher, that is kept instead — the two never add up. Medicines without a category use their supplier's; with neither they get no automatic discount.</span>
          </span>
        </label>

        <div className="flex gap-1.5 flex-wrap">
          {CATS.map((c) => (
            <button key={c} onClick={() => setCat(c)}
              className={cn('px-3 py-1.5 text-xs rounded-lg border font-medium', cat === c ? 'bg-primary text-primary-foreground border-primary' : 'border-border text-muted-foreground hover:bg-muted')}>
              {PRODUCT_TYPE_LABELS[c]}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full max-w-xl text-sm">
            <thead><tr className="text-xs text-muted-foreground text-left">
              <th className="py-1 pr-2 font-medium">From ₹</th><th className="py-1 pr-2 font-medium">Below ₹ (blank = no limit)</th>
              <th className="py-1 pr-2 font-medium">Discount %</th><th className="py-1 pr-2 font-medium">Round down to ₹</th><th />
            </tr></thead>
            <tbody>
              {rows.map((r, i) => (
                <tr key={i}>
                  <td className="py-1 pr-2"><input type="number" min={0} className={cell} value={r.from} onChange={(e) => setRow(i, { from: n(e.target.value) })} /></td>
                  <td className="py-1 pr-2"><input type="number" min={0} className={cell} value={r.to ?? ''} placeholder="No limit" onChange={(e) => setRow(i, { to: e.target.value === '' ? null : Number(e.target.value) })} /></td>
                  <td className="py-1 pr-2"><input type="number" min={0} max={100} step="0.5" className={cell} value={r.percent} onChange={(e) => setRow(i, { percent: n(e.target.value) })} /></td>
                  <td className="py-1 pr-2"><input type="number" min={0} max={100} className={cell} value={r.roundTo || ''} placeholder="—" onChange={(e) => setRow(i, { roundTo: n(e.target.value) })} /></td>
                  <td className="py-1"><button aria-label="Remove slab" className="p-1.5 text-muted-foreground hover:text-destructive" onClick={() => setRows(rows.filter((_, j) => j !== i))}><Trash2 className="h-3.5 w-3.5" /></button></td>
                </tr>
              ))}
              {!rows.length && <tr><td colSpan={5} className="py-2 text-xs text-muted-foreground">No slabs — {PRODUCT_TYPE_LABELS[cat].toLowerCase()} get no automatic discount.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-muted-foreground">"Round down" trims the category's amount to a multiple of that many rupees, e.g. 10 makes ₹93 into ₹90.</p>

        <div className="flex flex-wrap items-center gap-2">
          <Button variant="outline" size="sm" className="gap-1" onClick={() => { const last = rows[rows.length - 1]; setRows([...rows, { from: last?.to ?? (last ? last.from + 100 : 0), to: null, percent: 0 }]); }}><Plus className="h-3.5 w-3.5" />Add slab</Button>
          {settings.defaultDiscountSlabs && (
            <Button variant="ghost" size="sm" onClick={() => { setSlabs(settings.defaultDiscountSlabs!); setDirty(true); }}>Reset all to the standard slabs</Button>
          )}
          <div className="flex-1" />
          {dirty && <p className="text-xs text-amber-600 font-medium">Unsaved changes</p>}
          <Button size="sm" disabled={!dirty} loading={save.isPending} onClick={() => save.mutate({ autoDiscountEnabled: enabled, discountSlabs: slabs })}>Save discounts</Button>
        </div>
      </CardContent>
    </Card>
  );
}
