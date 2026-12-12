import { useState, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { purchaseApi } from '@/api';
import { Purchase, PurchaseHistory } from '@/types';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { formatCurrency } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

interface ReturnItem {
  medicineId: string;
  medicineName: string;
  originalQty: number;
  supplierPrice: number;
  returnQty: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  purchaseId: string | null;
}

export function PurchaseReturnModal({ open, onClose, purchaseId }: Props) {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '$';
  const qc = useQueryClient();
  const [returnItems, setReturnItems] = useState<ReturnItem[]>([]);
  const [totalDeduction, setTotalDeduction] = useState(0);

  const { data: purchaseData, isLoading } = useQuery({
    queryKey: ['purchase', purchaseId],
    queryFn: () => purchaseApi.getById(purchaseId!).then((r) => r.data.data as Purchase),
    enabled: open && !!purchaseId,
  });

  useEffect(() => {
    if (purchaseData?.histories) {
      setReturnItems(
        purchaseData.histories.map((h: PurchaseHistory) => ({
          medicineId: h.medicineId,
          medicineName: h.medicine?.productName || '',
          originalQty: Math.round(Number(h.qty) + Number(h.freeQty ?? 0)),
          supplierPrice: h.supplierPrice,
          returnQty: 0,
        }))
      );
      setTotalDeduction(0);
    }
  }, [purchaseData]);

  const totalAmount = returnItems.reduce((sum, i) => sum + i.returnQty * i.supplierPrice, 0);

  const mutation = useMutation({
    mutationFn: () => {
      const items = returnItems
        .filter((i) => i.returnQty > 0)
        .map((i) => ({ medicineId: i.medicineId, qty: i.returnQty }));
      if (items.length === 0) throw new Error('No items selected for return');
      return purchaseApi.processReturn({ purchaseId, items, totalDeduction });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchases'] });
      toast({ title: 'Purchase return processed', variant: 'success' });
      onClose();
    },
    onError: (err: Error | { response?: { data?: { message?: string } } }) => {
      const msg = 'response' in err ? err.response?.data?.message : (err as Error).message;
      toast({ title: msg || 'Failed to process return', variant: 'destructive' });
    },
  });

  const updateQty = (idx: number, value: number) => {
    setReturnItems((prev) =>
      prev.map((item, i) =>
        i !== idx ? item : { ...item, returnQty: Math.min(Math.max(0, value), item.originalQty) }
      )
    );
  };

  return (
    <Dialog open={open} onClose={onClose} title="Process Purchase Return" description={`Invoice: ${purchaseData?.invoiceNo || ''}`} size="lg">
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 3 }).map((_, i) => (
            <div key={i} className="h-12 bg-muted rounded animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40">
                  <th className="text-left px-3 py-2 text-xs font-medium text-muted-foreground">Medicine</th>
                  <th className="text-center px-3 py-2 text-xs font-medium text-muted-foreground">Purchased</th>
                  <th className="text-right px-3 py-2 text-xs font-medium text-muted-foreground">Unit Price</th>
                  <th className="text-center px-3 py-2 text-xs font-medium text-muted-foreground">Return Qty</th>
                  <th className="text-right px-3 py-2 text-xs font-medium text-muted-foreground">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {returnItems.map((item, idx) => (
                  <tr key={item.medicineId} className="hover:bg-muted/20">
                    <td className="px-3 py-2.5 font-medium">{item.medicineName}</td>
                    <td className="px-3 py-2.5 text-center text-muted-foreground">{item.originalQty}</td>
                    <td className="px-3 py-2.5 text-right">{formatCurrency(item.supplierPrice, symbol)}</td>
                    <td className="px-3 py-2.5 text-center">
                      <input
                        type="number"
                        min={0}
                        max={item.originalQty}
                        value={item.returnQty || ''}
                        onChange={(e) => updateQty(idx, parseInt(e.target.value) || 0)}
                        className="w-16 h-7 text-center text-sm rounded border border-input bg-background focus:outline-none focus:ring-1 focus:ring-ring"
                        placeholder="0"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right font-medium">
                      {formatCurrency(item.returnQty * item.supplierPrice, symbol)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="grid grid-cols-2 gap-4 items-end">
            <Input
              label="Deduction Amount"
              type="number"
              min={0}
              step="0.01"
              value={totalDeduction || ''}
              onChange={(e) => setTotalDeduction(parseFloat(e.target.value) || 0)}
              placeholder="0.00"
            />
            {totalAmount > 0 && (
              <div className="bg-muted rounded-lg p-3 space-y-1 text-sm">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Return Value</span>
                  <span className="font-medium">{formatCurrency(totalAmount, symbol)}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Deduction</span>
                  <span className="text-destructive">- {formatCurrency(totalDeduction, symbol)}</span>
                </div>
                <div className="flex justify-between border-t border-border pt-1">
                  <span className="font-semibold">Net</span>
                  <span className="font-bold text-emerald-600">{formatCurrency(totalAmount - totalDeduction, symbol)}</span>
                </div>
              </div>
            )}
          </div>

          {returnItems.every((i) => i.returnQty === 0) && (
            <p className="text-sm text-muted-foreground text-center py-2">Enter return quantities to process the return</p>
          )}
        </div>
      )}

      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Cancel</Button>
        <Button
          onClick={() => mutation.mutate()}
          loading={mutation.isPending}
          disabled={returnItems.every((i) => i.returnQty === 0)}
        >
          Process Return
        </Button>
      </DialogFooter>
    </Dialog>
  );
}
