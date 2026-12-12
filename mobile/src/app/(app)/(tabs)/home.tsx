import { useCallback, useState } from 'react';
import { Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api';
import { isAdmin, useSession } from '@/lib/session';
import { C, Card, GradientTile, inr, s } from '@/components/ui';

interface Dash { kpis?: Record<string, number>; shortStockMedicines?: unknown[]; expiringSoonMedicines?: unknown[] }

export default function Home() {
  const { t } = useTranslation();
  const { user } = useSession();
  const symbol = user?.branch?.symbol || '₹';
  const [data, setData] = useState<Dash | null>(null);
  const [pending, setPending] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setError(null);
      const [d, p] = await Promise.all([
        api<Dash>('/dashboard'),
        isAdmin(user) ? api<{ count: number }>('/pending-sales/count') : Promise.resolve({ count: 0 }),
      ]);
      setData(d);
      setPending(p.count);
    } catch (e) {
      setError((e as Error).message);
    }
  }, [user]);

  useFocusEffect(useCallback(() => { load(); }, [load]));

  const k = data?.kpis ?? {};
  const low = data?.shortStockMedicines?.length ?? 0;
  const expiring = data?.expiringSoonMedicines?.length ?? 0;
  const actions: { icon: keyof typeof MaterialIcons.glyphMap; label: string; go: () => void }[] = [
    { icon: 'point-of-sale', label: t('m.home.sell'), go: () => router.navigate('/sell') },
    ...(isAdmin(user) ? [{ icon: 'mic' as const, label: t('m.home.note'), go: () => router.navigate('/note') }] : []),
    { icon: 'medication', label: t('m.home.stock'), go: () => router.navigate('/stock') },
    { icon: 'account-balance-wallet', label: t('m.home.dues'), go: () => router.push('/customers') },
  ];

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={async () => { setRefreshing(true); await load(); setRefreshing(false); }} />}>
        <View>
          <Text style={s.muted}>{t('m.home.greeting')}, {user?.name}</Text>
          <Text style={s.h1}>{user?.branch?.name ?? 'PharmaSmart'}</Text>
        </View>
        {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}

        {pending > 0 && (
          <Pressable onPress={() => router.push('/pending')} accessibilityRole="button">
            <Card style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderColor: '#fcd34d', backgroundColor: '#fffbeb' }}>
              <MaterialIcons name="pending-actions" size={26} color={C.warning} />
              <Text style={[s.h2, { flex: 1 }]}>{pending} {t('m.home.pending')}</Text>
              <Text style={{ color: C.primary, fontWeight: '700' }}>{t('m.home.review')} ›</Text>
            </Card>
          </Pressable>
        )}

        <View style={{ flexDirection: 'row', gap: 12 }}>
          <GradientTile index={0} label={t('dash.todaysSales')} value={inr(k.todaySalesAmount, symbol)} sub={`${t('dash.transactions')}: ${k.todaySalesCount ?? 0}`} />
          <GradientTile index={1} label={t('dash.cashCollected')} value={inr(k.todayPaidAmount, symbol)} sub={`${t('dash.due')}: ${inr(k.todayDueAmount, symbol)}`} />
        </View>
        <View style={{ flexDirection: 'row', gap: 12 }}>
          <GradientTile index={2} label={t('dash.monthSales')} value={inr(k.monthSalesAmount, symbol)} sub={`${t('dash.invoices')}: ${k.monthSalesCount ?? 0}`} />
          <GradientTile index={7} label={t('dash.stockAlerts')} value={String(low + expiring)} sub={`${t('dash.lowStock')}: ${low} · ${t('dash.expiringSoon')}: ${expiring}`} />
        </View>

        <Text style={s.h2}>{t('m.home.quick')}</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
          {actions.map((a) => (
            <Pressable key={a.label} onPress={a.go} accessibilityRole="button" style={({ pressed }) => [{ width: '47%', opacity: pressed ? 0.8 : 1 }]}>
              <Card style={{ alignItems: 'center', gap: 8, paddingVertical: 20 }}>
                <MaterialIcons name={a.icon} size={30} color={C.primary} />
                <Text style={{ fontWeight: '700', color: C.text, textAlign: 'center' }}>{a.label}</Text>
              </Card>
            </Pressable>
          ))}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}
