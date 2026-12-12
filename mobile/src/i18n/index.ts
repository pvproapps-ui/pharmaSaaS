import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import AsyncStorage from '@react-native-async-storage/async-storage';
import en from './en';
import te from './te';
import hi from './hi';
import mobile from './mobile';

export const LANGUAGES = ['en', 'te', 'hi'] as const;
export type Language = (typeof LANGUAGES)[number];
const KEY = 'pharma-lang';

// Shared web strings + app-only strings under "m"
i18n.use(initReactI18next).init({
  resources: {
    en: { translation: { ...en, m: mobile.en } },
    te: { translation: { ...te, m: mobile.te } },
    hi: { translation: { ...hi, m: mobile.hi } },
  },
  lng: 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

AsyncStorage.getItem(KEY).then((l) => { if (l && LANGUAGES.includes(l as Language)) i18n.changeLanguage(l); }).catch(() => {});

export function applyLanguage(lang?: string | null) {
  if (!lang || !LANGUAGES.includes(lang as Language)) return;
  i18n.changeLanguage(lang);
  AsyncStorage.setItem(KEY, lang).catch(() => {});
}

export default i18n;
