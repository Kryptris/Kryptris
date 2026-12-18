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
 * Spelling is British, like the date format (en-GB): "minimise", "licence", "colour".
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
    confirm: 'Confirm',
    back: 'Back',
    lock: 'Lock',
    loading: 'Loading …',
    masterPassword: 'Master password',
    entryCount: (count: number) =>
      plural(count, { one: `${number(count)} entry`, other: `${number(count)} entries` }),
  },
  keys: { ctrl: 'Ctrl', shift: 'Shift', click: 'Click' },
  app: {
    loading: 'Loading Kryptris …',
    startFailed: 'Kryptris could not be started',
    onboardingFailed: 'Introduction could not be completed',
    // Sicherheitsaussage
    experimentalBanner: 'EXPERIMENTAL – not for real data',
    lockFailed: 'Kryptris could not be locked',
    refreshFailed: 'Display could not be refreshed',
    settingSaveFailed: 'Setting could not be saved',
    backgroundActionFailed: 'Background action failed',
    clipboardCleared: {
      title: 'Clipboard cleared',
      // Sicherheitsaussage
      message: 'The value Kryptris copied has been removed.',
    },
  },
  window: {
    controls: 'Window controls',
    minimize: 'Minimise',
    minimizeFailed: 'Window could not be minimised',
    maximize: 'Maximise or restore',
    maximizeFailed: 'Window size could not be changed',
    close: 'Close Kryptris',
    closeFailed: 'Kryptris could not be closed',
  },
  ui: {
    closeDialog: 'Close dialog',
    closeMessage: 'Close message',
    showValue: 'Show value',
    hideValue: 'Hide value',
    passwordStrength: (score: number, max: number) =>
      `Password strength ${String(score)} of ${String(max)}`,
    actionHint: (action: string) => `What you can do: ${action}`,
  },
  viewError: {
    title: 'This view could not be shown.',
    hint: 'Reload the view. If the error persists, lock Kryptris.',
    reload: 'Reload view',
    dialogTitle: 'Display error',
  },
  entryTypes: {
    credential: 'Logins',
    'secure-note': 'Secure notes',
    'credit-card': 'Credit cards',
    identity: 'Identities',
    wifi: 'Wi-Fi',
    'software-license': 'Software licences',
    'ssh-key': 'SSH keys',
    file: 'Files',
    custom: 'Other',
  },
  smartViews: {
    'recently-changed': 'Recently changed',
    'without-folder': 'Without folder',
    'without-tags': 'Without tags',
    'rotation-due': 'Rotation due',
    'without-two-factor': 'Without two-factor protection',
    'with-attachments': 'With attachments',
  },
  securityStates: { good: 'Secure', info: 'Notice', warning: 'Warning', critical: 'Critical' },
  customFieldTypes: {
    text: 'Text',
    secret: 'Secret',
    url: 'URL',
    number: 'Number',
    date: 'Date',
    boolean: 'On/Off',
  },
  settingsTabs: {
    security: 'Security',
    privacy: 'Clipboard & privacy screen',
    backup: 'Backups',
    advanced: 'Advanced',
  },
  wifiSecurity: {
    WPA3: 'WPA3',
    WPA2: 'WPA2',
    WPA: 'WPA',
    WEP: 'WEP',
    Offen: 'Open',
    Andere: 'Other',
  },
  loadFailures: { folders: 'Folders', tags: 'Tags', savedViews: 'Views' },
  loadFailed: {
    folders: 'Folders could not be loaded',
    tags: 'Tags could not be loaded',
    savedViews: 'Saved views could not be loaded',
    overview: 'Security could not be checked',
  },
  windowsHello: {
    disabled: {
      title: 'Windows Hello turned off',
      // Sicherheitsaussage
      message:
        'Windows Hello no longer unlocks Kryptris on this PC. You can set it up again in Settings under “Access & factors”.',
    },
    // Sicherheitsaussage
    tooManyAttempts: (attempts: number) =>
      plural(attempts, {
        one: `Windows Hello is paused after ${number(attempts)} unsuccessful attempt. Unlock Kryptris once with the master password.`,
        other: `Windows Hello is paused after ${number(attempts)} unsuccessful attempts. Unlock Kryptris once with the master password.`,
      }),
    // Sicherheitsaussage
    expired: (days: number) =>
      plural(days, {
        one: `Windows Hello is paused because Kryptris has not been unlocked with the master password for ${number(days)} day. Unlock Kryptris once with the master password.`,
        other: `Windows Hello is paused because Kryptris has not been unlocked with the master password for ${number(days)} days. Unlock Kryptris once with the master password.`,
      }),
    // Sicherheitsaussage
    remoteSession: 'Unlocking with Windows Hello is not possible over Remote Desktop.',
    // Sicherheitsaussage
    unavailable:
      'Windows Hello is not available on this PC. In the Windows settings, check under “Accounts” > “Sign-in options” whether it is set up for your Windows account.',
  },
  unusableAttachment: {
    inVault: (vault: string, damaged: boolean) =>
      `An attachment in the vault “${vault}” (${damaged ? 'damaged' : 'missing'})`,
    inEntry: (file: string | null, entry: string, vault: string, damaged: boolean) =>
      `${file ?? 'Attachment'} – “${entry}” in the vault “${vault}” (${damaged ? 'damaged' : 'missing'})`,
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
    generic: 'The action could not be completed.',
    securityKey: {
      aborted: {
        message: 'The request to the security key was cancelled.',
        action: 'Try again.',
      },
      notAllowed: {
        message: 'The request to the security key was cancelled or has timed out.',
        action: 'Try again and confirm the request on the security key in time.',
      },
      alreadyRegistered: {
        message: 'This security key is already registered.',
        action: 'Use a different security key.',
      },
      notSupported: {
        message: 'This security key does not support the required method.',
        action: 'Use a different security key.',
      },
      rejected: { message: 'The security key was rejected for security reasons.' },
      failed: {
        message: 'The security key could not process the request.',
        action: 'Try again.',
      },
    },
    language: {
      unavailable: 'Choosing the language is not available in this version.',
      saveFailed: {
        message: 'The language could not be saved.',
        action: 'Check that Kryptris can write to its data folder, then try again.',
      },
    },
  },
};
