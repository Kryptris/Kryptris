import { useSyncExternalStore } from 'react';

import {
  catalogue,
  getLanguage,
  LANGUAGES,
  messages,
  setLanguage,
  subscribeLanguage,
  type Language,
  type Messages,
} from '../shared/i18n';

/** The current language; a component that reads it renders again after a switch (ADR 0013). */
export function useLanguage(): Language {
  return useSyncExternalStore(subscribeLanguage, getLanguage);
}

/** The texts of the current language. Code outside React calls messages() when it runs. */
export function useMessages(): Messages {
  useLanguage();
  return messages();
}

/** Makes a language the one of this page: every text that reads the store, and <html lang>. */
export function applyLanguage(language: Language): void {
  setLanguage(language);
  document.documentElement.lang = language;
}

/** One text in every language, joined: words a search finds whichever language is shown. */
export function inEveryLanguage(pick: (messages: Messages) => string): string {
  return LANGUAGES.map((language) => pick(catalogue(language))).join(' ');
}
