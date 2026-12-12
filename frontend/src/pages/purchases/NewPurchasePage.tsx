import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Plus, Trash2, PackageOpen, Truck } from 'lucide-react';
import { useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { catalogApi, medicineApi, supplierApi, purchaseApi, purchaseOrderApi } from '@/api';
import { Medicine, Purchase, Supplier } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { formatCurrency } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { newKey } from '@/components/shared/PageBits';
import { ScanBillPanel, ScannedBill, ScannedLine } from '@/components/purchases/ScanBillPanel';

interface PurchaseItem {
  /** One per line: a bill can list the same medicine twice (two batches, two prices) */
  key: string;
  medicine: Medicine;
  qty: number;
  /** Free / scheme packs: into stock, not charged */
  freeQty: number;
  /** Pack as billed: 10s, 15S, 10ml, 60ML */
  packSize: string;
  supplierPrice: number;
  mrp: number;
  discount: number;
  batchNo: string;
  /** YYYY-MM — bills print month and year; saved as the last day of that month */
  expireDate: string;
  hsnCode: string;
  gstRate: number;
  totalAmount: number;
  supplierItemName?: string;
  /** Came from reading a bill: replaced when another bill is read */
  fromScan?: boolean;
  /** Editing a saved invoice: the saved line this row corrects */
  historyId?: string;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

/** Any date (or YYYY-MM) → YYYY-MM for the month picker */
const toMonth = (d?: string | Date | null) => {
  if (!d) return '';
  const s = typeof d === 'string' ? d : d.toISOString();
  const m = s.match(/^(\d{4})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}` : '';
};

export function NewPurchasePage() {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '$';
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [billScanId, setBillScanId] = useState<string | null>(null);
  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  // Invoice-level discount ("Less Disc") as an amount or a %, and the bill's round off
  const [discMode, setDiscMode] = useState<'amount' | 'percent'>('amount');
  const [discInput, setDiscInput] = useState('');
  const [roundInput, setRoundInput] = useState('');
  /** Net amount printed on a scanned bill: round off is worked out from it until edited by hand */
  const [billTotalRead, setBillTotalRead] = useState<number | null>(null);
  const [roundEdited, setRoundEdited] = useState(false);
  /** Supplier printed on a scanned bill that isn't on file yet: added when the purchase is saved */
  const [billSupplier, setBillSupplier] = useState<{ name: string; gstNumber: string | null } | null>(null);
  const [invoiceNo, setInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().split('T')[0]);
  const [medicineSearch, setMedicineSearch] = useState('');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [showMedSearch, setShowMedSearch] = useState(false);
  const [showSupSearch, setShowSupSearch] = useState(false);
  const [searchParams] = useSearchParams();
  const purchaseOrderId = searchParams.get('po');
  /** /purchases/:id/edit — correcting a saved invoice */
  const { id: editId } = useParams<{ id: string }>();

  const { data: editing } = useQuery({
    queryKey: ['purchase', editId],
    queryFn: () => purchaseApi.getById(editId!).then((r) => r.data.data as Purchase),
    enabled: !!editId,
  });
  const [loadedEdit, setLoadedEdit] = useState(false);
  useEffect(() => {
    if (!editing || loadedEdit) return;
    setLoadedEdit(true);
    setSelectedSupplier(editing.supplier as Supplier);
    setInvoiceNo(editing.invoiceNo);
    setPurchaseDate(String(editing.purchaseDate).slice(0, 10));
    setDiscMode('amount');
    setDiscInput(Number(editing.billDiscount ?? 0) ? String(Number(editing.billDiscount)) : '');
    setRoundInput(Number(editing.roundOff ?? 0) ? String(Number(editing.roundOff)) : '');
    setRoundEdited(true);
    setItems((editing.histories ?? []).map((h) => {
      const medicine = h.medicine as Medicine;
      const batch = editing.batches?.find((b) => b.id === h.batchId);
      return lineTotals({
        key: newKey(), historyId: h.id, medicine, qty: Number(h.qty), freeQty: Number(h.freeQty ?? 0), packSize: medicine.packSize || '',
        supplierPrice: Number(h.supplierPrice), mrp: Number(batch?.mrp ?? medicine.mrp ?? 0), discount: Number(h.discount ?? 0),
        batchNo: h.batchNo || '', expireDate: toMonth(h.expireDate ?? batch?.expiryDate), hsnCode: h.hsnCode || '', gstRate: Number(h.gstRate ?? 0), totalAmount: 0,
      });
    }));
  }, [editing, loadedEdit]);

  // Receiving against a purchase order: prefill supplier and the outstanding quantities
  const { data: po } = useQuery({
    queryKey: ['purchase-order', purchaseOrderId],
    queryFn: () => purchaseOrderApi.getById(purchaseOrderId!).then((r) => r.data.data),
    enabled: !!purchaseOrderId,
  });
  useEffect(() => {
    if (!po) return;
    setSelectedSupplier(po.supplier as Supplier);
    setItems(po.items
      .filter((i: { qty: number; receivedQty: number }) => i.qty > i.receivedQty)
      .map((i: { qty: number; receivedQty: number; estimatedPrice?: number | null; medicine: Medicine }) => {
        const price = Number(i.estimatedPrice ?? i.medicine.tradePrice);
        return lineTotals({
          key: newKey(), medicine: i.medicine, qty: i.qty - i.receivedQty, freeQty: 0, packSize: i.medicine.packSize || '', supplierPrice: price, mrp: Number(i.medicine.mrp || 0), discount: 0,
          batchNo: '', expireDate: '', hsnCode: i.medicine.hsnCode || '', gstRate: Number(i.medicine.gstRate || 0), totalAmount: 0,
        });
      }));
  }, [po]);

  const { data: medicineResults } = useQuery({
    queryKey: ['medicine-search-purchase', medicineSearch],
    queryFn: () => medicineApi.getAll({ search: medicineSearch, limit: 8 }).then((r) => r.data.data),
    enabled: medicineSearch.length >= 2,
  });
  // Products from the universal Product Master that this pharmacy hasn't added yet
  const { data: masterResults = [] } = useQuery({
    queryKey: ['master-search-purchase', medicineSearch],
    queryFn: () => catalogApi.products({ search: medicineSearch, limit: 6 }).then((r) => (r.data.data as { id: string; brandName: string; packSize: string | null; manufacturer: string | null; inMyList: boolean; composition: { name: string } | null }[]).filter((p) => !p.inMyList)),
    enabled: medicineSearch.length >= 2,
  });
  const [adopting, setAdopting] = useState<string | null>(null);
  /** Add a master product to this pharmacy's list and straight onto the purchase */
  const addFromMaster = async (productId: string) => {
    setAdopting(productId);
    try {
      const r = await catalogApi.adopt([productId]);
      const medId = r.data.data.added[0]?.medicineId;
      if (!medId) throw new Error(r.data.data.skipped[0]?.reason || 'Could not add');
      const med = (await medicineApi.getById(medId)).data.data;
      addItem(med);
      qc.invalidateQueries({ queryKey: ['medicines'] });
      toast({ title: `${med.productName} added to your medicines`, variant: 'success' });
    } catch (e) {
      toast({ title: (e as { response?: { data?: { message?: string } } }).response?.data?.message || (e as Error).message, variant: 'destructive' });
    } finally {
      setAdopting(null);
    }
  };

  const { data: supplierResults } = useQuery({
    queryKey: ['supplier-search', supplierSearch],
    queryFn: () => supplierApi.getAll({ search: supplierSearch, limit: 6 }).then((r) => r.data.data),
    enabled: supplierSearch.length >= 2,
  });

  // Purchase prices are tax-exclusive: GST is added on top, as the server does
  /** Line amount as bills print it: qty × rate less the line discount, before GST */
  function lineTotals(i: PurchaseItem): PurchaseItem {
    return { ...i, totalAmount: r2(i.qty * i.supplierPrice * (1 - i.discount / 100)) };
  }

  const addItem = (medicine: Medicine) => {
    setItems((prev) => {
      if (prev.find((i) => i.medicine.id === medicine.id)) return prev;
      const price = Number(medicine.tradePrice);
      return [...prev, {
        key: newKey(), medicine, qty: 1, freeQty: 0, packSize: medicine.packSize || '', supplierPrice: price,
        mrp: Number(medicine.mrp || 0),
        discount: 0,
        batchNo: medicine.batchNo || '',
        expireDate: toMonth(medicine.expireDate),
        hsnCode: medicine.hsnCode || '',
        gstRate: Number(medicine.gstRate || 0),
        totalAmount: price * (1 + Number(medicine.gstRate || 0) / 100),
      }];
    });
    setMedicineSearch('');
    setShowMedSearch(false);
  };

  const updateItem = (key: string, field: keyof Omit<PurchaseItem, 'medicine' | 'key'>, value: string | number) => {
    setItems((prev) => prev.map((i) => {
      if (i.key !== key) return i;
      return lineTotals({ ...i, [field]: value });
    }));
  };

  const removeItem = (key: string) => setItems((prev) => prev.filter((i) => i.key !== key));

  // ── AI bill scan ──
  const applyScannedHeader = (b: ScannedBill) => {
    setBillScanId(b.scanId ?? null);
    // A new bill read replaces the lines of the previous one; lines added by hand stay
    setItems((prev) => prev.filter((i) => !i.fromScan));
    if (b.supplier) { setSelectedSupplier(b.supplier as Supplier); setBillSupplier(null); }
    else if (b.supplierName || b.supplierGstin) { setSelectedSupplier(null); setBillSupplier({ name: b.supplierName ?? '', gstNumber: b.supplierGstin }); }
    if (b.invoiceNo) setInvoiceNo(b.invoiceNo);
    if (b.invoiceDate && /^\d{4}-\d{2}-\d{2}$/.test(b.invoiceDate)) setPurchaseDate(b.invoiceDate);
    setDiscMode('amount');
    setDiscInput(b.billDiscount ? String(b.billDiscount) : '');
    setRoundInput(b.roundOff != null ? String(b.roundOff) : '');
    setBillTotalRead(b.billTotal ?? null);
    setRoundEdited(b.roundOff != null);
  };
  /** Qty, free and rate as printed — half packs too ("4.5 + 0.5 free") */
  const applyScannedLine = (medicine: Medicine, l: ScannedLine) => {
    // Every bill line stays a line of its own — never replaces another line of the same medicine
    setItems((prev) => [
      ...prev,
      lineTotals({
        key: newKey(),
        medicine,
        qty: l.qty > 0 ? l.qty : 1,
        freeQty: l.freeQty || 0,
        packSize: l.pack ?? medicine.packSize ?? '',
        supplierPrice: l.rate,
        mrp: Number(l.mrp ?? medicine.mrp ?? 0),
        discount: l.discountPercent || 0,
        batchNo: l.batchNo ?? '',
        expireDate: toMonth(l.expiry),
        hsnCode: l.hsn ?? medicine.hsnCode ?? '',
        gstRate: Number(l.gstPercent ?? medicine.gstRate ?? 0),
        totalAmount: 0,
        supplierItemName: l.name,
        fromScan: true,
      }),
    ]);
  };

  /** Stock is kept in whole packs: billed + free must add up to whole packs ("4.5 + 0.5") */
  const halfPackIssue = (i: PurchaseItem) => i.qty <= 0 || Math.abs(i.qty + i.freeQty - Math.round(i.qty + i.freeQty)) > 0.001;
  const blocked = items.some(halfPackIssue);
  // Why the purchase cannot be saved yet, said next to the Save buttons
  const hasSupplier = !!(selectedSupplier || (billSupplier && billSupplier.name.trim().length >= 2));
  const halfLine = items.findIndex(halfPackIssue);
  const saveHint = !hasSupplier ? 'Choose the supplier in the Supplier box above to save.'
    : items.length === 0 ? 'Add at least one item.'
    : halfLine >= 0 ? `Line ${halfLine + 1}: billed + free must make whole packs (e.g. 4.5 + 0.5).` : null;
  // Same arithmetic as the server: invoice discount shared by line value, GST per rate on the value after it
  const totalDiscount = r2(items.reduce((s, i) => s + (i.qty * i.supplierPrice * i.discount / 100), 0));
  const subTotal = r2(items.reduce((s, i) => s + i.totalAmount, 0));
  const discValue = Math.max(0, Number(discInput) || 0);
  const billDiscount = Math.min(subTotal, r2(discMode === 'percent' ? subTotal * Math.min(100, discValue) / 100 : discValue));
  const taxable = r2(subTotal - billDiscount);
  // Each line's share rounded to the paisa, the last line taking the remainder (as the server does)
  let leftDisc = billDiscount;
  const lineTaxable = items.map((i, k) => {
    const share = k === items.length - 1 ? r2(leftDisc) : subTotal > 0 ? r2(billDiscount * i.totalAmount / subTotal) : 0;
    leftDisc = r2(leftDisc - share);
    return { rate: i.gstRate || 0, value: r2(i.totalAmount - share) };
  });
  const totalGst = r2([...new Set(lineTaxable.map((l) => l.rate))].reduce((t, rate) => {
    const value = r2(lineTaxable.filter((l) => l.rate === rate).reduce((v, l) => v + l.value, 0));
    return t + 2 * r2(value * rate / 200);
  }, 0));
  const beforeRound = r2(taxable + totalGst);
  // Round off: from the bill's printed total (when read and within ₹1), else as entered
  const autoRound = !roundEdited && billTotalRead != null && Math.abs(billTotalRead - beforeRound) <= 1 ? r2(billTotalRead - beforeRound) : null;
  const roundOff = autoRound ?? Math.max(-10, Math.min(10, Number(roundInput) || 0));
  const grandTotal = r2(beforeRound + roundOff);

  const createMutation = useMutation({
    mutationFn: () => editId ? purchaseApi.update(editId, {
      supplierId: selectedSupplier?.id,
      invoiceNo,
      purchaseDate,
      billDiscount,
      roundOff,
      items: items.map((i) => ({
        historyId: i.historyId || null,
        medicineId: i.medicine.id,
        qty: i.qty,
        freeQty: i.freeQty || 0,
        packSize: i.packSize || null,
        supplierPrice: i.supplierPrice,
        mrp: i.mrp,
        discount: i.discount,
        batchNo: i.batchNo || null,
        expireDate: i.expireDate || null,
        hsnCode: i.hsnCode || null,
        gstRate: i.gstRate || 0,
        totalAmount: i.totalAmount,
      })),
    }) : purchaseApi.create({
      supplierId: selectedSupplier?.id,
      newSupplier: !selectedSupplier && billSupplier ? { ...billSupplier, name: billSupplier.name.trim() } : undefined,
      invoiceNo,
      purchaseDate,
      totalDiscount,
      grandTotal,
      billDiscount,
      roundOff,
      purchaseOrderId: purchaseOrderId || undefined,
      billScanId: billScanId || undefined,
      items: items.map((i) => ({
        medicineId: i.medicine.id,
        qty: i.qty,
        freeQty: i.freeQty || 0,
        packSize: i.packSize || null,
        supplierPrice: i.supplierPrice,
        mrp: i.mrp,
        discount: i.discount,
        batchNo: i.batchNo || null,
        expireDate: i.expireDate || null,
        hsnCode: i.hsnCode || null,
        gstRate: i.gstRate || 0,
        totalAmount: i.totalAmount,
        supplierItemName: i.supplierItemName || null,
      })),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchases'] });
      if (editId) {
        qc.invalidateQueries({ queryKey: ['purchase', editId] });
        qc.invalidateQueries({ queryKey: ['medicines'] });
        toast({ title: `Invoice ${invoiceNo} corrected — stock and supplier balance updated`, variant: 'success' });
        navigate(`/purchases/${editId}`);
        return;
      }
      qc.invalidateQueries({ queryKey: ['purchase-orders'] });
      toast({ title: purchaseOrderId ? `Goods received against ${po?.poNo ?? 'purchase order'}` : 'Purchase created', variant: 'success' });
      navigate(purchaseOrderId ? '/purchases/orders' : '/purchases');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast({ title: 'Error', description: err?.response?.data?.message, variant: 'destructive' });
    },
  });

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-bold flex items-center gap-2">
          <PackageOpen className="h-5 w-5 text-primary" />
          {editId ? `Edit purchase ${editing?.invoiceNo ?? ''}` : po ? 'Receive Goods' : 'New Purchase'}
        </h1>
        <Button variant="outline" size="sm" onClick={() => navigate(editId ? `/purchases/${editId}` : po ? '/purchases/orders' : '/purchases')}>Back</Button>
      </div>
      {editId && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm">
          Correct the lines to match the supplier's bill. Stock moves by the difference only; stock already sold cannot be taken back.
          The supplier can be changed only while nothing has been paid against this invoice.
        </div>
      )}
      {po && (
        <div className="rounded-xl border border-primary/30 bg-primary/5 px-4 py-2.5 text-sm">
          Receiving against purchase order <b className="font-mono">{po.poNo}</b> from <b>{po.supplier?.name}</b>.
          Enter the supplier's invoice number, batch numbers and expiry dates, and adjust quantities to what actually arrived.
        </div>
      )}

      {!po && !editId && (
        <ScanBillPanel symbol={symbol} supplierId={selectedSupplier?.id} lineCount={items.length} onHeader={applyScannedHeader} onLine={applyScannedLine}
          onSave={() => createMutation.mutate()} saving={createMutation.isPending}
          canSave={!saveHint} saveHint={saveHint} total={grandTotal} />
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          {/* Supplier */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2"><Truck className="h-4 w-4 text-primary" />Supplier</CardTitle>
            </CardHeader>
            <CardContent>
              {!selectedSupplier && billSupplier ? (
                <div className="flex items-center justify-between p-3 rounded-lg border border-primary/30 bg-primary/5">
                  <div className="min-w-0 flex-1 mr-2">
                    {/* Read from a photo, the name may need correcting — later bills match on the GSTIN */}
                    <input value={billSupplier.name} onChange={(e) => setBillSupplier({ ...billSupplier, name: e.target.value })} aria-label="New supplier name"
                      className="w-full font-medium bg-transparent border-b border-dashed border-primary/40 focus:outline-none focus:border-primary" />
                    <p className="text-xs text-muted-foreground mt-1">{billSupplier.gstNumber ? `GSTIN ${billSupplier.gstNumber} · ` : ''}New supplier from the bill — check the name; added when you save</p>
                  </div>
                  <button onClick={() => setBillSupplier(null)} className="text-muted-foreground hover:text-destructive" title="Choose another supplier">✕</button>
                </div>
              ) : selectedSupplier ? (
                <div className="flex items-center justify-between p-3 bg-muted rounded-lg">
                  <div>
                    <p className="font-medium">{selectedSupplier.name}</p>
                    <p className="text-xs text-muted-foreground">{selectedSupplier.phone}</p>
                  </div>
                  <button onClick={() => setSelectedSupplier(null)} className="text-muted-foreground hover:text-destructive">✕</button>
                </div>
              ) : (
                <div className="relative">
                  <input
                    value={supplierSearch}
                    onChange={(e) => { setSupplierSearch(e.target.value); setShowSupSearch(true); }}
                    placeholder="Search supplier..."
                    className="w-full h-9 px-3 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                  />
                  {showSupSearch && supplierResults && supplierResults.length > 0 && (
                    <div className="absolute top-full mt-1 left-0 right-0 bg-card border border-border rounded-lg shadow-xl z-20">
                      {supplierResults.map((s: Supplier) => (
                        <button key={s.id} onClick={() => { setSelectedSupplier(s); setSupplierSearch(''); setShowSupSearch(false); }}
                          className="w-full text-left px-3 py-2 hover:bg-muted transition-colors text-sm">
                          <p className="font-medium">{s.name}</p>
                          <p className="text-xs text-muted-foreground">{s.phone}</p>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </CardContent>
          </Card>

          {/* Medicine Search */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2"><Search className="h-4 w-4 text-primary" />Add Medicine</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="relative">
                <input
                  value={medicineSearch}
                  onChange={(e) => { setMedicineSearch(e.target.value); setShowMedSearch(true); }}
                  placeholder="Search medicine, composition or barcode..."
                  className="w-full h-10 px-4 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                />
                {showMedSearch && medicineSearch.length >= 2 && ((medicineResults?.length ?? 0) > 0 || masterResults.length > 0) && (
                  <div className="absolute top-full mt-1 left-0 right-0 bg-card border border-border rounded-lg shadow-xl z-20 max-h-72 overflow-y-auto">
                    {(medicineResults ?? []).map((m: Medicine) => (
                      <button key={m.id} onClick={() => addItem(m)} className="w-full text-left px-4 py-2 hover:bg-muted transition-colors text-sm">
                        <span className="font-medium">{m.productName}</span>
                        <span className="text-muted-foreground ml-2 text-xs">{m.composition?.name ?? m.genericName}</span>
                      </button>
                    ))}
                    {masterResults.length > 0 && (
                      <>
                        <p className="px-4 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground border-t border-border">From the Product Master — not in your list yet</p>
                        {masterResults.map((p) => (
                          <button key={p.id} disabled={!!adopting} onClick={() => addFromMaster(p.id)} className="w-full text-left px-4 py-2 hover:bg-muted transition-colors text-sm disabled:opacity-50">
                            <span className="font-medium">{p.brandName}</span>
                            <span className="text-muted-foreground ml-2 text-xs">{p.composition?.name ?? ''}{p.manufacturer ? ` · ${p.manufacturer}` : ''}</span>
                            <span className="float-right text-xs text-primary">{adopting === p.id ? 'Adding…' : '+ Add & buy'}</span>
                          </button>
                        ))}
                      </>
                    )}
                  </div>
                )}
              </div>
            </CardContent>
          </Card>

          {/* Items Table */}
          {items.length > 0 && (
            <Card>
              <CardContent className="p-0">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-border bg-muted/40">
                        <th className="text-left px-3 py-2 font-medium text-muted-foreground text-xs">Medicine</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">Pack</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">HSN</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">Batch No</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">Expiry (MM/YYYY)</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">Qty</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">Free</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">Rate</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">MRP</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">Disc%</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">GST%</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground text-xs">Amount</th>
                        <th className="px-2 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {items.map((item) => (
                        <tr key={item.key}>
                          <td className="px-3 py-2">
                            <p className="font-medium text-sm">{item.medicine.productName}</p>
                            <p className="text-xs text-muted-foreground">{item.medicine.genericName}</p>
                            {halfPackIssue(item) && (
                              <p className="text-[11px] text-red-600 mt-0.5">
                                {item.qty} + {item.freeQty} free = {Math.round((item.qty + item.freeQty) * 100) / 100} packs — stock is in whole packs. Enter the free qty from the bill (a half pack billed usually has a half pack free).
                              </p>
                            )}
                          </td>
                          <td className="px-2 py-2">
                            <input type="text" value={item.packSize} onChange={(e) => updateItem(item.key, 'packSize', e.target.value)}
                              placeholder="10s" aria-label="Pack" className="w-14 px-2 h-7 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="text" value={item.hsnCode} onChange={(e) => updateItem(item.key, 'hsnCode', e.target.value)}
                              placeholder="HSN" aria-label="HSN" className="w-20 px-2 h-7 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="text" value={item.batchNo} onChange={(e) => updateItem(item.key, 'batchNo', e.target.value)}
                              placeholder="Batch#" aria-label="Batch number" className="w-24 px-2 h-7 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="month" value={item.expireDate} onChange={(e) => updateItem(item.key, 'expireDate', e.target.value)}
                              aria-label="Expiry month" className="w-32 px-1 h-7 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" value={item.qty} onChange={(e) => updateItem(item.key, 'qty', Math.max(0, parseFloat(e.target.value) || 0))}
                              aria-label="Quantity" step="0.5" className="w-16 text-center h-7 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" min={0.5} />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" value={item.freeQty} onChange={(e) => updateItem(item.key, 'freeQty', Math.max(0, parseFloat(e.target.value) || 0))}
                              aria-label="Free quantity" step="0.5" className="w-14 text-center h-7 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" min={0} />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" value={item.supplierPrice} onChange={(e) => updateItem(item.key, 'supplierPrice', parseFloat(e.target.value) || 0)}
                              aria-label="Rate" className="w-20 text-center h-7 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" step="0.01" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" value={item.mrp} onChange={(e) => updateItem(item.key, 'mrp', parseFloat(e.target.value) || 0)}
                              aria-label="MRP" className="w-20 text-center h-7 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" step="0.01" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" value={item.discount} onChange={(e) => updateItem(item.key, 'discount', parseFloat(e.target.value) || 0)}
                              aria-label="Discount percent" className="w-14 text-center h-7 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" min={0} max={100} />
                          </td>
                          <td className="px-2 py-2">
                            <select value={item.gstRate} onChange={(e) => updateItem(item.key, 'gstRate', parseFloat(e.target.value))}
                              aria-label="GST percent" className="px-1 h-7 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring">
                              {[0, 5, 12, 18, 28, 40].map((r) => <option key={r} value={r}>{r}%</option>)}
                            </select>
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">{formatCurrency(item.totalAmount, symbol)}</td>
                          <td className="px-2 py-2"><button onClick={() => removeItem(item.key)} className="hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right: Invoice Details + Summary */}
        <div className="space-y-4">
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm">Invoice Details</CardTitle>
            </CardHeader>
            <CardContent className="space-y-3">
              <Input label="Invoice No" placeholder="PINV-001" value={invoiceNo} onChange={(e) => setInvoiceNo(e.target.value)} />
              <Input label="Purchase Date" type="date" value={purchaseDate} onChange={(e) => setPurchaseDate(e.target.value)} />
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="pb-3"><CardTitle className="text-sm">Summary</CardTitle></CardHeader>
            <CardContent className="space-y-3">
              <div className="space-y-1.5 text-sm">
                <div className="flex justify-between"><span className="text-muted-foreground">Items</span><span>{items.length}</span></div>
                <div className="flex justify-between"><span className="text-muted-foreground">Sub total</span><span>{formatCurrency(subTotal, symbol)}</span></div>
                {totalDiscount > 0 && <p className="text-[11px] text-muted-foreground text-right">after line discounts of {formatCurrency(totalDiscount, symbol)}</p>}
                <div className="flex items-center justify-between gap-2 text-red-500">
                  <span>Invoice discount</span>
                  <span className="flex items-center gap-1">
                    <input value={discInput} onChange={(e) => setDiscInput(e.target.value)} inputMode="decimal" placeholder="0" aria-label="Invoice discount"
                      className="w-20 h-7 px-2 text-right text-xs border border-input rounded bg-background text-foreground focus:outline-none focus:ring-1 focus:ring-ring" />
                    <select value={discMode} onChange={(e) => setDiscMode(e.target.value as 'amount' | 'percent')} aria-label="Invoice discount as"
                      className="h-7 px-1 text-xs border border-input rounded bg-background text-foreground">
                      <option value="amount">{symbol}</option><option value="percent">%</option>
                    </select>
                  </span>
                </div>
                {billDiscount > 0 && <div className="flex justify-between text-red-500 text-xs"><span /><span>-{formatCurrency(billDiscount, symbol)}</span></div>}
                <div className="flex justify-between"><span className="text-muted-foreground">Taxable value</span><span>{formatCurrency(taxable, symbol)}</span></div>
                {totalGst > 0 && <div className="flex justify-between text-blue-600"><span>GST (CGST + SGST)</span><span>+{formatCurrency(totalGst, symbol)}</span></div>}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-muted-foreground">Round off</span>
                  <input value={autoRound != null ? String(autoRound) : roundInput} onChange={(e) => { setRoundEdited(true); setRoundInput(e.target.value); }} inputMode="decimal" placeholder="0.00" aria-label="Round off"
                    className="w-20 h-7 px-2 text-right text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" />
                </div>
                <div className="flex justify-between font-bold text-base border-t border-border pt-2">
                  <span>Grand Total</span><span>{formatCurrency(grandTotal, symbol)}</span>
                </div>
                {billTotalRead != null && (
                  <p className={`text-xs text-right ${Math.abs(billTotalRead - grandTotal) < 0.01 ? 'text-emerald-600' : 'text-amber-700 dark:text-amber-400'}`}>
                    {Math.abs(billTotalRead - grandTotal) < 0.01 ? `✓ Matches the bill (${formatCurrency(billTotalRead, symbol)})` : `Bill says ${formatCurrency(billTotalRead, symbol)} — check lines, invoice discount and round off`}
                  </p>
                )}
              </div>
              <Button className="w-full" loading={createMutation.isPending}
                onClick={() => createMutation.mutate()} disabled={!!saveHint}>
                <PackageOpen className="h-4 w-4" />{editId ? 'Save changes' : 'Save Purchase'}
              </Button>
              {saveHint && <p className="text-xs text-amber-700 dark:text-amber-400 text-center">{saveHint}</p>}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
