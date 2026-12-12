import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import { importApi } from '@/api';
import { toast } from '@/hooks/use-toast';
import { Button } from '@/components/ui/button';
import { Dialog } from '@/components/ui/dialog';
import { Th, Td, toastError } from '@/components/shared/PageBits';

const HELP = {
  suppliers: 'Columns: Name (required), Phone, Email, GSTIN, Address, Lead time days, Return days.',
  customers: 'Columns: Name (required), Phone, Email, Address, GSTIN, Type (Regular/Wholesale), Opening due, WhatsApp consent (Yes/No).',
};
interface Check { dryRun?: boolean; wouldCreate?: number; created?: number; total: number; skipped: { line: number; name: string; reason: string }[] }

/** Two-step import: check the file first (nothing saved), then import */
export function ContactImportModal({ kind, open, onClose }: { kind: 'suppliers' | 'customers'; open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const [file, setFile] = useState<File | null>(null);
  const [check, setCheck] = useState<Check | null>(null);
  const [busy, setBusy] = useState(false);
  const run = async (dryRun: boolean) => {
    if (!file) return;
    setBusy(true);
    try {
      const r = (await importApi.contacts(kind, file, dryRun)).data.data as Check;
      if (dryRun) setCheck(r);
      else {
        qc.invalidateQueries({ queryKey: [kind] });
        toast({ title: `Imported ${r.created} ${kind}`, description: r.skipped.length ? `${r.skipped.length} rows skipped` : undefined, variant: 'success' });
        setCheck(null); setFile(null); onClose();
      }
    } catch (e) { toastError(e); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onClose={onClose} size="lg" title={`Import ${kind}`} description={HELP[kind]}>
      <div className="space-y-3 text-sm">
        <input type="file" accept=".csv,.xlsx" aria-label="Choose file" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setCheck(null); }} />
        {check && (
          <div className="space-y-2">
            <p><b>{check.wouldCreate}</b> of {check.total} rows will be added. {check.skipped.length > 0 && <span className="text-amber-700">{check.skipped.length} will be skipped:</span>}</p>
            {check.skipped.length > 0 && (
              <div className="max-h-56 overflow-y-auto border border-border rounded-lg">
                <table className="w-full text-sm"><thead className="bg-muted/50"><tr><Th>Row</Th><Th>Name</Th><Th>Reason</Th></tr></thead>
                  <tbody className="divide-y divide-border">{check.skipped.map((s) => <tr key={s.line}><Td>{s.line}</Td><Td>{s.name}</Td><Td>{s.reason}</Td></tr>)}</tbody></table>
              </div>
            )}
            <p className="text-xs text-muted-foreground">Fix those rows in the file and check again, or import the valid rows now.</p>
          </div>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="outline" onClick={onClose}>Cancel</Button>
          {!check ? <Button disabled={!file} loading={busy} onClick={() => run(true)}>Check file</Button>
            : <Button disabled={!check.wouldCreate} loading={busy} className="gap-1" onClick={() => run(false)}><Upload className="h-4 w-4" /> Import {check.wouldCreate} rows</Button>}
        </div>
      </div>
    </Dialog>
  );
}
