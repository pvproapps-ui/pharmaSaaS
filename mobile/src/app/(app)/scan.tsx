import { useRef } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { CameraView, useCameraPermissions } from 'expo-camera';
import { MaterialIcons } from '@expo/vector-icons';
import { useTranslation } from 'react-i18next';
import { emitScan } from '@/lib/scanBus';
import { Button, s } from '@/components/ui';

/** Full-screen barcode scanner; returns the first code read to the screen that opened it */
export default function Scan() {
  const { t } = useTranslation();
  const [permission, requestPermission] = useCameraPermissions();
  const handled = useRef(false);

  if (!permission) return <View style={{ flex: 1, backgroundColor: '#000' }} />;
  if (!permission.granted) {
    return (
      <SafeAreaView style={[s.screen, { justifyContent: 'center', padding: 24, gap: 16 }]}>
        <Text style={[s.h2, { textAlign: 'center' }]}>{t('pos.scan')}</Text>
        <Button title="Allow camera" icon="photo-camera" onPress={requestPermission} />
        <Button title={t('common.close')} variant="outline" onPress={() => router.back()} />
      </SafeAreaView>
    );
  }

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      <CameraView
        style={{ flex: 1 }}
        facing="back"
        barcodeScannerSettings={{ barcodeTypes: ['ean13', 'ean8', 'upc_a', 'upc_e', 'code128', 'code39', 'qr', 'datamatrix'] }}
        onBarcodeScanned={({ data }) => {
          if (handled.current) return;
          handled.current = true;
          router.back();
          emitScan(data);
        }}
      />
      <View pointerEvents="none" style={{ position: 'absolute', left: '11%', right: '11%', top: '38%', height: '18%', borderWidth: 3, borderColor: '#34d399', borderRadius: 16 }} />
      <SafeAreaView style={{ position: 'absolute', top: 0, left: 0, right: 0 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', padding: 16 }}>
          <Text style={{ color: '#fff', fontWeight: '700', flex: 1, fontSize: 16 }}>{t('pos.scan')}</Text>
          <Pressable accessibilityLabel={t('common.close')} onPress={() => router.back()} style={{ padding: 8 }}>
            <MaterialIcons name="close" size={28} color="#fff" />
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}
