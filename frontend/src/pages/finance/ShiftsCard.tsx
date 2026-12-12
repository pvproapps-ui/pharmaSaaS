import { useQuery } from '@tanstack/react-query';
import { Wallet } from 'lucide-react';
import { shiftApi } from '@/api';
import { useAuthStore } from '@/store/auth.store';
import { formatCurrency, formatDateTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Panel, Th, Td, Empty } from '@/components/shared/PageBits';

interface ShiftRow {
  id: string; userName: string | null; status: string; openedAt: string; closedAt: string | null;
  openingCash: number; expectedCash: number | null; countedCash: number | null; variance: number | null; upiSales: number | null; cardSales: number | null;
  handoverToName: string | null; handoverAmount: number | null; handoverStatus: 'PENDING' | 'ACKNOWLEDGED' | 'DISPUTED' | null;
  handoverAckAmount: number | null; handoverAckNotes: string | null; openedFromShiftId: string | null;
}

/** Till sessions: who opened with what, what the system expected, what was counted, who received the cash */
export function ShiftsCard() {
  const symbol = useAuthStore((s) => s.user?.branch?.symbol) || '₹';
  const money = (v: number | null) => (v == null ? '—' : formatCurrency(Number(v), symbol));
  const { data = [], isLoading } = useQuery({ queryKey: ['shifts'], queryFn: () => shiftApi.getAll().then((r) => r.data.data as ShiftRow[]) });
  const short = data.filter((s) => s.variance != null && Number(s.variance) < 0).reduce((t, s) => t + Number(s.variance), 0);
  const disputed = data.filter((s) => s.handoverStatus === 'DISPUTED').length;
  const subtitle = [
    short < 0 ? `Total short across listed shifts: ${money(short)}` : 'Opened from the POS screen; closed with a cash count and handover',
    disputed ? `${disputed} disputed handover${disputed > 1 ? 's' : ''}` : '',
  ].filter(Boolean).join(' · ');
  return (
    <Panel title="Cash till shifts" subtitle={subtitle} actions={<Wallet className="h-4 w-4 text-primary" />}>
      {isLoading ? <Empty>Loading…</Empty> : data.length === 0 ? <Empty>No shifts yet — cashiers open the till from the POS screen.</Empty> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50"><tr><Th>Cashier</Th><Th>Opened</Th><Th>Closed</Th><Th right>Opening</Th><Th right>Expected</Th><Th right>Counted</Th><Th right>Difference</Th><Th>Handed over to</Th><Th right>UPI / Card</Th></tr></thead>
            <tbody className="divide-y divide-border">
              {data.map((s) => (
                <tr key={s.id}>
                  <Td>{s.userName ?? '—'}{s.openedFromShiftId && <span className="block text-[11px] text-muted-foreground">started from a handover</span>}</Td>
                  <Td className="text-xs whitespace-nowrap">{formatDateTime(s.openedAt)}</Td>
                  <Td className="text-xs whitespace-nowrap">{s.closedAt ? formatDateTime(s.closedAt) : <Badge variant="warning">open</Badge>}</Td>
                  <Td right>{money(s.openingCash)}</Td><Td right>{money(s.expectedCash)}</Td><Td right>{money(s.countedCash)}</Td>
                  <Td right className={s.variance == null ? '' : Number(s.variance) < 0 ? 'text-red-600 font-semibold' : Number(s.variance) > 0 ? 'text-amber-600 font-semibold' : 'text-emerald-600'}>{money(s.variance)}</Td>
                  <Td className="text-xs">
                    {s.handoverStatus ? (
                      <div className="space-y-0.5">
                        <div>{s.handoverToName} · {money(s.handoverAmount)}</div>
                        {s.handoverStatus === 'PENDING' && <Badge variant="warning">awaiting acknowledgement</Badge>}
                        {s.handoverStatus === 'ACKNOWLEDGED' && <Badge variant="success">received</Badge>}
                        {s.handoverStatus === 'DISPUTED' && <span title={s.handoverAckNotes ?? ''}><Badge variant="destructive">received {money(s.handoverAckAmount)}</Badge></span>}
                      </div>
                    ) : '—'}
                  </Td>
                  <Td right className="text-xs">{money(s.upiSales)} / {money(s.cardSales)}</Td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
