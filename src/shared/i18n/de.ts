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
    confirm: 'Bestätigen',
    back: 'Zurück',
    lock: 'Sperren',
    loading: 'Wird geladen …',
    masterPassword: 'Master-Passwort',
    entryCount: (count: number) =>
      plural(count, { one: `${number(count)} Eintrag`, other: `${number(count)} Einträge` }),
  },
  /** Key names as the keyboard labels them, for shortcuts such as "Strg+K". */
  keys: { ctrl: 'Strg', shift: 'Umschalt', click: 'Klick' },
  app: {
    loading: 'Kryptris wird geladen …',
    startFailed: 'Kryptris konnte nicht gestartet werden',
    onboardingFailed: 'Einführung konnte nicht abgeschlossen werden',
    // Sicherheitsaussage
    experimentalBanner: 'EXPERIMENTELL – nicht für echte Daten',
    lockFailed: 'Kryptris konnte nicht gesperrt werden',
    refreshFailed: 'Anzeige konnte nicht aktualisiert werden',
    settingSaveFailed: 'Einstellung konnte nicht gespeichert werden',
    backgroundActionFailed: 'Hintergrundaktion fehlgeschlagen',
    clipboardCleared: {
      title: 'Zwischenablage geleert',
      // Sicherheitsaussage
      message: 'Der von Kryptris kopierte Wert wurde entfernt.',
    },
  },
  window: {
    controls: 'Fenstersteuerung',
    minimize: 'Minimieren',
    minimizeFailed: 'Fenster konnte nicht minimiert werden',
    maximize: 'Maximieren oder wiederherstellen',
    maximizeFailed: 'Fenstergröße konnte nicht geändert werden',
    close: 'Kryptris schließen',
    closeFailed: 'Kryptris konnte nicht geschlossen werden',
  },
  ui: {
    closeDialog: 'Dialog schließen',
    closeMessage: 'Meldung schließen',
    showValue: 'Wert anzeigen',
    hideValue: 'Wert ausblenden',
    passwordStrength: (score: number, max: number) =>
      `Passwortstärke ${String(score)} von ${String(max)}`,
    actionHint: (action: string) => `Was du tun kannst: ${action}`,
  },
  viewError: {
    title: 'Diese Ansicht konnte nicht angezeigt werden.',
    hint: 'Lade die Ansicht neu. Falls der Fehler bleibt, sperre Kryptris.',
    reload: 'Ansicht neu laden',
    dialogTitle: 'Anzeigefehler',
  },
  entryTypes: {
    credential: 'Zugangsdaten',
    'secure-note': 'Sichere Notizen',
    'credit-card': 'Kreditkarten',
    identity: 'Identitäten',
    wifi: 'WLAN',
    'software-license': 'Softwarelizenzen',
    'ssh-key': 'SSH-Schlüssel',
    file: 'Dateien',
    custom: 'Sonstige',
  },
  smartViews: {
    'recently-changed': 'Kürzlich geändert',
    'without-folder': 'Ohne Ordner',
    'without-tags': 'Ohne Tags',
    'rotation-due': 'Rotation fällig',
    'without-two-factor': 'Ohne Zwei-Faktor-Schutz',
    'with-attachments': 'Mit Anhängen',
  },
  /** The four security states of rows, filters and status badges. */
  securityStates: { good: 'Sicher', info: 'Hinweis', warning: 'Warnung', critical: 'Kritisch' },
  /** The custom field types, in the order the type pickers offer them. */
  customFieldTypes: {
    text: 'Text',
    secret: 'Geheimnis',
    url: 'URL',
    number: 'Zahl',
    date: 'Datum',
    boolean: 'Ein/Aus',
  },
  settingsTabs: {
    security: 'Sicherheit',
    privacy: 'Zwischenablage & Sichtschutz',
    backup: 'Backups',
    advanced: 'Erweitert',
  },
  /** How a stored WiFi security value is shown; the stored values stay as they are (ADR 0013). */
  wifiSecurity: {
    WPA3: 'WPA3',
    WPA2: 'WPA2',
    WPA: 'WPA',
    WEP: 'WEP',
    Offen: 'Offen',
    Andere: 'Andere',
  },
  /** What of the sidebar could not be loaded, as one sentence lists it. */
  loadFailures: { folders: 'Ordner', tags: 'Tags', savedViews: 'Ansichten' },
  loadFailed: {
    folders: 'Ordner konnten nicht geladen werden',
    tags: 'Tags konnten nicht geladen werden',
    savedViews: 'Gespeicherte Ansichten konnten nicht geladen werden',
    overview: 'Sicherheit konnte nicht geprüft werden',
  },
  windowsHello: {
    disabled: {
      title: 'Windows Hello ausgeschaltet',
      // Sicherheitsaussage
      message:
        'Windows Hello entsperrt Kryptris auf diesem PC nicht mehr. Du kannst es in den Einstellungen unter „Zugang & Faktoren“ neu einrichten.',
    },
    // Sicherheitsaussage
    tooManyAttempts: (attempts: number) =>
      plural(attempts, {
        one: `Windows Hello pausiert nach ${number(attempts)} Versuch ohne Erfolg. Entsperre Kryptris einmal mit dem Master-Passwort.`,
        other: `Windows Hello pausiert nach ${number(attempts)} Versuchen ohne Erfolg. Entsperre Kryptris einmal mit dem Master-Passwort.`,
      }),
    // Sicherheitsaussage
    expired: (days: number) =>
      plural(days, {
        one: `Windows Hello pausiert, weil Kryptris seit ${number(days)} Tag nicht mit dem Master-Passwort entsperrt wurde. Entsperre Kryptris einmal mit dem Master-Passwort.`,
        other: `Windows Hello pausiert, weil Kryptris seit ${number(days)} Tagen nicht mit dem Master-Passwort entsperrt wurde. Entsperre Kryptris einmal mit dem Master-Passwort.`,
      }),
    // Sicherheitsaussage
    remoteSession: 'Über Remotedesktop ist die Entsperrung mit Windows Hello nicht möglich.',
    // Sicherheitsaussage
    unavailable:
      'Windows Hello ist auf diesem PC nicht verfügbar. Prüfe in den Windows-Einstellungen unter „Konten“ > „Anmeldeoptionen“, ob es für dein Windows-Konto eingerichtet ist.',
  },
  /** An attachment a manual backup cannot read; entry and file only for the open vault. */
  unusableAttachment: {
    inVault: (vault: string, damaged: boolean) =>
      `Ein Anhang im Tresor „${vault}“ (${damaged ? 'beschädigt' : 'fehlt'})`,
    inEntry: (file: string | null, entry: string, vault: string, damaged: boolean) =>
      `${file ?? 'Anhang'} – „${entry}“ im Tresor „${vault}“ (${damaged ? 'beschädigt' : 'fehlt'})`,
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
    generic: 'Die Aktion konnte nicht abgeschlossen werden.',
    /** A security-key prompt that failed in the browser engine, by what went wrong. */
    securityKey: {
      aborted: {
        message: 'Die Anfrage an den Sicherheitsschlüssel wurde abgebrochen.',
        action: 'Versuche es erneut.',
      },
      notAllowed: {
        message: 'Die Anfrage an den Sicherheitsschlüssel wurde abgebrochen oder ist abgelaufen.',
        action: 'Versuche es erneut und bestätige die Anfrage rechtzeitig am Sicherheitsschlüssel.',
      },
      alreadyRegistered: {
        message: 'Dieser Sicherheitsschlüssel ist bereits registriert.',
        action: 'Verwende einen anderen Sicherheitsschlüssel.',
      },
      notSupported: {
        message: 'Dieser Sicherheitsschlüssel unterstützt das nötige Verfahren nicht.',
        action: 'Verwende einen anderen Sicherheitsschlüssel.',
      },
      rejected: { message: 'Der Sicherheitsschlüssel wurde aus Sicherheitsgründen abgelehnt.' },
      failed: {
        message: 'Der Sicherheitsschlüssel konnte die Anfrage nicht verarbeiten.',
        action: 'Versuche es erneut.',
      },
    },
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
