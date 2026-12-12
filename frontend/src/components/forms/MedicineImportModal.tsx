import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Download, FileUp } from 'lucide-react';
import { medicineApi } from '@/api';
import { Dialog, DialogFooter } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';

interface ImportResult {
  dryRun?: boolean;
  wouldCreate?: number;
  created?: number;
  total: number;
  skipped: { line: number; name: string; reason: string }[];
}

/** Bulk-create medicines (with opening stock batches) from a CSV or Excel sheet */
export function MedicineImportModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const downloadTemplate = async () => {
    const res = await medicineApi.importTemplate();
    const url = URL.createObjectURL(res.data as Blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'medicine_import_template.xlsx';
    a.click();
    URL.revokeObjectURL(url);
  };

  const importMutation = useMutation({
    mutationFn: (dryRun: boolean) => {
      const fd = new FormData();
      fd.append('file', file!);
      return medicineApi.import(fd, dryRun);
    },
    onSuccess: (res) => {
      const data = res.data.data as ImportResult;
      setResult(data);
      if (data.dryRun) return;
      qc.invalidateQueries({ queryKey: ['medicines'] });
      qc.invalidateQueries({ queryKey: ['medicine-stock-summary'] });
      toast({ title: `${data.created} of ${data.total} medicines imported`, variant: data.created ? 'success' : 'destructive' });
    },
    onError: (err: { response?: { data?: { message?: string } } }) =>
      toast({ title: 'Import failed', description: err.response?.data?.message, variant: 'destructive' }),
  });

  const close = () => { setFile(null); setResult(null); onClose(); };

  return (
    <Dialog open={open} onClose={close} title="Import medicines" description="Add many medicines at once from Excel (.xlsx) or CSV, including opening stock." size="lg">
      <div className="space-y-4">
        <ol className="text-sm text-muted-foreground list-decimal pl-5 space-y-1">
          <li>Download the template and fill one row per medicine. <b>Product Name</b>, <b>MRP</b> and <b>Purchase Price</b> are required.</li>
          <li>Rows with opening stock need an expiry date. Medicines already in your catalogue are skipped.</li>
          <li>Check the file first — you will see exactly which rows would be skipped and why. Nothing is saved until you import.</li>
        </ol>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={downloadTemplate}><Download className="h-3.5 w-3.5" />Download template</Button>
          <input ref={inputRef} type="file" accept=".csv,.xlsx" className="hidden" onChange={(e) => { setFile(e.target.files?.[0] ?? null); setResult(null); }} />
          <Button variant="outline" size="sm" onClick={() => inputRef.current?.click()}><FileUp className="h-3.5 w-3.5" />{file ? file.name : 'Choose file'}</Button>
        </div>

        {result && (
          <div className="rounded-xl border border-border p-3 space-y-2">
            <p className="text-sm font-semibold">
              <span className="text-emerald-600">{result.dryRun ? `${result.wouldCreate} will be imported (nothing saved yet)` : `${result.created} imported`}</span>
              {result.skipped.length > 0 && <span className="text-amber-600"> · {result.skipped.length} skipped</span>}
              <span className="text-muted-foreground font-normal"> of {result.total} rows</span>
            </p>
            {result.skipped.length > 0 && (
              <div className="max-h-56 overflow-y-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-muted-foreground"><th className="text-left py-1 pr-2">Row</th><th className="text-left py-1 pr-2">Medicine</th><th className="text-left py-1">Reason</th></tr></thead>
                  <tbody className="divide-y divide-border">
                    {result.skipped.map((s) => (
                      <tr key={s.line}><td className="py-1 pr-2 font-mono">{s.line}</td><td className="py-1 pr-2">{s.name}</td><td className="py-1 text-amber-700 dark:text-amber-400">{s.reason}</td></tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={close}>Close</Button>
        <Button variant="outline" disabled={!file} loading={importMutation.isPending && importMutation.variables} onClick={() => importMutation.mutate(true)}>Check file</Button>
        <Button disabled={!file || !result?.dryRun || !result.wouldCreate} loading={importMutation.isPending && !importMutation.variables} onClick={() => importMutation.mutate(false)}><FileUp className="h-4 w-4" />Import</Button>
      </DialogFooter>
    </Dialog>
  );
}
