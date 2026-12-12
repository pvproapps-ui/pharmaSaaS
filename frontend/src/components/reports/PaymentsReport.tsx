import { useQuery } from '@tanstack/react-query';
import { analyticsApi } from '@/api';
import { formatCurrency } from '@/lib/utils';
import { Panel, Th, Td, Empty } from '@/components/shared/PageBits';

interface Row { mode: string; salesReceived: number; creditCollected: number; refunded: number; cancelledRefunds: number; expenses: number; supplierPayments: number; net: number }

/** Money in and out by payment mode — to match the cash drawer, UPI/card settlements and the bank */
export function PaymentsReport({ from, to, symbol }: { from: string; to: string; symbol: string }) {
  const money = (v: number) => (v ? formatCurrency(v, symbol) : '—');
  const { data, isLoading } = useQuery({
    queryKey: ['payments-recon', from, to],
    queryFn: () => analyticsApi.payments({ from: from || undefined, to: to || undefined }).then((r) => r.data.data as { rows: Row[]; creditGiven: number; notes: string[] }),
  });
  return (
    <Panel title="Payment-mode reconciliation" subtitle={data?.notes.join(' ')}>
      {isLoading ? <Empty>Loading…</Empty> : !data?.rows.length ? <Empty>No payments in this period.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50"><tr><Th>Mode</Th><Th right>Sales received</Th><Th right>Credit collected</Th><Th right>Refunds</Th><Th right>Cancelled bills</Th><Th right>Expenses</Th><Th right>Supplier payments</Th><Th right>Net</Th></tr></thead>
            <tbody className="divide-y divide-border">
              {data.rows.map((r) => (
                <tr key={r.mode}>
                  <Td className="font-medium">{r.mode}</Td><Td right>{money(r.salesReceived)}</Td><Td right>{money(r.creditCollected)}</Td><Td right>{money(-r.refunded)}</Td>
                  <Td right>{money(-r.cancelledRefunds)}</Td><Td right>{money(-r.expenses)}</Td><Td right>{money(-r.supplierPayments)}</Td>
                  <Td right className="font-bold">{formatCurrency(r.net, symbol)}</Td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="p-3 text-sm border-t border-border">Credit given (billed, not yet paid): <b>{formatCurrency(data.creditGiven, symbol)}</b></p>
        </div>
      )}
    </Panel>
  );
}
