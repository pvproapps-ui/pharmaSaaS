import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BarChart3, FileText, Package, Users, Truck, Calculator, TrendingUp, Receipt, Download, Hash, Stethoscope } from 'lucide-react';
import { reportApi, exportApi } from '@/api';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { formatCurrency, formatDate } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { ProfitLossData } from '@/types';
import { ProfitabilityReport } from '@/components/reports/ProfitabilityReport';
import { PaymentsReport } from '@/components/reports/PaymentsReport';

type ReportType = 'sales' | 'purchases' | 'stock' | 'closing' | 'customer-balances' | 'supplier-balances' | 'profit-loss' | 'gst' | 'hsn' | 'schedule' | 'profitability' | 'payments';

async function downloadBlob(fetchFn: () => Promise<{ data: Blob }>, filename: string) {
  const res = await fetchFn();
  const url = URL.createObjectURL(res.data);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '₹';
  const [activeReport, setActiveReport] = useState<ReportType>('sales');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [exporting, setExporting] = useState<string | null>(null);

  const handleExport = async (type: string, fn: () => Promise<{ data: Blob }>, filename: string) => {
    setExporting(type);
    try { await downloadBlob(fn, filename); } finally { setExporting(null); }
  };

  const { data: salesData, isLoading: salesLoading } = useQuery({
    queryKey: ['report-sales', from, to],
    queryFn: () => reportApi.getSales({ from: from || undefined, to: to || undefined }).then((r) => r.data.data),
    enabled: activeReport === 'sales',
  });

  const { data: purchaseData, isLoading: purchaseLoading } = useQuery({
    queryKey: ['report-purchases', from, to],
    queryFn: () => reportApi.getPurchases({ from: from || undefined, to: to || undefined }).then((r) => r.data.data),
    enabled: activeReport === 'purchases',
  });

  const { data: stockData, isLoading: stockLoading } = useQuery({
    queryKey: ['report-stock'],
    queryFn: () => reportApi.getStock().then((r) => r.data.data),
    enabled: activeReport === 'stock',
  });

  const { data: customerData } = useQuery({
    queryKey: ['report-customer-balances'],
    queryFn: () => reportApi.getCustomerBalances().then((r) => r.data.data),
    enabled: activeReport === 'customer-balances',
  });

  const { data: supplierData } = useQuery({
    queryKey: ['report-supplier-balances'],
    queryFn: () => reportApi.getSupplierBalances().then((r) => r.data.data),
    enabled: activeReport === 'supplier-balances',
  });

  const { data: plData, isLoading: plLoading } = useQuery({
    queryKey: ['report-profit-loss', from, to],
    queryFn: () => reportApi.getProfitLoss({ from: from || undefined, to: to || undefined }).then((r) => r.data.data as ProfitLossData),
    enabled: activeReport === 'profit-loss',
  });

  const { data: gstData, isLoading: gstLoading } = useQuery({
    queryKey: ['report-gst', from, to],
    queryFn: () => reportApi.getGst({ from: from || undefined, to: to || undefined }).then((r) => r.data.data),
    enabled: activeReport === 'gst',
  });

  const { data: hsnData } = useQuery({
    queryKey: ['report-hsn', from, to],
    queryFn: () => reportApi.getHsn({ from: from || undefined, to: to || undefined }).then((r) => r.data.data),
    enabled: activeReport === 'hsn',
  });

  const { data: scheduleData } = useQuery({
    queryKey: ['report-schedule', from, to],
    queryFn: () => reportApi.getScheduleRegister({ from: from || undefined, to: to || undefined }).then((r) => r.data.data),
    enabled: activeReport === 'schedule',
  });

  const { data: closingData } = useQuery({
    queryKey: ['report-closing'],
    queryFn: () => reportApi.getClosing().then((r) => r.data.data),
    enabled: activeReport === 'closing',
  });

  const reportTabs = [
    { key: 'sales' as ReportType, label: 'Sales', icon: BarChart3 },
    { key: 'purchases' as ReportType, label: 'Purchases', icon: Package },
    { key: 'profit-loss' as ReportType, label: 'Profit & Loss', icon: TrendingUp },
    { key: 'profitability' as ReportType, label: 'Profitability', icon: TrendingUp },
    { key: 'payments' as ReportType, label: 'Payment Modes', icon: Calculator },
    { key: 'gst' as ReportType, label: 'GST Summary', icon: Receipt },
    { key: 'hsn' as ReportType, label: 'HSN Summary', icon: Hash },
    { key: 'schedule' as ReportType, label: 'Schedule H Register', icon: Stethoscope },
    { key: 'stock' as ReportType, label: 'Stock', icon: FileText },
    { key: 'customer-balances' as ReportType, label: 'Customer Balances', icon: Users },
    { key: 'supplier-balances' as ReportType, label: 'Supplier Balances', icon: Truck },
    { key: 'closing' as ReportType, label: 'Closing Report', icon: Calculator },
  ];

  const showDateFilter = (['sales', 'purchases', 'profit-loss', 'gst', 'profitability', 'payments'] as ReportType[]).includes(activeReport);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-xl font-bold">Reports</h1>
          <p className="text-sm text-muted-foreground">Business analytics and reports</p>
        </div>
        {/* Excel export buttons */}
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="gap-1.5"
            onClick={() => handleExport('sales', () => exportApi.sales({ from: from || undefined, to: to || undefined }), 'sales_report.xlsx')}
            loading={exporting === 'sales'}>
            <Download className="h-3.5 w-3.5" />Sales Excel
          </Button>
          <Button variant="outline" size="sm" className="gap-1.5"
            onClick={() => handleExport('purchases', () => exportApi.purchases({ from: from || undefined, to: to || undefined }), 'purchases_report.xlsx')}
            loading={exporting === 'purchases'}>
            <Download className="h-3.5 w-3.5" />Purchases Excel
          </Button>
          <Button variant="outline" size="sm" className="gap-1.5"
            onClick={() => handleExport('inventory', () => exportApi.inventory(), 'inventory_report.xlsx')}
            loading={exporting === 'inventory'}>
            <Download className="h-3.5 w-3.5" />Inventory Excel
          </Button>
          <Button variant="outline" size="sm" className="gap-1.5"
            onClick={() => handleExport('expiry', () => exportApi.expiry(), 'expiry_report.xlsx')}
            loading={exporting === 'expiry'}>
            <Download className="h-3.5 w-3.5" />Expiry Excel
          </Button>
        </div>
      </div>

      {/* Report tabs */}
      <div className="flex flex-wrap gap-2">
        {reportTabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setActiveReport(t.key)}
            className={`flex items-center gap-1.5 px-3 py-1.5 text-xs rounded-lg border transition-colors ${
              activeReport === t.key ? 'bg-primary text-primary-foreground border-primary' : 'border-border hover:bg-muted'
            }`}
          >
            <t.icon className="h-3.5 w-3.5" />
            {t.label}
          </button>
        ))}
      </div>

      {/* Date filters */}
      {showDateFilter && (
        <div className="flex gap-3 items-center flex-wrap">
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground">From:</label>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)}
              className="h-8 px-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring" />
          </div>
          <div className="flex items-center gap-2">
            <label className="text-xs text-muted-foreground">To:</label>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)}
              className="h-8 px-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring" />
          </div>
          {(from || to) && (
            <button onClick={() => { setFrom(''); setTo(''); }} className="text-xs text-muted-foreground hover:text-foreground underline">Clear</button>
          )}
        </div>
      )}

      {/* ── Sales Report ── */}
      {activeReport === 'sales' && (
        <div className="space-y-4">
          {salesLoading && <div className="text-center py-8 text-muted-foreground">Loading...</div>}
          {salesData && (
            <>
              <div className="mobile-tiles grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Total Sales', value: formatCurrency(salesData.totals._sum?.totalAmount || 0, symbol), color: 'text-blue-600' },
                  { label: 'Collected', value: formatCurrency(salesData.totals._sum?.paidAmount || 0, symbol), color: 'text-emerald-600' },
                  { label: 'Due Amount', value: formatCurrency(salesData.totals._sum?.dueAmount || 0, symbol), color: 'text-red-600' },
                  { label: 'Total Invoices', value: salesData.totals._count || 0, color: 'text-violet-600' },
                ].map((s) => (
                  <div key={s.label} className="bg-card border border-border rounded-xl p-4">
                    <p className="text-xs text-muted-foreground">{s.label}</p>
                    <p className={`text-xl font-bold mt-1 ${s.color}`}>{s.value}</p>
                  </div>
                ))}
              </div>
              <Card>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border bg-muted/40">
                          <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Invoice</th>
                          <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Customer</th>
                          <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Total</th>
                          <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Paid</th>
                          <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Status</th>
                          <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {salesData.sales?.map((s: { id: string; invoiceNo: string; customer?: { name: string } | null; totalAmount: number; paidAmount: number; payStatus: string; createdAt: string }) => (
                          <tr key={s.id} className="hover:bg-muted/30">
                            <td className="px-4 py-2.5 font-mono text-xs text-primary">{s.invoiceNo}</td>
                            <td className="px-4 py-2.5 text-muted-foreground hidden sm:table-cell">{s.customer?.name || 'Walk-in'}</td>
                            <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(s.totalAmount, symbol)}</td>
                            <td className="px-4 py-2.5 text-right text-emerald-600 hidden sm:table-cell">{formatCurrency(s.paidAmount, symbol)}</td>
                            <td className="px-4 py-2.5 text-center">
                              <Badge variant={s.payStatus === 'PAID' ? 'success' : s.payStatus === 'DUE' ? 'destructive' : 'warning'}>{s.payStatus}</Badge>
                            </td>
                            <td className="px-4 py-2.5 text-right text-xs text-muted-foreground">{formatDate(s.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {/* ── Purchase Report ── */}
      {activeReport === 'purchases' && (
        <div className="space-y-4">
          {purchaseLoading && <div className="text-center py-8 text-muted-foreground">Loading...</div>}
          {purchaseData && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                {[
                  { label: 'Total Purchases', value: formatCurrency(purchaseData.totals?._sum?.totalAmount || 0, symbol), color: 'text-blue-600' },
                  { label: 'Total Paid', value: formatCurrency(purchaseData.totals?._sum?.paidAmount || 0, symbol), color: 'text-emerald-600' },
                  { label: 'Outstanding Due', value: formatCurrency(purchaseData.totals?._sum?.dueAmount || 0, symbol), color: 'text-red-600' },
                ].map((s) => (
                  <div key={s.label} className="bg-card border border-border rounded-xl p-4">
                    <p className="text-xs text-muted-foreground">{s.label}</p>
                    <p className={`text-xl font-bold mt-1 ${s.color}`}>{s.value}</p>
                  </div>
                ))}
              </div>
              <Card>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border bg-muted/40">
                          <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Invoice</th>
                          <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Supplier</th>
                          <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Total</th>
                          <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs hidden sm:table-cell">Paid</th>
                          <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Status</th>
                          <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Date</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {purchaseData.purchases?.map((p: { id: string; invoiceNo: string; supplier?: { name: string } | null; totalAmount: number; paidAmount: number; payStatus: string; createdAt: string }) => (
                          <tr key={p.id} className="hover:bg-muted/30">
                            <td className="px-4 py-2.5 font-mono text-xs text-primary">{p.invoiceNo}</td>
                            <td className="px-4 py-2.5 text-muted-foreground hidden sm:table-cell">{p.supplier?.name || '—'}</td>
                            <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(p.totalAmount, symbol)}</td>
                            <td className="px-4 py-2.5 text-right text-emerald-600 hidden sm:table-cell">{formatCurrency(p.paidAmount, symbol)}</td>
                            <td className="px-4 py-2.5 text-center">
                              <Badge variant={p.payStatus === 'PAID' ? 'success' : p.payStatus === 'DUE' ? 'destructive' : 'warning'}>{p.payStatus}</Badge>
                            </td>
                            <td className="px-4 py-2.5 text-right text-xs text-muted-foreground">{formatDate(p.createdAt)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {/* ── Profit & Loss Report ── */}
      {activeReport === 'profit-loss' && (
        <div className="space-y-4">
          {plLoading && <div className="text-center py-8 text-muted-foreground">Loading...</div>}
          {plData && (
            <>
              <div className="mobile-tiles grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Net Sales (after returns)', value: formatCurrency(plData.revenue, symbol), color: 'text-blue-600' },
                  { label: 'Gross Profit', value: formatCurrency(plData.grossProfit, symbol), color: plData.grossProfit >= 0 ? 'text-emerald-600' : 'text-destructive' },
                  { label: 'Expenses', value: formatCurrency(plData.expenses ?? 0, symbol), color: 'text-orange-600' },
                  { label: 'Net Profit', value: (() => { const v = plData.netProfit ?? plData.grossProfit; const m = Number(plData.netProfitMargin ?? plData.grossProfitMargin); return `${v < 0 ? '−' : ''}${formatCurrency(Math.abs(v), symbol)} (${m < 0 ? '−' : ''}${Math.abs(m).toFixed(1)}%)`; })(), color: (plData.netProfit ?? 0) >= 0 ? 'text-emerald-600' : 'text-destructive' },
                ].map((s) => (
                  <div key={s.label} className="bg-card border border-border rounded-xl p-4">
                    <p className="text-xs text-muted-foreground">{s.label}</p>
                    <p className={`text-lg sm:text-xl font-bold mt-1 break-words ${s.color}`}>{s.value}</p>
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <Card>
                  <CardHeader><CardTitle className="text-sm">Profit & Loss statement</CardTitle></CardHeader>
                  <CardContent className="space-y-2">
                    {[
                      { label: 'Gross sales (incl. GST)', value: plData.grossSales ?? plData.revenue },
                      { label: 'Less: returns', value: -(plData.returns ?? 0) },
                      { label: 'Net sales', value: plData.revenue, bold: true },
                      { label: 'Less: GST collected', value: -plData.totalGst },
                      { label: 'Revenue (excl. GST)', value: plData.netRevenue, bold: true },
                      { label: 'Less: cost of goods sold', value: -plData.costOfGoods },
                      { label: `Gross profit (${plData.grossProfitMargin}%)`, value: plData.grossProfit, bold: true },
                      { label: 'Less: expenses', value: -(plData.expenses ?? 0) },
                      { label: 'Less: stock written off (expiry, damage)', value: -(plData.writeOffLoss ?? 0) },
                      { label: 'Less: stock adjustments & count differences', value: -(plData.adjustmentLoss ?? 0) },
                      { label: 'Net profit', value: plData.netProfit ?? plData.grossProfit, bold: true },
                    ].map((r) => (
                      <div key={r.label} className={`flex justify-between text-sm border-b border-border pb-1.5 last:border-0 ${r.bold ? 'font-semibold' : ''}`}>
                        <span className={r.bold ? '' : 'text-muted-foreground'}>{r.label}</span>
                        <span className={r.value < 0 ? 'text-destructive' : ''}>{r.value < 0 ? `−${formatCurrency(-r.value, symbol)}` : formatCurrency(r.value, symbol)}</span>
                      </div>
                    ))}
                    {plData.basis && <p className="text-xs text-muted-foreground pt-2">{plData.basis} {plData.costingPolicy}</p>}
                  </CardContent>
                </Card>
                <Card>
                  <CardHeader><CardTitle className="text-sm">Expenses & activity</CardTitle></CardHeader>
                  <CardContent className="space-y-2">
                    {(plData.expensesByCategory ?? []).map((e) => (
                      <div key={e.category} className="flex justify-between text-sm border-b border-border pb-1.5">
                        <span className="text-muted-foreground">{e.category}</span><span className="font-semibold">{formatCurrency(e.amount, symbol)}</span>
                      </div>
                    ))}
                    {!(plData.expensesByCategory ?? []).length && <p className="text-sm text-muted-foreground">No expenses recorded for this period — add them under Finance.</p>}
                    {[
                      { label: 'Discounts given', value: formatCurrency(plData.totalDiscount, symbol) },
                      { label: 'Invoices', value: plData.salesCount },
                      { label: 'Returns', value: plData.returnCount ?? 0 },
                      { label: 'Purchases', value: `${plData.purchaseCount} · ${formatCurrency(plData.purchaseTotal, symbol)}` },
                      { label: 'Outstanding from customers', value: formatCurrency(plData.dueAmount, symbol) },
                    ].map((r) => (
                      <div key={r.label} className="flex justify-between text-sm border-b border-border pb-1.5 last:border-0">
                        <span className="text-muted-foreground">{r.label}</span><span className="font-semibold">{r.value}</span>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── GST Summary Report ── */}
      {activeReport === 'gst' && (
        <div className="space-y-4">
          {gstLoading && <div className="text-center py-8 text-muted-foreground">Loading...</div>}
          {gstData && (
            <>
              <div className="mobile-tiles grid grid-cols-2 sm:grid-cols-4 gap-3">
                {[
                  { label: 'Taxable value (net of returns)', value: formatCurrency((gstData.byRate ?? []).reduce((t: number, r: { taxable: number }) => t + r.taxable, 0), symbol), color: 'text-blue-600' },
                  { label: 'Output tax (CGST+SGST+IGST)', value: formatCurrency(gstData.outputTax ?? 0, symbol), color: 'text-violet-600' },
                  { label: 'Input tax on purchases', value: formatCurrency(gstData.inputTax ?? 0, symbol), color: 'text-indigo-600' },
                  { label: 'Net GST payable', value: formatCurrency((gstData.outputTax ?? 0) - (gstData.inputTax ?? 0), symbol), color: 'text-emerald-600' },
                ].map((s) => (
                  <div key={s.label} className="bg-card border border-border rounded-xl p-4">
                    <p className="text-xs text-muted-foreground">{s.label}</p>
                    <p className={`text-lg sm:text-xl font-bold mt-1 ${s.color}`}>{s.value}</p>
                  </div>
                ))}
              </div>
              <Card>
                <CardHeader className="flex flex-row items-center justify-between gap-2">
                  <CardTitle className="text-sm">Rate-wise outward supplies</CardTitle>
                  <Button variant="outline" size="sm" loading={exporting === 'gstr1'}
                    onClick={() => handleExport('gstr1', () => exportApi.gstr1({ from: from || undefined, to: to || undefined }), `GSTR1_${from || 'all'}_${to || 'today'}.xlsx`)}>
                    <Download className="h-3.5 w-3.5" />GSTR-1 workbook
                  </Button>
                </CardHeader>
                <CardContent className="p-0">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                          <th className="text-left px-4 py-3 font-medium">Rate</th>
                          <th className="text-right px-4 py-3 font-medium">Taxable</th>
                          <th className="text-right px-4 py-3 font-medium">CGST</th>
                          <th className="text-right px-4 py-3 font-medium">SGST</th>
                          <th className="text-right px-4 py-3 font-medium">IGST</th>
                          <th className="text-right px-4 py-3 font-medium hidden sm:table-cell">Credit notes</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {(gstData.byRate ?? []).map((row: { gstRate: number; taxable: number; cgst: number; sgst: number; igst: number; creditNoteValue: number }) => (
                          <tr key={row.gstRate}>
                            <td className="px-4 py-2.5 font-medium">{row.gstRate}%</td>
                            <td className="px-4 py-2.5 text-right">{formatCurrency(row.taxable, symbol)}</td>
                            <td className="px-4 py-2.5 text-right">{formatCurrency(row.cgst, symbol)}</td>
                            <td className="px-4 py-2.5 text-right">{formatCurrency(row.sgst, symbol)}</td>
                            <td className="px-4 py-2.5 text-right">{formatCurrency(row.igst, symbol)}</td>
                            <td className="px-4 py-2.5 text-right hidden sm:table-cell text-muted-foreground">{row.creditNoteValue ? formatCurrency(row.creditNoteValue, symbol) : '—'}</td>
                          </tr>
                        ))}
                        {!(gstData.byRate ?? []).length && <tr><td colSpan={6} className="text-center py-8 text-muted-foreground">No sales in this period</td></tr>}
                      </tbody>
                    </table>
                  </div>
                </CardContent>
              </Card>
            </>
          )}
        </div>
      )}

      {/* ── HSN Summary ── */}
      {activeReport === 'hsn' && (
        <Card>
          <CardHeader><CardTitle className="text-sm">HSN-wise summary of outward supplies</CardTitle></CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                    <th className="text-left px-4 py-3 font-medium">HSN</th>
                    <th className="text-right px-4 py-3 font-medium">Rate</th>
                    <th className="text-right px-4 py-3 font-medium">Qty</th>
                    <th className="text-right px-4 py-3 font-medium">Taxable</th>
                    <th className="text-right px-4 py-3 font-medium hidden sm:table-cell">CGST</th>
                    <th className="text-right px-4 py-3 font-medium hidden sm:table-cell">SGST</th>
                    <th className="text-right px-4 py-3 font-medium hidden sm:table-cell">IGST</th>
                    <th className="text-right px-4 py-3 font-medium">Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(hsnData ?? []).map((h: { hsnCode: string; gstRate: number; qty: number; taxable: number; cgst: number; sgst: number; igst: number; value: number }) => (
                    <tr key={`${h.hsnCode}-${h.gstRate}`}>
                      <td className="px-4 py-2.5 font-mono">{h.hsnCode}</td>
                      <td className="px-4 py-2.5 text-right">{h.gstRate}%</td>
                      <td className="px-4 py-2.5 text-right">{h.qty}</td>
                      <td className="px-4 py-2.5 text-right">{formatCurrency(h.taxable, symbol)}</td>
                      <td className="px-4 py-2.5 text-right hidden sm:table-cell">{formatCurrency(h.cgst, symbol)}</td>
                      <td className="px-4 py-2.5 text-right hidden sm:table-cell">{formatCurrency(h.sgst, symbol)}</td>
                      <td className="px-4 py-2.5 text-right hidden sm:table-cell">{formatCurrency(h.igst, symbol)}</td>
                      <td className="px-4 py-2.5 text-right font-semibold">{formatCurrency(h.value, symbol)}</td>
                    </tr>
                  ))}
                  {hsnData && !hsnData.length && <tr><td colSpan={8} className="text-center py-8 text-muted-foreground">No sales in this period</td></tr>}
                </tbody>
              </table>
            </div>
            {hsnData?.some((h: { hsnCode: string }) => h.hsnCode === '—') && (
              <p className="px-4 py-3 text-xs text-amber-600 border-t border-border">Some items have no HSN code. Add HSN codes to those medicines so they file correctly.</p>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Schedule H / H1 / X register ── */}
      {activeReport === 'schedule' && (
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-2">
            <CardTitle className="text-sm">Prescription register — Schedule H, H1, X & narcotic sales</CardTitle>
            <Button variant="outline" size="sm" onClick={() => window.print()}><Download className="h-3.5 w-3.5" />Print</Button>
          </CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40 text-xs text-muted-foreground">
                    <th className="text-left px-3 py-3 font-medium">Date / Bill</th>
                    <th className="text-left px-3 py-3 font-medium">Patient</th>
                    <th className="text-left px-3 py-3 font-medium">Doctor / Rx</th>
                    <th className="text-left px-3 py-3 font-medium">Medicine</th>
                    <th className="text-left px-3 py-3 font-medium hidden md:table-cell">Batch / Expiry</th>
                    <th className="text-right px-3 py-3 font-medium">Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {(scheduleData ?? []).map((r: { date: string; invoiceNo: string; patientName: string; patientAge?: string; patientContact?: string; doctorName?: string; doctorAddress?: string; prescriptionNo?: string; medicine: string; schedule: string; batchNo?: string; expiryDate?: string; qty: number }, i: number) => (
                    <tr key={i} className="align-top">
                      <td className="px-3 py-2"><p>{formatDate(r.date)}</p><p className="text-[11px] font-mono text-muted-foreground">{r.invoiceNo}</p></td>
                      <td className="px-3 py-2"><p className="font-medium">{r.patientName || '—'}{r.patientAge ? `, ${r.patientAge}` : ''}</p>{r.patientContact && <p className="text-[11px] text-muted-foreground">{r.patientContact}</p>}</td>
                      <td className="px-3 py-2"><p>{r.doctorName || '—'}</p>{r.doctorAddress && <p className="text-[11px] text-muted-foreground">{r.doctorAddress}</p>}{r.prescriptionNo && <p className="text-[11px] text-muted-foreground">Rx {r.prescriptionNo}</p>}</td>
                      <td className="px-3 py-2"><p>{r.medicine}</p><Badge variant="destructive" className="text-[9px]">Sch {r.schedule}</Badge></td>
                      <td className="px-3 py-2 hidden md:table-cell text-xs">{r.batchNo || '—'}{r.expiryDate ? ` · ${formatDate(r.expiryDate)}` : ''}</td>
                      <td className="px-3 py-2 text-right font-semibold">{r.qty}</td>
                    </tr>
                  ))}
                  {scheduleData && !scheduleData.length && <tr><td colSpan={6} className="text-center py-8 text-muted-foreground">No scheduled-drug sales in this period</td></tr>}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Stock Report ── */}
      {activeReport === 'stock' && (
        <div className="space-y-4">
          {stockLoading && <div className="text-center py-8 text-muted-foreground">Loading...</div>}
          {stockData && (
            <Card>
              <CardHeader><CardTitle className="text-sm">Stock Report</CardTitle></CardHeader>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border bg-muted/40">
                        <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Medicine</th>
                        <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs hidden md:table-cell">Supplier</th>
                        <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">MRP</th>
                        <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Stock</th>
                        <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Expiry</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {stockData.map((m: { id: string; productName: string; supplier?: { name: string } | null; mrp: number; instock: number; expireDate?: string | null }) => (
                        <tr key={m.id} className="hover:bg-muted/30">
                          <td className="px-4 py-2.5 font-medium">{m.productName}</td>
                          <td className="px-4 py-2.5 text-muted-foreground hidden md:table-cell">{m.supplier?.name || '—'}</td>
                          <td className="px-4 py-2.5 text-right">{formatCurrency(m.mrp, symbol)}</td>
                          <td className="px-4 py-2.5 text-center">{m.instock}</td>
                          <td className="px-4 py-2.5 text-right text-xs">{formatDate(m.expireDate)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </div>
      )}

      {/* ── Customer Balances ── */}
      {activeReport === 'customer-balances' && customerData && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Customer Balance Report</CardTitle></CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40">
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Customer</th>
                    <th className="text-center px-4 py-3 font-medium text-muted-foreground text-xs">Type</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Total</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Paid</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {customerData.map((c: { id: string; name: string; type: string; ledger?: { totalBalance: number; totalPaid: number; totalDue: number } | null }) => (
                    <tr key={c.id} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5 font-medium">{c.name}</td>
                      <td className="px-4 py-2.5 text-center"><Badge variant="secondary">{c.type}</Badge></td>
                      <td className="px-4 py-2.5 text-right">{formatCurrency(c.ledger?.totalBalance || 0, symbol)}</td>
                      <td className="px-4 py-2.5 text-right text-emerald-600">{formatCurrency(c.ledger?.totalPaid || 0, symbol)}</td>
                      <td className="px-4 py-2.5 text-right text-destructive">{formatCurrency(c.ledger?.totalDue || 0, symbol)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Supplier Balances ── */}
      {activeReport === 'supplier-balances' && supplierData && (
        <Card>
          <CardHeader><CardTitle className="text-sm">Supplier Balance Report</CardTitle></CardHeader>
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border bg-muted/40">
                    <th className="text-left px-4 py-3 font-medium text-muted-foreground text-xs">Supplier</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Total Amount</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Paid</th>
                    <th className="text-right px-4 py-3 font-medium text-muted-foreground text-xs">Due</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {supplierData.map((s: { id: string; name: string; ledger?: { totalAmount: number; totalPaid: number; totalDue: number } | null }) => (
                    <tr key={s.id} className="hover:bg-muted/30">
                      <td className="px-4 py-2.5 font-medium">{s.name}</td>
                      <td className="px-4 py-2.5 text-right">{formatCurrency(s.ledger?.totalAmount || 0, symbol)}</td>
                      <td className="px-4 py-2.5 text-right text-emerald-600">{formatCurrency(s.ledger?.totalPaid || 0, symbol)}</td>
                      <td className="px-4 py-2.5 text-right text-destructive">{formatCurrency(s.ledger?.totalDue || 0, symbol)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </CardContent>
        </Card>
      )}

      {/* ── Closing Report ── */}
      {activeReport === 'closing' && (
        <div className="space-y-4">
          {!closingData && <div className="text-center py-8 text-muted-foreground">Loading...</div>}
          {closingData && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Card>
                <CardHeader><CardTitle className="text-sm">Today's Summary</CardTitle></CardHeader>
                <CardContent className="space-y-3">
                  {[
                    { label: 'Total Sales', value: formatCurrency(closingData.totalSales || 0, symbol) },
                    { label: 'Cash Collected', value: formatCurrency(closingData.cashCollected || 0, symbol) },
                    { label: 'UPI / Digital', value: formatCurrency(closingData.upiCollected || 0, symbol) },
                    { label: 'Credit / Due', value: formatCurrency(closingData.creditGiven || 0, symbol) },
                    { label: 'No. of Bills', value: closingData.billCount || 0 },
                  ].map((r) => (
                    <div key={r.label} className="flex justify-between text-sm border-b border-border pb-2 last:border-0">
                      <span className="text-muted-foreground">{r.label}</span>
                      <span className="font-semibold">{r.value}</span>
                    </div>
                  ))}
                </CardContent>
              </Card>
              {closingData.paymentModes && (
                <Card>
                  <CardHeader><CardTitle className="text-sm">Payment Mode Breakdown</CardTitle></CardHeader>
                  <CardContent className="space-y-3">
                    {closingData.paymentModes.map((pm: { paymentMode: string; _sum: { totalAmount: number }; _count: number }) => (
                      <div key={pm.paymentMode} className="flex justify-between text-sm border-b border-border pb-2 last:border-0">
                        <span className="text-muted-foreground">{pm.paymentMode}</span>
                        <div className="text-right">
                          <span className="font-semibold">{formatCurrency(pm._sum?.totalAmount || 0, symbol)}</span>
                          <span className="text-xs text-muted-foreground ml-2">({pm._count} bills)</span>
                        </div>
                      </div>
                    ))}
                  </CardContent>
                </Card>
              )}
            </div>
          )}
        </div>
      )}
      {activeReport === 'profitability' && <ProfitabilityReport from={from} to={to} symbol={symbol} />}
      {activeReport === 'payments' && <PaymentsReport from={from} to={to} symbol={symbol} />}
    </div>
  );
}
