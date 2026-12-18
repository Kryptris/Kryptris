import { de, type Messages } from './de';
import { en } from './en';

export type { LoadFailure, Messages } from './de';

/** The languages of the interface. The IPC schema builds its enum from this list. */
export const LANGUAGES = ['de', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];

const CATALOGUES: Readonly<Record<Language, Messages>> = { de, en };

/** One language per process; German until main or the renderer sets another (ADR 0013). */
let current: Language = 'de';
const listeners = new Set<() => void>();

export function getLanguage(): Language {
  return current;
}

/** Switches the language and tells every subscriber, if it changed. */
export function setLanguage(language: Language): void {
  if (language === current) return;
  current = language;
  for (const listener of [...listeners]) listener();
}

/** Calls the listener after each change; returns the function that unsubscribes it. */
export function subscribeLanguage(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The texts of the current language. Call it when the text is used, never at module load. */
export function messages(): Messages {
  return CATALOGUES[current];
}

/** The texts of one language, independent of the current one. */
export function catalogue(language: Language): Messages {
  return CATALOGUES[language];
}
