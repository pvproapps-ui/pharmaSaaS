import { useQuery } from '@tanstack/react-query';
import { FileText } from 'lucide-react';
import api from '@/api/client';
import { procurementApi } from '@/api';
import { formatDateTime } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Panel, Th, Td, toastError } from '@/components/shared/PageBits';

interface Scan { id: string; status: string; createdAt: string; invoiceNo: string | null; supplierName: string | null; lines: number; purchaseId: string | null; error: string | null }

/** Supplier bills read by the scanner: the original file and whether it became a purchase */
export function ScannedBillsCard() {
  const { data = [] } = useQuery({ queryKey: ['bill-scans'], queryFn: () => procurementApi.scans().then((r) => r.data.data as Scan[]) });
  if (!data.length) return null;
  // The file needs the login token, so fetch it and open the blob
  const open = async (id: string) => {
    try {
      const r = await api.get(procurementApi.scanFileUrl(id), { responseType: 'blob' });
      window.open(URL.createObjectURL(r.data as Blob), '_blank', 'noopener');
    } catch (e) { toastError(e); }
  };
  return (
    <Panel title="Scanned supplier bills" subtitle="Every scanned bill is kept with what was read. Failed reads never become purchases.">
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50"><tr><Th>When</Th><Th>Supplier</Th><Th>Invoice</Th><Th right>Lines</Th><Th center>Status</Th><Th center>Bill</Th></tr></thead>
          <tbody className="divide-y divide-border">
            {data.slice(0, 20).map((s) => (
              <tr key={s.id}>
                <Td className="text-xs whitespace-nowrap">{formatDateTime(s.createdAt)}</Td><Td>{s.supplierName ?? '—'}</Td><Td>{s.invoiceNo ?? '—'}</Td><Td right>{s.lines || '—'}</Td>
                <Td center><Badge variant={s.status === 'POSTED' ? 'success' : s.status === 'FAILED' ? 'destructive' : 'warning'} title={s.error ?? undefined}>{s.status === 'READ' ? 'read, not saved' : s.status.toLowerCase()}</Badge></Td>
                <Td center><Button size="sm" variant="ghost" className="gap-1" onClick={() => open(s.id)}><FileText className="h-3.5 w-3.5" /> View</Button></Td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
