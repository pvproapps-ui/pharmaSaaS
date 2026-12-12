import { useEffect, useState } from 'react';
import { Alert, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import Constants from 'expo-constants';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { api } from '@/lib/api';
import { applyLanguage, LANGUAGES } from '@/i18n';
import { flushQueue, onQueueChange } from '@/lib/offlineQueue';
import { isAdmin, useSession } from '@/lib/session';
import { C, Card, s } from '@/components/ui';

const LANG_NAMES: Record<string, string> = { en: 'English', te: 'తెలుగు', hi: 'हिन्दी' };

function Row({ icon, title, sub, onPress, danger }: { icon: keyof typeof MaterialIcons.glyphMap; title: string; sub?: string; onPress: () => void; danger?: boolean }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [s.row, { paddingVertical: 14, opacity: pressed ? 0.6 : 1 }]}>
      <MaterialIcons name={icon} size={24} color={danger ? C.danger : C.primary} />
      <View style={{ flex: 1 }}>
        <Text style={[s.h2, danger && { color: C.danger }]}>{title}</Text>
        {sub ? <Text style={s.muted}>{sub}</Text> : null}
      </View>
      {!danger && <MaterialIcons name="chevron-right" size={22} color={C.muted} />}
    </Pressable>
  );
}

export default function More() {
  const { t, i18n } = useTranslation();
  const { user, signOut } = useSession();
  const [queued, setQueued] = useState(0);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => onQueueChange(setQueued), []);

  const pickLanguage = (lang: string) => {
    applyLanguage(lang);
    api('/auth/language', { method: 'PUT', body: { language: lang } }).catch(() => { /* offline: local choice still applies */ });
  };

  const sync = async () => {
    setSyncing(true);
    try { await flushQueue(); } finally { setSyncing(false); }
  };

  const logout = () => Alert.alert(t('m.more.logout'), user?.email ?? '', [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('m.more.logout'), style: 'destructive', onPress: () => { signOut(); } },
  ]);

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 14 }}>
        <Card style={{ gap: 2 }}>
          <Text style={s.h1}>{user?.name}</Text>
          <Text style={s.muted}>{user?.email}</Text>
          <Text style={s.muted}>{user?.branch?.name} · {user?.role.replace('_', ' ').toLowerCase()}</Text>
        </Card>

        <Card style={{ gap: 10 }}>
          <Text style={s.label}>{t('m.more.language')}</Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {LANGUAGES.map((l) => (
              <Pressable key={l} onPress={() => pickLanguage(l)}
                style={{ flex: 1, paddingVertical: 10, borderRadius: 12, alignItems: 'center', borderWidth: 2, borderColor: i18n.language === l ? C.primary : C.border, backgroundColor: i18n.language === l ? '#eef2ff' : '#fff' }}>
                <Text style={{ fontWeight: '700', color: i18n.language === l ? C.primary : C.text }}>{LANG_NAMES[l]}</Text>
              </Pressable>
            ))}
          </View>
        </Card>

        {queued > 0 && (
          <Card style={{ borderColor: '#fcd34d' }}>
            <Row icon="cloud-upload" title={`${queued} ${t('m.more.offlineQueue')}`} sub={syncing ? t('common.loading') : t('m.more.syncNow')} onPress={sync} />
          </Card>
        )}

        <Card style={{ paddingVertical: 4 }}>
          {isAdmin(user) && <Row icon="pending-actions" title={t('m.more.pending')} onPress={() => router.push('/pending')} />}
          <Row icon="account-balance-wallet" title={t('m.more.customers')} onPress={() => router.push('/customers')} />
          <Row icon="open-in-browser" title={t('m.more.website')} onPress={() => router.push('/web')} />
        </Card>

        <Card style={{ paddingVertical: 4 }}>
          <Row icon="logout" title={t('m.more.logout')} onPress={logout} danger />
        </Card>
        <Text style={[s.muted, { textAlign: 'center' }]}>PharmaSmart · {t('m.more.version')} {Constants.expoConfig?.version}</Text>
      </ScrollView>
    </SafeAreaView>
  );
}
