import { useCallback, useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { ExpoSpeechRecognitionModule, useSpeechRecognitionEvent } from 'expo-speech-recognition';
import { api, ApiError } from '@/lib/api';
import { enqueue } from '@/lib/offlineQueue';
import { Badge, Button, C, Card, Field, s } from '@/components/ui';

interface ParsedLine { spokenText: string; qty: number; match: { id: string; productName: string; strength: string | null; score: number } | null }
interface Saved { id?: string; offline?: boolean; lines: ParsedLine[] }
interface PendingNote { id: string; transcript: string; createdAt: string; items: { qty: number; spokenText: string; medicine: { productName: string; strength: string | null } | null }[] }

const SILENCE_MS = 2000;
const SPEECH_LANG: Record<string, string> = { en: 'en-IN', te: 'en-IN', hi: 'en-IN' }; // medicine names are spoken in English

/**
 * Voice quick-sale note: tap the mic, say "Dolo 650 10 qty and Pan 40 2".
 * Recording stops by itself after a short silence and the note is saved to
 * Pending Sales straight away — no stop or save buttons, just Undo.
 */
export default function Note() {
  const { t, i18n } = useTranslation();
  const [listening, setListening] = useState(false);
  const [live, setLive] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [recent, setRecent] = useState<PendingNote[]>([]);
  const finals = useRef<string[]>([]);
  const interim = useRef('');
  const silence = useRef<ReturnType<typeof setTimeout> | null>(null);

  const loadRecent = useCallback(async () => {
    try { setRecent((await api<PendingNote[]>('/pending-sales')).slice(-5).reverse()); } catch { /* offline */ }
  }, []);
  useFocusEffect(useCallback(() => { loadRecent(); }, [loadRecent]));

  const save = useCallback(async (text: string) => {
    const transcript = text.trim();
    if (transcript.length < 2) return;
    setBusy(true);
    setError(null);
    try {
      const lines = await api<ParsedLine[]>('/pending-sales/parse', { body: { text: transcript } });
      const note = await api<{ id: string }>('/pending-sales', {
        body: { transcript, items: lines.map((l) => ({ spokenText: l.spokenText, medicineId: l.match?.id ?? null, qty: l.qty, matchScore: l.match?.score ?? null })) },
      });
      setSaved({ id: note.id, lines });
      loadRecent();
    } catch (e) {
      if (e instanceof ApiError && e.status === 0) {
        await enqueue({ transcript });
        setSaved({ offline: true, lines: [] });
      } else {
        setError((e as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }, [loadRecent]);

  const armSilenceTimer = () => {
    if (silence.current) clearTimeout(silence.current);
    silence.current = setTimeout(() => ExpoSpeechRecognitionModule.stop(), SILENCE_MS);
  };

  useSpeechRecognitionEvent('start', () => { setListening(true); armSilenceTimer(); });
  useSpeechRecognitionEvent('result', (e) => {
    const text = e.results[0]?.transcript ?? '';
    if (e.isFinal) { finals.current.push(text); interim.current = ''; } else interim.current = text;
    setLive([...finals.current, interim.current].join(' ').trim());
    armSilenceTimer();
  });
  useSpeechRecognitionEvent('end', () => {
    if (silence.current) clearTimeout(silence.current);
    setListening(false);
    const text = [...finals.current, interim.current].join(' ').trim();
    finals.current = [];
    interim.current = '';
    if (text) save(text);
  });
  useSpeechRecognitionEvent('error', (e) => {
    if (e.error === 'no-speech' || e.error === 'speech-timeout' || e.error === 'aborted') return;
    setError(e.message || e.error);
  });

  useEffect(() => () => { if (silence.current) clearTimeout(silence.current); ExpoSpeechRecognitionModule.abort(); }, []);

  const startMic = async () => {
    if (listening) { ExpoSpeechRecognitionModule.stop(); return; }
    setError(null);
    setSaved(null);
    setLive('');
    const perm = await ExpoSpeechRecognitionModule.requestPermissionsAsync();
    if (!perm.granted) { setError('Allow microphone access in Settings to record notes'); return; }
    ExpoSpeechRecognitionModule.start({
      lang: SPEECH_LANG[i18n.language] ?? 'en-IN',
      interimResults: true,
      continuous: true,
      addsPunctuation: false,
    });
  };

  const undo = async () => {
    if (!saved?.id) return;
    try { await api(`/pending-sales/${saved.id}/discard`, { method: 'POST' }); setSaved(null); setLive(''); loadRecent(); }
    catch (e) { setError((e as Error).message); }
  };

  const name = (m: { productName: string; strength: string | null }) => `${m.productName}${m.strength ? ` ${m.strength}` : ''}`;

  return (
    <SafeAreaView style={s.screen} edges={['top']}>
      <ScrollView contentContainerStyle={{ padding: 16, gap: 16 }} keyboardShouldPersistTaps="handled">
        <Text style={s.h1}>{t('quick.title')}</Text>

        <Card style={{ alignItems: 'center', gap: 14, paddingVertical: 28 }}>
          <Pressable onPress={startMic} disabled={busy} accessibilityRole="button" accessibilityLabel={t('m.note.tap')}
            style={({ pressed }) => ({
              width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center',
              backgroundColor: listening ? C.danger : C.primary, opacity: pressed || busy ? 0.8 : 1,
              boxShadow: listening ? '0 0 0 12px rgba(220,38,38,0.18)' : '0 6px 18px rgba(79,70,229,0.35)',
            })}>
            <MaterialIcons name={listening ? 'graphic-eq' : 'mic'} size={56} color="#fff" />
          </Pressable>
          <Text style={[s.h2, { textAlign: 'center' }]}>
            {busy ? t('quick.saving') : listening ? t('m.note.listening') : t('m.note.tap')}
          </Text>
          <Text style={[s.muted, { textAlign: 'center' }]}>{t('quick.tap')}</Text>
          {live ? <Text style={{ fontSize: 17, textAlign: 'center', color: C.text }}>“{live}”</Text> : null}
        </Card>

        {saved && (
          <Card style={{ gap: 8, borderColor: saved.offline ? '#fcd34d' : '#86efac' }}>
            <View style={s.row}>
              <MaterialIcons name={saved.offline ? 'cloud-off' : 'check-circle'} size={22} color={saved.offline ? C.warning : C.success} />
              <Text style={[s.h2, { flex: 1 }]}>{saved.offline ? t('m.note.queued') : t('m.note.saved')}</Text>
              {saved.id && <Pressable onPress={undo} style={{ padding: 6 }}><Text style={{ color: C.primary, fontWeight: '700' }}>{t('quick.undo')}</Text></Pressable>}
            </View>
            {saved.lines.map((l, i) => (
              <View key={i} style={s.row}>
                <Text style={{ flex: 1 }}>{l.match ? name(l.match) : l.spokenText}</Text>
                {!l.match && <Badge text={t('quick.pickLater')} color={C.warning} />}
                <Text style={{ fontWeight: '800' }}>× {l.qty}</Text>
              </View>
            ))}
          </Card>
        )}
        {error ? <Text style={{ color: C.danger }}>{error}</Text> : null}

        <View style={[s.row, { alignItems: 'flex-end' }]}>
          <View style={{ flex: 1 }}>
            <Field label={t('m.note.type')} value={typed} onChangeText={setTyped} placeholder={t('quick.type')}
              returnKeyType="send" onSubmitEditing={() => { save(typed); setTyped(''); }} />
          </View>
          <Pressable accessibilityLabel="Send" disabled={busy || typed.trim().length < 2} onPress={() => { save(typed); setTyped(''); }}
            style={{ width: 48, height: 48, borderRadius: 12, backgroundColor: C.primary, alignItems: 'center', justifyContent: 'center', opacity: typed.trim().length < 2 ? 0.5 : 1 }}>
            <MaterialIcons name="send" size={22} color="#fff" />
          </Pressable>
        </View>

        {recent.length > 0 && (
          <View style={{ gap: 8 }}>
            <View style={s.row}>
              <Text style={[s.h2, { flex: 1 }]}>{t('m.note.recent')}</Text>
              <Pressable onPress={() => router.push('/pending')}><Text style={{ color: C.primary, fontWeight: '700' }}>{t('quick.review')} →</Text></Pressable>
            </View>
            {recent.map((n) => (
              <Card key={n.id} style={{ padding: 12, gap: 2 }}>
                <Text style={{ fontWeight: '600' }} numberOfLines={2}>
                  {n.items.map((i) => `${i.medicine ? name(i.medicine) : i.spokenText} × ${i.qty}`).join(', ')}
                </Text>
                <Text style={s.muted}>{new Date(n.createdAt).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}</Text>
              </Card>
            ))}
          </View>
        )}
        <Button title={t('nav.pendingSales')} icon="pending-actions" variant="outline" onPress={() => router.push('/pending')} />
      </ScrollView>
    </SafeAreaView>
  );
}
