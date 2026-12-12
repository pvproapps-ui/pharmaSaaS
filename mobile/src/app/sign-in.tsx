import { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useSession } from '@/lib/session';
import { applyLanguage, LANGUAGES } from '@/i18n';
import { Button, C, Field, s } from '@/components/ui';

export default function SignIn() {
  const { t, i18n } = useTranslation();
  const { signIn } = useSession();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      await signIn(email.trim(), password);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={[s.screen, { backgroundColor: '#fff' }]}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={{ padding: 24, gap: 18, flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 8 }}>
            {LANGUAGES.map((l) => (
              <Pressable key={l} onPress={() => applyLanguage(l)} accessibilityRole="button"
                style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: i18n.language === l ? C.primary : C.border, backgroundColor: i18n.language === l ? '#eef2ff' : '#fff' }}>
                <Text style={{ color: i18n.language === l ? C.primary : C.muted, fontWeight: '600' }}>{t(`lang.${l}`)}</Text>
              </Pressable>
            ))}
          </View>
          <Image source={require('@/../assets/images/pharmasmart-logo.png')} style={{ width: 240, height: 135, alignSelf: 'center' }} resizeMode="contain" />
          <Text style={[s.h1, { textAlign: 'center' }]}>{t('m.signInTitle')}</Text>
          <Field label={t('m.email')} value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" textContentType="emailAddress" />
          <Field label={t('m.password')} value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" textContentType="password" onSubmitEditing={submit} />
          {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}
          <Button title={busy ? t('m.signingIn') : t('m.signIn')} onPress={submit} loading={busy} disabled={!email || !password} />
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
