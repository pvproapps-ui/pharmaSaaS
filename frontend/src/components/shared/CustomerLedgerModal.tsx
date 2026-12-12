import { useQuery } from '@tanstack/react-query';
import { MessageCircle, Printer } from 'lucide-react';
import { openWhatsApp, duesReminderMessage } from '@/lib/whatsapp';
import { customerApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { formatCurrency, formatDate } from '@/lib/utils';

interface Props {
  customerId: string | null;
  onClose: () => void;
}

type Row = { date: string; kind: 'Bill' | 'Payment' | 'Return'; ref: string; debit: number; credit: number; note?: string };

/** Customer account statement: bills, receipts and returns with a running balance */
export function CustomerLedgerModal({ customerId, onClose }: Props) {
  const user = useAuthStore((s) => s.user);
  const symbol = user?.branch?.symbol || '₹';

  const { data, isLoading } = useQuery({
    queryKey: ['customer-ledger', customerId],
    queryFn: () => customerApi.getLedger(customerId!).then((r) => r.data.data),
    enabled: !!customerId,
  });

  const rows: Row[] = [
    ...(data?.sales ?? []).map((s: { createdAt: string; invoiceNo: string; totalAmount: number; paidAmount: number; dueAmount: number }) => ({
      date: s.createdAt, kind: 'Bill' as const, ref: s.invoiceNo, debit: Number(s.totalAmount), credit: 0,
    })),
    // Cash paid at the counter is part of the bill; receipts below are later collections
    ...(data?.sales ?? []).map((s: { createdAt: string; invoiceNo: string; totalAmount: number; paidAmount: number; dueAmount: number }) => {
      const collectedLater = (data?.payments ?? [])
        .filter((p: { sale?: { invoiceNo: string } | null; amount: number }) => p.sale?.invoiceNo === s.invoiceNo)
        .reduce((t: number, p: { amount: number }) => t + Number(p.amount), 0);
      const atCounter = Math.max(0, Number(s.paidAmount) - collectedLater);
      return atCounter > 0 ? { date: s.createdAt, kind: 'Payment' as const, ref: s.invoiceNo, debit: 0, credit: atCounter, note: 'Paid at billing' } : null;
    }).filter(Boolean) as Row[],
    ...(data?.payments ?? []).map((p: { createdAt: string; amount: number; mode: string; reference?: string; sale?: { invoiceNo: string } | null; notes?: string }) => ({
      date: p.createdAt, kind: 'Payment' as const, ref: p.sale?.invoiceNo ?? 'On account', debit: 0, credit: Number(p.amount),
      note: [p.mode, p.reference, p.notes].filter(Boolean).join(' · '),
    })),
    ...(data?.returns ?? []).map((r: { createdAt: string; invoiceNo: string; totalAmount: number; sale?: { invoiceNo: string } }) => ({
      date: r.createdAt, kind: 'Return' as const, ref: r.invoiceNo, debit: 0, credit: Number(r.totalAmount), note: r.sale ? `against ${r.sale.invoiceNo}` : undefined,
    })),
  ].sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

  // Returns refunded in cash reduce both sides, so only the ledger's own due is authoritative
  let running = 0;
  const withBalance = rows.map((r) => {
    running += r.debit - r.credit;
    return { ...r, balance: running };
  });
  const due = Number(data?.ledger?.totalDue ?? 0);

  const print = () => {
    const html = `<html><head><title>Statement - ${data?.name}</title><style>
      body{font-family:Arial,sans-serif;font-size:12px;padding:24px;color:#111}
      h2{margin:0}table{width:100%;border-collapse:collapse;margin-top:12px}
      th,td{border-bottom:1px solid #ddd;padding:6px;text-align:left}td.n,th.n{text-align:right}
    </style></head><body>
      <h2>${user?.branch?.name ?? ''}</h2><p>Account statement — <b>${data?.name}</b>${data?.contact ? ` (${data.contact})` : ''}<br/>Generated ${formatDate(new Date())}</p>
      <table><thead><tr><th>Date</th><th>Type</th><th>Reference</th><th class="n">Debit</th><th class="n">Credit</th></tr></thead><tbody>
      ${withBalance.map((r) => `<tr><td>${formatDate(r.date)}</td><td>${r.kind}${r.note ? ` <small>(${r.note})</small>` : ''}</td><td>${r.ref}</td><td class="n">${r.debit ? formatCurrency(r.debit, symbol) : ''}</td><td class="n">${r.credit ? formatCurrency(r.credit, symbol) : ''}</td></tr>`).join('')}
      </tbody></table><h3 style="text-align:right">Balance due: ${formatCurrency(due, symbol)}</h3></body></html>`;
    const w = window.open('', '_blank');
    if (!w) return;
    w.document.write(html);
    w.document.close();
    w.print();
  };

  return (
    <Dialog open={!!customerId} onClose={onClose} title={data ? `${data.name} — Account statement` : 'Account statement'} size="xl">
      {isLoading ? (
        <div className="py-12 text-center text-sm text-muted-foreground">Loading…</div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-3 gap-2 sm:gap-3">
            {[
              { label: 'Total billed', value: Number(data?.ledger?.totalBalance ?? 0), cls: '' },
              { label: 'Received', value: Number(data?.ledger?.totalPaid ?? 0), cls: 'text-emerald-600' },
              { label: 'Balance due', value: due, cls: due > 0 ? 'text-destructive' : 'text-emerald-600' },
            ].map((k) => (
              <div key={k.label} className="rounded-xl border border-border p-3">
                <p className="text-[11px] text-muted-foreground">{k.label}</p>
                <p className={`text-base sm:text-lg font-bold ${k.cls}`}>{formatCurrency(k.value, symbol)}</p>
              </div>
            ))}
          </div>
          <div className="border border-border rounded-xl overflow-x-auto max-h-[50vh]">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                  <th className="text-left px-3 py-2 font-medium">Date</th>
                  <th className="text-left px-3 py-2 font-medium">Entry</th>
                  <th className="text-right px-3 py-2 font-medium">Debit</th>
                  <th className="text-right px-3 py-2 font-medium">Credit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {withBalance.length === 0 && (
                  <tr><td colSpan={4} className="text-center py-8 text-muted-foreground">No transactions yet</td></tr>
                )}
                {withBalance.map((r, i) => (
                  <tr key={i}>
                    <td className="px-3 py-2 whitespace-nowrap text-xs text-muted-foreground">{formatDate(r.date)}</td>
                    <td className="px-3 py-2">
                      <p className="font-medium">{r.kind} <span className="font-mono text-xs text-muted-foreground">{r.ref}</span></p>
                      {r.note && <p className="text-[11px] text-muted-foreground">{r.note}</p>}
                    </td>
                    <td className="px-3 py-2 text-right">{r.debit ? formatCurrency(r.debit, symbol) : ''}</td>
                    <td className="px-3 py-2 text-right text-emerald-600">{r.credit ? formatCurrency(r.credit, symbol) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>Close</Button>
        {due > 0 && (
          <Button variant="outline" className="gap-1.5 text-emerald-700 border-emerald-300"
            onClick={() => openWhatsApp(duesReminderMessage({ name: data?.name ?? '', shop: user?.branch?.name || 'our pharmacy', due, symbol }), data?.contact)}>
            <MessageCircle className="h-4 w-4" /> Remind on WhatsApp
          </Button>
        )}
        <Button className="gap-1.5" onClick={print} disabled={!data}><Printer className="h-4 w-4" /> Print statement</Button>
      </DialogFooter>
    </Dialog>
  );
}
