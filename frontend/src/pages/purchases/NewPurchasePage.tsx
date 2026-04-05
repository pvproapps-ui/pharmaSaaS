import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search, Plus, Trash2, PackageOpen, Truck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { medicineApi, supplierApi, purchaseApi } from '@/api';
import { Medicine, Supplier } from '@/types';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { toast } from '@/hooks/use-toast';
import { formatCurrency } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';

interface PurchaseItem {
  medicine: Medicine;
  qty: number;
  supplierPrice: number;
  mrp: number;
  discount: number;
  batchNo: string;
  expireDate: string;
  hsnCode: string;
  gstRate: number;
  totalAmount: number;
}

export function NewPurchasePage() {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '$';
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [items, setItems] = useState<PurchaseItem[]>([]);
  const [selectedSupplier, setSelectedSupplier] = useState<Supplier | null>(null);
  const [invoiceNo, setInvoiceNo] = useState('');
  const [purchaseDate, setPurchaseDate] = useState(new Date().toISOString().split('T')[0]);
  const [medicineSearch, setMedicineSearch] = useState('');
  const [supplierSearch, setSupplierSearch] = useState('');
  const [showMedSearch, setShowMedSearch] = useState(false);
  const [showSupSearch, setShowSupSearch] = useState(false);

  const { data: medicineResults } = useQuery({
    queryKey: ['medicine-search-purchase', medicineSearch],
    queryFn: () => medicineApi.getAll({ search: medicineSearch, limit: 8 }).then((r) => r.data.data),
    enabled: medicineSearch.length >= 2,
  });

  const { data: supplierResults } = useQuery({
    queryKey: ['supplier-search', supplierSearch],
    queryFn: () => supplierApi.getAll({ search: supplierSearch, limit: 6 }).then((r) => r.data.data),
    enabled: supplierSearch.length >= 2,
  });

  const addItem = (medicine: Medicine) => {
    setItems((prev) => {
      if (prev.find((i) => i.medicine.id === medicine.id)) return prev;
      const price = Number(medicine.tradePrice);
      return [...prev, {
        medicine, qty: 1, supplierPrice: price,
        mrp: Number(medicine.mrp || 0),
        discount: 0,
        batchNo: medicine.batchNo || '',
        expireDate: medicine.expireDate ? new Date(medicine.expireDate).toISOString().split('T')[0] : '',
        hsnCode: medicine.hsnCode || '',
        gstRate: Number(medicine.gstRate || 0),
        totalAmount: price,
      }];
    });
    setMedicineSearch('');
    setShowMedSearch(false);
  };

  const updateItem = (id: string, field: keyof Omit<PurchaseItem, 'medicine'>, value: string | number) => {
    setItems((prev) => prev.map((i) => {
      if (i.medicine.id !== id) return i;
      const updated = { ...i, [field]: value };
      updated.totalAmount = updated.qty * updated.supplierPrice * (1 - updated.discount / 100);
      return updated;
    }));
  };

  const removeItem = (id: string) => setItems((prev) => prev.filter((i) => i.medicine.id !== id));

  const totalDiscount = items.reduce((s, i) => s + (i.qty * i.supplierPrice * i.discount / 100), 0);
  const grandTotal = items.reduce((s, i) => s + i.totalAmount, 0);

  const createMutation = useMutation({
    mutationFn: () => purchaseApi.create({
      supplierId: selectedSupplier!.id,
      invoiceNo,
      purchaseDate,
      totalDiscount,
      grandTotal,
      items: items.map((i) => ({
        medicineId: i.medicine.id,
        qty: i.qty,
        supplierPrice: i.supplierPrice,
        mrp: i.mrp,
        discount: i.discount,
        batchNo: i.batchNo || null,
        expireDate: i.expireDate || null,
        hsnCode: i.hsnCode || null,
        gstRate: i.gstRate || 0,
        totalAmount: i.totalAmount,
      })),
    }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['purchases'] });
      toast({ title: 'Purchase created', variant: 'success' });
      navigate('/purchases');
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
          New Purchase
        </h1>
        <Button variant="outline" size="sm" onClick={() => navigate('/purchases')}>Back</Button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="lg:col-span-2 space-y-4">
          {/* Supplier */}
          <Card>
            <CardHeader className="pb-3">
              <CardTitle className="text-sm flex items-center gap-2"><Truck className="h-4 w-4 text-primary" />Supplier</CardTitle>
            </CardHeader>
            <CardContent>
              {selectedSupplier ? (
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
                  placeholder="Search medicine..."
                  className="w-full h-10 px-4 text-sm rounded-lg border border-input bg-background focus:outline-none focus:ring-2 focus:ring-ring"
                />
                {showMedSearch && medicineResults && medicineResults.length > 0 && (
                  <div className="absolute top-full mt-1 left-0 right-0 bg-card border border-border rounded-lg shadow-xl z-20 max-h-48 overflow-y-auto">
                    {medicineResults.map((m: Medicine) => (
                      <button key={m.id} onClick={() => addItem(m)} className="w-full text-left px-4 py-2 hover:bg-muted transition-colors text-sm">
                        <span className="font-medium">{m.productName}</span>
                        <span className="text-muted-foreground ml-2 text-xs">{m.genericName}</span>
                      </button>
                    ))}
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
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">Batch No</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">Qty</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs">Buy Price</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs hidden sm:table-cell">MRP</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs hidden sm:table-cell">Disc%</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs hidden md:table-cell">Expiry</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs hidden lg:table-cell">HSN</th>
                        <th className="text-center px-2 py-2 font-medium text-muted-foreground text-xs hidden lg:table-cell">GST%</th>
                        <th className="text-right px-3 py-2 font-medium text-muted-foreground text-xs">Total</th>
                        <th className="px-2 py-2" />
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {items.map((item) => (
                        <tr key={item.medicine.id}>
                          <td className="px-3 py-2">
                            <p className="font-medium text-sm">{item.medicine.productName}</p>
                            <p className="text-xs text-muted-foreground">{item.medicine.genericName}</p>
                          </td>
                          <td className="px-2 py-2">
                            <input type="text" value={item.batchNo} onChange={(e) => updateItem(item.medicine.id, 'batchNo', e.target.value)}
                              placeholder="Batch#" className="w-20 h-7 px-2 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" value={item.qty} onChange={(e) => updateItem(item.medicine.id, 'qty', parseInt(e.target.value) || 1)}
                              className="w-14 h-7 text-center text-sm border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" min={1} />
                          </td>
                          <td className="px-2 py-2">
                            <input type="number" value={item.supplierPrice} onChange={(e) => updateItem(item.medicine.id, 'supplierPrice', parseFloat(e.target.value) || 0)}
                              className="w-20 h-7 text-center text-sm border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" step="0.01" />
                          </td>
                          <td className="px-2 py-2 hidden sm:table-cell">
                            <input type="number" value={item.mrp} onChange={(e) => updateItem(item.medicine.id, 'mrp', parseFloat(e.target.value) || 0)}
                              className="w-20 h-7 text-center text-sm border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" step="0.01" />
                          </td>
                          <td className="px-2 py-2 hidden sm:table-cell">
                            <input type="number" value={item.discount} onChange={(e) => updateItem(item.medicine.id, 'discount', parseFloat(e.target.value) || 0)}
                              className="w-14 h-7 text-center text-sm border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" min={0} max={100} />
                          </td>
                          <td className="px-2 py-2 hidden md:table-cell">
                            <input type="date" value={item.expireDate} onChange={(e) => updateItem(item.medicine.id, 'expireDate', e.target.value)}
                              className="h-7 text-xs border border-input rounded bg-background focus:outline-none px-2" />
                          </td>
                          <td className="px-2 py-2 hidden lg:table-cell">
                            <input type="text" value={item.hsnCode} onChange={(e) => updateItem(item.medicine.id, 'hsnCode', e.target.value)}
                              placeholder="HSN" className="w-16 h-7 px-2 text-xs border border-input rounded bg-background focus:outline-none focus:ring-1 focus:ring-ring" />
                          </td>
                          <td className="px-2 py-2 hidden lg:table-cell">
                            <select value={item.gstRate} onChange={(e) => updateItem(item.medicine.id, 'gstRate', parseFloat(e.target.value))}
                              className="h-7 px-1 text-xs border border-input rounded bg-background focus:outline-none">
                              {[0, 5, 12, 18, 28].map((r) => <option key={r} value={r}>{r}%</option>)}
                            </select>
                          </td>
                          <td className="px-3 py-2 text-right font-semibold">{formatCurrency(item.totalAmount, symbol)}</td>
                          <td className="px-2 py-2"><button onClick={() => removeItem(item.medicine.id)} className="hover:text-destructive"><Trash2 className="h-3.5 w-3.5" /></button></td>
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
                <div className="flex justify-between text-red-500"><span>Discount</span><span>-{formatCurrency(totalDiscount, symbol)}</span></div>
                <div className="flex justify-between font-bold text-base border-t border-border pt-2">
                  <span>Grand Total</span><span>{formatCurrency(grandTotal, symbol)}</span>
                </div>
              </div>
              <Button className="w-full" loading={createMutation.isPending}
                onClick={() => createMutation.mutate()} disabled={!selectedSupplier || items.length === 0}>
                <PackageOpen className="h-4 w-4" />Save Purchase
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
