import { type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps, type ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { MaterialIcons } from '@expo/vector-icons';

/** Brand palette — matches the website */
export const C = {
  primary: '#4f46e5',
  violet: '#7c3aed',
  pink: '#db2777',
  bg: '#f5f6ff',
  card: '#ffffff',
  text: '#111827',
  muted: '#6b7280',
  border: '#e5e7eb',
  danger: '#dc2626',
  success: '#059669',
  warning: '#d97706',
};

export const GRADIENTS: [string, string][] = [
  ['#1565C0', '#42A5F5'], ['#2E7D32', '#66BB6A'], ['#4527A0', '#7C4DFF'], ['#00695C', '#26A69A'],
  ['#AD1457', '#F06292'], ['#E65100', '#FFA726'], ['#0277BD', '#29B6F6'], ['#B71C1C', '#EF5350'],
];

export const inr = (n: number | string | null | undefined, symbol = '₹') =>
  `${symbol}${Number(n ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export function Card({ children, style }: { children: ReactNode; style?: ViewStyle }) {
  return <View style={[s.card, style]}>{children}</View>;
}

export function GradientTile({ index, label, value, sub }: { index: number; label: string; value: string; sub?: string }) {
  const [a, b] = GRADIENTS[index % GRADIENTS.length];
  return (
    <LinearGradient colors={[a, b]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={s.tile}>
      <View style={s.tileBubble} />
      <Text style={s.tileLabel} numberOfLines={2}>{label}</Text>
      <Text style={s.tileValue} numberOfLines={1} adjustsFontSizeToFit>{value}</Text>
      {sub ? <Text style={s.tileSub} numberOfLines={1}>{sub}</Text> : null}
    </LinearGradient>
  );
}

export function Button({ title, onPress, icon, variant = 'primary', loading, disabled, style }: {
  title: string; onPress: () => void; icon?: keyof typeof MaterialIcons.glyphMap; variant?: 'primary' | 'outline' | 'danger' | 'whatsapp';
  loading?: boolean; disabled?: boolean; style?: ViewStyle;
}) {
  const filled = variant !== 'outline';
  const bg = variant === 'danger' ? C.danger : variant === 'whatsapp' ? '#16a34a' : C.primary;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      onPress={onPress}
      disabled={disabled || loading}
      style={({ pressed }) => [
        s.btn,
        filled ? { backgroundColor: bg } : { borderWidth: 1.5, borderColor: C.border, backgroundColor: C.card },
        (disabled || loading) && { opacity: 0.5 },
        pressed && { opacity: 0.85 },
        style,
      ]}>
      {loading ? <ActivityIndicator color={filled ? '#fff' : C.primary} /> : icon ? <MaterialIcons name={icon} size={20} color={filled ? '#fff' : C.text} /> : null}
      <Text style={[s.btnText, { color: filled ? '#fff' : C.text }]}>{title}</Text>
    </Pressable>
  );
}

export function Field(props: TextInputProps & { label?: string }) {
  return (
    <View style={{ gap: 6 }}>
      {props.label ? <Text style={s.label}>{props.label}</Text> : null}
      <TextInput placeholderTextColor="#9ca3af" {...props} style={[s.input, props.style]} />
    </View>
  );
}

export function Badge({ text, color = C.primary }: { text: string; color?: string }) {
  return <Text style={[s.badge, { color, backgroundColor: `${color}1A` }]}>{text}</Text>;
}

export function Empty({ icon, text }: { icon: keyof typeof MaterialIcons.glyphMap; text: string }) {
  return (
    <View style={{ alignItems: 'center', padding: 32, gap: 8 }}>
      <MaterialIcons name={icon} size={40} color="#c7c9d1" />
      <Text style={{ color: C.muted, textAlign: 'center' }}>{text}</Text>
    </View>
  );
}

export const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: C.bg },
  card: { backgroundColor: C.card, borderRadius: 18, padding: 16, borderWidth: 1, borderColor: C.border },
  tile: { flex: 1, minHeight: 104, borderRadius: 18, padding: 14, overflow: 'hidden', justifyContent: 'space-between' },
  tileBubble: { position: 'absolute', right: -22, top: -22, width: 80, height: 80, borderRadius: 40, backgroundColor: 'rgba(255,255,255,0.13)' },
  tileLabel: { color: 'rgba(255,255,255,0.9)', fontSize: 12, fontWeight: '700' },
  tileValue: { color: '#fff', fontSize: 22, fontWeight: '800' },
  tileSub: { color: 'rgba(255,255,255,0.8)', fontSize: 11 },
  btn: { minHeight: 50, borderRadius: 14, paddingHorizontal: 18, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  btnText: { fontSize: 16, fontWeight: '700' },
  label: { fontSize: 13, fontWeight: '600', color: C.text },
  input: { minHeight: 48, borderRadius: 12, borderWidth: 1.5, borderColor: C.border, backgroundColor: '#fff', paddingHorizontal: 14, fontSize: 15, color: C.text },
  badge: { alignSelf: 'flex-start', fontSize: 11, fontWeight: '700', paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, overflow: 'hidden' },
  h1: { fontSize: 22, fontWeight: '800', color: C.text },
  h2: { fontSize: 16, fontWeight: '700', color: C.text },
  muted: { color: C.muted, fontSize: 13 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10 },
});
