import { useCallback, useState } from 'react';
import { FlatList, Linking, RefreshControl, Text, View } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api';
import { useSession } from '@/lib/session';
import { Button, C, Card, Empty, Field, inr, s } from '@/components/ui';

interface Debtor { id: string; name: string; contact: string | null; ledger: { totalDue: string | number } | null }

/** WhatsApp needs country code; Indian 10-digit mobiles get 91 */
function waNumber(raw?: string | null) {
  if (!raw) return null;
  const d = raw.replace(/\D/g, '').replace(/^0+/, '');
  if (d.length === 10 && /^[6-9]/.test(d)) return `91${d}`;
  if (d.length === 12 && d.startsWith('91')) return d;
  return null;
}

export default function Customers() {
  const { t } = useTranslation();
  const { user } = useSession();
  const symbol = user?.branch?.symbol || '₹';
  const shop = user?.branch?.name ?? 'our pharmacy';
  const [list, setList] = useState<Debtor[]>([]);
  const [term, setTerm] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await api<Debtor[]>('/sale-payments/pending-credits');
      setList(rows.sort((a, b) => Number(b.ledger?.totalDue ?? 0) - Number(a.ledger?.totalDue ?? 0)));
      setError(null);
    } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, []);
  useFocusEffect(useCallback(() => { load(); }, [load]));

  const remind = (c: Debtor) => {
    const due = inr(c.ledger?.totalDue, symbol);
    const msg = `Hello ${c.name}, this is a friendly reminder from ${shop}: ${due} is pending on your account. Please pay at your convenience. Thank you!`;
    Linking.openURL(`https://wa.me/${waNumber(c.contact) ?? ''}?text=${encodeURIComponent(msg)}`).catch(() => {});
  };

  const shown = term.trim() ? list.filter((c) => `${c.name} ${c.contact ?? ''}`.toLowerCase().includes(term.trim().toLowerCase())) : list;
  const total = list.reduce((a, c) => a + Number(c.ledger?.totalDue ?? 0), 0);

  return (
    <FlatList
      style={s.screen}
      data={shown}
      keyExtractor={(c) => c.id}
      contentContainerStyle={{ padding: 16, gap: 10 }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={loading} onRefresh={load} />}
      ListHeaderComponent={
        <View style={{ gap: 10, marginBottom: 4 }}>
          <Card style={{ backgroundColor: '#fff7ed', borderColor: '#fed7aa' }}>
            <Text style={s.muted}>{t('dash.outstanding')}</Text>
            <Text style={[s.h1, { color: C.warning }]}>{inr(total, symbol)}</Text>
            <Text style={s.muted}>{list.length} {t('nav.customers').toLowerCase()}</Text>
          </Card>
          <Field value={term} onChangeText={setTerm} placeholder={t('common.search')} />
          {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}
        </View>
      }
      ListEmptyComponent={loading ? null : <Empty icon="celebration" text={t('m.dues.none')} />}
      renderItem={({ item: c }) => (
        <Card style={{ padding: 14 }}>
          <View style={s.row}>
            <View style={{ flex: 1 }}>
              <Text style={s.h2}>{c.name}</Text>
              <Text style={s.muted}>{c.contact ?? '—'}</Text>
            </View>
            <Text style={[s.h2, { color: C.danger }]}>{inr(c.ledger?.totalDue, symbol)}</Text>
          </View>
          <Button title={t('m.dues.remind')} icon="chat" variant="whatsapp" onPress={() => remind(c)} style={{ marginTop: 10, minHeight: 42 }} />
        </Card>
      )}
    />
  );
}
