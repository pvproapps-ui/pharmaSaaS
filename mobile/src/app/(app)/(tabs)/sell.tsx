import { useEffect, useMemo, useRef, useState } from 'react';
import { FlatList, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { api, ApiError } from '@/lib/api';
import { onNextScan } from '@/lib/scanBus';
import { enqueue } from '@/lib/offlineQueue';
import { isAdmin, useSession } from '@/lib/session';
import { Badge, Button, C, Card, Field, inr, s } from '@/components/ui';

interface Med { id: string; productName: string; strength?: string | null; genericName?: string | null; mrp: number | string; instock: number; schedule?: string; isActive?: boolean }
interface Line { medicine: Med; qty: number }
interface Customer { id: string; name: string; contact?: string | null }
interface Quote { totalAmount: number; subtotal: number; totalDiscount: number; cgstAmount: number; sgstAmount: number; igstAmount: number; scheduledItems: { productName: string; schedule: string }[] }

const MODES = ['CASH', 'UPI', 'CARD', 'CREDIT'] as const;
const newKey = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const label = (m: Med) => `${m.productName}${m.strength ? ` ${m.strength}` : ''}`;

export default function Sell() {
  const { t } = useTranslation();
  const { user } = useSession();
  const symbol = user?.branch?.symbol || '₹';
  const [term, setTerm] = useState('');
  const [results, setResults] = useState<Med[]>([]);
  const [cart, setCart] = useState<Line[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [custTerm, setCustTerm] = useState('');
  const [custResults, setCustResults] = useState<Customer[]>([]);
  const [mode, setMode] = useState<(typeof MODES)[number]>('CASH');
  const [quoteState, setQuoteState] = useState<{ key: string; quote: Quote | null; error: string | null } | null>(null);
  const [rx, setRx] = useState({ patientName: '', doctorName: '', doctorAddress: '', prescriptionNo: '' });
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id?: string; invoiceNo?: string; total?: number; offline?: boolean } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Search medicines as the user types
  useEffect(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    if (term.trim().length < 2) return;
    searchTimer.current = setTimeout(async () => {
      try { setResults(await api<Med[]>(`/medicines?search=${encodeURIComponent(term.trim())}&limit=8&activeOnly=true`)); } catch { setResults([]); }
    }, 250);
  }, [term]);

  useEffect(() => {
    if (custTerm.trim().length < 2) return;
    const h = setTimeout(async () => {
      try { setCustResults(await api<Customer[]>(`/customers?search=${encodeURIComponent(custTerm.trim())}&limit=5`)); } catch { setCustResults([]); }
    }, 250);
    return () => clearTimeout(h);
  }, [custTerm]);

  const items = useMemo(() => cart.map((l) => ({ medicineId: l.medicine.id, qty: l.qty })), [cart]);
  const quoteKey = JSON.stringify([items, customer?.id ?? null]);
  // One key per bill: a retry of the same bill reuses it (never billed twice); any change makes a new one
  const billKey = useRef<{ bill: string; key: string } | null>(null);

  // Authoritative bill from the server (MRP-inclusive pricing, GST, stock checks)
  useEffect(() => {
    if (!items.length) return;
    const h = setTimeout(async () => {
      try {
        setQuoteState({ key: quoteKey, quote: await api<Quote>('/sales/quote', { body: { items, customerId: customer?.id ?? null } }), error: null });
      } catch (e) {
        setQuoteState({ key: quoteKey, quote: null, error: e instanceof ApiError && e.status === 0 ? null : (e as Error).message });
      }
    }, 300);
    return () => clearTimeout(h);
  }, [items, customer, quoteKey]);

  // Only trust a quote computed for exactly this cart — it sets the amount paid
  const current = items.length && quoteState?.key === quoteKey ? quoteState : null;
  const quote = current?.quote ?? null;
  const quoteError = current?.error ?? null;
  const shownResults = term.trim().length >= 2 ? results : [];
  const shownCustomers = custTerm.trim().length >= 2 ? custResults : [];

  const add = (m: Med) => {
    if (m.instock <= 0) { setNotice(`${m.productName}: ${t('pos.out')}`); return; }
    setCart((c) => {
      const i = c.findIndex((l) => l.medicine.id === m.id);
      if (i >= 0) return c.map((l, j) => (j === i ? { ...l, qty: l.qty + 1 } : l));
      return [...c, { medicine: m, qty: 1 }];
    });
    setTerm('');
    setResults([]);
    setNotice(null);
  };

  const scan = () => {
    onNextScan(async (code) => {
      try { add(await api<Med>(`/medicines/barcode/${encodeURIComponent(code)}`)); }
      catch (e) { setNotice((e as Error).message); }
    });
    router.push('/scan');
  };

  const setQty = (id: string, qty: number) => setCart((c) => (qty <= 0 ? c.filter((l) => l.medicine.id !== id) : c.map((l) => (l.medicine.id === id ? { ...l, qty } : l))));

  const needsRx = (quote?.scheduledItems.length ?? 0) > 0;
  // Schedule H1 register needs the prescriber's address; H1/X also need the prescription number
  const h1 = quote?.scheduledItems.some((i) => i.schedule === 'H1') ?? false;
  const strictRx = quote?.scheduledItems.some((i) => ['H1', 'X', 'NARCOTIC'].includes(i.schedule)) ?? false;
  const rxMissing = needsRx && (!rx.patientName.trim() || !rx.doctorName.trim() || (h1 && !rx.doctorAddress.trim()) || (strictRx && !rx.prescriptionNo.trim()));
  const creditNeedsCustomer = mode === 'CREDIT' && !customer;

  const reset = () => { setCart([]); setCustomer(null); setCustTerm(''); setMode('CASH'); setRx({ patientName: '', doctorName: '', doctorAddress: '', prescriptionNo: '' }); setDone(null); setNotice(null); };

  const queueOffline = async () => {
    await enqueue({
      transcript: cart.map((l) => `${label(l.medicine)} × ${l.qty}`).join(', '),
      items: cart.map((l) => ({ spokenText: label(l.medicine), medicineId: l.medicine.id, qty: l.qty })),
    });
    setDone({ offline: true });
  };

  const complete = async () => {
    // No price from the server means we are offline: never bill with a guessed amount
    if (!quote) {
      if (isAdmin(user)) await queueOffline(); else setNotice(t('m.offline'));
      return;
    }
    setBusy(true);
    const bill = `${quoteKey}|${mode}|${JSON.stringify(rx)}`;
    if (billKey.current?.bill !== bill) billKey.current = { bill, key: newKey() };
    const saleKey = billKey.current.key;
    try {
      const sale = await api<{ id: string; invoiceNo: string; totalAmount: number }>('/sales', {
        idempotencyKey: `app-${saleKey}`,
        body: {
          items, customerId: customer?.id ?? null,
          paidAmount: mode === 'CREDIT' ? 0 : quote.totalAmount,
          paymentMode: mode === 'CREDIT' ? 'CREDIT' : mode,
          ...(needsRx ? rx : {}),
        },
      });
      billKey.current = null;
      setDone({ id: sale.id, invoiceNo: sale.invoiceNo, total: Number(sale.totalAmount) });
    } catch (e) {
      if (e instanceof ApiError && e.status === 0 && isAdmin(user)) {
        // No internet: keep the sale as a pending note for the admin to bill once online
        await queueOffline();
      } else {
        setNotice((e as Error).message);
      }
    } finally {
      setBusy(false);
    }
  };

  const share = async () => {
    if (!done?.id) return;
    try {
      const sh = await api<{ url: string; message: string; phone: string | null }>(`/sales/${done.id}/share`);
      await Linking.openURL(`https://wa.me/${sh.phone ?? ''}?text=${encodeURIComponent(sh.message)}`);
    } catch (e) { setNotice((e as Error).message); }
  };

  if (done) {
    return (
      <SafeAreaView style={[s.screen, { justifyContent: 'center', padding: 24, gap: 16 }]}>
        <MaterialIcons name={done.offline ? 'cloud-off' : 'check-circle'} size={64} color={done.offline ? C.warning : C.success} style={{ alignSelf: 'center' }} />
        <Text style={[s.h1, { textAlign: 'center' }]}>{done.offline ? t('m.offline') : t('m.sell.done')}</Text>
        {done.offline
          ? <Text style={[s.muted, { textAlign: 'center' }]}>{t('m.sell.offlineSaved')}</Text>
          : <Text style={[s.h2, { textAlign: 'center' }]}>{done.invoiceNo} · {inr(done.total, symbol)}</Text>}
        {!done.offline && <Button title={t('m.sell.share')} icon="chat" variant="whatsapp" onPress={share} />}
        <Button title={t('m.sell.newSale')} icon="add-shopping-cart" onPress={reset} />
        {notice ? <Text style={{ color: C.danger, textAlign: 'center' }}>{notice}</Text> : null}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={{ padding: 16, gap: 10 }}>
        <View style={s.row}>
          <View style={{ flex: 1 }}>
            <Field value={term} onChangeText={setTerm} placeholder={t('pos.search')} returnKeyType="search" accessibilityLabel={t('pos.search')} />
          </View>
          <Pressable onPress={scan} accessibilityRole="button" accessibilityLabel={t('pos.scan')}
            style={{ width: 52, height: 48, borderRadius: 12, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' }}>
            <MaterialIcons name="qr-code-scanner" size={26} color="#fff" />
          </Pressable>
        </View>
        {shownResults.length > 0 && (
          <Card style={{ padding: 0, maxHeight: 280 }}>
            <FlatList keyboardShouldPersistTaps="handled" data={shownResults} keyExtractor={(m) => m.id} renderItem={({ item: m }) => (
              <Pressable onPress={() => add(m)} style={{ padding: 12, borderBottomWidth: 1, borderBottomColor: C.border, opacity: m.instock > 0 ? 1 : 0.5 }}>
                <View style={s.row}>
                  <Text style={[s.h2, { flex: 1 }]} numberOfLines={1}>{label(m)}</Text>
                  <Text style={{ fontWeight: '700' }}>{inr(m.mrp, symbol)}</Text>
                </View>
                <View style={[s.row, { marginTop: 2 }]}>
                  <Text style={s.muted}>{m.instock > 0 ? `${m.instock} ${t('pos.inStock')}` : t('pos.out')}</Text>
                  {m.schedule && m.schedule !== 'OTC' ? <Badge text={`Sch ${m.schedule}`} color={C.danger} /> : null}
                </View>
              </Pressable>
            )} />
          </Card>
        )}
        {notice ? <Text style={{ color: C.danger }}>{notice}</Text> : null}
      </View>

      <ScrollView contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 12 }} keyboardShouldPersistTaps="handled">
        {cart.length === 0 && <Text style={[s.muted, { textAlign: 'center', marginTop: 24 }]}>{t('m.sell.addItems')}</Text>}
        {cart.map((l) => (
          <Card key={l.medicine.id} style={{ padding: 12 }}>
            <View style={s.row}>
              <View style={{ flex: 1 }}>
                <Text style={s.h2} numberOfLines={1}>{label(l.medicine)}</Text>
                <Text style={s.muted}>{inr(l.medicine.mrp, symbol)} · {l.medicine.instock} {t('pos.inStock')}</Text>
              </View>
              <Pressable accessibilityLabel="−" onPress={() => setQty(l.medicine.id, l.qty - 1)} style={qtyBtn}><MaterialIcons name="remove" size={22} color={C.text} /></Pressable>
              <Text style={{ minWidth: 28, textAlign: 'center', fontSize: 18, fontWeight: '800' }}>{l.qty}</Text>
              <Pressable accessibilityLabel="+" onPress={() => setQty(l.medicine.id, l.qty + 1)} style={qtyBtn}><MaterialIcons name="add" size={22} color={C.text} /></Pressable>
            </View>
          </Card>
        ))}

        {cart.length > 0 && (
          <>
            <Card style={{ gap: 8 }}>
              <Text style={s.label}>{t('m.sell.customer')}</Text>
              {customer ? (
                <View style={s.row}>
                  <Text style={[s.h2, { flex: 1 }]}>{customer.name}</Text>
                  <Pressable onPress={() => setCustomer(null)}><MaterialIcons name="close" size={22} color={C.muted} /></Pressable>
                </View>
              ) : (
                <>
                  <Field value={custTerm} onChangeText={setCustTerm} placeholder={t('m.sell.walkIn')} />
                  {shownCustomers.map((c) => (
                    <Pressable key={c.id} onPress={() => { setCustomer(c); setCustTerm(''); }} style={{ paddingVertical: 8 }}>
                      <Text style={{ fontWeight: '600' }}>{c.name} <Text style={s.muted}>{c.contact ?? ''}</Text></Text>
                    </Pressable>
                  ))}
                </>
              )}
            </Card>

            {needsRx && (
              <Card style={{ gap: 8, borderColor: '#fca5a5' }}>
                <Text style={[s.h2, { color: C.danger }]}>{t('m.sell.rxTitle')}: {quote!.scheduledItems.map((i) => `${i.productName} (Sch ${i.schedule})`).join(', ')}</Text>
                <Field value={rx.patientName} onChangeText={(v) => setRx({ ...rx, patientName: v })} placeholder={t('pos.patientName')} />
                <Field value={rx.doctorName} onChangeText={(v) => setRx({ ...rx, doctorName: v })} placeholder={t('pos.doctorName')} />
                {h1 && <Field value={rx.doctorAddress} onChangeText={(v) => setRx({ ...rx, doctorAddress: v })} placeholder={t('pos.doctorAddress')} />}
                <Field value={rx.prescriptionNo} onChangeText={(v) => setRx({ ...rx, prescriptionNo: v })} placeholder={strictRx ? `${t('pos.rxNumber')} *` : t('pos.rxNumber')} />
              </Card>
            )}

            <Card style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {MODES.map((m) => (
                  <Pressable key={m} onPress={() => setMode(m)} accessibilityRole="button"
                    style={{ flex: 1, paddingVertical: 10, borderRadius: 12, borderWidth: 2, alignItems: 'center', borderColor: mode === m ? C.primary : C.border, backgroundColor: mode === m ? '#eef2ff' : '#fff' }}>
                    <Text style={{ fontWeight: '700', color: mode === m ? C.primary : C.muted }}>{t(`pos.${m.toLowerCase()}`)}</Text>
                  </Pressable>
                ))}
              </View>
              <View style={s.row}>
                <Text style={[s.h1, { flex: 1 }]}>{t('pos.total')}</Text>
                <Text style={s.h1}>{quote ? inr(quote.totalAmount, symbol) : '…'}</Text>
              </View>
              {quote && quote.cgstAmount + quote.sgstAmount + quote.igstAmount > 0 && (
                <Text style={s.muted}>GST {inr(quote.cgstAmount + quote.sgstAmount + quote.igstAmount, symbol)} incl.</Text>
              )}
              {quoteError ? <Text style={{ color: C.danger }}>{quoteError}</Text> : null}
              {creditNeedsCustomer ? <Text style={{ color: C.warning }}>{t('pos.needCustomer')}</Text> : null}
              <Button title={busy ? t('m.sell.completing') : t('m.sell.complete')} icon="check-circle" onPress={complete} loading={busy}
                disabled={!cart.length || !current || rxMissing || creditNeedsCustomer} />
            </Card>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

const qtyBtn = { width: 40, height: 40, borderRadius: 12, borderWidth: 1.5, borderColor: C.border, alignItems: 'center' as const, justifyContent: 'center' as const };
