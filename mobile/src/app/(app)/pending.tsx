import { useCallback, useState } from 'react';
import { Alert, FlatList, Pressable, RefreshControl, Text, View } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Badge, Button, C, Card, Empty, inr, s } from '@/components/ui';

interface Note {
  id: string; transcript: string; createdAt: string; estimate: number | null; problem: string | null;
  createdBy: { name: string } | null;
  items: { id: string; qty: number; spokenText: string; medicine: { productName: string; strength: string | null } | null }[];
}
type Mode = 'CASH' | 'UPI' | 'CARD';

/** End-of-day review of voice/offline notes: acknowledge to bill and deduct stock */
export default function Pending() {
  const { t } = useTranslation();
  const { user } = useSession();
  const symbol = user?.branch?.symbol || '₹';
  const [notes, setNotes] = useState<Note[]>([]);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>('CASH');
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try { setNotes(await api<Note[]>('/pending-sales')); } catch (e) { setMsg({ text: (e as Error).message, ok: false }); } finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const confirm = async (n: Note) => {
    setBusy(n.id); setMsg(null);
    try {
      const r = await api<{ invoiceNo: string; totalAmount: number }>(`/pending-sales/${n.id}/confirm`, { body: { paymentMode: mode } });
      setMsg({ text: `${r.invoiceNo} · ${inr(r.totalAmount, symbol)}`, ok: true });
      await load();
    } catch (e) { setMsg({ text: (e as Error).message, ok: false }); } finally { setBusy(null); }
  };

  const discard = (n: Note) => Alert.alert(t('common.discard'), n.transcript, [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('common.discard'), style: 'destructive', onPress: async () => {
      try { await api(`/pending-sales/${n.id}/discard`, { method: 'POST' }); load(); } catch (e) { setMsg({ text: (e as Error).message, ok: false }); }
    } },
  ]);

  const ready = notes.filter((n) => !n.problem);
  const confirmAll = async () => {
    setBusy('all'); setMsg(null);
    try {
      const r = await api<{ confirmed: unknown[]; failed: { id: string; reason: string }[] }>('/pending-sales/confirm-all', { body: { paymentMode: mode, ids: ready.map((n) => n.id) } });
      setMsg({ text: `${r.confirmed.length} ✓${r.failed.length ? ` · ${r.failed.length} ✗` : ''}`, ok: r.failed.length === 0 });
      await load();
    } catch (e) { setMsg({ text: (e as Error).message, ok: false }); } finally { setBusy(null); }
  };

  const name = (m: { productName: string; strength: string | null }) => `${m.productName}${m.strength ? ` ${m.strength}` : ''}`;
  const MODES: [Mode, string][] = [['CASH', t('pos.cash')], ['UPI', t('pos.upi')], ['CARD', t('pos.card')]];

  return (
    <FlatList
      style={s.screen}
      data={notes}
      keyExtractor={(n) => n.id}
      contentContainerStyle={{ padding: 16, gap: 10 }}
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
      ListHeaderComponent={
        <View style={{ gap: 10, marginBottom: 4 }}>
          <Text style={s.muted}>{t('pending.subtitle')}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {MODES.map(([m, l]) => (
              <Pressable key={m} onPress={() => setMode(m)}
                style={{ flex: 1, paddingVertical: 8, borderRadius: 12, alignItems: 'center', borderWidth: 2, borderColor: mode === m ? C.primary : C.border, backgroundColor: mode === m ? '#eef2ff' : '#fff' }}>
                <Text style={{ fontWeight: '700', color: mode === m ? C.primary : C.muted }}>{l}</Text>
              </Pressable>
            ))}
          </View>
          {ready.length > 1 && <Button title={`${t('pending.ackAll')} (${ready.length})`} icon="done-all" onPress={confirmAll} loading={busy === 'all'} disabled={!!busy} />}
          {msg ? <Text style={{ color: msg.ok ? C.success : C.danger, fontWeight: '600' }}>{msg.text}</Text> : null}
        </View>
      }
      ListEmptyComponent={loading ? null : <Empty icon="inbox" text={t('pending.empty')} />}
      renderItem={({ item: n }) => (
        <Card style={{ gap: 8 }}>
          <View style={s.row}>
            <Text style={[s.muted, { flex: 1 }]}>
              {new Date(n.createdAt).toLocaleString('en-IN', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
              {n.createdBy ? ` · ${t('pending.notedBy')} ${n.createdBy.name}` : ''}
            </Text>
            {n.estimate != null ? <Text style={s.h2}>{inr(n.estimate, symbol)}</Text> : null}
          </View>
          {n.items.map((i) => (
            <View key={i.id} style={s.row}>
              <Text style={{ flex: 1 }}>{i.medicine ? name(i.medicine) : `“${i.spokenText}”`}</Text>
              {!i.medicine && <Badge text={t('pending.notMatched')} color={C.warning} />}
              <Text style={{ fontWeight: '800' }}>× {i.qty}</Text>
            </View>
          ))}
          {n.problem ? (
            <View style={{ gap: 6 }}>
              <Text style={{ color: C.warning }}>{n.problem}</Text>
              <Pressable onPress={() => router.push('/web?path=/sales/pending')}><Text style={{ color: C.primary, fontWeight: '700' }}>{t('common.edit')} →</Text></Pressable>
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button title={t('common.discard')} variant="outline" onPress={() => discard(n)} style={{ flex: 1 }} disabled={!!busy} />
            <Button title={t('common.acknowledge')} icon="check" onPress={() => confirm(n)} style={{ flex: 1.4 }} loading={busy === n.id} disabled={!!busy || !!n.problem} />
          </View>
        </Card>
      )}
    />
  );
}
