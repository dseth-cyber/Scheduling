import React from 'react';
import { useTranslation } from 'react-i18next';
import { LANGUAGES } from '../i18n';
import { useAuth } from '../AuthContext';
import * as api from '../api';

export default function LanguageSwitcher({ variant = 'light' }) {
  const { i18n, t } = useTranslation();
  const { isAuthenticated } = useAuth();

  const handleChange = code => {
    i18n.changeLanguage(code);
    // Persist to the account (not just this browser) so it follows the user
    // to any device — only possible once they're signed in. Best-effort:
    // the UI has already switched language regardless of whether this save
    // succeeds, so a transient network error here shouldn't surface as an error.
    if (isAuthenticated) api.updateLanguage(code).catch(() => {});
  };

  return (
    <select
      className={`lang-switcher lang-switcher-${variant}`}
      aria-label={t('lang.select')}
      value={i18n.resolvedLanguage || i18n.language}
      onChange={e => handleChange(e.target.value)}
    >
      {LANGUAGES.map(l => (
        <option key={l.code} value={l.code}>{l.label}</option>
      ))}
    </select>
  );
}
