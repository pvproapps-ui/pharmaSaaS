import { useEffect } from 'react';
import { AppState } from 'react-native';
import { Stack } from 'expo-router';
import { useTranslation } from 'react-i18next';
import { flushQueue } from '@/lib/offlineQueue';
import { C } from '@/components/ui';

export default function AppLayout() {
  const { t } = useTranslation();
  // Send offline sales whenever the app comes back to the foreground
  useEffect(() => {
    flushQueue().catch(() => {});
    const sub = AppState.addEventListener('change', (st) => { if (st === 'active') flushQueue().catch(() => {}); });
    return () => sub.remove();
  }, []);

  return (
    <Stack screenOptions={{ headerTintColor: C.primary, headerTitleStyle: { fontWeight: '700' }, contentStyle: { backgroundColor: C.bg } }}>
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="scan" options={{ presentation: 'fullScreenModal', headerShown: false }} />
      <Stack.Screen name="pending" options={{ title: t('pending.title') }} />
      <Stack.Screen name="customers" options={{ title: t('m.dues.title') }} />
      <Stack.Screen name="web" options={{ title: 'PharmaSmart' }} />
    </Stack>
  );
}
