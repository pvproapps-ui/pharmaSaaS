import { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import axios from 'axios';
import { Printer } from 'lucide-react';

interface SharedInvoice {
  invoiceNo: string;
  date: string;
  status: 'COMPLETED' | 'CANCELLED';
  pharmacy: { name: string; address?: string | null; contact?: string | null; gstNumber?: string | null; drugLicenseNo?: string | null; logo?: string | null; footer?: string | null };
  customerName?: string | null;
  doctorName?: string | null;
  items: { name: string; batchNo?: string | null; expiry?: string | null; qty: number; rate: number; amount: number }[];
  totals: { discount: number; taxable: number; cgst: number; sgst: number; igst: number; total: number; paid: number; due: number };
  returns: { invoiceNo: string; totalAmount: number; returnDate: string }[];
}

const inr = (n: number | string) => `₹${Number(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const date = (d: string) => new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });

/** Public bill opened from a WhatsApp link — no login, receipt-level details only */
export function SharedInvoicePage() {
  const { token } = useParams<{ token: string }>();
  const [inv, setInv] = useState<SharedInvoice | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    axios.get(`/api/public/invoices/${encodeURIComponent(token ?? '')}`)
      .then((r) => setInv(r.data.data))
      .catch((e) => setError(e.response?.data?.message || 'This bill could not be loaded'));
  }, [token]);

  useEffect(() => { if (inv) document.title = `Bill ${inv.invoiceNo} — ${inv.pharmacy.name}`; }, [inv]);

  if (error) return <div className="min-h-[100dvh] flex items-center justify-center p-6 text-center text-gray-600">{error}</div>;
  if (!inv) return <div className="min-h-[100dvh] flex items-center justify-center text-gray-500">Loading bill…</div>;

  const t = inv.totals;
  const gst = Number(t.cgst) + Number(t.sgst) + Number(t.igst);

  return (
    <div className="min-h-[100dvh] bg-gray-100 py-6 px-3 print:bg-white print:p-0">
      <div className="mx-auto max-w-md bg-white rounded-2xl shadow-sm print:shadow-none overflow-hidden text-gray-900">
        <div className="px-5 pt-5 pb-4 text-center border-b border-dashed border-gray-300">
          {inv.pharmacy.logo && <img src={`/uploads/${inv.pharmacy.logo}`} alt="" className="h-12 mx-auto mb-2 object-contain" />}
          <h1 className="text-lg font-bold">{inv.pharmacy.name}</h1>
          {inv.pharmacy.address && <p className="text-xs text-gray-600">{inv.pharmacy.address}</p>}
          {inv.pharmacy.contact && <p className="text-xs text-gray-600">Ph: {inv.pharmacy.contact}</p>}
          <p className="text-[11px] text-gray-500 mt-1">
            {inv.pharmacy.gstNumber && <>GSTIN {inv.pharmacy.gstNumber}</>}
            {inv.pharmacy.gstNumber && inv.pharmacy.drugLicenseNo && ' · '}
            {inv.pharmacy.drugLicenseNo && <>DL {inv.pharmacy.drugLicenseNo}</>}
          </p>
        </div>

        <div className="px-5 py-3 text-sm flex justify-between gap-3 border-b border-dashed border-gray-300">
          <div>
            <p className="font-mono font-semibold">{inv.invoiceNo}</p>
            <p className="text-xs text-gray-500">{date(inv.date)}</p>
          </div>
          <div className="text-right">
            {inv.customerName && <p className="font-medium">{inv.customerName}</p>}
            {inv.doctorName && <p className="text-xs text-gray-500">Dr. {inv.doctorName.replace(/^dr\.?\s*/i, '')}</p>}
          </div>
        </div>

        {inv.status === 'CANCELLED' && <p className="mx-5 mt-3 rounded-lg bg-red-50 text-red-700 text-sm px-3 py-2 font-medium">This bill was cancelled.</p>}

        <table className="w-full text-sm">
          <thead>
            <tr className="text-[11px] uppercase text-gray-500">
              <th className="text-left px-5 py-2 font-medium">Item</th>
              <th className="text-right px-2 py-2 font-medium">Qty</th>
              <th className="text-right px-5 py-2 font-medium">Amount</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100">
            {inv.items.map((it, i) => (
              <tr key={i} className="align-top">
                <td className="px-5 py-2">
                  <p className="font-medium">{it.name}</p>
                  <p className="text-[11px] text-gray-500">{inr(it.rate)} each{it.batchNo ? ` · Batch ${it.batchNo}` : ''}{it.expiry ? ` · Exp ${new Date(it.expiry).toLocaleDateString('en-IN', { month: '2-digit', year: '2-digit' })}` : ''}</p>
                </td>
                <td className="px-2 py-2 text-right">{it.qty}</td>
                <td className="px-5 py-2 text-right font-medium">{inr(it.amount)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="px-5 py-3 border-t border-dashed border-gray-300 text-sm space-y-1">
          {Number(t.discount) > 0 && <div className="flex justify-between text-gray-600"><span>Discount</span><span>−{inr(t.discount)}</span></div>}
          <div className="flex justify-between text-lg font-bold"><span>Total</span><span>{inr(t.total)}</span></div>
          {gst > 0 && <p className="text-[11px] text-gray-500 text-right">Includes GST {inr(gst)} on taxable value {inr(t.taxable)}</p>}
          <div className="flex justify-between text-gray-600"><span>Paid</span><span>{inr(t.paid)}</span></div>
          {Number(t.due) > 0 && <div className="flex justify-between font-semibold text-red-600"><span>Balance due</span><span>{inr(t.due)}</span></div>}
          {inv.returns.map((r) => (
            <div key={r.invoiceNo} className="flex justify-between text-xs text-gray-500"><span>Return {r.invoiceNo} ({date(r.returnDate)})</span><span>−{inr(r.totalAmount)}</span></div>
          ))}
        </div>

        <div className="px-5 pb-5 pt-2 text-center">
          {inv.pharmacy.footer && <p className="text-xs text-gray-500 mb-3">{inv.pharmacy.footer}</p>}
          <button type="button" onClick={() => window.print()} className="print:hidden inline-flex items-center gap-1.5 text-sm text-indigo-600 font-medium">
            <Printer className="h-4 w-4" />Print / Save as PDF
          </button>
          <p className="text-[10px] text-gray-400 mt-3">Powered by PharmaSmart</p>
        </div>
      </div>
    </div>
  );
}
