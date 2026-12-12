import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import api from '@/api/client';
import en from './en';
import te from './te';
import hi from './hi';

export const LANGUAGES = ['en', 'te', 'hi'] as const;
export type Language = (typeof LANGUAGES)[number];

const STORAGE_KEY = 'pharma-lang';

const saved = (() => {
  try { return localStorage.getItem(STORAGE_KEY) as Language | null; } catch { return null; }
})();

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, te: { translation: te }, hi: { translation: hi } },
  lng: saved && LANGUAGES.includes(saved) ? saved : 'en',
  fallbackLng: 'en',
  interpolation: { escapeValue: false },
});

const apply = (lang: Language) => {
  i18n.changeLanguage(lang);
  document.documentElement.lang = lang;
  try { localStorage.setItem(STORAGE_KEY, lang); } catch { /* private mode */ }
};

/** Switch language now and remember it on the user's account (follows them to other devices) */
export function setLanguage(lang: Language, persist = true) {
  apply(lang);
  if (persist) api.put('/auth/language', { language: lang }).catch(() => { /* offline: local choice still applies */ });
}

/** After login / profile load, adopt the language saved on the account */
export function adoptUserLanguage(lang?: string | null) {
  if (lang && LANGUAGES.includes(lang as Language) && lang !== i18n.language) apply(lang as Language);
}

document.documentElement.lang = i18n.language;
export default i18n;
