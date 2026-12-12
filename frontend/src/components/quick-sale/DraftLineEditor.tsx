import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Check, Search, Trash2 } from 'lucide-react';
import { medicineApi } from '@/api';
import { cn } from '@/lib/utils';
import { CatalogMatch, DraftLine, medLabel } from './types';

/** One recognised line: confirm or correct the medicine, adjust quantity */
export function DraftLineEditor({ line, onChange, onRemove, symbol }: {
  line: DraftLine;
  onChange: (l: DraftLine) => void;
  onRemove: () => void;
  symbol: string;
}) {
  const [searching, setSearching] = useState(!line.medicine && !line.options.length);
  const [term, setTerm] = useState('');
  const { data: results = [] } = useQuery({
    queryKey: ['quick-sale-search', term],
    queryFn: () => medicineApi.getAll({ search: term, limit: 6, activeOnly: true }).then((r) => r.data.data as CatalogMatch[]),
    enabled: searching && term.length >= 2,
  });

  const pick = (m: CatalogMatch) => { onChange({ ...line, medicine: m }); setSearching(false); setTerm(''); };
  const lowStock = line.medicine && line.medicine.instock < line.qty;

  return (
    <div className={cn('rounded-xl border p-2.5 space-y-2', line.medicine ? 'border-border' : 'border-amber-400 bg-amber-50/60 dark:bg-amber-900/10')}>
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-[11px] text-muted-foreground truncate">Heard: “{line.spokenText}”</p>
          {line.medicine ? (
            <p className="text-sm font-semibold flex items-center gap-1.5">
              <Check className="h-3.5 w-3.5 text-emerald-600 flex-shrink-0" />
              <span className="truncate">{medLabel(line.medicine)}</span>
            </p>
          ) : (
            <p className="text-sm font-semibold text-amber-700 dark:text-amber-400 flex items-center gap-1.5">
              <AlertTriangle className="h-3.5 w-3.5" />Which medicine?
            </p>
          )}
          {line.medicine && (
            <p className={cn('text-[11px]', lowStock ? 'text-destructive font-medium' : 'text-muted-foreground')}>
              {symbol}{Number(line.medicine.mrp).toFixed(2)} · {line.medicine.instock} in stock{lowStock ? ' — not enough' : ''}
              {line.medicine.schedule && ['H', 'H1', 'X', 'NARCOTIC'].includes(line.medicine.schedule) ? ` · Sch ${line.medicine.schedule}` : ''}
            </p>
          )}
        </div>
        <div className="flex items-center gap-1">
          <button type="button" aria-label="Decrease quantity" className="w-7 h-7 rounded-lg border border-input text-sm" onClick={() => onChange({ ...line, qty: Math.max(1, line.qty - 1) })}>−</button>
          <input aria-label="Quantity" type="number" min={1} value={line.qty}
            onChange={(e) => onChange({ ...line, qty: Math.max(1, parseInt(e.target.value) || 1) })}
            className="w-12 h-7 text-center text-sm font-semibold rounded-lg border border-input bg-background" />
          <button type="button" aria-label="Increase quantity" className="w-7 h-7 rounded-lg border border-input text-sm" onClick={() => onChange({ ...line, qty: line.qty + 1 })}>+</button>
          <button type="button" aria-label="Remove line" className="p-1 text-muted-foreground hover:text-destructive" onClick={onRemove}><Trash2 className="h-4 w-4" /></button>
        </div>
      </div>

      {!searching && line.options.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {line.options.slice(0, 4).map((o) => (
            <button key={o.id} type="button" onClick={() => pick(o)}
              className={cn('px-2 py-1 rounded-full text-[11px] border', line.medicine?.id === o.id ? 'border-primary bg-primary/10 text-primary' : 'border-border hover:bg-muted')}>
              {medLabel(o)}
            </button>
          ))}
          <button type="button" onClick={() => setSearching(true)} className="px-2 py-1 rounded-full text-[11px] border border-dashed border-border text-muted-foreground hover:bg-muted flex items-center gap-1">
            <Search className="h-3 w-3" />Other
          </button>
        </div>
      )}
      {!searching && !line.options.length && line.medicine && (
        <button type="button" onClick={() => setSearching(true)} className="text-[11px] text-primary hover:underline">Change medicine</button>
      )}

      {searching && (
        <div className="space-y-1.5">
          <input autoFocus value={term} onChange={(e) => setTerm(e.target.value)} placeholder="Search inventory…"
            className="w-full h-8 px-2.5 text-sm rounded-lg border border-input bg-background" />
          {results.map((m) => (
            <button key={m.id} type="button" onClick={() => pick(m)} className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-muted text-sm flex justify-between gap-2">
              <span className="truncate">{medLabel(m)}</span>
              <span className="text-[11px] text-muted-foreground whitespace-nowrap">{m.instock} in stock</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
