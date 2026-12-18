import { type CatalogueTree, pluralFor, type Shape } from './shape';

const LOCALE = 'de-DE';
const plural = pluralFor<'one'>(LOCALE);
const number = (value: number): string => new Intl.NumberFormat(LOCALE).format(value);

/** The German catalogue. It defines the keys and parameters every other language must have. */
export const de = {
  meta: { endonym: 'Deutsch', locale: LOCALE, chromiumLang: 'de' },
  common: {
    cancel: 'Abbrechen',
    retry: 'Erneut versuchen',
    entryCount: (count: number) =>
      plural(count, { one: `${number(count)} Eintrag`, other: `${number(count)} Einträge` }),
  },
  language: {
    label: 'Sprache',
    settingsDescription: 'Die Sprache, in der Kryptris seine Oberfläche anzeigt.',
    restartNote:
      'Die Datumsauswahl und andere eingebaute Steuerelemente wechseln erst beim nächsten Start von Kryptris.',
    changeFailed: 'Sprache nicht geändert',
  },
  setup: {
    defaultVaultName: 'Privat',
  },
  errors: {
    language: {
      unavailable: 'Die Sprachauswahl ist in dieser Version nicht verfügbar.',
      saveFailed: {
        message: 'Die Sprache konnte nicht gespeichert werden.',
        action: 'Prüfe, ob Kryptris in seinen Datenordner schreiben darf, und versuche es erneut.',
      },
    },
  },
} as const satisfies CatalogueTree;

export type Messages = Shape<typeof de>;
