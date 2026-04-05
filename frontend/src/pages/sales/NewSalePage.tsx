import { useState, useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search, Trash2, ShoppingCart, User, CreditCard, ArrowLeft, X,
  CheckCircle2, Clock, AlertCircle, AlertTriangle, Banknote, Smartphone, Receipt,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { PrintReceiptModal } from '@/components/shared/PrintReceiptModal';
import { medicineApi, customerApi, saleApi, batchApi } from '@/api';
import { Medicine, Customer, MedicineBatch, SalePaymentMode } from '@/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { formatCurrency, getInitials } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { cn } from '@/lib/utils';

interface CartItem {
  medicine: Medicine;
  batch: MedicineBatch | null;
  qty: number;
  rate: number;
  discount: number;
  total: number;
  gstRate: number;
  cgst: number;
  sgst: number;
}

const PAY_STATUS_CONFIG = {
  PAID: { label: 'Paid', icon: CheckCircle2, color: 'bg-emerald-500 text-white border-emerald-500' },
  PARTIAL: { label: 'Partial', icon: Clock, color: 'bg-amber-500 text-white border-amber-500' },
  DUE: { label: 'Credit', icon: AlertCircle, color: 'bg-red-500 text-white border-red-500' },
} as const;

const PAYMENT_MODES: { value: SalePaymentMode; label: string; icon: React.ElementType }[] = [
  { value: 'CASH', label: 'Cash', icon: Banknote },
  { value: 'UPI', label: 'UPI', icon: Smartphone },
  { value: 'CARD', label: 'Card', icon: CreditCard },
  { value: 'CHEQUE', label: 'Cheque', icon: Receipt },
  { value: 'MIXED', label: 'Mixed', icon: CreditCard },
];

export function NewSalePage() {
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '₹';
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCartId, setSelectedCartId] = useState<string | null>(null);
  const [medicineSearch, setMedicineSearch] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [showMedicineDropdown, setShowMedicineDropdown] = useState(false);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [paidAmount, setPaidAmount] = useState('');
  const [payStatus, setPayStatus] = useState<'PAID' | 'DUE' | 'PARTIAL'>('PAID');
  const [paymentMode, setPaymentMode] = useState<SalePaymentMode>('CASH');
  const [extraDiscount, setExtraDiscount] = useState(0);
  const [printSaleId, setPrintSaleId] = useState<string | null>(null);
  const [selectedBatches, setSelectedBatches] = useState<Record<string, MedicineBatch | null>>({});

  const QUICK_ADD = [5, 10, 20, 30];
  const selectedItem = cart.find((i) => i.medicine.id === selectedCartId) ?? null;

  const today = new Date();

  const isExpired = (medicine: Medicine, batch: MedicineBatch | null) => {
    const expiryStr = batch?.expiryDate ?? medicine.expireDate;
    if (!expiryStr) return false;
    return new Date(expiryStr) < today;
  };

  const isExpiringSoon = (medicine: Medicine, batch: MedicineBatch | null) => {
    const expiryStr = batch?.expiryDate ?? medicine.expireDate;
    if (!expiryStr) return false;
    const exp = new Date(expiryStr);
    const in30 = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);
    return exp >= today && exp <= in30;
  };

  const quickAdjust = (delta: number) => {
    if (!selectedCartId) return;
    setCart((prev) => prev.map((i) => {
      if (i.medicine.id !== selectedCartId) return i;
      const newQty = (i.qty === 1 && delta > 0) ? delta : Math.max(0, i.qty + delta);
      if (newQty <= 0) return i;
      const lineTotal = newQty * i.rate * (1 - i.discount / 100);
      const gstAmt = i.gstRate > 0 ? lineTotal * (i.gstRate / 100) : 0;
      return { ...i, qty: newQty, total: lineTotal, cgst: gstAmt / 2, sgst: gstAmt / 2 };
    }));
  };

  const { data: medicineResults } = useQuery({
    queryKey: ['medicine-search', medicineSearch],
    queryFn: () => medicineApi.getAll({ search: medicineSearch, limit: 8 }).then((r) => r.data.data),
    enabled: medicineSearch.length >= 1,
  });

  const { data: customerResults } = useQuery({
    queryKey: ['customer-search', customerSearch],
    queryFn: () => customerApi.getAll({ search: customerSearch, limit: 6 }).then((r) => r.data.data),
    enabled: customerSearch.length >= 1,
  });

  const addToCart = useCallback((medicine: Medicine) => {
    if (isExpired(medicine, null)) {
      toast({ title: 'Cannot add expired medicine', description: `${medicine.productName} has expired.`, variant: 'destructive' });
      setMedicineSearch('');
      setShowMedicineDropdown(false);
      return;
    }

    setCart((prev) => {
      const existing = prev.find((i) => i.medicine.id === medicine.id);
      if (existing) {
        const qty = existing.qty + 1;
        const lineTotal = qty * existing.rate * (1 - existing.discount / 100);
        const gstAmt = existing.gstRate > 0 ? lineTotal * (existing.gstRate / 100) : 0;
        return prev.map((i) =>
          i.medicine.id === medicine.id
            ? { ...i, qty, total: lineTotal, cgst: gstAmt / 2, sgst: gstAmt / 2 }
            : i,
        );
      }
      const discount = Number(selectedCustomer?.regularDiscount || 0);
      const rate = Number(medicine.mrp);
      const gstRate = Number(medicine.gstRate || 0);
      const lineTotal = rate * (1 - discount / 100);
      const gstAmt = gstRate > 0 ? lineTotal * (gstRate / 100) : 0;
      return [...prev, {
        medicine,
        batch: selectedBatches[medicine.id] ?? null,
        qty: 1,
        rate,
        discount,
        total: lineTotal,
        gstRate,
        cgst: gstAmt / 2,
        sgst: gstAmt / 2,
      }];
    });
    setSelectedCartId(medicine.id);
    setMedicineSearch('');
    setShowMedicineDropdown(false);
  }, [selectedCustomer, selectedBatches]);

  const updateQty = (id: string, qty: number) => {
    if (qty <= 0) { removeFromCart(id); return; }
    setCart((prev) => prev.map((i) => {
      if (i.medicine.id !== id) return i;
      const lineTotal = qty * i.rate * (1 - i.discount / 100);
      const gstAmt = i.gstRate > 0 ? lineTotal * (i.gstRate / 100) : 0;
      return { ...i, qty, total: lineTotal, cgst: gstAmt / 2, sgst: gstAmt / 2 };
    }));
  };

  const updateDiscount = (id: string, discount: number) => {
    setCart((prev) => prev.map((i) => {
      if (i.medicine.id !== id) return i;
      const lineTotal = i.qty * i.rate * (1 - discount / 100);
      const gstAmt = i.gstRate > 0 ? lineTotal * (i.gstRate / 100) : 0;
      return { ...i, discount, total: lineTotal, cgst: gstAmt / 2, sgst: gstAmt / 2 };
    }));
  };

  const removeFromCart = (id: string) => setCart((prev) => prev.filter((i) => i.medicine.id !== id));

  const subtotal = cart.reduce((s, i) => s + i.qty * i.rate, 0);
  const lineDiscounts = cart.reduce((s, i) => s + (i.qty * i.rate * i.discount / 100), 0);
  const totalDiscount = lineDiscounts + extraDiscount;
  const taxableAmount = Math.max(0, subtotal - totalDiscount);
  const totalCgst = cart.reduce((s, i) => s + i.cgst * i.qty, 0);
  const totalSgst = cart.reduce((s, i) => s + i.sgst * i.qty, 0);
  const totalGst = totalCgst + totalSgst;
  const totalAmount = Math.max(0, taxableAmount + totalGst);
  const paid = parseFloat(paidAmount) || 0;
  const dueAmount = Math.max(0, totalAmount - paid);

  const createSaleMutation = useMutation({
    mutationFn: () => saleApi.create({
      customerId: selectedCustomer?.id || null,
      items: cart.map((i) => ({
        medicineId: i.medicine.id,
        batchId: i.batch?.id || null,
        qty: i.qty,
        rate: i.rate,
        suppRate: i.medicine.tradePrice,
        totalPrice: i.total + i.cgst * i.qty + i.sgst * i.qty,
        discount: i.discount,
        totalDiscount: i.qty * i.rate * i.discount / 100,
        hsnCode: i.medicine.hsnCode || null,
        gstRate: i.gstRate || null,
        cgstAmount: i.cgst * i.qty || null,
        sgstAmount: i.sgst * i.qty || null,
        igstAmount: null,
      })),
      totalDiscount,
      taxableAmount,
      cgstAmount: totalCgst,
      sgstAmount: totalSgst,
      igstAmount: 0,
      totalAmount,
      paidAmount: paid,
      payStatus,
      paymentMode,
    }),
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['medicines'] });
      toast({ title: 'Sale completed!', variant: 'success' });
      const newSaleId = res.data?.data?.id;
      if (newSaleId) setPrintSaleId(newSaleId);
      else navigate('/sales');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast({ title: 'Failed to complete sale', description: err?.response?.data?.message, variant: 'destructive' });
    },
  });

  return (
    <div className="h-[calc(100vh-3.5rem)] flex flex-col page-enter">
      <div className="flex items-center gap-3 px-1 pb-4 flex-shrink-0">
        <button onClick={() => navigate('/sales')} className="p-2 rounded-xl hover:bg-muted transition-colors text-muted-foreground">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <ShoppingCart className="h-4.5 w-4.5 text-primary" style={{ width: '1.0625rem', height: '1.0625rem' }} />
            Point of Sale
          </h1>
          <p className="text-xs text-muted-foreground">Add items and process payment</p>
        </div>
        {cart.length > 0 && (
          <button onClick={() => setCart([])} className="ml-auto text-xs text-destructive hover:underline flex items-center gap-1">
            <X className="h-3 w-3" /> Clear cart
          </button>
        )}
      </div>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-5 gap-4 min-h-0">
        {/* Left: Search + Cart */}
        <div className="lg:col-span-3 flex flex-col gap-4 min-h-0">
          {/* Medicine Search */}
          <div className="relative flex-shrink-0">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <input
                value={medicineSearch}
                onChange={(e) => { setMedicineSearch(e.target.value); setShowMedicineDropdown(true); }}
                onFocus={() => medicineSearch && setShowMedicineDropdown(true)}
                onBlur={() => setTimeout(() => setShowMedicineDropdown(false), 200)}
                placeholder="Search medicine name, generic name or product ID..."
                className="w-full h-12 pl-11 pr-4 rounded-xl border-2 border-border bg-card text-sm focus:border-primary transition-colors shadow-sm"
                autoFocus
              />
            </div>
            {showMedicineDropdown && medicineResults && medicineResults.length > 0 && (
              <div className="absolute top-full mt-2 left-0 right-0 bg-card border border-border rounded-2xl shadow-xl z-30 overflow-hidden">
                <div className="max-h-72 overflow-y-auto scrollbar-thin">
                  {(medicineResults as Medicine[]).map((m) => {
                    const expired = isExpired(m, null);
                    const expiring = isExpiringSoon(m, null);
                    return (
                      <button
                        key={m.id}
                        onMouseDown={() => addToCart(m)}
                        disabled={expired || m.instock === 0}
                        className={cn(
                          'w-full flex items-center gap-4 px-4 py-3 transition-colors text-left border-b border-border/50 last:border-0',
                          expired || m.instock === 0 ? 'opacity-50 cursor-not-allowed bg-muted/30' : 'hover:bg-muted/60',
                        )}
                      >
                        <div className="w-9 h-9 rounded-xl bg-primary/10 flex items-center justify-center flex-shrink-0 text-xs font-bold text-primary">
                          {m.productName.charAt(0)}
                        </div>
                        <div className="flex-1 min-w-0">
                          <div className="flex items-center gap-2">
                            <p className="font-semibold text-sm truncate">{m.productName}</p>
                            {expired && <Badge variant="destructive" className="text-[9px]">EXPIRED</Badge>}
                            {expiring && !expired && <Badge variant="warning" className="text-[9px]">Exp Soon</Badge>}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {m.genericName} · {m.form} {m.strength}
                            {m.batchNo && ` · Batch: ${m.batchNo}`}
                          </p>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="font-bold text-sm">{formatCurrency(m.mrp, symbol)}</p>
                          {m.gstRate ? <p className="text-[10px] text-muted-foreground">GST {m.gstRate}%</p> : null}
                          <Badge variant={m.instock === 0 ? 'destructive' : m.instock <= m.shortStock ? 'warning' : 'success'} className="text-[10px]">
                            {m.instock === 0 ? 'Out' : `${m.instock} in stock`}
                          </Badge>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Cart */}
          <div className="flex-1 bg-card rounded-2xl border border-border flex flex-col min-h-0 overflow-hidden shadow-sm">
            <div className="flex items-center justify-between px-5 py-3.5 border-b border-border flex-shrink-0">
              <div className="flex items-center gap-2">
                <ShoppingCart className="h-4 w-4 text-muted-foreground" />
                <span className="text-sm font-semibold">Cart</span>
                {cart.length > 0 && (
                  <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-primary text-primary-foreground text-[10px] font-bold">
                    {cart.length}
                  </span>
                )}
              </div>
            </div>

            {cart.length === 0 ? (
              <div className="flex-1 flex flex-col items-center justify-center text-muted-foreground py-10">
                <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mb-4">
                  <ShoppingCart className="h-7 w-7 opacity-30" />
                </div>
                <p className="text-sm font-medium">Cart is empty</p>
                <p className="text-xs mt-1 opacity-60">Search and add medicines above</p>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto scrollbar-thin">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted/50 backdrop-blur z-10">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-medium text-muted-foreground text-xs">Medicine</th>
                      <th className="text-center px-3 py-2.5 font-medium text-muted-foreground text-xs">Qty</th>
                      <th className="text-right px-3 py-2.5 font-medium text-muted-foreground text-xs hidden sm:table-cell">Rate</th>
                      <th className="text-center px-3 py-2.5 font-medium text-muted-foreground text-xs hidden md:table-cell">Disc%</th>
                      <th className="text-right px-3 py-2.5 font-medium text-muted-foreground text-xs">Total</th>
                      <th className="px-3 py-2.5 w-8" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {cart.map((item, idx) => {
                      const isSelected = selectedCartId === item.medicine.id;
                      const expiring = isExpiringSoon(item.medicine, item.batch);
                      return (
                        <tr
                          key={item.medicine.id}
                          onClick={() => setSelectedCartId(item.medicine.id)}
                          className={cn('transition-colors cursor-pointer', isSelected ? 'bg-primary/8 ring-1 ring-inset ring-primary/30' : idx % 2 === 0 ? 'hover:bg-muted/30' : 'bg-muted/20 hover:bg-muted/40')}
                        >
                          <td className="px-4 py-2.5">
                            <div className="flex items-center gap-2">
                              {isSelected && <span className="w-1.5 h-6 rounded-full bg-primary flex-shrink-0" />}
                              <div>
                                <div className="flex items-center gap-1.5">
                                  <p className="font-semibold text-sm leading-tight">{item.medicine.productName}</p>
                                  {expiring && <AlertTriangle className="h-3 w-3 text-amber-500 flex-shrink-0" />}
                                </div>
                                <p className="text-xs text-muted-foreground">
                                  {item.medicine.form} {item.medicine.strength}
                                  {item.batch && ` · ${item.batch.batchNo}`}
                                  {item.gstRate > 0 && ` · GST ${item.gstRate}%`}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-center" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="number"
                              value={item.qty}
                              min={1}
                              onChange={(e) => {
                                const v = parseInt(e.target.value);
                                if (!isNaN(v) && v > 0) updateQty(item.medicine.id, v);
                              }}
                              onFocus={() => setSelectedCartId(item.medicine.id)}
                              className="w-14 h-7 text-center text-sm font-bold border-2 border-input rounded-lg bg-background focus:border-primary focus:outline-none"
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right text-muted-foreground hidden sm:table-cell">
                            {formatCurrency(item.rate, symbol)}
                          </td>
                          <td className="px-3 py-2.5 text-center hidden md:table-cell" onClick={(e) => e.stopPropagation()}>
                            <input
                              type="number"
                              value={item.discount}
                              onChange={(e) => updateDiscount(item.medicine.id, parseFloat(e.target.value) || 0)}
                              className="w-14 h-7 text-center text-xs border border-input rounded-lg bg-background"
                              min={0} max={100} step={0.5}
                            />
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-sm">{formatCurrency(item.total, symbol)}</td>
                          <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                            <button
                              onClick={() => { removeFromCart(item.medicine.id); if (selectedCartId === item.medicine.id) setSelectedCartId(null); }}
                              className="p-1 rounded-lg hover:bg-red-100 hover:text-red-500 text-muted-foreground transition-colors"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {cart.length > 0 && (
              <div className="px-4 py-3 border-t border-border bg-muted/20 flex-shrink-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs text-muted-foreground font-medium min-w-0 truncate" style={{ maxWidth: 110 }}>
                    {selectedItem ? selectedItem.medicine.productName.split(' ')[0] : 'Select item'}
                  </span>
                  <div className="flex items-center gap-1.5 flex-1 flex-wrap">
                    {QUICK_ADD.filter((n) => selectedItem && selectedItem.qty > n).reverse().map((n) => (
                      <button key={`-${n}`} onClick={() => quickAdjust(-n)} disabled={!selectedItem}
                        className="h-7 px-2.5 rounded-lg text-xs font-bold border border-border bg-card hover:bg-red-50 hover:text-red-600 hover:border-red-300 transition-colors disabled:opacity-30">
                        −{n}
                      </button>
                    ))}
                    <div className="w-px h-5 bg-border mx-0.5" />
                    {QUICK_ADD.map((n) => (
                      <button key={`+${n}`} onClick={() => quickAdjust(n)} disabled={!selectedItem}
                        className="h-7 px-2.5 rounded-lg text-xs font-bold border border-border bg-card hover:bg-primary/10 hover:text-primary hover:border-primary/40 transition-colors disabled:opacity-30">
                        +{n}
                      </button>
                    ))}
                  </div>
                  {selectedItem && (
                    <span className="text-xs bg-primary text-primary-foreground font-bold rounded-lg px-2 py-1 flex-shrink-0">
                      Qty: {selectedItem.qty}
                    </span>
                  )}
                </div>
              </div>
            )}

            {cart.length > 0 && (
              <div className="px-5 py-2.5 border-t border-border bg-muted/30 flex-shrink-0 flex items-center justify-between">
                <span className="text-sm text-muted-foreground">{cart.reduce((s, i) => s + i.qty, 0)} items</span>
                <span className="font-bold text-sm">{formatCurrency(subtotal, symbol)}</span>
              </div>
            )}
          </div>
        </div>

        {/* Right: Customer + Payment */}
        <div className="lg:col-span-2 flex flex-col gap-4 min-h-0 overflow-y-auto scrollbar-thin pb-1">
          {/* Customer */}
          <div className="bg-card rounded-2xl border border-border shadow-sm">
            <div className="flex items-center gap-2 px-4 pt-4 pb-3 border-b border-border">
              <div className="w-7 h-7 rounded-lg bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center">
                <User className="h-3.5 w-3.5 text-blue-600" />
              </div>
              <span className="text-sm font-semibold">Customer</span>
            </div>
            <div className="p-4">
              {selectedCustomer ? (
                <div className="flex items-center gap-3 p-3 bg-blue-50 dark:bg-blue-900/20 rounded-xl border border-blue-200 dark:border-blue-800">
                  <div className="w-9 h-9 rounded-full bg-blue-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0">
                    {getInitials(selectedCustomer.name)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold text-sm">{selectedCustomer.name}</p>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <Badge variant={selectedCustomer.type === 'WHOLESALE' ? 'default' : 'secondary'} className="text-[10px]">
                        {selectedCustomer.type}
                      </Badge>
                      {selectedCustomer.ledger && Number(selectedCustomer.ledger.totalDue) > 0 && (
                        <Badge variant="destructive" className="text-[10px]">
                          Due: {formatCurrency(Number(selectedCustomer.ledger.totalDue), symbol)}
                        </Badge>
                      )}
                    </div>
                  </div>
                  <button onClick={() => setSelectedCustomer(null)} className="p-1 rounded-lg hover:bg-red-100 hover:text-red-500 text-muted-foreground transition-colors flex-shrink-0">
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                  <input
                    value={customerSearch}
                    onChange={(e) => { setCustomerSearch(e.target.value); setShowCustomerDropdown(true); }}
                    onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 200)}
                    placeholder="Search customer..."
                    className="w-full h-9 pl-9 pr-3 text-sm rounded-xl border border-input bg-background"
                  />
                  {showCustomerDropdown && customerResults && customerResults.length > 0 && (
                    <div className="absolute top-full mt-1 left-0 right-0 bg-card border border-border rounded-xl shadow-xl z-30 overflow-hidden">
                      {(customerResults as Customer[]).map((c) => (
                        <button key={c.id}
                          onMouseDown={() => { setSelectedCustomer(c); setCustomerSearch(''); setShowCustomerDropdown(false); }}
                          className="w-full flex items-center gap-3 px-3 py-2.5 hover:bg-muted transition-colors text-left border-b border-border/50 last:border-0">
                          <div className="w-7 h-7 rounded-full bg-primary/10 flex items-center justify-center text-xs font-bold text-primary flex-shrink-0">
                            {getInitials(c.name)}
                          </div>
                          <div className="min-w-0">
                            <p className="font-medium text-sm truncate">{c.name}</p>
                            <p className="text-xs text-muted-foreground">{c.contact} · {c.type}</p>
                          </div>
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="text-[11px] text-muted-foreground mt-1.5">Leave empty for walk-in customer</p>
                </div>
              )}
            </div>
          </div>

          {/* Payment Panel */}
          <div className="bg-card rounded-2xl border border-border shadow-sm flex-1 flex flex-col">
            <div className="flex items-center gap-2 px-4 pt-4 pb-3 border-b border-border flex-shrink-0">
              <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
                <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
              </div>
              <span className="text-sm font-semibold">Payment</span>
            </div>

            <div className="p-4 flex flex-col gap-3.5 flex-1">
              {/* Totals */}
              <div className="bg-muted/50 rounded-xl p-3.5 space-y-1.5">
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>Subtotal</span><span>{formatCurrency(subtotal, symbol)}</span>
                </div>
                {lineDiscounts > 0 && (
                  <div className="flex justify-between text-sm text-amber-600">
                    <span>Item Discounts</span><span>−{formatCurrency(lineDiscounts, symbol)}</span>
                  </div>
                )}
                {extraDiscount > 0 && (
                  <div className="flex justify-between text-sm text-amber-600">
                    <span>Extra Discount</span><span>−{formatCurrency(extraDiscount, symbol)}</span>
                  </div>
                )}
                {totalGst > 0 && (
                  <>
                    <div className="flex justify-between text-xs text-muted-foreground">
                      <span>Taxable Amount</span><span>{formatCurrency(taxableAmount, symbol)}</span>
                    </div>
                    <div className="flex justify-between text-xs text-blue-600">
                      <span>CGST</span><span>+{formatCurrency(totalCgst, symbol)}</span>
                    </div>
                    <div className="flex justify-between text-xs text-blue-600">
                      <span>SGST</span><span>+{formatCurrency(totalSgst, symbol)}</span>
                    </div>
                  </>
                )}
                <div className="flex justify-between font-extrabold text-lg border-t border-border pt-2 mt-1">
                  <span>Total</span>
                  <span>{formatCurrency(totalAmount, symbol)}</span>
                </div>
              </div>

              {/* Extra discount */}
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-muted-foreground whitespace-nowrap">Extra Disc. ({symbol})</label>
                <input
                  type="number"
                  value={extraDiscount || ''}
                  onChange={(e) => setExtraDiscount(parseFloat(e.target.value) || 0)}
                  min={0} step={0.01} placeholder="0.00"
                  className="flex-1 h-8 px-3 text-sm rounded-lg border border-input bg-background text-right"
                />
              </div>

              {/* Payment Mode */}
              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-1.5">Payment Mode</label>
                <div className="grid grid-cols-5 gap-1">
                  {PAYMENT_MODES.map(({ value, label, icon: Icon }) => (
                    <button
                      key={value}
                      onClick={() => setPaymentMode(value)}
                      className={cn(
                        'flex flex-col items-center gap-0.5 py-2 rounded-xl border-2 transition-all text-[10px] font-semibold',
                        paymentMode === value ? 'border-primary bg-primary/10 text-primary' : 'border-border text-muted-foreground hover:bg-muted',
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Pay status */}
              <div className="grid grid-cols-3 gap-2">
                {(Object.entries(PAY_STATUS_CONFIG) as [keyof typeof PAY_STATUS_CONFIG, typeof PAY_STATUS_CONFIG['PAID']][]).map(([key, cfg]) => {
                  const Icon = cfg.icon;
                  const isSelected = payStatus === key;
                  return (
                    <button
                      key={key}
                      onClick={() => {
                        setPayStatus(key);
                        if (key === 'PAID') setPaidAmount(totalAmount.toFixed(2));
                        if (key === 'DUE') setPaidAmount('0');
                      }}
                      className={cn(
                        'flex flex-col items-center gap-1 py-2 rounded-xl border-2 transition-all text-xs font-semibold',
                        isSelected ? cfg.color : 'border-border text-muted-foreground hover:bg-muted',
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {cfg.label}
                    </button>
                  );
                })}
              </div>

              {/* Paid amount */}
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">Paid Amount</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">{symbol}</span>
                  <input
                    type="number"
                    value={paidAmount}
                    onChange={(e) => {
                      setPaidAmount(e.target.value);
                      const p = parseFloat(e.target.value) || 0;
                      if (p >= totalAmount) setPayStatus('PAID');
                      else if (p <= 0) setPayStatus('DUE');
                      else setPayStatus('PARTIAL');
                    }}
                    placeholder={totalAmount.toFixed(2)}
                    className="w-full h-11 pl-8 pr-4 rounded-xl border-2 border-input bg-background text-sm font-semibold focus:border-primary"
                    disabled={payStatus === 'DUE'}
                  />
                </div>
                {dueAmount > 0 && payStatus !== 'DUE' && (
                  <p className="text-xs text-destructive font-medium">Due: {formatCurrency(dueAmount, symbol)}</p>
                )}
              </div>

              <Button
                className="w-full h-12 text-base font-bold rounded-xl shadow-md gap-2 mt-auto"
                style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)' }}
                loading={createSaleMutation.isPending}
                onClick={() => createSaleMutation.mutate()}
                disabled={cart.length === 0}
              >
                <CheckCircle2 className="h-5 w-5" />
                Complete Sale · {formatCurrency(totalAmount, symbol)}
              </Button>
            </div>
          </div>
        </div>
      </div>

      <PrintReceiptModal
        open={!!printSaleId}
        saleId={printSaleId}
        onClose={() => { setPrintSaleId(null); navigate('/sales'); }}
      />
    </div>
  );
}
