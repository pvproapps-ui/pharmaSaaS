import { useCallback, useEffect, useState } from 'react';
import { FlatList, Modal, Pressable, RefreshControl, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api';
import { onNextScan } from '@/lib/scanBus';
import { isManager, useSession } from '@/lib/session';
import { Badge, Button, C, Card, Empty, Field, inr, s } from '@/components/ui';

interface Med {
  id: string; productName: string; strength: string | null; genericName: string | null; mrp: number | string;
  instock: number; shortStock: number; expireDate: string | null; schedule: string; rack?: { rowName: string; colName: string | null } | null;
}
interface Sub { id: string; productName: string; strength: string | null; mrp: number; instock: number; marginPercent: number; cheaperBy: number; manufacturer: string | null }

const FILTERS = [['', 'm.stock.all'], ['low', 'm.stock.low'], ['expiring', 'm.stock.expiring']] as const;
const label = (m: { productName: string; strength: string | null }) => `${m.productName}${m.strength ? ` ${m.strength}` : ''}`;

export default function Stock() {
  const { t } = useTranslation();
  const { user } = useSession();
  const symbol = user?.branch?.symbol || '₹';
  const [term, setTerm] = useState('');
  const [filter, setFilter] = useState<string>('');
  const [list, setList] = useState<Med[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [subsFor, setSubsFor] = useState<Med | null>(null);
  const [subs, setSubs] = useState<Sub[] | null>(null);
  const [subsNote, setSubsNote] = useState<string | null>(null);

  const load = useCallback(async (q: string, f: string) => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ limit: '50', activeOnly: 'true' });
      if (q.trim()) params.set('search', q.trim());
      if (f) params.set('status', f);
      if (f === 'expiring') { params.set('sortBy', 'expireDate'); }
      setList(await api<Med[]>(`/medicines?${params}`));
      setError(null);
    } catch (e) { setError((e as Error).message); } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const h = setTimeout(() => load(term, filter), 300);
    return () => clearTimeout(h);
  }, [term, filter, load]);

  const scan = () => { onNextScan((code) => setTerm(code)); router.push('/scan'); };

  const openSubs = async (m: Med) => {
    setSubsFor(m); setSubs(null); setSubsNote(null);
    try {
      const r = await fetchSubs(m.id);
      setSubs(r);
      if (!r.length) setSubsNote(t(m.genericName ? 'm.stock.noSubs' : 'm.stock.noSalt'));
    } catch (e) { setSubs([]); setSubsNote((e as Error).message); }
  };

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <View style={{ padding: 16, gap: 10 }}>
        <View style={s.row}>
          <View style={{ flex: 1 }}><Field value={term} onChangeText={setTerm} placeholder={t('m.stock.search')} returnKeyType="search" /></View>
          <Pressable onPress={scan} accessibilityLabel={t('pos.scan')}
            style={{ width: 52, height: 48, borderRadius: 12, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center' }}>
            <MaterialIcons name="qr-code-scanner" size={26} color="#fff" />
          </Pressable>
        </View>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {FILTERS.map(([v, key]) => (
            <Pressable key={v} onPress={() => setFilter(v)}
              style={{ paddingHorizontal: 16, paddingVertical: 8, borderRadius: 999, backgroundColor: filter === v ? C.primary : '#fff', borderWidth: 1, borderColor: filter === v ? C.primary : C.border }}>
              <Text style={{ fontWeight: '700', color: filter === v ? '#fff' : C.text }}>{t(key)}</Text>
            </Pressable>
          ))}
        </View>
        {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}
      </View>

      <FlatList
        data={list}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24, gap: 10 }}
        refreshControl={<RefreshControl refreshing={loading} onRefresh={() => load(term, filter)} />}
        ListEmptyComponent={loading ? null : <Empty icon="inventory-2" text={t('m.stock.search')} />}
        renderItem={({ item: m }) => {
          const exp = expiry(m.expireDate);
          const low = m.instock <= m.shortStock;
          return (
            <Card style={{ padding: 14, gap: 6 }}>
              <View style={s.row}>
                <Text style={[s.h2, { flex: 1 }]} numberOfLines={1}>{label(m)}</Text>
                <Text style={{ fontWeight: '800' }}>{inr(m.mrp, symbol)}</Text>
              </View>
              {m.genericName ? <Text style={s.muted} numberOfLines={1}>{m.genericName}</Text> : null}
              <View style={[s.row, { flexWrap: 'wrap' }]}>
                <Badge text={`${m.instock} ${t('m.stock.inStock')}`} color={m.instock === 0 ? C.danger : low ? C.warning : C.success} />
                {exp ? <Badge text={`Exp ${exp.txt}`} color={exp.color} /> : null}
                {m.rack ? <Badge text={`Rack ${m.rack.rowName}${m.rack.colName ? `-${m.rack.colName}` : ''}`} color={C.violet} /> : null}
                {m.schedule !== 'OTC' ? <Badge text={`Sch ${m.schedule}`} color={C.danger} /> : null}
                <View style={{ flex: 1 }} />
                <Pressable onPress={() => openSubs(m)} hitSlop={8}>
                  <Text style={{ color: C.primary, fontWeight: '700' }}>{t('m.stock.substitutes')} →</Text>
                </Pressable>
              </View>
            </Card>
          );
        }}
      />

      <Modal visible={!!subsFor} animationType="slide" transparent onRequestClose={() => setSubsFor(null)}>
        <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.35)' }}>
          <View style={{ backgroundColor: C.bg, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 16, gap: 10, maxHeight: '75%' }}>
            <Text style={s.h1}>{t('m.stock.substitutes')}</Text>
            {subsFor ? <Text style={s.muted}>{label(subsFor)} · {subsFor.genericName ?? '—'}</Text> : null}
            {subs === null ? <Text style={s.muted}>{t('common.loading')}</Text> : null}
            {subsNote ? <Text style={s.muted}>{subsNote}</Text> : null}
            <FlatList data={subs ?? []} keyExtractor={(x) => x.id} contentContainerStyle={{ gap: 8 }} renderItem={({ item: x }) => (
              <Card style={{ padding: 12, gap: 4 }}>
                <View style={s.row}>
                  <Text style={[s.h2, { flex: 1 }]} numberOfLines={1}>{label(x)}</Text>
                  <Text style={{ fontWeight: '800' }}>{inr(x.mrp, symbol)}</Text>
                </View>
                <View style={[s.row, { flexWrap: 'wrap' }]}>
                  <Badge text={`${x.instock} ${t('m.stock.inStock')}`} color={C.success} />
                  {x.cheaperBy > 0 ? <Badge text={`${inr(x.cheaperBy, symbol)} cheaper`} color={C.primary} /> : null}
                  {isManager(user) ? <Badge text={`Margin ${x.marginPercent}%`} color={C.violet} /> : null}
                  {x.manufacturer ? <Text style={s.muted}>{x.manufacturer}</Text> : null}
                </View>
              </Card>
            )} />
            <Button title={t('common.close')} variant="outline" onPress={() => setSubsFor(null)} />
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function expiry(d: string | null) {
  if (!d) return null;
  const days = Math.ceil((new Date(d).getTime() - Date.now()) / 86400000);
  const txt = new Date(d).toLocaleDateString('en-IN', { month: 'short', year: '2-digit' });
  return { txt, color: days < 0 ? C.danger : days <= 30 ? C.warning : C.muted };
}

const fetchSubs = (id: string) => api<Sub[]>(`/medicines/${id}/substitutes`);
