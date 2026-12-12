import { useState } from 'react';
import { Database, Download, FileSpreadsheet } from 'lucide-react';
import { backupApi, exportApi } from '@/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { toast } from '@/hooks/use-toast';

const saveBlob = (data: BlobPart, filename: string, type: string) => {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
};

const today = () => new Date().toISOString().slice(0, 10);
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Exports and full branch backup (admins only) */
export function DataTab() {
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, fn: () => Promise<{ data: BlobPart }>, filename: string, type: string) => {
    setBusy(key);
    try {
      const res = await fn();
      saveBlob(res.data, filename, type);
      toast({ title: `${filename} downloaded`, variant: 'success' });
    } catch {
      toast({ title: 'Download failed', variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const exports = [
    { key: 'sales', label: 'Sales register', fn: () => exportApi.sales() },
    { key: 'purchases', label: 'Purchase register', fn: () => exportApi.purchases() },
    { key: 'inventory', label: 'Inventory & stock', fn: () => exportApi.inventory() },
    { key: 'expiry', label: 'Expiry report', fn: () => exportApi.expiry() },
  ];

  return (
    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
      <Card>
        <CardHeader><CardTitle className="text-sm flex items-center gap-2"><FileSpreadsheet className="h-4 w-4 text-primary" />Excel exports</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {exports.map((e) => (
            <div key={e.key} className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2.5">
              <span className="text-sm font-medium">{e.label}</span>
              <Button size="sm" variant="outline" loading={busy === e.key} onClick={() => run(e.key, e.fn, `${e.key}_${today()}.xlsx`, XLSX)}>
                <Download className="h-3.5 w-3.5" />Excel
              </Button>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="text-sm flex items-center gap-2"><Database className="h-4 w-4 text-primary" />Full backup</CardTitle></CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Downloads every medicine, batch, customer, supplier, sale, purchase and stock adjustment for this branch as one JSON file.
            Keep it somewhere safe — it contains customer contact details.
          </p>
          <Button loading={busy === 'backup'} onClick={() => run('backup', () => backupApi.export(), `pharmasmart_backup_${today()}.json`, 'application/json')}>
            <Download className="h-4 w-4" />Download backup
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
