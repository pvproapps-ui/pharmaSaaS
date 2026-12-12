import { forwardRef } from 'react';
import { Sale } from '@/types';
import { BranchSettings } from '@/types';
import { formatCurrency, formatDateTime } from '@/lib/utils';

interface SaleReceiptProps {
  sale: Sale;
  settings: BranchSettings;
  copyLabel?: string;
}

const PAPER_WIDTHS: Record<string, string> = {
  '58mm': '58mm',
  '80mm': '80mm',
  'A5': '148mm',
  'A4': '210mm',
};

export const SaleReceipt = forwardRef<HTMLDivElement, SaleReceiptProps>(
  ({ sale, settings, copyLabel }, ref) => {
    const s = settings;
    const isThermal = s.receiptPaperSize === '58mm' || s.receiptPaperSize === '80mm';
    const paperWidth = PAPER_WIDTHS[s.receiptPaperSize] || '80mm';
    const sym = s.symbol || '$';

    const subtotal = sale.details?.reduce((acc, d) => acc + d.qty * d.rate, 0) ?? Number(sale.totalAmount) + Number(sale.totalDiscount);
    const discount = Number(sale.totalDiscount);
    const tax = s.receiptShowTax ? subtotal * 0 : 0; // placeholder — extend if needed

    return (
      <div
        ref={ref}
        className="receipt-root font-mono text-black bg-white"
        style={{
          width: paperWidth,
          maxWidth: paperWidth,
          fontSize: isThermal ? '11px' : '13px',
          lineHeight: 1.45,
          padding: isThermal ? '8px 6px' : '20px',
          boxSizing: 'border-box',
        }}
      >
        {/* ── Header ── */}
        <div style={{ textAlign: 'center', marginBottom: 8 }}>
          {s.receiptShowLogo && s.logo && (
            <img
              src={`/uploads/${s.logo}`}
              alt="logo"
              style={{ maxHeight: 56, maxWidth: 120, objectFit: 'contain', margin: '0 auto 6px' }}
            />
          )}
          <div style={{ fontWeight: 700, fontSize: isThermal ? 13 : 16 }}>{s.siteName}</div>
          {s.siteTitle && <div style={{ fontSize: isThermal ? 10 : 12, opacity: 0.7 }}>{s.siteTitle}</div>}
          {s.receiptHeaderText && (
            <div style={{ fontSize: isThermal ? 10 : 11, marginTop: 2 }}>{s.receiptHeaderText}</div>
          )}
          {s.receiptShowAddress && s.address && (
            <div style={{ fontSize: isThermal ? 9 : 11, opacity: 0.7, marginTop: 2, whiteSpace: 'pre-line' }}>{s.address}</div>
          )}
          {s.receiptShowContact && s.contact && (
            <div style={{ fontSize: isThermal ? 9 : 11, opacity: 0.7 }}>Tel: {s.contact}</div>
          )}
          {s.receiptShowEmail && s.email && (
            <div style={{ fontSize: isThermal ? 9 : 11, opacity: 0.7 }}>{s.email}</div>
          )}
        </div>

        <Divider dashed />

        {/* ── Invoice Meta ── */}
        <div style={{ marginBottom: 4 }}>
          <Row label="Invoice" value={sale.invoiceNo} bold />
          <Row label="Date" value={formatDateTime(sale.createdAt)} />
          {sale.customer?.name && <Row label="Customer" value={sale.customer.name} />}
          {sale.user?.name && <Row label="Served by" value={sale.user.name} />}
          {sale.counter && <Row label="Counter" value={sale.counter} />}
          {copyLabel && <Row label="Copy" value={copyLabel} />}
        </div>

        <Divider dashed />

        {/* ── Items ── */}
        <div style={{ marginBottom: 4 }}>
          {/* Items header */}
          <div style={{ display: 'flex', fontWeight: 700, fontSize: isThermal ? 9 : 11, paddingBottom: 2, borderBottom: '1px solid #000', marginBottom: 3 }}>
            <span style={{ flex: 3 }}>Item</span>
            {s.receiptShowMRP && <span style={{ flex: 1, textAlign: 'right' }}>MRP</span>}
            <span style={{ flex: 1, textAlign: 'center' }}>Qty</span>
            {s.receiptShowDiscount && <span style={{ flex: 1, textAlign: 'center' }}>Disc</span>}
            <span style={{ flex: 1.5, textAlign: 'right' }}>Amt</span>
          </div>

          {sale.details?.map((item, i) => (
            <div key={i} style={{ marginBottom: 3 }}>
              <div style={{ fontWeight: 600, wordBreak: 'break-word' }}>{item.medicine?.productName}</div>
              {item.medicine?.genericName && (
                <div style={{ fontSize: isThermal ? 8 : 10, opacity: 0.6 }}>
                  {item.medicine.genericName}{item.medicine.form ? ` · ${item.medicine.form}` : ''}
                </div>
              )}
              <div style={{ display: 'flex', alignItems: 'center' }}>
                <span style={{ flex: 3 }} />
                {s.receiptShowMRP && (
                  <span style={{ flex: 1, textAlign: 'right' }}>{formatCurrency(item.rate, sym)}</span>
                )}
                <span style={{ flex: 1, textAlign: 'center' }}>{item.qty}</span>
                {s.receiptShowDiscount && (
                  <span style={{ flex: 1, textAlign: 'center' }}>
                    {item.discount ? `${item.discount}%` : '—'}
                  </span>
                )}
                <span style={{ flex: 1.5, textAlign: 'right', fontWeight: 600 }}>
                  {formatCurrency(item.totalPrice, sym)}
                </span>
              </div>
            </div>
          ))}
        </div>

        <Divider />

        {/* ── Totals ── */}
        <div style={{ marginBottom: 4 }}>
          <Row label="Subtotal" value={formatCurrency(subtotal, sym)} />
          {s.receiptShowDiscount && discount > 0 && (
            <Row label="Discount" value={`− ${formatCurrency(discount, sym)}`} />
          )}
          {s.receiptShowTax && tax > 0 && (
            <Row label={s.receiptTaxLabel || 'Tax'} value={formatCurrency(tax, sym)} />
          )}
          <Row
            label="TOTAL"
            value={formatCurrency(Number(sale.totalAmount), sym)}
            bold
            large
          />
          <Row label="Paid" value={formatCurrency(Number(sale.paidAmount), sym)} />
          {(sale.tenders?.length ?? 0) > 1 && sale.tenders!.map((tn) => (
            <Row key={tn.id} label={`  ${tn.mode === 'CASH' ? 'Cash' : tn.mode === 'UPI' ? 'UPI' : tn.mode === 'CARD' ? 'Card' : 'Cheque'}`} value={formatCurrency(Number(tn.amount), sym)} />
          ))}
          {Number(sale.dueAmount) > 0 && (
            <Row label="Due" value={formatCurrency(Number(sale.dueAmount), sym)} />
          )}
          <Row
            label="Payment"
            value={sale.payStatus}
            valueStyle={{
              color: sale.payStatus === 'PAID' ? '#16a34a' : sale.payStatus === 'DUE' ? '#dc2626' : '#d97706',
              fontWeight: 700,
            }}
          />
        </div>

        <Divider dashed />

        {/* ── Signature ── */}
        {s.receiptShowSignature && (
          <div style={{ marginTop: 24, marginBottom: 12, textAlign: 'center' }}>
            <div style={{ borderTop: '1px solid #000', width: 120, margin: '0 auto', paddingTop: 4, fontSize: isThermal ? 9 : 11 }}>
              {s.receiptSignatureLabel}
            </div>
          </div>
        )}

        {/* ── Footer ── */}
        {s.receiptFooterText && (
          <div style={{ textAlign: 'center', fontSize: isThermal ? 9 : 11, opacity: 0.7, marginTop: 6 }}>
            {s.receiptFooterText}
          </div>
        )}

        <div style={{ textAlign: 'center', fontSize: isThermal ? 8 : 10, opacity: 0.45, marginTop: 8 }}>
          Powered by PharmaSmart
        </div>
      </div>
    );
  }
);

SaleReceipt.displayName = 'SaleReceipt';

// ── Helpers ──────────────────────────────────────────────────────────────────
function Divider({ dashed }: { dashed?: boolean }) {
  return (
    <div style={{
      borderTop: dashed ? '1px dashed #000' : '1px solid #000',
      margin: '5px 0',
    }} />
  );
}

function Row({
  label, value, bold, large, valueStyle,
}: {
  label: string;
  value: string | number;
  bold?: boolean;
  large?: boolean;
  valueStyle?: React.CSSProperties;
}) {
  return (
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 1 }}>
      <span style={{ fontWeight: bold ? 700 : 400, fontSize: large ? '1.05em' : undefined }}>{label}</span>
      <span style={{ fontWeight: bold ? 700 : 400, fontSize: large ? '1.1em' : undefined, ...valueStyle }}>{value}</span>
    </div>
  );
}
