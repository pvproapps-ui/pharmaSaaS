import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, BackHandler, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import { useTranslation } from 'react-i18next';
import { loadTokens, saveTokens, WEB_URL } from '@/lib/api';
import { useSession } from '@/lib/session';
import { C } from '@/components/ui';

/**
 * The full website (reports, purchases, settings…) inside the app, already
 * signed in. The site rotates refresh tokens, so whatever it ends up holding
 * is copied back to the app — otherwise the app's own session would break.
 */
export default function Web() {
  const { path } = useLocalSearchParams<{ path?: string }>();
  const { i18n } = useTranslation();
  const { user } = useSession();
  const [script, setScript] = useState<string | null>(null);
  const web = useRef<WebView>(null);
  const canGoBack = useRef(false);

  useEffect(() => {
    loadTokens().then(({ accessToken, refreshToken }) => {
      const auth = JSON.stringify({ state: { user, accessToken, refreshToken }, version: 0 });
      setScript(`
        try {
          localStorage.setItem('pharma-auth', ${JSON.stringify(auth)});
          localStorage.setItem('pharma-lang', ${JSON.stringify(i18n.language)});
        } catch (e) {}
        (function () {
          var last = null;
          setInterval(function () {
            try {
              var raw = localStorage.getItem('pharma-auth');
              if (raw && raw !== last) { last = raw; window.ReactNativeWebView.postMessage(raw); }
            } catch (e) {}
          }, 1500);
        })();
        true;
      `);
    });
    // Only on open: later token changes come back from the page itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack.current) { web.current?.goBack(); return true; }
      return false;
    });
    return () => sub.remove();
  }, []);

  const onMessage = async (e: WebViewMessageEvent) => {
    try {
      const st = JSON.parse(e.nativeEvent.data)?.state;
      if (st?.accessToken && st?.refreshToken) {
        const cur = await loadTokens();
        if (cur.refreshToken !== st.refreshToken) await saveTokens(st.accessToken, st.refreshToken);
      }
    } catch { /* not ours */ }
  };

  if (!script) return <ActivityIndicator style={{ flex: 1 }} color={C.primary} />;
  const start = path?.startsWith('/') ? path : '/dashboard';

  return (
    <View style={{ flex: 1 }}>
      <WebView
        ref={web}
        source={{ uri: `${WEB_URL}${start}` }}
        injectedJavaScriptBeforeContentLoaded={script}
        onMessage={onMessage}
        onNavigationStateChange={(n) => { canGoBack.current = n.canGoBack; }}
        startInLoadingState
        renderLoading={() => <ActivityIndicator style={{ position: 'absolute', top: '45%', alignSelf: 'center' }} color={C.primary} />}
        setSupportMultipleWindows={false}
        allowsBackForwardNavigationGestures
        pullToRefreshEnabled
      />
    </View>
  );
}
