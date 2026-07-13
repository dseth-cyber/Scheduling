// src/i18n.js — i18n setup. Every UI surface in this app must route text
// through translation keys (mandate: TH/EN/ZH/JA/MY, no exceptions going
// forward — see project memory "i18n-mandate").
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import LanguageDetector from 'i18next-browser-languagedetector';

import th from './locales/th/common.json';
import en from './locales/en/common.json';
import zh from './locales/zh/common.json';
import ja from './locales/ja/common.json';
import my from './locales/my/common.json';

export const LANGUAGES = [
  { code: 'th', label: 'ไทย' },
  { code: 'en', label: 'English' },
  { code: 'zh', label: '中文' },
  { code: 'ja', label: '日本語' },
  { code: 'my', label: 'မြန်မာ' },
];

i18n
  .use(LanguageDetector)
  .use(initReactI18next)
  .init({
    resources: {
      th: { common: th },
      en: { common: en },
      zh: { common: zh },
      ja: { common: ja },
      my: { common: my },
    },
    ns: ['common'],
    defaultNS: 'common',
    fallbackLng: 'th', // Thai is the primary shop-floor language
    supportedLngs: ['th', 'en', 'zh', 'ja', 'my'],
    interpolation: { escapeValue: false },
    // Deliberately NOT using the browser's 'navigator' language — a visitor
    // whose OS/browser is set to English should still land on Thai by
    // default (the shop-floor default), not auto-switch based on their
    // device. localStorage still wins if THIS browser already picked a
    // language before; a logged-in user's saved language (from their
    // account, see AuthContext.jsx) overrides both once they sign in.
    detection: { order: ['localStorage'], caches: ['localStorage'] },
  });

export default i18n;
