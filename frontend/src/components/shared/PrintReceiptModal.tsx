import { useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Printer, X, Settings } from 'lucide-react';
import { Link } from 'react-router-dom';
import { saleApi, settingsApi } from '@/api';
import { Sale, BranchSettings } from '@/types';
import { SaleReceipt } from './SaleReceipt';
import { Button } from '@/components/ui/button';
import { ShareBillButton } from './ShareBillButton';

interface Props {
  saleId: string | null;
  open: boolean;
  onClose: () => void;
}

const PAPER_SIZES = [
  { value: '58mm', label: '58mm Thermal' },
  { value: '80mm', label: '80mm Thermal' },
  { value: 'A5', label: 'A5 Paper' },
  { value: 'A4', label: 'A4 Paper' },
];

export function PrintReceiptModal({ saleId, open, onClose }: Props) {
  const printRef = useRef<HTMLDivElement>(null);

  const { data: sale, isLoading: saleLoading } = useQuery({
    queryKey: ['sale', saleId],
    queryFn: () => saleApi.getById(saleId!).then((r) => r.data.data as Sale),
    enabled: open && !!saleId,
  });

  const { data: settings, isLoading: settingsLoading } = useQuery({
    queryKey: ['settings'],
    queryFn: () => settingsApi.get().then((r) => r.data.data as BranchSettings),
    enabled: open,
  });

  const isLoading = saleLoading || settingsLoading;

  const handlePrint = (copies = 1) => {
    if (!printRef.current || !settings) return;

    const paperWidth = { '58mm': '58mm', '80mm': '80mm', 'A5': '148mm', 'A4': '210mm' }[settings.receiptPaperSize] || '80mm';
    const isThermal = settings.receiptPaperSize === '58mm' || settings.receiptPaperSize === '80mm';

    const printWindow = window.open('', '_blank', 'width=800,height=600');
    if (!printWindow) return;

    const receipts = Array.from({ length: copies }, (_, i) =>
      copies > 1
        ? `<div style="page-break-after:${i < copies - 1 ? 'always' : 'auto'}">${printRef.current!.innerHTML}</div>`
        : printRef.current!.innerHTML
    ).join('');

    printWindow.document.write(`<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8">
  <title>Receipt - ${sale?.invoiceNo}</title>
  <style>
    @page {
      size: ${isThermal ? `${paperWidth} auto` : paperWidth};
      margin: 0;
    }
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: 'Courier New', Courier, monospace;
      font-size: ${isThermal ? '11px' : '13px'};
      color: #000;
      background: #fff;
      width: ${paperWidth};
    }
    .receipt-root { width: ${paperWidth}; }
    img { max-width: 100%; }
    @media print {
      body { width: ${paperWidth}; }
      html, body { height: auto; }
    }
  </style>
</head>
<body>${receipts}</body>
</html>`);
    printWindow.document.close();
    printWindow.focus();
    setTimeout(() => {
      printWindow.print();
      printWindow.close();
    }, 300);
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      {/* Backdrop */}
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} />

      {/* Modal */}
      <div className="relative bg-card border border-border rounded-2xl shadow-2xl w-full max-w-4xl max-h-[92vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-border flex-shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-primary/10 flex items-center justify-center">
              <Printer className="h-4 w-4 text-primary" />
            </div>
            <div>
              <h2 className="text-base font-bold">Print Receipt</h2>
              {sale && <p className="text-xs text-muted-foreground">Invoice: {sale.invoiceNo}</p>}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Link to="/settings?tab=receipt" onClick={onClose}>
              <button className="flex items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground transition-colors">
                <Settings className="h-3.5 w-3.5" />
                Customize
              </button>
            </Link>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-muted text-muted-foreground transition-colors">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-col lg:flex-row flex-1 overflow-hidden">
          {/* Preview */}
          <div className="flex-1 overflow-y-auto scrollbar-thin bg-muted/30 flex items-start justify-center p-6">
            {isLoading ? (
              <div className="space-y-2 w-full max-w-xs animate-pulse">
                {Array.from({ length: 12 }).map((_, i) => (
                  <div key={i} className="h-4 bg-muted rounded" style={{ width: `${60 + Math.random() * 40}%` }} />
                ))}
              </div>
            ) : sale && settings ? (
              <div className="bg-white shadow-xl rounded border border-gray-200">
                <SaleReceipt ref={printRef} sale={sale} settings={settings} />
              </div>
            ) : null}
          </div>

          {/* Right panel — settings summary + actions */}
          <div className="lg:w-64 flex-shrink-0 border-t lg:border-t-0 lg:border-l border-border bg-card p-5 flex flex-col gap-4 overflow-y-auto">
            {settings && (
              <>
                <div>
                  <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide mb-3">Print Settings</p>
                  <div className="space-y-2">
                    <SettingRow label="Paper Size">
                      <span className="text-xs font-medium bg-primary/10 text-primary px-2 py-0.5 rounded">
                        {PAPER_SIZES.find((p) => p.value === settings.receiptPaperSize)?.label || settings.receiptPaperSize}
                      </span>
                    </SettingRow>
                    <SettingRow label="Logo">{settings.receiptShowLogo ? '✓ Shown' : '✗ Hidden'}</SettingRow>
                    <SettingRow label="Address">{settings.receiptShowAddress ? '✓ Shown' : '✗ Hidden'}</SettingRow>
                    <SettingRow label="Contact">{settings.receiptShowContact ? '✓ Shown' : '✗ Hidden'}</SettingRow>
                    <SettingRow label="MRP">{settings.receiptShowMRP ? '✓ Shown' : '✗ Hidden'}</SettingRow>
                    <SettingRow label="Discount">{settings.receiptShowDiscount ? '✓ Shown' : '✗ Hidden'}</SettingRow>
                    <SettingRow label="Tax">{settings.receiptShowTax ? `✓ ${settings.receiptTaxLabel || 'Tax'}` : '✗ Hidden'}</SettingRow>
                    <SettingRow label="Signature">{settings.receiptShowSignature ? '✓ Shown' : '✗ Hidden'}</SettingRow>
                  </div>
                </div>

                <div className="mt-auto space-y-2 pt-4 border-t border-border">
                  <Button
                    className="w-full gap-2"
                    onClick={() => handlePrint(settings.receiptCopies)}
                  >
                    <Printer className="h-4 w-4" />
                    Print {settings.receiptCopies > 1 ? `(${settings.receiptCopies} copies)` : ''}
                  </Button>
                  {settings.receiptCopies === 1 && (
                    <Button
                      variant="outline"
                      className="w-full gap-2 text-xs"
                      onClick={() => handlePrint(2)}
                    >
                      Print 2 Copies
                    </Button>
                  )}
                  {saleId && <ShareBillButton saleId={saleId} size="default" className="w-full" />}
                  <Button variant="outline" className="w-full" onClick={onClose}>
                    Close
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function SettingRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-muted-foreground">{label}</span>
      <span className="font-medium text-foreground">{children}</span>
    </div>
  );
}
