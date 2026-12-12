import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { useTranslation } from 'react-i18next';
import { C } from '@/components/ui';
import { isAdmin, useSession } from '@/lib/session';

export default function TabsLayout() {
  const { t } = useTranslation();
  const { user } = useSession();
  return (
    <NativeTabs backgroundColor="#ffffff" indicatorColor="#e0e7ff" labelStyle={{ selected: { color: C.primary } }}>
      <NativeTabs.Trigger name="home">
        <NativeTabs.Trigger.Icon md="home" />
        <NativeTabs.Trigger.Label>{t('nav.home')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="sell">
        <NativeTabs.Trigger.Icon md="point_of_sale" />
        <NativeTabs.Trigger.Label>{t('nav.sell')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      {/* Voice notes go to Pending Sales, which only branch admins can use */}
      <NativeTabs.Trigger name="note" hidden={!isAdmin(user)}>
        <NativeTabs.Trigger.Icon md="mic" />
        <NativeTabs.Trigger.Label>{t('m.home.note')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="stock">
        <NativeTabs.Trigger.Icon md="medication" />
        <NativeTabs.Trigger.Label>{t('nav.stock')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="more">
        <NativeTabs.Trigger.Icon md="menu" />
        <NativeTabs.Trigger.Label>{t('nav.more')}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
