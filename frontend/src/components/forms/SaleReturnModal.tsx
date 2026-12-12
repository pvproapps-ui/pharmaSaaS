import { useState, useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { saleApi } from '@/api';
import { Sale, SaleDetail } from '@/types';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';
import { formatCurrency } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

interface ReturnItem {
  medicineId: string;
  medicineName: string;
  originalQty: number;
  rate: number;
  returnQty: number;
  deduction: number;
}

interface Props {
  open: boolean;
  onClose: () => void;
  saleId: string | null;
}

export function SaleReturnModal({ open, onClose, saleId }: Props) {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '$';
  const qc = useQueryClient();
  const [returnItems, setReturnItems] = useState<ReturnItem[]>([]);

  const { data: saleData, isLoading } = useQuery({
    queryKey: ['sale', saleId],
    queryFn: () => saleApi.getById(saleId!).then((r) => r.data.data as Sale),
    enabled: open && !!saleId,
  });

  useEffect(() => {
    if (saleData?.details) {
      // One row per medicine (a sale line may span several batches); the refund
      // rate is what the customer actually paid per unit, after discounts.
      const byMed = new Map<string, { medicineId: string; medicineName: string; originalQty: number; amount: number }>();
      saleData.details.forEach((d: SaleDetail) => {
        const row = byMed.get(d.medicineId) ?? { medicineId: d.medicineId, medicineName: d.medicine?.productName || '', originalQty: 0, amount: 0 };
        row.originalQty += d.qty;
        row.amount += Number(d.totalPrice);
        byMed.set(d.medicineId, row);
      });
      setReturnItems([...byMed.values()].map((r) => ({
        medicineId: r.medicineId,
        medicineName: r.medicineName,
        originalQty: r.originalQty,
        rate: r.originalQty ? Math.round((r.amount / r.originalQty) * 100) / 100 : 0,
        returnQty: 0,
        deduction: 0,
      })));
    }
  }, [saleData]);

  const totalAmount = returnItems.reduce((sum, i) => sum + i.returnQty * i.rate, 0);
  const totalDeduction = returnItems.reduce((sum, i) => sum + i.deduction, 0);
  const netReturn = totalAmount - totalDeduction;

  const mutation = useMutation({
    mutationFn: () => {
      const items = returnItems
        .filter((i) => i.returnQty > 0)
        .map((i) => ({
          medicineId: i.medicineId,
          qty: i.returnQty,
          total: i.returnQty * i.rate,
          deduction: i.deduction,
        }));
      if (items.length === 0) throw new Error('No items selected for return');
      return saleApi.processReturn({ saleId, items });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['medicines'] });
      const r = (res as { data?: { data?: { returnNo?: string; dueAdjusted?: number; cashRefund?: number } } }).data?.data;
      const parts = [
        r?.dueAdjusted ? `${formatCurrency(r.dueAdjusted, symbol)} adjusted against due` : '',
        r?.cashRefund ? `refund ${formatCurrency(r.cashRefund, symbol)} to customer` : '',
      ].filter(Boolean).join(', ');
      toast({ title: `Return ${r?.returnNo ?? ''} processed`, description: parts || undefined, variant: 'success' });
      onClose();
    },
    onError: (err: Error | { response?: { data?: { message?: string } } }) => {
      const msg = 'response' in err ? err.response?.data?.message : (err as Error).message;
      toast({ title: msg || 'Failed to process return', variant: 'destructive' });
    },
  });

  const updateItem = (idx: number, field: 'returnQty' | 'deduction', value: number) => {
    setReturnItems((prev) =>
      prev.map((item, i) => {
        if (i !== idx) return item;
        if (field === 'returnQty') {
          return { ...item, returnQty: Math.min(Math.max(0, value), item.originalQty) };
        }
        return { ...item, deduction: Math.max(0, value) };
      })
    );
  };

  return (
    <Dialog open={open} onClose={onClose} title="Process Sale Return" description={`Invoice: ${saleData?.invoiceNo || ''}`} size="lg">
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
                  <th className="text-center px-3 py-2 text-xs font-medium text-muted-foreground">Sold Qty</th>
                  <th className="text-right px-3 py-2 text-xs font-medium text-muted-foreground">Rate</th>
                  <th className="text-center px-3 py-2 text-xs font-medium text-muted-foreground">Return Qty</th>
                  <th className="text-right px-3 py-2 text-xs font-medium text-muted-foreground">Deduction</th>
                  <th className="text-right px-3 py-2 text-xs font-medium text-muted-foreground">Net</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {returnItems.map((item, idx) => (
                  <tr key={item.medicineId} className="hover:bg-muted/20">
                    <td className="px-3 py-2.5 font-medium">{item.medicineName}</td>
                    <td className="px-3 py-2.5 text-center text-muted-foreground">{item.originalQty}</td>
                    <td className="px-3 py-2.5 text-right">{formatCurrency(item.rate, symbol)}</td>
                    <td className="px-3 py-2.5 text-center">
                      <input
                        type="number"
                        min={0}
                        max={item.originalQty}
                        value={item.returnQty || ''}
                        onChange={(e) => updateItem(idx, 'returnQty', parseInt(e.target.value) || 0)}
                        className="w-16 h-7 text-center text-sm rounded border border-input bg-background focus:outline-none focus:ring-1 focus:ring-ring"
                        placeholder="0"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <input
                        type="number"
                        min={0}
                        value={item.deduction || ''}
                        onChange={(e) => updateItem(idx, 'deduction', parseFloat(e.target.value) || 0)}
                        className="w-20 h-7 text-right text-sm rounded border border-input bg-background focus:outline-none focus:ring-1 focus:ring-ring"
                        placeholder="0.00"
                        disabled={item.returnQty === 0}
                      />
                    </td>
                    <td className="px-3 py-2.5 text-right font-medium">
                      {formatCurrency(item.returnQty * item.rate - item.deduction, symbol)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {totalAmount > 0 && (
            <div className="bg-muted rounded-lg p-3 space-y-1.5 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Return Amount</span>
                <span className="font-medium">{formatCurrency(totalAmount, symbol)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Total Deduction</span>
                <span className="font-medium text-destructive">- {formatCurrency(totalDeduction, symbol)}</span>
              </div>
              <div className="flex justify-between border-t border-border pt-1.5">
                <span className="font-semibold">Net Refund</span>
                <span className="font-bold text-emerald-600">{formatCurrency(netReturn, symbol)}</span>
              </div>
            </div>
          )}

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
