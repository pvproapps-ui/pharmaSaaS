import { useQuery } from '@tanstack/react-query';
import { Plus, TrendingUp } from 'lucide-react';
import api from '@/api/client';
import { Medicine } from '@/types';
import { Dialog } from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { formatCurrency } from '@/lib/utils';

interface Substitute extends Pick<Medicine, 'id' | 'productName' | 'genericName' | 'strength' | 'form' | 'instock' | 'manufacturer' | 'schedule'> {
  mrp: number;
  tradePrice: number;
  marginPercent: number;
  cheaperBy: number;
}

/**
 * Same salt + strength alternatives that are in stock, best margin first.
 * `onPick` gets a full medicine object ready for the cart.
 */
export function SubstitutesDialog({ medicine, onClose, onPick, symbol }: {
  medicine: Medicine | null;
  onClose: () => void;
  onPick: (m: Medicine) => void;
  symbol: string;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ['substitutes', medicine?.id],
    queryFn: () => api.get(`/medicines/${medicine!.id}/substitutes`).then((r) => r.data as { data: Substitute[]; meta?: { reason?: string } }),
    enabled: !!medicine,
  });
  const list = data?.data ?? [];
  const best = list[0]?.marginPercent;

  return (
    <Dialog open={!!medicine} onClose={onClose} size="md"
      title={medicine ? `Substitutes for ${medicine.productName}` : 'Substitutes'}
      description={medicine?.genericName ? `Same salt: ${medicine.genericName}${medicine.strength ? ` ${medicine.strength}` : ''}${medicine.instock <= 0 ? ' — this one is out of stock' : ''}` : undefined}>
      {isLoading && <p className="text-sm text-muted-foreground py-6 text-center">Finding alternatives…</p>}
      {!isLoading && !list.length && (
        <p className="text-sm text-muted-foreground py-6 text-center">{data?.meta?.reason ?? 'No in-stock medicine with the same salt and strength.'}</p>
      )}
      <ul className="space-y-2">
        {list.map((s) => (
          <li key={s.id}>
            <button type="button" onClick={() => { onPick(s as unknown as Medicine); onClose(); }}
              className="w-full text-left rounded-xl border border-border hover:border-primary hover:bg-primary/5 px-3 py-2.5 flex items-center gap-3 transition-colors">
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-sm truncate flex items-center gap-1.5">
                  {s.productName}{s.strength ? ` ${s.strength}` : ''}
                  {s.marginPercent === best && list.length > 1 && <Badge variant="success" className="text-[9px] gap-0.5"><TrendingUp className="h-2.5 w-2.5" />Best margin</Badge>}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">{s.manufacturer || s.form || '—'} · {s.instock} in stock</p>
              </div>
              <div className="text-right flex-shrink-0">
                <p className="font-bold text-sm">{formatCurrency(s.mrp, symbol)}</p>
                <p className={`text-[11px] ${s.marginPercent >= 20 ? 'text-emerald-600' : 'text-muted-foreground'}`}>margin {s.marginPercent}%</p>
                {s.cheaperBy > 0 && <p className="text-[10px] text-blue-600">{formatCurrency(s.cheaperBy, symbol)} cheaper</p>}
              </div>
              <Plus className="h-4 w-4 text-primary flex-shrink-0" />
            </button>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
