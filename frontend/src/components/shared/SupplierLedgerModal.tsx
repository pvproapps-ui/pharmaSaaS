import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Wallet } from 'lucide-react';
import { supplierApi, settingsApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { formatCurrency, formatDate } from '@/lib/utils';

interface SupplierAccountRow {
  id: string;
  purchaseId: string;
  totalAmount: number | string;
  paidAmount: number | string;
  dueAmount: number | string;
  date: string;
  purchase?: { invoiceNo: string; purchaseDate: string };
  payments: { id: string; type: string; paidAmount: number | string; date: string; chequeNo?: string | null; bank?: { name: string } | null }[];
}

interface Props {
  supplierId: string | null;
  onClose: () => void;
}

/** Supplier statement: invoice-wise dues, payment history and a pay action */
export function SupplierLedgerModal({ supplierId, onClose }: Props) {
  const qc = useQueryClient();
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const [payFor, setPayFor] = useState<SupplierAccountRow | null>(null);
  const [form, setForm] = useState({ type: 'CASH', amount: '', bankId: '', chequeNo: '', issueDate: '', receiverName: '' });

  const { data: supplier, isLoading } = useQuery({
    queryKey: ['supplier-ledger', supplierId],
    queryFn: () => supplierApi.getLedger(supplierId!).then((r) => r.data.data),
    enabled: !!supplierId,
  });
  const { data: banks = [] } = useQuery({
    queryKey: ['banks'],
    queryFn: () => settingsApi.getBanks().then((r) => r.data.data),
    enabled: !!payFor,
  });

  const pay = useMutation({
    mutationFn: () => supplierApi.makePayment({
      supplierId,
      accountId: payFor!.id,
      type: form.type,
      paidAmount: parseFloat(form.amount),
      bankId: form.bankId || null,
      chequeNo: form.chequeNo || null,
      issueDate: form.issueDate || null,
      receiverName: form.receiverName || null,
    }),
    onSuccess: () => {
      toast({ title: `Paid ${formatCurrency(parseFloat(form.amount), symbol)} to ${supplier?.name}`, variant: 'success' });
      qc.invalidateQueries({ queryKey: ['supplier-ledger', supplierId] });
      qc.invalidateQueries({ queryKey: ['suppliers'] });
      setPayFor(null);
    },
    onError: (err: { response?: { data?: { message?: string } } }) =>
      toast({ title: 'Payment failed', description: err.response?.data?.message, variant: 'destructive' }),
  });

  const openPay = (a: SupplierAccountRow) => {
    setPayFor(a);
    setForm({ type: 'CASH', amount: Number(a.dueAmount).toFixed(2), bankId: '', chequeNo: '', issueDate: '', receiverName: '' });
  };

  const accounts: SupplierAccountRow[] = supplier?.accounts ?? [];
  const ledger = supplier?.ledger;
  const due = Number(ledger?.totalDue ?? 0);

  return (
    <>
      <Dialog open={!!supplierId && !payFor} onClose={onClose} title={supplier ? `${supplier.name} — Statement` : 'Supplier statement'} size="xl">
        {isLoading ? (
          <div className="py-12 text-center text-sm text-muted-foreground">Loading…</div>
        ) : (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2 sm:gap-3">
              {[
                { label: 'Total purchased', value: Number(ledger?.totalAmount ?? 0), cls: 'text-foreground' },
                { label: 'Paid', value: Number(ledger?.totalPaid ?? 0), cls: 'text-emerald-600' },
                { label: due < 0 ? 'Credit with supplier' : 'Outstanding', value: Math.abs(due), cls: due > 0 ? 'text-destructive' : 'text-emerald-600' },
              ].map((k) => (
                <div key={k.label} className="rounded-xl border border-border p-3">
                  <p className="text-[11px] text-muted-foreground">{k.label}</p>
                  <p className={`text-base sm:text-lg font-bold ${k.cls}`}>{formatCurrency(k.value, symbol)}</p>
                </div>
              ))}
            </div>

            <div className="border border-border rounded-xl overflow-x-auto max-h-[50vh]">
              <table className="w-full text-sm table-sticky-actions">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                    <th className="text-left px-3 py-2 font-medium">Invoice</th>
                    <th className="text-right px-3 py-2 font-medium">Amount</th>
                    <th className="text-right px-3 py-2 font-medium hidden sm:table-cell">Paid</th>
                    <th className="text-right px-3 py-2 font-medium">Due</th>
                    <th className="text-center px-3 py-2 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {accounts.length === 0 && (
                    <tr><td colSpan={5} className="text-center py-8 text-muted-foreground">No purchases from this supplier yet</td></tr>
                  )}
                  {accounts.map((a) => (
                    <tr key={a.id} className="align-top">
                      <td className="px-3 py-2.5">
                        <p className="font-medium">{a.purchase?.invoiceNo ?? '—'}</p>
                        <p className="text-[11px] text-muted-foreground">{formatDate(a.purchase?.purchaseDate ?? a.date)}</p>
                        {a.payments.length > 0 && (
                          <ul className="mt-1 space-y-0.5">
                            {a.payments.map((p) => (
                              <li key={p.id} className="text-[11px] text-muted-foreground">
                                {formatDate(p.date)} · {p.type}{p.chequeNo ? ` #${p.chequeNo}` : ''}{p.bank ? ` · ${p.bank.name}` : ''} · <span className="text-emerald-600">{formatCurrency(Number(p.paidAmount), symbol)}</span>
                              </li>
                            ))}
                          </ul>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right">{formatCurrency(Number(a.totalAmount), symbol)}</td>
                      <td className="px-3 py-2.5 text-right text-emerald-600 hidden sm:table-cell">{formatCurrency(Number(a.paidAmount), symbol)}</td>
                      <td className="px-3 py-2.5 text-right">
                        {Number(a.dueAmount) > 0
                          ? <span className="text-destructive font-semibold">{formatCurrency(Number(a.dueAmount), symbol)}</span>
                          : <Badge variant="success">Settled</Badge>}
                      </td>
                      <td className="px-3 py-2.5 text-center">
                        {Number(a.dueAmount) > 0 && (
                          <Button size="sm" variant="outline" className="gap-1" onClick={() => openPay(a)}>
                            <Wallet className="h-3.5 w-3.5" /> Pay
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog open={!!payFor} onClose={() => setPayFor(null)} title="Record supplier payment"
        description={payFor ? `${supplier?.name} · Invoice ${payFor.purchase?.invoiceNo ?? ''} · Due ${formatCurrency(Number(payFor.dueAmount), symbol)}` : ''} size="md">
        <div className="space-y-3">
          <Select label="Payment method" value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}
            options={[{ value: 'CASH', label: 'Cash' }, { value: 'BANK', label: 'Bank transfer' }, { value: 'CHEQUE', label: 'Cheque' }]} />
          <Input label="Amount *" type="number" step="0.01" min={0} max={Number(payFor?.dueAmount ?? 0)} value={form.amount}
            onChange={(e) => setForm({ ...form, amount: e.target.value })} />
          {form.type !== 'CASH' && (
            <Select label="From bank account" value={form.bankId} onChange={(e) => setForm({ ...form, bankId: e.target.value })}
              placeholder={banks.length ? 'Select bank' : 'Add a bank in Settings → Banks'}
              options={banks.map((b: { id: string; name: string; accountNumber?: string | null }) => ({ value: b.id, label: `${b.name}${b.accountNumber ? ` · ${b.accountNumber}` : ''}` }))} />
          )}
          {form.type === 'CHEQUE' && (
            <div className="grid grid-cols-2 gap-3">
              <Input label="Cheque no. *" value={form.chequeNo} onChange={(e) => setForm({ ...form, chequeNo: e.target.value })} />
              <Input label="Cheque date" type="date" value={form.issueDate} onChange={(e) => setForm({ ...form, issueDate: e.target.value })} />
            </div>
          )}
          <Input label="Received by (optional)" value={form.receiverName} onChange={(e) => setForm({ ...form, receiverName: e.target.value })} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setPayFor(null)}>Back</Button>
          <Button loading={pay.isPending} disabled={!(parseFloat(form.amount) > 0)} onClick={() => pay.mutate()}>Record payment</Button>
        </DialogFooter>
      </Dialog>
    </>
  );
}
