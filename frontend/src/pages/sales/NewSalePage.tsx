import { useState, useCallback, useRef, useEffect, useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Search, Trash2, ShoppingCart, User, CreditCard, ArrowLeft, X,
  CheckCircle2, Clock, AlertCircle, AlertTriangle, Banknote, Smartphone, Receipt, Stethoscope, ScanBarcode,
} from 'lucide-react';
import { BarcodeScanner } from '@/components/shared/BarcodeScanner';
import { SubstitutesDialog } from '@/components/shared/SubstitutesDialog';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { PrintReceiptModal } from '@/components/shared/PrintReceiptModal';
import { medicineApi, customerApi, saleApi, batchApi, settingsApi } from '@/api';
import { Medicine, Customer, MedicineBatch, SalePaymentMode, PRESCRIPTION_SCHEDULES } from '@/types';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { toast } from '@/hooks/use-toast';
import { formatCurrency, getInitials } from '@/lib/utils';
import { useAuthStore } from '@/store/auth.store';
import { cn } from '@/lib/utils';
import { useTranslation } from 'react-i18next';
import { newKey } from '@/components/shared/PageBits';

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
  PAID: { label: 'pos.paid', icon: CheckCircle2, color: 'bg-emerald-500 text-white border-emerald-500' },
  PARTIAL: { label: 'pos.partial', icon: Clock, color: 'bg-amber-500 text-white border-amber-500' },
  DUE: { label: 'pos.credit', icon: AlertCircle, color: 'bg-red-500 text-white border-red-500' },
} as const;

const PAYMENT_MODES: { value: SalePaymentMode; label: string; icon: React.ElementType }[] = [
  { value: 'CASH', label: 'pos.cash', icon: Banknote },
  { value: 'UPI', label: 'pos.upi', icon: Smartphone },
  { value: 'CARD', label: 'pos.card', icon: CreditCard },
  { value: 'CHEQUE', label: 'pos.cheque', icon: Receipt },
  { value: 'MIXED', label: 'pos.mixed', icon: CreditCard },
];

export function NewSalePage() {
  const { t } = useTranslation();
  const { user } = useAuthStore();
  const symbol = user?.branch?.symbol || '₹';
  const navigate = useNavigate();
  const qc = useQueryClient();

  const [cart, setCart] = useState<CartItem[]>([]);
  const [selectedCartId, setSelectedCartId] = useState<string | null>(null);
  const [medicineSearch, setMedicineSearch] = useState('');
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [redeemPoints, setRedeemPoints] = useState(0);
  const [searchParams, setSearchParams] = useSearchParams();
  const [showMedicineDropdown, setShowMedicineDropdown] = useState(false);
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const [paidAmount, setPaidAmount] = useState('');
  const [payStatus, setPayStatus] = useState<'PAID' | 'DUE' | 'PARTIAL'>('PAID');
  const [paymentMode, setPaymentMode] = useState<SalePaymentMode>('CASH');
  // Split payment: how much the customer pays in each mode
  const [split, setSplit] = useState<{ CASH: string; UPI: string; CARD: string; upiRef: string }>({ CASH: '', UPI: '', CARD: '', upiRef: '' });
  const [extraDiscount, setExtraDiscount] = useState(0);
  const [printSaleId, setPrintSaleId] = useState<string | null>(null);
  const [selectedBatches, setSelectedBatches] = useState<Record<string, MedicineBatch | null>>({});
  const [rx, setRx] = useState({ patientName: '', patientAge: '', patientContact: '', doctorId: '', doctorName: '', doctorAddress: '', prescriptionNo: '', prescriptionDate: '' });
  const [showRx, setShowRx] = useState(false);
  const setRxField = (k: keyof typeof rx, v: string) => setRx((prev) => ({ ...prev, [k]: v }));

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
      const gstAmt = 0; // GST is included in MRP; the server quote extracts it
      return { ...i, qty: newQty, total: lineTotal, cgst: gstAmt / 2, sgst: gstAmt / 2 };
    }));
  };

  const { data: medicineResults } = useQuery({
    queryKey: ['medicine-search', medicineSearch],
    queryFn: () => medicineApi.getAll({ search: medicineSearch, limit: 8, activeOnly: true }).then((r) => r.data.data),
    enabled: medicineSearch.length >= 1,
  });

  const { data: customerResults } = useQuery({
    queryKey: ['customer-search', customerSearch],
    queryFn: () => customerApi.getAll({ search: customerSearch, limit: 6 }).then((r) => r.data.data),
    enabled: customerSearch.length >= 1,
  });

  useEffect(() => { setRedeemPoints(0); }, [selectedCustomer?.id]);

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
        const gstAmt = 0;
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
      const gstAmt = 0;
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

  // ── Barcode: USB scanners type the code and press Enter; phones use the camera ──
  const searchRef = useRef<HTMLInputElement>(null);
  const customerRef = useRef<HTMLInputElement>(null);
  const discountRef = useRef<HTMLInputElement>(null);
  const paidRef = useRef<HTMLInputElement>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const [subsFor, setSubsFor] = useState<Medicine | null>(null);
  const [highlight, setHighlight] = useState(-1);
  const looksLikeBarcode = (t: string) => /^[A-Za-z0-9-]{6,}$/.test(t) && /\d{4,}/.test(t);

  const addByBarcode = async (code: string): Promise<boolean> => {
    try {
      const { data } = await medicineApi.byBarcode(code);
      const m = data.data;
      if (m.isActive === false) { toast({ title: `${m.productName} is inactive`, variant: 'destructive' }); return true; }
      if (m.instock <= 0) { toast({ title: `${m.productName} is out of stock`, variant: 'destructive' }); return true; }
      addToCart(m);
      return true;
    } catch {
      return false;
    }
  };

  /** Enter in the search box: barcode first, otherwise the top search result */
  const submitSearch = async () => {
    const t = medicineSearch.trim();
    if (!t) return;
    if (looksLikeBarcode(t) && (await addByBarcode(t))) { setMedicineSearch(''); return; }
    const results = (medicineResults as Medicine[] | undefined) ?? [];
    const picked = highlight >= 0 ? results[highlight] : undefined;
    if (picked) { setHighlight(-1); if (picked.instock <= 0) setSubsFor(picked); else if (!isExpired(picked, null)) addToCart(picked); return; }
    const first = results.find((m) => m.instock > 0 && !isExpired(m, null));
    if (first) addToCart(first);
    else if (looksLikeBarcode(t)) toast({ title: `No medicine with barcode ${t}`, description: 'Add the barcode to the medicine in Inventory.', variant: 'destructive' });
  };

  const onCameraScan = useCallback(async (code: string) => {
    if (!(await addByBarcode(code))) toast({ title: `No medicine with barcode ${code}`, variant: 'destructive' });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [addToCart]);

  // "Repeat order" from a customer's history: same items and customer, current prices and stock
  const repeatId = searchParams.get('repeat');
  useEffect(() => {
    if (!repeatId) return;
    let cancelled = false;
    saleApi.getById(repeatId).then((r) => {
      if (cancelled) return;
      const s = r.data.data as unknown as { customer?: Customer | null; details: { qty: number; medicine: Medicine }[] };
      if (s.customer) setSelectedCustomer(s.customer);
      const qty = new Map<string, { medicine: Medicine; qty: number }>();
      s.details.forEach((d) => { const q = qty.get(d.medicine.id); qty.set(d.medicine.id, { medicine: d.medicine, qty: (q?.qty ?? 0) + d.qty }); });
      qty.forEach(({ medicine }) => addToCart(medicine));
      qty.forEach(({ medicine, qty: n }) => setCart((prev) => prev.map((i) => (i.medicine.id === medicine.id ? { ...i, qty: n, total: n * i.rate * (1 - i.discount / 100) } : i))));
      toast({ title: 'Previous order loaded', description: 'Prices and stock are checked again before billing.' });
    }).catch(() => toast({ title: 'Could not load that order', variant: 'destructive' }))
      .finally(() => setSearchParams({}, { replace: true }));
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repeatId]);

  const updateQty = (id: string, qty: number) => {
    if (qty <= 0) { removeFromCart(id); return; }
    setCart((prev) => prev.map((i) => {
      if (i.medicine.id !== id) return i;
      const lineTotal = qty * i.rate * (1 - i.discount / 100);
      const gstAmt = 0; // GST is included in MRP; the server quote extracts it
      return { ...i, qty, total: lineTotal, cgst: gstAmt / 2, sgst: gstAmt / 2 };
    }));
  };

  const updateDiscount = (id: string, discount: number) => {
    setCart((prev) => prev.map((i) => {
      if (i.medicine.id !== id) return i;
      const lineTotal = i.qty * i.rate * (1 - discount / 100);
      const gstAmt = 0; // GST is included in MRP; the server quote extracts it
      return { ...i, discount, total: lineTotal, cgst: gstAmt / 2, sgst: gstAmt / 2 };
    }));
  };

  const removeFromCart = (id: string) => setCart((prev) => prev.filter((i) => i.medicine.id !== id));

  // MRP is tax-inclusive: the cart shows MRP less discount, and the server quote
  // (which also picks batches and extracts GST) is the authoritative bill.
  const quoteItems = cart.map((i) => ({ medicineId: i.medicine.id, batchId: i.batch?.id || null, qty: i.qty, discount: i.discount }));
  const { data: quote, isFetching: quoting, error: quoteError } = useQuery({
    queryKey: ['sale-quote', quoteItems, extraDiscount, selectedCustomer?.id, redeemPoints],
    queryFn: () => saleApi.quote({ items: quoteItems, extraDiscount, customerId: selectedCustomer?.id || null, redeemPoints: redeemPoints || undefined }).then((r) => r.data.data),
    enabled: cart.length > 0,
    placeholderData: (prev) => prev,
    retry: false,
  });

  const subtotal = quote?.subtotal ?? cart.reduce((s, i) => s + i.qty * i.rate, 0);
  const lineDiscounts = cart.reduce((s, i) => s + (i.qty * i.rate * i.discount / 100), 0);
  const totalDiscount = quote?.totalDiscount ?? lineDiscounts + extraDiscount;
  const taxableAmount = quote?.taxableAmount ?? Math.max(0, subtotal - totalDiscount);
  const totalCgst = quote?.cgstAmount ?? 0;
  const totalSgst = quote?.sgstAmount ?? 0;
  const totalIgst = quote?.igstAmount ?? 0;
  const totalGst = totalCgst + totalSgst + totalIgst;
  const totalAmount = cart.length ? (quote?.totalAmount ?? Math.max(0, subtotal - totalDiscount)) : 0;
  // "Paid" with an empty box means the full bill was collected
  const isSplit = paymentMode === 'MIXED';
  const splitNum = { CASH: parseFloat(split.CASH) || 0, UPI: parseFloat(split.UPI) || 0, CARD: parseFloat(split.CARD) || 0 };
  const splitOffered = splitNum.CASH + splitNum.UPI + splitNum.CARD;
  // Cash beyond the bill is change handed back
  const splitChange = Math.max(0, Math.min(splitNum.CASH, splitOffered - totalAmount));
  const paid = isSplit ? Math.min(splitOffered, totalAmount) : payStatus === 'PAID' && paidAmount === '' ? totalAmount : payStatus === 'DUE' ? 0 : parseFloat(paidAmount) || 0;
  const splitPayments = isSplit
    ? (['CASH', 'UPI', 'CARD'] as const).filter((m) => splitNum[m] > 0).map((m) => ({ mode: m, amount: splitNum[m], ...(m === 'UPI' && split.upiRef.trim() ? { reference: split.upiRef.trim() } : {}) }))
    : null;
  const dueAmount = Math.max(0, totalAmount - paid);
  const quoteMessage = (quoteError as { response?: { data?: { message?: string } } } | null)?.response?.data?.message;

  // Scheduled drugs need prescription register details before billing
  const { data: posSettings } = useQuery({ queryKey: ['settings'], queryFn: () => settingsApi.get().then((r) => r.data.data), staleTime: 300_000 });
  const { data: doctors = [] } = useQuery({ queryKey: ['doctors'], queryFn: () => settingsApi.getDoctors().then((r) => r.data.data), staleTime: 300_000 });
  const scheduled = cart.length ? quote?.scheduledItems ?? [] : [];
  const needsRx = scheduled.length > 0 && posSettings?.requirePrescription !== false;
  const strictRx = scheduled.some((i) => ['H1', 'X', 'NARCOTIC'].includes(i.schedule));
  // Schedule H1 register needs the prescriber's address (Drugs Rules 65(3)(h))
  const h1 = scheduled.some((i) => i.schedule === 'H1');
  const doctorOnFile = doctors.find((d: { id: string; address?: string | null }) => d.id === rx.doctorId) as { address?: string | null } | undefined;
  const needsAddress = needsRx && h1 && !doctorOnFile?.address?.trim();
  const rxMissing = needsRx && (
    !(rx.patientName || selectedCustomer?.name) || !(rx.doctorId || rx.doctorName.trim()) || (strictRx && !rx.prescriptionNo.trim()) || (needsAddress && !rx.doctorAddress.trim())
  );

  // One key per bill: a retry of the same bill (lost connection) can never create a second invoice,
  // while any change to the bill — or a finished sale — starts a new key
  const saleBody = {
      customerId: selectedCustomer?.id || null,
      items: quoteItems,
      extraDiscount,
      redeemPoints: redeemPoints || undefined,
      paidAmount: paid,
      paymentMode,
      ...(splitPayments ? { payments: splitPayments } : {}),
      ...(needsRx || showRx ? {
        patientName: rx.patientName || selectedCustomer?.name || null,
        patientAge: rx.patientAge || null,
        patientContact: rx.patientContact || selectedCustomer?.contact || null,
        doctorId: rx.doctorId || null,
        doctorName: rx.doctorId ? null : rx.doctorName || null,
        doctorAddress: rx.doctorAddress || null,
        prescriptionNo: rx.prescriptionNo || null,
        prescriptionDate: rx.prescriptionDate || null,
      } : {}),
  };
  const [billNo, setBillNo] = useState(0);
  const saleBodyJson = JSON.stringify(saleBody);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const idempotencyKey = useMemo(() => `pos-${newKey()}`, [saleBodyJson, billNo]);

  const createSaleMutation = useMutation({
    mutationFn: () => saleApi.create(saleBody, idempotencyKey),
    onSuccess: (res) => {
      setBillNo((n) => n + 1);
      qc.invalidateQueries({ queryKey: ['sales'] });
      qc.invalidateQueries({ queryKey: ['medicines'] });
      toast({ title: t('pos.saleDone'), variant: 'success' });
      setRx({ patientName: '', patientAge: '', patientContact: '', doctorId: '', doctorName: '', doctorAddress: '', prescriptionNo: '', prescriptionDate: '' });
      setShowRx(false);
      setSplit({ CASH: '', UPI: '', CARD: '', upiRef: '' });
      const newSaleId = res.data?.data?.id;
      if (newSaleId) setPrintSaleId(newSaleId);
      else navigate('/sales');
    },
    onError: (err: { response?: { data?: { message?: string } } }) => {
      toast({ title: 'Failed to complete sale', description: err?.response?.data?.message, variant: 'destructive' });
    },
  });

  // ── Keyboard-first billing (desktop counters) ──
  const canComplete = cart.length > 0 && !quoteMessage && !(isSplit && (splitPayments?.length ?? 0) < 1) && !(isSplit && splitNum.UPI + splitNum.CARD > totalAmount + 0.005) && !(dueAmount > 0 && !selectedCustomer) && !rxMissing && !createSaleMutation.isPending;
  const completeRef = useRef<() => void>(() => {});
  completeRef.current = () => { if (canComplete) createSaleMutation.mutate(); };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const focus = (el: HTMLInputElement | null) => { e.preventDefault(); el?.focus(); el?.select(); };
      if (e.key === 'F2') focus(searchRef.current);
      else if (e.key === 'F3') focus(customerRef.current);
      else if (e.key === 'F6') focus(discountRef.current);
      else if (e.key === 'F8') focus(paidRef.current);
      else if (e.key === 'F9' || (e.key === 'Enter' && (e.ctrlKey || e.metaKey))) { e.preventDefault(); completeRef.current(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className={cn('lg:h-[calc(100vh-3.5rem)] flex flex-col page-enter', cart.length > 0 && 'pb-20 lg:pb-0')}>
      <div className="flex items-center gap-3 px-1 pb-4 flex-shrink-0">
        <button onClick={() => navigate('/sales')} className="p-2 rounded-xl hover:bg-muted transition-colors text-muted-foreground">
          <ArrowLeft className="h-4 w-4" />
        </button>
        <div>
          <h1 className="text-lg font-bold flex items-center gap-2">
            <ShoppingCart className="h-4.5 w-4.5 text-primary" style={{ width: '1.0625rem', height: '1.0625rem' }} />
            {t('pos.title')}
          </h1>
          <p className="text-xs text-muted-foreground">{t('pos.subtitle')}</p>
        </div>
        <div className="ml-auto" />
        {cart.length > 0 && (
          <button onClick={() => setCart([])} className="text-xs text-destructive hover:underline flex items-center gap-1">
            <X className="h-3 w-3" /> {t('pos.clearCart')}
          </button>
        )}
      </div>

      <div className="hidden lg:flex flex-wrap gap-x-4 gap-y-1 px-1 -mt-2 mb-3 text-[11px] text-muted-foreground flex-shrink-0" aria-label="Keyboard shortcuts">
        {[['F2', t('pos.shortcuts.search')], ['↑ ↓ Enter', t('pos.shortcuts.pick')], ['F3', t('pos.shortcuts.customer')], ['F6', t('pos.shortcuts.discount')], ['F8', t('pos.shortcuts.paid')], ['F9', t('pos.shortcuts.complete')], ['Esc', t('pos.shortcuts.clear')]].map(([k, v]) => (
          <span key={k}><kbd className="px-1.5 py-0.5 rounded border border-border bg-muted font-mono text-[10px]">{k}</kbd> {v}</span>
        ))}
      </div>

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-5 gap-4 min-h-0">
        {/* Left: Search + Cart */}
        <div className="lg:col-span-3 flex flex-col gap-4 min-h-0">
          {/* Medicine Search */}
          <div className="relative flex-shrink-0">
            <div className="relative">
              <Search className="absolute left-4 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground pointer-events-none" />
              <input
                ref={searchRef}
                value={medicineSearch}
                onChange={(e) => { setMedicineSearch(e.target.value); setShowMedicineDropdown(true); setHighlight(-1); }}
                onFocus={() => medicineSearch && setShowMedicineDropdown(true)}
                onBlur={() => setTimeout(() => setShowMedicineDropdown(false), 200)}
                onKeyDown={(e) => {
                  const n = (medicineResults as Medicine[] | undefined)?.length ?? 0;
                  if (e.key === 'ArrowDown' && n) { e.preventDefault(); setShowMedicineDropdown(true); setHighlight((h) => (h + 1) % n); }
                  else if (e.key === 'ArrowUp' && n) { e.preventDefault(); setHighlight((h) => (h <= 0 ? n - 1 : h - 1)); }
                  else if (e.key === 'Enter') { e.preventDefault(); void submitSearch(); }
                  else if (e.key === 'Escape') { setMedicineSearch(''); setShowMedicineDropdown(false); setHighlight(-1); }
                }}
                placeholder={t('pos.search')}
                aria-label={t('pos.search')}
                className="w-full h-12 pl-11 pr-14 rounded-xl border-2 border-border bg-card text-sm focus:border-primary transition-colors shadow-sm"
                autoFocus
              />
              <button type="button" onClick={() => setScanOpen(true)} aria-label={t('pos.scan')} title={t('pos.scan')}
                className="absolute right-2 top-1/2 -translate-y-1/2 w-9 h-9 rounded-lg flex items-center justify-center text-muted-foreground hover:bg-muted hover:text-primary">
                <ScanBarcode className="h-5 w-5" />
              </button>
            </div>
            {showMedicineDropdown && medicineResults && medicineResults.length > 0 && (
              <div className="absolute top-full mt-2 left-0 right-0 bg-card border border-border rounded-2xl shadow-xl z-30 overflow-hidden">
                <div className="max-h-72 overflow-y-auto scrollbar-thin">
                  {(medicineResults as Medicine[]).map((m, idx) => {
                    const expired = isExpired(m, null);
                    const expiring = isExpiringSoon(m, null);
                    return (
                      <button
                        key={m.id}
                        // Out of stock: offer same-salt substitutes instead of a dead end
                        onMouseDown={() => (m.instock <= 0 ? setSubsFor(m) : addToCart(m))}
                        onMouseEnter={() => setHighlight(idx)}
                        disabled={expired}
                        className={cn(
                          'w-full flex items-center gap-4 px-4 py-3 transition-colors text-left border-b border-border/50 last:border-0',
                          expired ? 'opacity-50 cursor-not-allowed bg-muted/30' : m.instock <= 0 ? 'bg-muted/30 hover:bg-amber-50 dark:hover:bg-amber-900/10' : 'hover:bg-muted/60',
                          idx === highlight && 'bg-primary/10',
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
                            {m.schedule && m.schedule !== 'OTC' && (
                              <Badge variant={PRESCRIPTION_SCHEDULES.includes(m.schedule) ? 'destructive' : 'secondary'} className="text-[9px]">Sch {m.schedule}</Badge>
                            )}
                          </div>
                          <p className="text-xs text-muted-foreground truncate">
                            {m.composition?.name ?? [m.genericName, m.strength].filter(Boolean).join(' ')} · {m.form}{m.productType === 'GENERIC' ? ' · Generic' : ''}
                            {m.batchNo && ` · Batch: ${m.batchNo}`}
                          </p>
                        </div>
                        <div className="text-right flex-shrink-0">
                          <p className="font-bold text-sm">{formatCurrency(m.mrp, symbol)}</p>
                          {m.gstRate ? <p className="text-[10px] text-muted-foreground">GST {m.gstRate}%</p> : null}
                          <Badge variant={m.instock === 0 ? 'destructive' : m.instock <= m.shortStock ? 'warning' : 'success'} className="text-[10px]">
                            {m.instock === 0 ? 'Out' : `${m.instock} in stock`}
                          </Badge>
                          {m.instock <= 0 && (m.compositionId || m.genericName) && <p className="text-[10px] text-primary font-medium mt-0.5">{t('pos.seeSubstitutes')}</p>}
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
                <span className="text-sm font-semibold">{t('pos.cart')}</span>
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
                <p className="text-sm font-medium">{t('pos.cartEmpty')}</p>
                <p className="text-xs mt-1 opacity-60">{t('pos.cartEmptyHint')}</p>
              </div>
            ) : (
              <div className="flex-1 overflow-y-auto scrollbar-thin">
                <table className="w-full text-sm">
                  <thead className="sticky top-0 bg-muted/50 backdrop-blur z-10">
                    <tr>
                      <th className="text-left px-4 py-2.5 font-medium text-muted-foreground text-xs">{t('pos.medicine')}</th>
                      <th className="text-center px-3 py-2.5 font-medium text-muted-foreground text-xs">{t('pos.qty')}</th>
                      <th className="text-right px-3 py-2.5 font-medium text-muted-foreground text-xs hidden sm:table-cell">{t('pos.rate')}</th>
                      <th className="text-center px-3 py-2.5 font-medium text-muted-foreground text-xs hidden md:table-cell">{t('pos.disc')}</th>
                      <th className="text-right px-3 py-2.5 font-medium text-muted-foreground text-xs">{t('pos.total')}</th>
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
                                  {item.medicine.genericName && (
                                    <button type="button" onClick={(e) => { e.stopPropagation(); setSubsFor(item.medicine); }} className="ml-1.5 text-primary hover:underline">
                                      {t('pos.sameSalt')}
                                    </button>
                                  )}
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
              <span className="text-sm font-semibold">{t('pos.customer')}</span>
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
                  <Search className="absolute left-3 top-[18px] -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground pointer-events-none" />
                  <input
                    value={customerSearch}
                    onChange={(e) => { setCustomerSearch(e.target.value); setShowCustomerDropdown(true); }}
                    onBlur={() => setTimeout(() => setShowCustomerDropdown(false), 200)}
                    ref={customerRef}
                    placeholder={t('pos.searchCustomer')}
                    className="block w-full h-9 pl-9 pr-3 text-sm rounded-xl border border-input bg-background"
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
                  <p className="text-[11px] text-muted-foreground mt-1.5">{t('pos.walkIn')}</p>
                </div>
              )}
            </div>
          </div>

          {/* Prescription (Schedule H/H1/X register) */}
          {(needsRx || showRx) ? (
            <div className={cn('bg-card rounded-2xl border shadow-sm', needsRx ? 'border-red-300 dark:border-red-800' : 'border-border')}>
              <div className="flex items-center gap-2.5 px-4 py-3 border-b border-border">
                <div className="w-7 h-7 rounded-lg bg-red-100 dark:bg-red-900/30 flex items-center justify-center">
                  <Stethoscope className="h-3.5 w-3.5 text-red-600" />
                </div>
                <div className="min-w-0">
                  <span className="text-sm font-semibold">{t('pos.prescription')}</span>
                  {needsRx && (
                    <p className="text-[11px] text-red-600 truncate">{t('pos.rxRequiredFor')} {scheduled.map((i) => `${i.productName} (Sch ${i.schedule})`).join(', ')}</p>
                  )}
                </div>
                {!needsRx && <button onClick={() => setShowRx(false)} className="ml-auto text-muted-foreground hover:text-foreground"><X className="h-3.5 w-3.5" /></button>}
              </div>
              <div className="p-4 grid grid-cols-2 gap-2.5">
                <input value={rx.patientName} onChange={(e) => setRxField('patientName', e.target.value)} placeholder={selectedCustomer ? `${t('pos.patientName')} (${selectedCustomer.name})` : t('pos.patientName')}
                  className="col-span-2 h-9 px-3 text-sm rounded-xl border border-input bg-background" />
                <input value={rx.patientAge} onChange={(e) => setRxField('patientAge', e.target.value)} placeholder={t('pos.age')} className="h-9 px-3 text-sm rounded-xl border border-input bg-background" />
                <input value={rx.patientContact} onChange={(e) => setRxField('patientContact', e.target.value)} placeholder={t('pos.phone')} className="h-9 px-3 text-sm rounded-xl border border-input bg-background" />
                <select value={rx.doctorId} onChange={(e) => setRxField('doctorId', e.target.value)} className="col-span-2 h-9 px-3 text-sm rounded-xl border border-input bg-background">
                  <option value="">{t('pos.selectDoctor')}</option>
                  {doctors.map((d: { id: string; name: string }) => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select>
                {!rx.doctorId && (
                  <input value={rx.doctorName} onChange={(e) => setRxField('doctorName', e.target.value)} placeholder={t('pos.doctorName')} className="col-span-2 h-9 px-3 text-sm rounded-xl border border-input bg-background" />
                )}
                {needsAddress && (
                  <input value={rx.doctorAddress} onChange={(e) => setRxField('doctorAddress', e.target.value)} placeholder={t('pos.doctorAddress')} className="col-span-2 h-9 px-3 text-sm rounded-xl border border-input bg-background" />
                )}
                <input value={rx.prescriptionNo} onChange={(e) => setRxField('prescriptionNo', e.target.value)} placeholder={strictRx ? `${t('pos.rxNumber')} *` : t('pos.rxNumber')} className="h-9 px-3 text-sm rounded-xl border border-input bg-background" />
                <input type="date" value={rx.prescriptionDate} onChange={(e) => setRxField('prescriptionDate', e.target.value)} className="h-9 px-3 text-sm rounded-xl border border-input bg-background" title="Prescription date" />
              </div>
            </div>
          ) : (
            <button onClick={() => setShowRx(true)} className="text-xs text-primary hover:underline self-start px-1 flex items-center gap-1">
              <Stethoscope className="h-3 w-3" /> {t('pos.addRx')}
            </button>
          )}

          {/* Payment Panel */}
          <div className="bg-card rounded-2xl border border-border shadow-sm flex-1 flex flex-col">
            <div className="flex items-center gap-2 px-4 pt-4 pb-3 border-b border-border flex-shrink-0">
              <div className="w-7 h-7 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 flex items-center justify-center">
                <CreditCard className="h-3.5 w-3.5 text-emerald-600" />
              </div>
              <span className="text-sm font-semibold">{t('pos.payment')}</span>
            </div>

            <div className="p-4 flex flex-col gap-3.5 flex-1">
              {/* Totals */}
              <div className="bg-muted/50 rounded-xl p-3.5 space-y-1.5">
                <div className="flex justify-between text-sm text-muted-foreground">
                  <span>{t('pos.subtotal')}</span><span>{formatCurrency(subtotal, symbol)}</span>
                </div>
                {lineDiscounts > 0 && (
                  <div className="flex justify-between text-sm text-amber-600">
                    <span>Item Discounts</span><span>−{formatCurrency(lineDiscounts, symbol)}</span>
                  </div>
                )}
                {extraDiscount > 0 && (
                  <div className="flex justify-between text-sm text-amber-600">
                    <span>{t('pos.extraDisc')}</span><span>−{formatCurrency(extraDiscount, symbol)}</span>
                  </div>
                )}
                <div className="flex justify-between font-extrabold text-lg border-t border-border pt-2 mt-1">
                  <span>Total {quoting && <span className="text-[10px] font-normal text-muted-foreground">updating…</span>}</span>
                  <span>{formatCurrency(totalAmount, symbol)}</span>
                </div>
                {totalGst > 0 && (
                  <div className="text-[11px] text-muted-foreground space-y-0.5 pt-1">
                    <div className="flex justify-between"><span>{t('pos.taxable')}</span><span>{formatCurrency(taxableAmount, symbol)}</span></div>
                    {totalIgst > 0
                      ? <div className="flex justify-between"><span>{t('pos.inclIgst')}</span><span>{formatCurrency(totalIgst, symbol)}</span></div>
                      : <div className="flex justify-between"><span>{t('pos.inclGst')}</span><span>{formatCurrency(totalCgst, symbol)} + {formatCurrency(totalSgst, symbol)}</span></div>}
                  </div>
                )}
                {(quote?.autoDiscount?.categories?.length ?? 0) > 0 && (
                  <div className="text-[11px] text-emerald-700 dark:text-emerald-400 space-y-0.5 pt-1">
                    {quote!.autoDiscount.categories.map((c) => (
                      <div key={c.category} className="flex justify-between gap-2">
                        <span>{c.label} on {formatCurrency(c.gross, symbol)}{c.percent > 0 ? ` · ${c.percent}%` : ''}{c.roundTo > 0 ? ` · rounded to ${symbol}${c.roundTo}` : ''}</span>
                        <span>−{formatCurrency(c.amount, symbol)}</span>
                      </div>
                    ))}
                  </div>
                )}
                {quoteMessage && <p className="text-xs text-destructive font-medium pt-1">{quoteMessage}</p>}
              </div>

              {/* Loyalty points (only when the pharmacy switched loyalty on) */}
              {posSettings?.loyaltyEnabled && (selectedCustomer?.loyaltyPoints ?? 0) > 0 && (
                <div className="flex items-center gap-2">
                  <label htmlFor="redeem" className="text-xs font-medium text-muted-foreground whitespace-nowrap">Redeem points (has {selectedCustomer!.loyaltyPoints})</label>
                  <input id="redeem" type="number" min={0} max={selectedCustomer!.loyaltyPoints} step={1}
                    value={redeemPoints || ''} onChange={(e) => setRedeemPoints(Math.min(selectedCustomer!.loyaltyPoints ?? 0, Math.max(0, Math.floor(Number(e.target.value) || 0))))}
                    placeholder="0" className="flex-1 h-8 px-3 text-sm rounded-lg border border-input bg-background text-right" />
                </div>
              )}

              {/* Extra discount */}
              <div className="flex items-center gap-2">
                <label className="text-xs font-medium text-muted-foreground whitespace-nowrap">{t('pos.extraDisc')} ({symbol})</label>
                <input
                  type="number"
                  ref={discountRef}
                  aria-label="Extra discount"
                  value={extraDiscount || ''}
                  onChange={(e) => setExtraDiscount(parseFloat(e.target.value) || 0)}
                  min={0} step={0.01} placeholder="0.00"
                  className="flex-1 h-8 px-3 text-sm rounded-lg border border-input bg-background text-right"
                />
              </div>

              {/* Payment Mode */}
              <div>
                <label className="text-xs font-medium text-muted-foreground block mb-1.5">{t('pos.paymentMode')}</label>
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
                      {t(label)}
                    </button>
                  ))}
                </div>
              </div>

              {/* Split payment: cash + UPI + card */}
              {isSplit && (
                <div className="space-y-1.5 rounded-xl border border-border p-2.5">
                  {(['CASH', 'UPI', 'CARD'] as const).map((m) => {
                    const others = (['CASH', 'UPI', 'CARD'] as const).filter((o) => o !== m).reduce((s, o) => s + splitNum[o], 0);
                    const rest = Math.max(0, totalAmount - others);
                    return (
                      <div key={m} className="flex items-center gap-2">
                        <span className="w-12 text-xs font-medium text-muted-foreground">{t(`pos.${m.toLowerCase()}`)}</span>
                        <input type="number" min={0} step={0.01} inputMode="decimal" aria-label={`Split ${m}`}
                          value={split[m]} placeholder={rest > 0 ? rest.toFixed(2) : '0.00'}
                          onChange={(e) => setSplit((p) => ({ ...p, [m]: e.target.value }))}
                          onDoubleClick={() => setSplit((p) => ({ ...p, [m]: rest.toFixed(2) }))}
                          className="flex-1 h-8 px-3 text-sm rounded-lg border border-input bg-background text-right" />
                        {!split[m] && rest > 0 && <button type="button" className="text-[10px] text-primary hover:underline" onClick={() => setSplit((p) => ({ ...p, [m]: rest.toFixed(2) }))}>rest</button>}
                      </div>
                    );
                  })}
                  {splitNum.UPI > 0 && (
                    <input value={split.upiRef} onChange={(e) => setSplit((p) => ({ ...p, upiRef: e.target.value }))} placeholder="UPI ref no. (optional)" maxLength={60}
                      className="w-full h-8 px-3 text-xs rounded-lg border border-input bg-background" />
                  )}
                  <div className="flex justify-between text-xs pt-1 border-t border-border">
                    {splitOffered < totalAmount - 0.005
                      ? <><span className="text-amber-600 font-medium">Still to pay</span><span className="text-amber-600 font-semibold">{formatCurrency(totalAmount - splitOffered, symbol)}</span></>
                      : splitChange > 0
                        ? <><span className="text-emerald-600 font-medium">Change to return (cash)</span><span className="text-emerald-600 font-semibold">{formatCurrency(splitChange, symbol)}</span></>
                        : <><span className="text-emerald-600 font-medium">Fully paid</span><span className="text-emerald-600 font-semibold">{formatCurrency(totalAmount, symbol)}</span></>}
                  </div>
                  {splitNum.UPI + splitNum.CARD > totalAmount + 0.005 && <p className="text-xs text-destructive">UPI + card are more than the bill.</p>}
                </div>
              )}

              {/* Pay status */}
              {!isSplit && <>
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
                      {t(cfg.label)}
                    </button>
                  );
                })}
              </div>

              {/* Paid amount */}
              <div className="space-y-1">
                <label className="text-xs font-medium text-muted-foreground">{t('pos.paidAmount')}</label>
                <div className="relative">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm font-medium text-muted-foreground">{symbol}</span>
                  <input
                    type="number"
                    ref={paidRef}
                    aria-label="Paid amount"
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
                {dueAmount > 0 && !selectedCustomer && (
                  <p className="text-xs text-amber-600 font-medium">{t('pos.needCustomer')}</p>
                )}
              </div>
              </>}
              {isSplit && dueAmount > 0 && !selectedCustomer && splitOffered > 0 && (
                <p className="text-xs text-amber-600 font-medium">{t('pos.needCustomer')}</p>
              )}

              <Button
                className="w-full h-12 text-base font-bold rounded-xl shadow-md gap-2 mt-auto"
                style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)' }}
                loading={createSaleMutation.isPending}
                onClick={() => createSaleMutation.mutate()}
                disabled={cart.length === 0 || !!quoteMessage || (dueAmount > 0 && !selectedCustomer) || rxMissing}
              >
                <CheckCircle2 className="h-5 w-5" />
                {t('pos.completeSale')} · {formatCurrency(totalAmount, symbol)}
              </Button>
            </div>
          </div>
        </div>
      </div>

      {/* Mobile checkout bar — keeps the total and Complete Sale in reach while scrolling */}
      {cart.length > 0 && (
        <div className="lg:hidden fixed bottom-0 inset-x-0 z-30 bg-card/95 backdrop-blur border-t border-border px-4 py-3 flex items-center gap-3" style={{ paddingBottom: 'max(0.75rem, env(safe-area-inset-bottom))' }}>
          <div className="min-w-0">
            <p className="text-[11px] text-muted-foreground">{cart.length} item{cart.length > 1 ? 's' : ''} · Total</p>
            <p className="text-lg font-extrabold leading-tight">{formatCurrency(totalAmount, symbol)}</p>
          </div>
          <Button
            className="ml-auto h-11 px-5 font-bold rounded-xl gap-2"
            style={{ background: 'linear-gradient(135deg, #4f46e5, #7c3aed)' }}
            loading={createSaleMutation.isPending}
            onClick={() => createSaleMutation.mutate()}
            disabled={!!quoteMessage || (dueAmount > 0 && !selectedCustomer) || rxMissing}
          >
            <CheckCircle2 className="h-4 w-4" />
            {t('pos.completeSale')}
          </Button>
        </div>
      )}

      <SubstitutesDialog medicine={subsFor} symbol={symbol} onClose={() => setSubsFor(null)} onPick={(m) => addToCart(m)} />

      <BarcodeScanner open={scanOpen} continuous onClose={() => { setScanOpen(false); searchRef.current?.focus(); }} onDetected={onCameraScan} />

      <PrintReceiptModal
        open={!!printSaleId}
        saleId={printSaleId}
        onClose={() => { setPrintSaleId(null); navigate('/sales'); }}
      />
    </div>
  );
}
