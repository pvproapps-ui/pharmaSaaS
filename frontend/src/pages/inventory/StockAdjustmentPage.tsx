import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { SlidersHorizontal, Plus, Search } from 'lucide-react';
import { stockAdjustmentApi, medicineApi } from '@/api';
import { StockAdjustment, Medicine } from '@/types';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';

const ADJUSTMENT_REASONS = [
  'Physical count correction',
  'Damaged / broken',
  'Expired — removed from stock',
  'Sample / promotional use',
  'Return from customer (non-sale)',
  'Stock found (inventory audit)',
  'Theft / loss',
  'Other',
];

function AdjustmentModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [medicineSearch, setMedicineSearch] = useState('');
  const [selectedMedicine, setSelectedMedicine] = useState<Medicine | null>(null);
  const [showDropdown, setShowDropdown] = useState(false);
  const [type, setType] = useState<'ADD' | 'REMOVE'>('REMOVE');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState(ADJUSTMENT_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [notes, setNotes] = useState('');

  const { data: medicines } = useQuery({
    queryKey: ['med-search-adj', medicineSearch],
    queryFn: () => medicineApi.getAll({ search: medicineSearch, limit: 8 }).then((r) => r.data.data),
    enabled: medicineSearch.length >= 1,
  });

  const mutation = useMutation({
    mutationFn: () => stockAdjustmentApi.create({
      medicineId: selectedMedicine!.id,
      type,
      qty: parseInt(qty),
      reason: reason === 'Other' ? customReason : reason,
      notes: notes || null,
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['stock-adjustments'] });
      qc.invalidateQueries({ queryKey: ['medicines'] });
      toast({ title: 'Stock adjustment saved', variant: 'success' });
      onClose();
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast({ title: 'Failed', description: err?.response?.data?.message, variant: 'destructive' });
    },
  });

  const newQty = selectedMedicine
    ? type === 'ADD'
      ? selectedMedicine.instock + (parseInt(qty) || 0)
      : selectedMedicine.instock - (parseInt(qty) || 0)
    : 0;

  return (
    <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50 p-4">
      <div className="bg-card rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-5">
        <h2 className="text-lg font-bold">New Stock Adjustment</h2>

        {/* Medicine search */}
        <div className="relative">
          <label className="text-xs font-medium text-muted-foreground block mb-1">Medicine *</label>
          {selectedMedicine ? (
            <div className="flex items-center gap-3 p-3 bg-muted rounded-xl">
              <div className="flex-1">
                <p className="font-medium text-sm">{selectedMedicine.productName}</p>
                <p className="text-xs text-muted-foreground">Current stock: <strong>{selectedMedicine.instock}</strong></p>
              </div>
              <button onClick={() => setSelectedMedicine(null)} className="text-xs text-muted-foreground hover:text-destructive">Change</button>
            </div>
          ) : (
            <>
              <div className="relative">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                <input
                  value={medicineSearch}
                  onChange={(e) => { setMedicineSearch(e.target.value); setShowDropdown(true); }}
                  onBlur={() => setTimeout(() => setShowDropdown(false), 200)}
                  placeholder="Search medicine..."
                  className="w-full h-10 pl-9 pr-3 text-sm rounded-xl border border-input bg-background"
                />
              </div>
              {showDropdown && medicines && medicines.length > 0 && (
                <div className="absolute top-full mt-1 left-0 right-0 bg-card border border-border rounded-xl shadow-xl z-30">
                  {(medicines as Medicine[]).map((m) => (
                    <button key={m.id} onMouseDown={() => { setSelectedMedicine(m); setMedicineSearch(''); setShowDropdown(false); }}
                      className="w-full text-left px-3 py-2.5 hover:bg-muted transition-colors text-sm border-b last:border-0">
                      <span className="font-medium">{m.productName}</span>
                      <span className="text-muted-foreground ml-2 text-xs">Stock: {m.instock}</span>
                    </button>
                  ))}
                </div>
              )}
            </>
          )}
        </div>

        {/* Type */}
        <div>
          <label className="text-xs font-medium text-muted-foreground block mb-1.5">Adjustment Type *</label>
          <div className="grid grid-cols-2 gap-2">
            {(['ADD', 'REMOVE'] as const).map((t) => (
              <button key={t} onClick={() => setType(t)}
                className={`py-2.5 rounded-xl border-2 text-sm font-semibold transition-colors ${
                  type === t
                    ? t === 'ADD' ? 'border-emerald-500 bg-emerald-500/10 text-emerald-600' : 'border-red-500 bg-red-500/10 text-red-600'
                    : 'border-border text-muted-foreground hover:bg-muted'
                }`}>
                {t === 'ADD' ? '+ Add Stock' : '− Remove Stock'}
              </button>
            ))}
          </div>
        </div>

        {/* Qty */}
        <div>
          <label className="text-xs font-medium text-muted-foreground block mb-1">Quantity *</label>
          <input
            type="number" min={1} value={qty}
            onChange={(e) => setQty(e.target.value)}
            placeholder="Enter quantity"
            className="w-full h-10 px-3 text-sm rounded-xl border border-input bg-background"
          />
          {selectedMedicine && qty && (
            <p className={`text-xs mt-1 font-medium ${newQty < 0 ? 'text-destructive' : 'text-muted-foreground'}`}>
              New stock will be: <strong>{newQty}</strong>
              {newQty < 0 && ' (cannot be negative)'}
            </p>
          )}
        </div>

        {/* Reason */}
        <div>
          <label className="text-xs font-medium text-muted-foreground block mb-1">Reason *</label>
          <select value={reason} onChange={(e) => setReason(e.target.value)}
            className="w-full h-10 px-3 text-sm rounded-xl border border-input bg-background">
            {ADJUSTMENT_REASONS.map((r) => <option key={r}>{r}</option>)}
          </select>
          {reason === 'Other' && (
            <input value={customReason} onChange={(e) => setCustomReason(e.target.value)}
              placeholder="Describe the reason..." className="mt-2 w-full h-10 px-3 text-sm rounded-xl border border-input bg-background" />
          )}
        </div>

        {/* Notes */}
        <div>
          <label className="text-xs font-medium text-muted-foreground block mb-1">Notes (optional)</label>
          <textarea value={notes} onChange={(e) => setNotes(e.target.value)} rows={2}
            placeholder="Additional notes..."
            className="w-full px-3 py-2 text-sm rounded-xl border border-input bg-background resize-none" />
        </div>

        <div className="flex gap-3 pt-1">
          <Button variant="outline" className="flex-1" onClick={onClose}>Cancel</Button>
          <Button className="flex-1" loading={mutation.isPending}
            disabled={!selectedMedicine || !qty || parseInt(qty) <= 0 || (reason === 'Other' && !customReason) || newQty < 0}
            onClick={() => mutation.mutate()}>
            Save Adjustment
          </Button>
        </div>
      </div>
    </div>
  );
}

export function StockAdjustmentPage() {
  const [showModal, setShowModal] = useState(false);
  const [page, setPage] = useState(1);

  const { data, isLoading } = useQuery({
    queryKey: ['stock-adjustments', page],
    queryFn: () => stockAdjustmentApi.getAll({ page, limit: 30 }).then((r) => r.data),
  });

  const adjustments: StockAdjustment[] = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-6 page-enter">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <SlidersHorizontal className="h-6 w-6 text-primary" />
            Stock Adjustments
          </h1>
          <p className="text-sm text-muted-foreground mt-0.5">Manually adjust stock for wastage, corrections, or audits</p>
        </div>
        <Button onClick={() => setShowModal(true)} className="gap-2">
          <Plus className="h-4 w-4" /> New Adjustment
        </Button>
      </div>

      <div className="bg-card border border-border rounded-2xl overflow-hidden shadow-sm">
        {isLoading ? (
          <div className="p-8 text-center text-muted-foreground">Loading...</div>
        ) : adjustments.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground">No adjustments recorded yet</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">Medicine</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground">Type</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground">Qty</th>
                  <th className="text-center px-4 py-3 font-medium text-muted-foreground">Before → After</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">Reason</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">By</th>
                  <th className="text-left px-4 py-3 font-medium text-muted-foreground">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {adjustments.map((adj) => (
                  <tr key={adj.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3">
                      <p className="font-medium">{adj.medicine?.productName}</p>
                      <p className="text-xs text-muted-foreground">{adj.medicine?.genericName}</p>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <Badge variant={adj.type === 'ADD' ? 'success' : 'destructive'}>
                        {adj.type === 'ADD' ? '+' : '−'} {adj.type}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-center font-bold">{adj.qty}</td>
                    <td className="px-4 py-3 text-center text-muted-foreground">
                      <span>{adj.previousQty}</span>
                      <span className="mx-1">→</span>
                      <span className={adj.newQty < adj.previousQty ? 'text-red-500 font-medium' : 'text-emerald-500 font-medium'}>{adj.newQty}</span>
                    </td>
                    <td className="px-4 py-3 text-sm">{adj.reason}</td>
                    <td className="px-4 py-3 text-sm text-muted-foreground">{adj.adjustedBy?.name}</td>
                    <td className="px-4 py-3 text-xs text-muted-foreground">{new Date(adj.createdAt).toLocaleString('en-IN')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {meta && meta.total > 30 && (
          <div className="px-4 py-3 border-t border-border flex items-center justify-between text-sm text-muted-foreground">
            <span>{meta.total} total</span>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page === 1}>Prev</Button>
              <Button variant="outline" size="sm" onClick={() => setPage((p) => p + 1)} disabled={page * 30 >= meta.total}>Next</Button>
            </div>
          </div>
        )}
      </div>

      {showModal && <AdjustmentModal onClose={() => setShowModal(false)} />}
    </div>
  );
}
