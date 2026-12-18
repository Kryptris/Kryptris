/*
 * The English catalogue. One term per concept, as in the glossary of ADR 0013, which
 * tests/unit/user-copy.test.ts checks for this file:
 *
 *   Tresor = vault
 *   Eintrag, Einträge = entry, entries
 *   Master-Passwort = master password
 *   Wiederherstellungsschlüssel = recovery key
 *   Sicherheitsschlüssel = security key
 *   Direktentsperrung = key unlock
 *   Zugang & Faktoren = Access & factors
 *   sperren, entsperren = lock, unlock
 *   Papierkorb = trash
 *   Backup, wiederherstellen = backup, restore
 *   Integritätsprüfung = integrity check
 *   Datenleckliste, Datenleckabgleich = breach list, breach check
 *   Datenqualität, Dubletten = data quality, duplicates
 *   Klartextexport = unencrypted export
 *   Zwischenablage = clipboard
 *   Aktivitätsprotokoll, Fehlerprotokoll = activity log, error log
 *   Infobereich = notification area
 *   Strg = Ctrl
 *   EXPORTIEREN = EXPORT
 *   PRIVATEN SCHLÜSSEL EXPORTIEREN = EXPORT PRIVATE KEY
 *   du = you
 *
 * Windows settings are named by their English names ("Settings > Accounts > Sign-in options").
 */
import type { Messages } from './de';
import { pluralFor } from './shape';

const LOCALE = 'en-GB';
const plural = pluralFor<'one'>(LOCALE);
const number = (value: number): string => new Intl.NumberFormat(LOCALE).format(value);

export const en: Messages = {
  meta: { endonym: 'English', locale: LOCALE, chromiumLang: 'en-US' },
  common: {
    cancel: 'Cancel',
    retry: 'Try again',
    entryCount: (count: number) =>
      plural(count, { one: `${number(count)} entry`, other: `${number(count)} entries` }),
  },
  language: {
    label: 'Language',
    settingsDescription: 'The language Kryptris shows its interface in.',
    restartNote:
      'The date picker and other built-in controls switch the next time Kryptris starts.',
    changeFailed: 'Language not changed',
  },
  setup: {
    defaultVaultName: 'Private',
  },
  errors: {
    language: {
      unavailable: 'Choosing the language is not available in this version.',
      saveFailed: {
        message: 'The language could not be saved.',
        action: 'Check that Kryptris can write to its data folder, then try again.',
      },
    },
  },
};
