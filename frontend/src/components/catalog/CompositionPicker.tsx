import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Plus, X, FlaskConical } from 'lucide-react';
import { catalogApi } from '@/api';
import { Button } from '@/components/ui/button';
import { toastError } from '@/components/shared/PageBits';

export interface CompositionRef { id: string; name: string }
interface Part { moleculeId?: string; name: string; strength: string }

/** One salt row: type to find the salt in the universal list, then its strength */
function SaltRow({ part, onChange, onRemove }: { part: Part; onChange: (p: Part) => void; onRemove?: () => void }) {
  const [open, setOpen] = useState(false);
  const { data = [] } = useQuery({
    queryKey: ['molecules', part.name], enabled: open && part.name.trim().length >= 2,
    queryFn: () => catalogApi.molecules(part.name.trim()).then((r) => r.data.data as { id: string; name: string }[]),
  });
  return (
    <div className="flex gap-2 items-start">
      <div className="relative flex-1">
        <input value={part.name} aria-label="Salt" placeholder="Salt, e.g. Amoxicillin"
          onChange={(e) => onChange({ ...part, name: e.target.value, moleculeId: undefined })} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
          className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" />
        {open && data.length > 0 && (
          <ul className="absolute z-20 mt-1 w-full max-h-48 overflow-y-auto rounded-lg border border-border bg-card shadow-lg">
            {data.map((m) => (
              <li key={m.id}><button type="button" className="w-full text-left px-3 py-1.5 text-sm hover:bg-muted" onMouseDown={() => { onChange({ ...part, name: m.name, moleculeId: m.id }); setOpen(false); }}>{m.name}</button></li>
            ))}
          </ul>
        )}
      </div>
      <input value={part.strength} aria-label="Strength" placeholder="500mg" onChange={(e) => onChange({ ...part, strength: e.target.value })} className="h-9 w-28 rounded-lg border border-input bg-background px-3 text-sm" />
      {onRemove && <button type="button" aria-label="Remove salt" onClick={onRemove} className="h-9 px-2 text-muted-foreground hover:text-destructive"><X className="h-4 w-4" /></button>}
    </div>
  );
}

/**
 * Pick the universal composition (salts + strengths) instead of typing a generic
 * name — brands with the same composition then show as substitutes everywhere.
 */
export function CompositionPicker({ value, onChange, label = 'Composition (salt & strength)' }: { value: CompositionRef | null; onChange: (c: CompositionRef | null) => void; label?: string }) {
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [building, setBuilding] = useState(false);
  const [parts, setParts] = useState<Part[]>([{ name: '', strength: '' }]);
  const [saving, setSaving] = useState(false);
  const { data = [] } = useQuery({
    queryKey: ['compositions', term], enabled: open && term.trim().length >= 2,
    queryFn: () => catalogApi.compositions(term.trim()).then((r) => r.data.data as (CompositionRef & { _count?: { masterProducts: number } })[]),
  });
  const save = async () => {
    setSaving(true);
    try {
      const r = await catalogApi.createComposition(parts.filter((p) => p.name.trim()).map((p) => ({ moleculeId: p.moleculeId, name: p.name, strength: p.strength })));
      onChange({ id: r.data.data.id, name: r.data.data.name });
      setBuilding(false); setParts([{ name: '', strength: '' }]); setTerm('');
    } catch (e) { toastError(e); } finally { setSaving(false); }
  };

  return (
    <div className="space-y-1.5">
      <label className="block text-sm font-medium">{label}</label>
      {value ? (
        <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/60 px-3 py-2 text-sm">
          <FlaskConical className="h-4 w-4 text-emerald-600 flex-shrink-0" /><span className="flex-1">{value.name}</span>
          <button type="button" aria-label="Change composition" onClick={() => onChange(null)} className="text-muted-foreground hover:text-destructive"><X className="h-4 w-4" /></button>
        </div>
      ) : building ? (
        <div className="space-y-2 rounded-lg border border-border p-3">
          {parts.map((p, i) => (
            <SaltRow key={i} part={p} onChange={(np) => setParts(parts.map((x, j) => (j === i ? np : x)))} onRemove={parts.length > 1 ? () => setParts(parts.filter((_, j) => j !== i)) : undefined} />
          ))}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="outline" className="gap-1" onClick={() => setParts([...parts, { name: '', strength: '' }])}><Plus className="h-3.5 w-3.5" /> Add salt</Button>
            <Button type="button" size="sm" loading={saving} disabled={!parts.some((p) => p.name.trim().length >= 2)} onClick={save}>Use this composition</Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setBuilding(false)}>Cancel</Button>
          </div>
          <p className="text-xs text-muted-foreground">If it already exists (in any order) the existing one is used — no duplicates.</p>
        </div>
      ) : (
        <div className="relative">
          <input value={term} placeholder="Search e.g. amoxicillin 500 clav" aria-label="Search composition"
            onChange={(e) => setTerm(e.target.value)} onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)}
            className="h-9 w-full rounded-lg border border-input bg-background px-3 text-sm" />
          {open && term.trim().length >= 2 && (
            <ul className="absolute z-20 mt-1 w-full max-h-56 overflow-y-auto rounded-lg border border-border bg-card shadow-lg">
              {data.map((c) => (
                <li key={c.id}><button type="button" className="w-full text-left px-3 py-1.5 text-sm hover:bg-muted" onMouseDown={() => { onChange({ id: c.id, name: c.name }); setTerm(''); }}>{c.name}</button></li>
              ))}
              <li><button type="button" className="w-full text-left px-3 py-1.5 text-sm text-primary hover:bg-muted" onMouseDown={() => { setBuilding(true); setParts([{ name: term.replace(/\d.*$/, '').trim(), strength: term.match(/\d.*$/)?.[0] ?? '' }]); }}>+ New composition…</button></li>
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
