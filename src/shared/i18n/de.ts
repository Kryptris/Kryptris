import { type CatalogueTree, listFor, pluralFor, type Shape } from './shape';

const LOCALE = 'de-DE';
const plural = pluralFor<'one'>(LOCALE);
const number = (value: number): string => new Intl.NumberFormat(LOCALE).format(value);
/** "Ordner, Tags und Ansichten". */
const listOf = listFor(LOCALE);

/** What of the sidebar's own data could not be loaded. */
export type LoadFailure = 'folders' | 'tags' | 'savedViews';
const LOAD_FAILURE_NAMES: Readonly<Record<LoadFailure, string>> = {
  folders: 'Ordner',
  tags: 'Tags',
  savedViews: 'Ansichten',
};

/** A character set of the password generator, named in its errors. */
export type GeneratorCharacterGroup = 'uppercase' | 'lowercase' | 'numbers' | 'symbols';
/** The generator's errors have always spelt "Grossbuchstaben" this way. */
const GENERATOR_GROUP_NAMES: Readonly<Record<GeneratorCharacterGroup, string>> = {
  uppercase: 'Grossbuchstaben',
  lowercase: 'Kleinbuchstaben',
  numbers: 'Zahlen',
  symbols: 'Sonderzeichen',
};

/** How an unlock whose code step ended starts again: with the master password, or as a whole. */
export type UnlockRestart = 'password' | 'unlock';
const UNLOCK_RESTART_HINTS: Readonly<Record<UnlockRestart, string>> = {
  password: 'Gib das Master-Passwort erneut ein.',
  unlock: 'Entsperre Kryptris erneut.',
};

/** An Argon2id parameter that key derivation checks. */
export type Argon2Parameter = 'memory' | 'iterations' | 'parallelism';
const ARGON2_PARAMETER_NAMES: Readonly<Record<Argon2Parameter, string>> = {
  memory: 'Der Argon2id-Speicherbedarf',
  iterations: 'Die Argon2id-Iterationszahl',
  parallelism: 'Die Argon2id-Parallelität',
};

/** A collection of an entry that merging duplicates combines, named in its errors. */
export type MergeCollection = 'customFields' | 'addresses' | 'attachments';
const MERGE_COLLECTION_NAMES: Readonly<Record<MergeCollection, string>> = {
  customFields: 'Eigene Felder',
  addresses: 'Adressen',
  attachments: 'Anhänge',
};

/** A stored file format, named in the errors about its format version. */
export type FormatName =
  | 'vaultContent'
  | 'profile'
  | 'container'
  | 'attachment'
  | 'attachmentHeader'
  | 'attachmentFooter'
  | 'auditLog';
const FORMAT_NAMES: Readonly<Record<FormatName, string>> = {
  vaultContent: 'Kryptris-Tresorinhalt',
  profile: 'Kryptris-Profil',
  container: 'Kryptris-Container',
  attachment: 'Kryptris-Anhang',
  attachmentHeader: 'Kryptris-Anhangsheader',
  attachmentFooter: 'Kryptris-Anhangsabschluss',
  auditLog: 'Kryptris-Aktivitätsprotokoll',
};

/** A technical identifier that becomes part of a file path, named in the error that refuses it. */
export type IdentifierLabel =
  | 'id'
  | 'profileId'
  | 'keyId'
  | 'vaultId'
  | 'sourceVaultId'
  | 'targetVaultId'
  | 'entryId'
  | 'folderId'
  | 'attachmentId'
  | 'sourceAttachmentId'
  | 'targetAttachmentId';
const IDENTIFIER_LABELS: Readonly<Record<IdentifierLabel, string>> = {
  id: 'ID',
  profileId: 'Profil-ID',
  keyId: 'Schlüssel-ID',
  vaultId: 'Tresor-ID',
  sourceVaultId: 'Quell-Tresor-ID',
  targetVaultId: 'Ziel-Tresor-ID',
  entryId: 'Eintrags-ID',
  folderId: 'Ordner-ID',
  attachmentId: 'Anhangs-ID',
  sourceAttachmentId: 'Quell-Anhangs-ID',
  targetAttachmentId: 'Ziel-Anhangs-ID',
};

/** How a file transaction ended: its changes kept, or undone. */
export type TransactionOutcome = 'committed' | 'rolled-back';
const TRANSACTION_OUTCOME_NAMES: Readonly<Record<TransactionOutcome, string>> = {
  committed: 'Commit',
  'rolled-back': 'Rollback',
};
/** A value of an imported record that the stored entry limits, named when the record is refused. */
export type ImportLimitedField =
  | 'note'
  | 'customFieldValue'
  | 'username'
  | 'password'
  | 'website'
  | 'cardName'
  | 'cardholder'
  | 'cardNumber'
  | 'cvc'
  | 'pin'
  | 'issuer'
  | 'cardType'
  | 'salutation'
  | 'firstName'
  | 'middleName'
  | 'lastName'
  | 'email'
  | 'phone'
  | 'passportNumber'
  | 'taxNumber';
const IMPORT_LIMITED_FIELD_NAMES: Readonly<Record<ImportLimitedField, string>> = {
  note: 'Die Notiz',
  customFieldValue: 'Der Wert eines Zusatzfelds',
  username: 'Der Benutzername',
  password: 'Das Passwort',
  website: 'Eine Webseite',
  cardName: 'Der Kartenname',
  cardholder: 'Der Karteninhaber',
  cardNumber: 'Die Kartennummer',
  cvc: 'Die Prüfnummer',
  pin: 'Die PIN',
  issuer: 'Der Kartenaussteller',
  cardType: 'Der Kartentyp',
  salutation: 'Die Anrede',
  firstName: 'Der Vorname',
  middleName: 'Der zweite Vorname',
  lastName: 'Der Nachname',
  email: 'Eine E-Mail-Adresse',
  phone: 'Eine Telefonnummer',
  passportNumber: 'Die Passnummer',
  taxNumber: 'Die Steuernummer',
};
/** Where to choose the Proton Pass archive: the source as the import view names it. */
const PROTON_ARCHIVE_SOURCE = '„Proton Pass · ZIP- oder JSON-Export“';

/** What to do when other programs hold Kryptris files (the start of the sentence differs). */
const CLOSE_LOCKING_PROGRAMS =
  'Schließe Programme, die Kryptris-Dateien sperren (z. B. Virenscanner, OneDrive),';

/** What the user can do about a vault whose file is missing or damaged. */
const UNAVAILABLE_VAULT_ACTION =
  'Stelle den Tresor aus einem geprüften Backup wieder her oder öffne die Integritätsprüfung unter „Sicherheit“.';
/** The name of such a vault in the vault list, quoted by the action of a check over all vaults. */
const UNREADABLE_VAULT_NAME = 'Tresor nicht lesbar';
const UNAVAILABLE_VAULT_IN_LIST_ACTION = `Der Tresor erscheint in der Tresorliste als „${UNREADABLE_VAULT_NAME}“. Stelle ihn aus einem geprüften Backup wieder her.`;
const STARTUP_PROBLEM_ACTION =
  'Stelle ein geprüftes Backup wieder her. Kryptris hat die vorhandenen Dateien nicht verändert.';
/** What to do about a file in a data folder that belongs to no vault or entry. */
const INTEGRITY_CHECK_ACTION =
  'Öffne die Integritätsprüfung unter „Sicherheit“ oder stelle ein geprüftes Backup wieder her.';
/** A file format Kryptris refuses: it has left the file as it was. */
const FILE_UNCHANGED = 'Die Datei wurde nicht verändert.';
const NEWER_VERSION_ACTION =
  'Öffne diese Daten mit einer neueren Kryptris-Version. Die Datei wurde nicht verändert.';
/** After an unexpected failure that the user may simply repeat. */
const TRY_ACTION_AGAIN = 'Versuche die Aktion erneut.';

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
    recoveryKey: 'Wiederherstellungsschlüssel',
    restoreBackup: 'Backup wiederherstellen',
    save: 'Speichern',
    undo: 'Rückgängig',
    import: 'Importieren',
    colour: 'Farbe',
    /** The accessible name of a colour swatch, such as "Farbe #25d2c8". */
    colourValue: (value: string) => `Farbe ${value}`,
    renameItem: (name: string) => `${name} umbenennen`,
    editItem: (name: string) => `${name} bearbeiten`,
    deleteItem: (name: string) => `${name} löschen`,
    removeItem: (name: string) => `${name} entfernen`,
    folder: 'Ordner',
    noFolder: 'Ohne Ordner',
    copyFailed: 'Kopieren fehlgeschlagen',
    refresh: 'Aktualisieren',
    /** A bare count outside a sentence, such as a badge; German shows it unformatted, as it always has. */
    figure: (value: number) => String(value),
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
  /** The subtitle of a listed entry whose own data gives none, by type (set by main). */
  entrySubtitles: {
    credential: 'Zugangsdaten',
    'secure-note': 'Sichere Notiz',
    'credit-card': 'Kreditkarte',
    identity: 'Identität',
    wifi: 'WLAN',
    'software-license': 'Softwarelizenz',
    'ssh-key': 'SSH-Schlüssel',
    file: 'Datei',
    custom: 'Sonstiger Eintrag',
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
  /** The one sentence naming what of the sidebar could not be loaded, in the sidebar's order. */
  loadFailures: (failures: readonly LoadFailure[]) =>
    `${listOf(failures.map((failure) => LOAD_FAILURE_NAMES[failure]))} konnten nicht geladen werden.`,
  loadFailed: {
    folders: 'Ordner konnten nicht geladen werden',
    tags: 'Tags konnten nicht geladen werden',
    savedViews: 'Gespeicherte Ansichten konnten nicht geladen werden',
    overview: 'Sicherheit konnte nicht geprüft werden',
  },
  /**
   * Why Windows Hello is off or paused. Main's refusals in quick-unlock-service.ts say the same
   * and take these keys when main moves into the catalogues (phase C).
   */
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
    title: 'Dein sicherer, lokaler Tresor',
    // Sicherheitsaussage
    lead: 'Richte ein lokales Profil ein. Deine Daten verlassen dieses Gerät nicht.',
    formLabel: 'Kryptris-Profil einrichten',
    vaultName: 'Name des ersten Tresors',
    // Sicherheitsaussage
    passwordHint: (minimum: number) =>
      `Mindestens ${number(minimum)} Zeichen. Eine lange Passphrase ist leichter zu merken.`,
    repeatPassword: 'Master-Passwort wiederholen',
    createRecovery: 'Wiederherstellungsschlüssel erzeugen',
    // Sicherheitsaussage
    createRecoveryHint: 'Empfohlen. Er wird nur einmal vollständig angezeigt.',
    // Sicherheitsaussage
    noBackdoor: 'Keine Hintertür: Bewahre Master-Passwort und Schlüssel sicher auf.',
    submit: 'Profil sicher einrichten',
    /** {restore} is the button that opens the restore dialog. */
    restoreHint: 'Du hast bereits ein verschlüsseltes Backup? {restore}',
    passwordsDiffer: 'Die beiden Passwörter stimmen nicht überein.',
    // Sicherheitsaussage
    tooShort: (minimum: number) =>
      `Verwende mindestens ${number(minimum)} Zeichen für dein Master-Passwort.`,
    ready: 'Kryptris ist bereit',
    // Sicherheitsaussage
    vaultCreated: 'Dein erster Tresor wurde sicher angelegt.',
    recoveryConfirmed: 'Wiederherstellungsschlüssel bestätigt.',
    /** The recovery key, shown once while the profile is set up. */
    recovery: {
      title: 'Wiederherstellungsschlüssel sichern',
      // Sicherheitsaussage
      lead: 'Dieser Schlüssel ist der einzige zweite Zugang zu deinen Daten. Kryptris speichert ihn niemals im Klartext.',
      keepTitle: 'Jetzt sicher aufbewahren',
      // Sicherheitsaussage
      keepHint:
        'Drucke den Schlüssel aus oder schreibe ihn vollständig ab. Ein Foto auf demselben Gerät ist kein verlässliches Backup.',
      print: 'Schlüssel drucken',
      confirmTitle: 'Ausgewählte Gruppen bestätigen',
      group: (position: number) => `Gruppe ${number(position)}`,
      submit: 'Schlüssel bestätigen und Kryptris öffnen',
      missingGroups: 'Bestätige alle angeforderten Gruppen des Wiederherstellungsschlüssels.',
    },
  },
  /** Startup found local data it cannot open. */
  damaged: {
    profile: 'Das lokale Profil ist beschädigt.',
    interrupted: 'Eine unterbrochene Dateiänderung lässt sich nicht abschließen.',
    // Sicherheitsaussage
    lead: 'Kryptris kann deine Daten so nicht öffnen. Ein geprüftes Backup ersetzt die lokalen Daten vollständig.',
    // Sicherheitsaussage
    notice:
      'Kryptris hat nichts gelöscht oder überschrieben. Ohne Backup: Kopiere den Kryptris-Datenordner an einen sicheren Ort, bevor du etwas daran änderst.',
  },
  unlock: {
    /** The heading of each step of the unlock. */
    titles: {
      password: 'Willkommen zurück',
      totp: 'Zusätzlichen Code eingeben',
      'security-key': 'Sicherheitsschlüssel verwenden',
      'key-unlock': 'Mit Sicherheitsschlüssel entsperren',
      hello: 'Mit Windows Hello entsperren',
      recovery: 'Profil wiederherstellen',
    },
    leads: {
      password: 'Entsperre Kryptris mit deinem Master-Passwort.',
      totp: 'Öffne deine TOTP-App und bestätige den aktuellen Code.',
      'security-key': 'Verbinde deinen registrierten Schlüssel und bestätige die Windows-Abfrage.',
      // Sicherheitsaussage
      'key-unlock':
        'Verbinde deinen Sicherheitsschlüssel und bestätige mit seiner PIN (oder seinem Fingerabdruck) und einer Berührung. Das Master-Passwort brauchst du dafür nicht.',
      // Sicherheitsaussage
      hello:
        'Bestätige die Abfrage von Windows Hello mit Gesicht, Fingerabdruck oder deiner Windows-PIN. Einen eingerichteten Authenticator-Code oder Sicherheitsschlüssel fragt Kryptris danach weiter ab.',
      // Sicherheitsaussage
      recovery:
        'Der Wiederherstellungsschlüssel ersetzt das bisherige Master-Passwort und entfernt zusätzliche Faktoren.',
    },
    // Sicherheitsaussage
    restoreRolledBack:
      'Die letzte Wiederherstellung wurde zurückgenommen, weil die wiederhergestellten Daten nicht vollständig geprüft werden konnten.',
    submit: 'Kryptris entsperren',
    submitting: 'Wird entsperrt …',
    slow: 'Die Schlüsselableitung dauert länger als üblich …',
    withMasterPassword: 'Mit Master-Passwort entsperren',
    useRecoveryKey: 'Wiederherstellungsschlüssel verwenden',
    unlocked: 'Tresor entsperrt',
    securityKeyNotConfirmed: 'Der Sicherheitsschlüssel konnte nicht bestätigt werden.',
    securityKeyConfirmed: 'Sicherheitsschlüssel bestätigt',
    totp: {
      label: '6- oder 8-stelliger TOTP-Code',
      // Sicherheitsaussage
      noticeTitle: 'Lokale Zusatzsperre',
      // Sicherheitsaussage
      notice:
        'TOTP schützt vor beiläufigem Zugriff, ist bei einer vollständigen Gerätekopie aber kein gleichwertiger kryptografischer Faktor.',
      submit: 'Code bestätigen',
    },
    /** A new master password with the recovery key. */
    recovery: {
      // Sicherheitsaussage
      noticeTitle: 'Sicherheitsfaktoren werden zurückgesetzt',
      // Sicherheitsaussage
      notice:
        'Nach erfolgreicher Wiederherstellung musst du TOTP und Sicherheitsschlüssel erneut einrichten.',
      newPassword: 'Neues Master-Passwort',
      repeatNewPassword: 'Neues Master-Passwort wiederholen',
      submit: 'Wiederherstellen und neues Passwort setzen',
      back: 'Zurück zur Anmeldung',
      passwordsDiffer: 'Die neuen Passwörter stimmen nicht überein.',
      // Sicherheitsaussage
      tooShort: (minimum: number) =>
        `Das neue Master-Passwort muss mindestens ${number(minimum)} Zeichen enthalten.`,
      doneTitle: 'Wiederherstellung abgeschlossen',
      // Sicherheitsaussage
      doneMessage: 'Richte zusätzliche Faktoren erneut ein.',
    },
  },
  /** Restoring an encrypted backup, or checking one in a dry run. */
  restore: {
    title: 'Verschlüsseltes Backup wiederherstellen',
    dryRunTitle: 'Verschlüsseltes Backup probeweise prüfen',
    // Sicherheitsaussage
    description:
      'Wähle eine .vaulta-backup-Datei. Version und Integrität werden vollständig geprüft, bevor Daten ersetzt werden.',
    // Sicherheitsaussage
    freshDescription:
      'Stelle auf diesem frischen System ein vollständiges Kryptris-Profil aus einer .vaulta-backup-Datei wieder her.',
    // Sicherheitsaussage
    dryRunDescription:
      'Wähle eine .vaulta-backup-Datei. Sie wird in einem getrennten temporären Bereich vollständig geprüft, ohne den aktuellen Profilstand zu verändern.',
    backupPassword: 'Master-Passwort des Backups',
    dryRunBackupPassword: 'Master-Passwort des Backups für den Probelauf',
    newPasswordHint: (minimum: number) => `Mindestens ${number(minimum)} Zeichen`,
    // Sicherheitsaussage
    notice:
      'Nach der Dateiauswahl wird das Backup in einem getrennten Bereich entschlüsselt und geprüft. Bei Abbruch oder Fehler bleiben bestehende Daten unverändert.',
    // Sicherheitsaussage
    dryRunNotice:
      'Nach der Dateiauswahl wird das Backup in einem getrennten Bereich entschlüsselt und semantisch geprüft. Es werden keine Tresore, Anhänge oder Profile wiederhergestellt.',
    passwordsDiffer: 'Die beiden neuen Master-Passwörter stimmen nicht überein.',
    // Sicherheitsaussage
    restoredTitle: 'Backup vollständig wiederhergestellt',
    restoredWithMasterPassword:
      'Entsperre das wiederhergestellte Profil mit seinem Master-Passwort.',
    // Sicherheitsaussage
    restoredWithRecoveryKey: 'Das Profil verwendet jetzt dein neues Master-Passwort.',
    submit: 'Backup auswählen und prüfen',
    dryRunSubmit: 'Backup auswählen und probeweise prüfen',
    cancelDryRun: 'Probelauf abbrechen',
    dryRun: {
      started: 'Backup-Probelauf wurde gestartet.',
      pickerCancelled: 'Die Dateiauswahl für den Backup-Probelauf wurde abgebrochen.',
      // Sicherheitsaussage
      failed:
        'Der Backup-Probelauf konnte nicht abgeschlossen werden. Der aktuelle Profilstand blieb unverändert.',
      failedShort: 'Der Backup-Probelauf konnte nicht abgeschlossen werden.',
      cancelling: 'Abbruch des Backup-Probelaufs wird angefordert.',
      cancelRequested: 'Abbruch des Backup-Probelaufs wurde angefordert.',
      alreadyEnded: 'Der Backup-Probelauf war bereits abgeschlossen oder beendet.',
      cancelFailed: 'Der Backup-Probelauf konnte nicht abgebrochen werden. Versuche es erneut.',
      cancelFailedShort: 'Der Backup-Probelauf konnte nicht abgebrochen werden.',
    },
    progress: {
      label: 'Status des Backup-Probelaufs',
      running: 'Backup-Probelauf läuft',
      bar: (status: string) => `Backup-Probelauf: ${status}`,
      steps: (completed: number, total: number) =>
        plural(total, {
          one: `${number(completed)} von ${number(total)} Schritt abgeschlossen`,
          other: `${number(completed)} von ${number(total)} Schritten abgeschlossen`,
        }),
      cancelling: 'Abbruch wird angefordert',
      preparing: 'Lokaler Probelauf wird vorbereitet',
      /** The phases main reports, by their names in LocalJobProgressEvent. */
      phases: {
        // Sicherheitsaussage
        entschluesseln: 'Backup wird in einem getrennten Bereich entschlüsselt',
        'semantisch-pruefen': 'Profil, Tresore, Anhänge und Protokoll werden geprüft',
        abgeschlossen: 'Backup-Probelauf wurde abgeschlossen',
      },
      unknownPhase: 'Lokaler Backup-Probelauf läuft',
    },
  },
  /** The first start after setup: a short introduction. */
  onboarding: {
    title: 'Willkommen bei Kryptris',
    // Sicherheitsaussage
    description: 'Dein Tresor bleibt auf diesem Gerät. Diese kurze Einführung ist optional.',
    skip: 'Einführung überspringen',
    start: 'Loslegen',
    lockTitle: 'Sperre hat Vorrang',
    // Sicherheitsaussage
    lockHint: (shortcut: string) => `${shortcut} sperrt sofort und beendet geheime Ansichten.`,
    recoveryTitle: 'Wiederherstellung vorbereiten',
    // Sicherheitsaussage
    recoveryHint: 'Bewahre einen Wiederherstellungsschlüssel getrennt vom Gerät auf.',
    privacyTitle: 'Sichtschutz bewusst wählen',
    // Sicherheitsaussage
    privacyHint:
      'Fokusmodus und Inhaltsschutz reduzieren Sichtbarkeit, ersetzen aber keine Sperre.',
    /** The places by their names: nav.tools › nav.help, nav.settings › settingsTabs.privacy. */
    later: (tools: string, help: string, settings: string, privacy: string) =>
      `Du kannst diese Hinweise später unter ${tools} › ${help} und die Optionen unter ${settings} › ${privacy} erneut aufrufen.`,
  },
  /** A manual backup that cannot read some attachments asks before it leaves them out. */
  backupSkip: {
    title: 'Backup ohne unbrauchbare Anhänge erstellen?',
    count: (count: number) =>
      plural(count, {
        one: 'Ein Anhang ist beschädigt oder fehlt und kann nicht gesichert werden:',
        other: `${number(count)} Anhänge sind beschädigt oder fehlen und können nicht gesichert werden:`,
      }),
    // Sicherheitsaussage
    rest: 'Alle anderen Daten werden gesichert. Ohne Bestätigung wird nichts geschrieben.',
    confirm: 'Ohne diese Anhänge sichern',
  },
  about: {
    title: 'Über Kryptris',
    description: 'Version, Lizenz und Hinweise zu verwendeten Komponenten.',
    version: (version: string) => `Version ${version}`,
    // Sicherheitsaussage
    tagline: 'Lokaler Passwort-Manager für Windows, der vollständig offline arbeitet.',
    // Sicherheitsaussage
    dataFolder: (folder: string) => `Deine Daten liegen in ${folder}.`,
    licence: {
      title: 'Lizenz',
      notice:
        'Kryptris ist freie Software: Du kannst es unter den Bedingungen der GNU General Public License, wie von der Free Software Foundation veröffentlicht, weitergeben und/oder verändern, entweder gemäß Version 3 der Lizenz oder (nach deiner Wahl) jeder späteren Version.',
      warranty:
        'Kryptris wird in der Hoffnung verbreitet, dass es nützlich ist, aber OHNE JEDE GEWÄHRLEISTUNG – sogar ohne die implizite Gewährleistung der MARKTGÄNGIGKEIT oder der EIGNUNG FÜR EINEN BESTIMMTEN ZWECK. Einzelheiten stehen in der GNU General Public License. Rechtsverbindlich ist allein der englische Originaltext.',
      show: 'Lizenztext anzeigen',
      hide: 'Lizenztext ausblenden',
      label: 'Lizenztext',
      source: (version: string) =>
        `Quellcode: Den vollständigen Quellcode dieser Version findest du im öffentlichen GitHub-Repository github.com/Kryptris/Kryptris unter dem Tag v${version}.`,
    },
    thirdParty: {
      title: 'Komponenten Dritter',
      intro:
        'Kryptris enthält Open-Source-Komponenten anderer Projekte, darunter Electron, React, zod und zxcvbn-ts. Ihre Lizenzen und Urheberrechtshinweise sind hier vollständig enthalten.',
      scoring:
        'Die Passwortbewertung nutzt Daten aus der EFF-Wortliste (CC BY 4.0), der Passwortsammlung von Mark Burnett (gemeinfrei) und deutschen Worthäufigkeiten aus OpenSubtitles 2024 über OPUS (ODC-BY).',
      chromium:
        'Die Lizenzen von Chromium und den darin enthaltenen Komponenten liegen im Programmordner in LICENSES.chromium.html, die von Electron in LICENSE.electron.txt.',
      show: 'Hinweise anzeigen',
      hide: 'Hinweise ausblenden',
      label: 'Hinweise zu Komponenten Dritter',
    },
  },
  /** The places of the workspace, as the sidebar, the list titles and the switcher name them. */
  nav: {
    main: 'Hauptnavigation',
    allEntries: 'Alle Einträge',
    favorites: 'Favoriten',
    recent: 'Zuletzt verwendet',
    security: 'Sicherheit',
    trash: 'Papierkorb',
    folders: 'Ordner',
    createFolder: 'Ordner anlegen',
    manageFolders: 'Ordner verwalten',
    noFolders: 'Noch keine Ordner',
    tools: 'Werkzeuge',
    help: 'Hilfe & Datenschutz',
    settings: 'Einstellungen',
    /** A navigation item with a count of entries that need attention. */
    needsAction: (label: string, count: number) =>
      plural(count, {
        one: `${label}, ${String(count)} Eintrag mit Handlungsbedarf`,
        other: `${label}, ${String(count)} Einträge mit Handlungsbedarf`,
      }),
    /** {countdown} as "04:31" (accessible name) or "4:31" (shown). */
    lockNow: (countdown: string) => `Jetzt sperren. Automatische Sperre in ${countdown}`,
    locksIn: (countdown: string) => `Sperrt in ${countdown}`,
  },
  /** The workspace: title bar, vault picker, pages and the messages of its actions. */
  workspace: {
    /** The list title without a view, folder or section. */
    entries: 'Einträge',
    newEntry: 'Neuer Eintrag',
    lock: 'Kryptris sperren',
    openNavigation: 'Navigation öffnen',
    closeNavigation: 'Navigation schließen',
    search: {
      placeholder: 'Suchen',
      label: 'Tresor durchsuchen',
      clear: 'Suche leeren',
    },
    vaultPicker: {
      label: 'Aktiven Tresor wählen',
      title: 'Tresor wechseln',
      available: (count: number) => `${String(count)} verfügbar`,
      options: 'Verfügbare Tresore',
      active: 'Aktiver Tresor',
      counts: (entries: number, deleted: number) =>
        `${plural(entries, { one: `${String(entries)} Eintrag`, other: `${String(entries)} Einträge` })} · ${String(deleted)} im Papierkorb`,
    },
    noVault: {
      title: 'Noch kein Tresor',
      description: 'Erstelle einen lokalen Tresor, um sichere Einträge anzulegen.',
      create: 'Tresor erstellen',
    },
    focusMode: {
      title: 'Fokusmodus aktiv',
      // Sicherheitsaussage
      message:
        'Listensubtitel, Tags und Vorschau-Aktionen sind ausgeblendet. Sperre Kryptris für kryptografischen Schutz.',
    },
    securityPage: {
      description: 'Vorsorge, Einträge mit Handlungsbedarf, Dubletten, Datenqualität und Bericht.',
      overview: 'Übersicht',
      duplicates: 'Dubletten',
      dataQuality: 'Datenqualität',
      report: 'Bericht',
      duplicateCount: (count: number) =>
        plural(count, { one: `${String(count)} Treffer`, other: `${String(count)} Treffer` }),
      findingCount: (count: number) =>
        plural(count, { one: `${String(count)} Befund`, other: `${String(count)} Befunde` }),
    },
    transferPage: {
      title: 'Sichern & Exportieren',
      description:
        'Backups anlegen und wiederherstellen, Daten exportieren, Tresore als Paket weitergeben.',
      backup: 'Backup',
      export: 'Export',
      package: 'Tresor-Paket',
    },
    saveView: {
      title: 'Aktuelle Ansicht speichern',
      // Sicherheitsaussage
      description: 'Gespeichert wird ausschließlich die Filterdefinition, nicht die Ergebnisliste.',
      submit: 'Ansicht speichern',
      name: 'Name der Ansicht',
    },
    reportFailed: 'Bericht konnte nicht erzeugt werden',
    hiddenEntry: {
      title: 'Eintrag ist in dieser Ansicht ausgeblendet',
      message:
        'Kryptris konnte nicht prüfen, welcher Filter ihn ausblendet. Setze Suche und Filter zurück, um ihn in der Liste zu sehen.',
    },
    vaultSwitchFailed: 'Tresor konnte nicht gewechselt werden',
    restoreFailed: 'Wiederherstellung fehlgeschlagen',
    openEntryFailed: 'Eintrag konnte nicht geöffnet werden',
    favoriteAdded: 'Zu Favoriten hinzugefügt',
    favoriteRemoved: 'Aus Favoriten entfernt',
    favoriteFailed: 'Favorit konnte nicht geändert werden',
    editFailed: 'Bearbeitungsansicht konnte nicht geöffnet werden',
    movedToTrash: (title: string) => `„${title}“ in den Papierkorb verschoben`,
    deleteFailed: 'Eintrag konnte nicht gelöscht werden',
    restored: 'Eintrag wiederhergestellt',
    purged: 'Eintrag endgültig gelöscht',
    batchTrashed: (count: number) =>
      plural(count, {
        one: `${String(count)} Eintrag in den Papierkorb verschoben`,
        other: `${String(count)} Einträge in den Papierkorb verschoben`,
      }),
    batchUpdated: (count: number) =>
      plural(count, {
        one: `${String(count)} Eintrag aktualisiert`,
        other: `${String(count)} Einträge aktualisiert`,
      }),
    batchFailed: 'Batch-Aktion fehlgeschlagen',
    viewSaved: 'Ansicht gespeichert',
    viewSaveFailed: 'Ansicht konnte nicht gespeichert werden',
    viewFiltersMissing: {
      title: 'Ansicht enthält nicht mehr verfügbare Filter',
      message: 'Fehlende Ordner und Tags wurden für diese Anwendung übersprungen.',
    },
    viewRenamed: 'Ansicht umbenannt',
    viewRenameFailed: 'Ansicht konnte nicht umbenannt werden',
    viewsReorderFailed: 'Ansichten konnten nicht sortiert werden',
    viewDeleted: 'Ansicht gelöscht',
    viewDeleteFailed: 'Ansicht konnte nicht gelöscht werden',
    tagEntriesUpdated: (count: number) =>
      plural(count, {
        one: `${String(count)} Eintrag aktualisiert`,
        other: `${String(count)} Einträge aktualisiert`,
      }),
    tagRenameFailed: 'Tag konnte nicht umbenannt werden',
    tagsMergeFailed: 'Tags konnten nicht zusammengeführt werden',
    tagRemoved: (count: number) =>
      plural(count, {
        one: `Tag aus ${String(count)} Eintrag entfernt`,
        other: `Tag aus ${String(count)} Einträgen entfernt`,
      }),
    tagDeleteFailed: 'Tag konnte nicht gelöscht werden',
    clipboardCleared: 'Zwischenablage geleert',
    /** The clipboard and error-log texts below serve the command palette and the settings. */
    clipboardClearFailed: 'Zwischenablage konnte nicht geleert werden',
    errorLogEmpty: 'Das Protokoll ist leer.',
    errorLogOpened: 'Ordner geöffnet',
    errorLogFailed: 'Protokoll konnte nicht geöffnet werden',
    duplicatesMerged: {
      title: 'Dubletten zusammengeführt',
      // Sicherheitsaussage
      message: 'Der doppelte Eintrag liegt im Papierkorb.',
    },
    candidateTrashed: 'Eintrag in den Papierkorb verschoben',
    fixApplied: 'Datenqualitätskorrektur angewendet',
  },
  /**
   * The commands of the quick switcher (Strg+K): labels no other key has, and the further words
   * each command is found by. The switcher searches the words of every language.
   */
  commands: {
    labels: {
      duplicates: 'Dubletten prüfen',
      dataQuality: 'Datenqualität prüfen',
      integrity: 'Integrität prüfen',
      backupCreate: 'Backup erstellen',
      backupDryRun: 'Probelauf',
      export: 'Exportieren',
      package: 'Tresor-Paket exportieren',
      audit: 'Aktivitätsprotokoll',
      templates: 'Eigene Vorlagen',
      shortcuts: 'Tastenkürzel',
      changeMasterPassword: 'Master-Passwort ändern',
      errorLog: 'Fehlerprotokoll öffnen',
      clearClipboard: 'Zwischenablage jetzt leeren',
      manageViews: 'Gespeicherte Ansichten verwalten',
      type: (type: string) => `Typ: ${type}`,
      settingsTab: (tab: string) => `Einstellungen: ${tab}`,
      switchVault: (vault: string) => `Tresor wechseln: ${vault}`,
      folder: (folder: string) => `Ordner: ${folder}`,
      tag: (tag: string) => `Tag: ${tag}`,
      savedView: (view: string) => `Ansicht: ${view}`,
    },
    keywords: {
      newEntry: 'neu anlegen erstellen hinzufügen',
      search: 'suche suchen finden',
      all: 'liste navigation',
      favorites: 'stern favorisiert navigation',
      recent: 'kürzlich benutzt verlauf ansicht',
      trash: 'gelöscht wiederherstellen navigation',
      smartView: 'ansicht intelligente ansichten',
      type: 'typen filter kategorie',
      security: 'übersicht risiken handlungsbedarf sicherheitszentrale',
      duplicates: 'doppelt duplikate sicherheit datenpflege',
      dataQuality: 'unvollständig sicherheit datenpflege',
      report: 'kennzahlen statistik sicherheit',
      integrity: 'integritätsprüfung sicherheit beschädigt',
      tools: 'tools',
      import: 'import csv datei übernehmen werkzeuge',
      transfer: 'backup export werkzeuge',
      backupCreate: 'jetzt sichern',
      backupRestore: 'zurückspielen wiederherstellung',
      backupDryRun: 'backup probeweise prüfen testen',
      export: 'export csv json klartext',
      package: 'paket weitergeben export',
      audit: 'ereignisse protokoll verlauf',
      templates: 'vorlage felder',
      help: 'hilfe datenschutz offline',
      about: 'über version lizenz gpl drittanbieter quellcode copyright',
      shortcuts: 'tastatur kürzel',
      settings: 'optionen',
      changeMasterPassword: 'kennwort einstellungen sicherheit',
      errorLog: 'fehler log diagnose einstellungen',
      clearClipboard: 'kopiert löschen',
      lock: 'sperren schützen',
      switchVault: 'tresor wechseln',
      vaults: 'tresor anlegen umbenennen löschen',
      folders: 'ordner anlegen umbenennen',
      newFolder: 'neuer ordner erstellen',
      tags: 'umbenennen zusammenführen löschen',
      saveView: 'filter gespeicherte ansicht',
      manageViews: 'umbenennen sortieren löschen',
      savedView: 'gespeicherte ansicht',
    },
  },
  /** The quick switcher itself. */
  switcher: {
    title: 'Schnellzugriff',
    searchLabel: 'Einträge und Befehle suchen',
    placeholder: 'Eintrag oder Befehl suchen',
    results: 'Treffer',
    /** The groups of results, in the order the switcher lists them. */
    groups: {
      command: 'Befehle',
      folder: 'Ordner',
      tag: 'Tags',
      'saved-view': 'Gespeicherte Ansichten',
    },
    recent: 'Zuletzt verwendet',
    entries: 'Einträge',
    passwordCopied: 'Passwort kopiert',
    usernameCopied: 'Benutzername kopiert',
    // Sicherheitsaussage
    clipboardClears: 'Die Zwischenablage wird automatisch geleert.',
    noRecent: 'Noch keine zuletzt verwendeten Einträge.',
    searchFailed: 'Einträge konnten nicht durchsucht werden.',
    noMatches: 'Keine Treffer.',
    hints: {
      select: 'Auswählen',
      open: 'Öffnen',
      copyPassword: 'Passwort kopieren',
      copyUsername: 'Benutzername kopieren',
      commandsOnly: 'Nur Befehle',
      close: 'Schließen',
    },
  },
  /** The "Ansicht" menu at the title of the list. */
  listViews: {
    smart: 'Intelligente Ansichten',
    dueCheckFailed: 'Fälligkeiten konnten nicht geprüft werden.',
    saved: 'Gespeicherte Ansichten',
    saveCurrent: 'Aktuelle Ansicht speichern …',
    manage: 'Gespeicherte Ansichten verwalten …',
  },
  entryList: {
    label: 'Eintragsliste',
    rows: 'Tresoreinträge',
    view: (title: string) => `Ansicht: ${title}`,
    type: (type: string) => `Typ: ${type}`,
    allTypes: 'Alle Typen',
    typeCount: (count: number) =>
      plural(count, { one: `${String(count)} Typ`, other: `${String(count)} Typen` }),
    filter: 'Einträge filtern',
    sort: 'Sortierung ändern',
    sortModes: {
      used: 'Zuletzt verwendet',
      updated: 'Zuletzt geändert',
      title: 'Titel A–Z',
      security: 'Sicherheitszustand',
    },
    loadFailed: 'Einträge konnten nicht geladen werden',
    decrypting: 'Einträge werden entschlüsselt …',
    select: (title: string) => `${title} auswählen`,
    addFavorite: 'Zu Favoriten hinzufügen',
    removeFavorite: 'Aus Favoriten entfernen',
    securityState: (state: string) => `Sicherheitszustand: ${state}`,
    empty: {
      clearFilters: 'Filter entfernen',
      noMatches: (search: string) => `Keine Treffer für „${search}“`,
      noMatchesHint: 'Prüfe die Schreibweise oder suche nach einem anderen Begriff.',
      clearSearch: 'Suche zurücksetzen',
      viewTitle: 'Keine Einträge in dieser Ansicht',
      viewHint: 'Einträge, die zu dieser Ansicht passen, erscheinen hier.',
      filtersTitle: 'Keine Einträge für diese Filter',
      filtersHint: 'Entferne Filter, um wieder mehr Einträge zu sehen.',
      favoritesTitle: 'Noch keine Favoriten',
      favoritesHint: 'Markiere Einträge mit dem Stern, um sie hier zu sehen.',
      recentTitle: 'Noch nichts verwendet',
      recentHint: 'Einträge, deren Daten du kopierst oder anzeigst, erscheinen hier.',
      trashTitle: 'Papierkorb ist leer',
      // Sicherheitsaussage
      trashHint: 'Gelöschte Einträge erscheinen hier und können wiederhergestellt werden.',
      vaultTitle: 'Noch keine Einträge',
      vaultHint: 'Lege deinen ersten Eintrag an oder importiere vorhandene Zugangsdaten.',
      create: 'Ersten Eintrag anlegen',
    },
    filters: {
      label: 'Filter',
      reset: 'Zurücksetzen',
      saveView: 'Ansicht speichern …',
      security: 'Sicherheitszustand',
      allFolders: 'Alle Ordner',
      tags: 'Tags',
      manageTags: 'Tags verwalten',
      active: 'Aktive Filter',
      remove: (filter: string) => `Filter ${filter} entfernen`,
      resetAll: 'Alle zurücksetzen',
    },
  },
  folderManager: {
    description:
      'Ordner organisieren Einträge innerhalb des aktiven Tresors. Tags bleiben davon unabhängig.',
    notice: 'Ein Eintrag kann genau einem Ordner und beliebig vielen Tags zugeordnet werden.',
    create: 'Neuer Ordner',
    name: 'Ordnername',
    emptyHint: 'Erstelle den ersten Ordner für diesen Tresor.',
    created: 'Ordner erstellt',
    renamed: 'Ordner umbenannt',
    saveFailed: 'Ordner konnte nicht gespeichert werden',
    deleted: {
      title: 'Ordner gelöscht',
      // Sicherheitsaussage
      message: 'Zugeordnete Einträge bleiben im Tresor erhalten.',
    },
    deleteFailed: 'Ordner konnte nicht gelöscht werden',
  },
  vaultManager: {
    title: 'Tresore verwalten',
    // Sicherheitsaussage
    description:
      'Jeder Tresor besitzt eine eigene verschlüsselte Containerdatei und kryptografisch getrennte Schlüssel.',
    notice:
      'Ein Profil kann mehrere getrennte Tresore enthalten, zum Beispiel Privat, Arbeit oder Archiv.',
    create: 'Neuer Tresor',
    name: 'Tresorname',
    save: 'Tresor speichern',
    open: 'Geöffnet',
    summary: (entries: number, deleted: number, changed: string) =>
      `${plural(entries, { one: `${String(entries)} Eintrag`, other: `${String(entries)} Einträge` })} · ${String(deleted)} im Papierkorb · geändert ${changed}`,
    missing: 'Die Datei dieses Tresors fehlt.',
    damaged: 'Dieser Tresor ist beschädigt.',
    created: 'Tresor erstellt',
    updated: 'Tresor aktualisiert',
    saveFailed: 'Tresor konnte nicht gespeichert werden',
    deleteQuestion: {
      title: 'Tresor endgültig löschen?',
      // Sicherheitsaussage
      description: (vault: string) =>
        `Der Tresor „${vault}“ und sein kryptografischer Schlüssel werden endgültig gelöscht. Diese Aktion kann nicht rückgängig gemacht werden.`,
      confirm: 'Tresor endgültig löschen',
    },
    deleteFailed: 'Tresor konnte nicht gelöscht werden',
    deleted: 'Tresor gelöscht',
  },
  /** The 2FA status the user marks on a login; it checks no provider. */
  twoFactorStatus: { unknown: 'Unbekannt', active: 'Aktiv', inactive: 'Nicht aktiv' },
  /**
   * Phrases the user types to confirm a dangerous action. Main accepts the phrase of every
   * language (ADR 0013), so a switch between typing and confirming does not refuse it.
   */
  confirmations: {
    // Sicherheitsaussage
    exportPrivateKey: 'PRIVATEN SCHLÜSSEL EXPORTIEREN',
    // Sicherheitsaussage
    exportCleartext: 'EXPORTIEREN',
  },
  /** The detail panel of one entry. */
  entryDetail: {
    label: (title: string) => `Details für ${title}`,
    decrypting: 'Eintrag wird entschlüsselt …',
    choose: {
      title: 'Eintrag auswählen',
      description: 'Wähle links einen Eintrag aus, um seine sicheren Details anzuzeigen.',
    },
    backToList: 'Zurück zur Liste',
    changed: (date: string) => `Geändert ${date}`,
    restore: 'Wiederherstellen',
    purge: 'Endgültig löschen',
    edit: 'Bearbeiten',
    copy: 'Kopieren',
    moreActions: 'Weitere Aktionen',
    moveToFolder: 'In Ordner verschieben …',
    copyToVault: 'In anderen Tresor kopieren …',
    moveToVault: 'In anderen Tresor verschieben …',
    refresh: 'Aktualisieren',
    moveToTrash: 'In Papierkorb verschieben',
    yes: 'Ja',
    no: 'Nein',
    /**
     * Labels of the shown values that the editor's field labels do not cover (set by main).
     * {number} counts from 1; the first value of a list has the plain label.
     */
    labels: {
      username: 'Benutzername',
      website: 'Webseite',
      websiteNumbered: (number: number) => `Webseite ${String(number)}`,
      app: 'App',
      appNumbered: (number: number) => `App ${String(number)}`,
      email: 'E-Mail',
      emailNumbered: (number: number) => `E-Mail ${String(number)}`,
      phone: 'Telefon',
      phoneNumbered: (number: number) => `Telefon ${String(number)}`,
      /** An address without a label of its own. */
      address: (number: number) => `Adresse ${String(number)}`,
      taxData: 'Steuerdaten',
    },
    /** A secret field without a value: shown as a dash, read out as this. */
    notStored: 'Nicht gespeichert',
    maskedValue: 'Maskierter Wert',
    hideField: (label: string) => `${label} ausblenden`,
    showField: (label: string) => `${label} anzeigen`,
    copyField: (label: string) => `${label} kopieren`,
    copied: (label: string) => `${label} kopiert`,
    revealFailed: 'Wert konnte nicht angezeigt werden',
    totp: {
      label: 'TOTP-Code',
      remaining: (seconds: number) =>
        plural(seconds, {
          one: `${String(seconds)} Sekunde verbleibend`,
          other: `${String(seconds)} Sekunden verbleibend`,
        }),
      copy: 'TOTP-Code kopieren',
      copied: 'TOTP-Code kopiert',
      failed: 'TOTP-Code konnte nicht erzeugt werden',
    },
    tags: 'Tags',
    notes: 'Notizen',
    lifecycle: {
      title: 'Lebenszyklus',
      rotation: 'Rotation',
      excluded: 'Bewusst ausgenommen',
      noReminder: 'Keine Erinnerung',
      /** {next} is the date of the next rotation, or null. */
      interval: (days: number, next: string | null) =>
        `${plural(days, { one: 'Jeden Tag', other: `Alle ${String(days)} Tage` })}${next ? ` · nächste am ${next}` : ''}`,
      twoFactor: 'Lokal markierter Zwei-Faktor-Status',
      expiry: 'Ablauf-Erinnerung',
    },
    privateKey: {
      title: 'Privaten Schlüssel exportieren',
      // Sicherheitsaussage
      hint: 'Der Export wird unverschlüsselt geschrieben und benötigt Master-Passwort plus bewusste Bestätigung.',
      prepare: 'Export vorbereiten',
      // Sicherheitsaussage
      description:
        'Die Zieldatei ist nicht mehr durch Kryptris verschlüsselt. Verwahre sie nur so lange wie zwingend nötig.',
      // Sicherheitsaussage
      warningTitle: 'Hochsensibler Klartextexport',
      // Sicherheitsaussage
      warning:
        'Jede Person und jedes Programm mit Zugriff auf die exportierte Datei kann den privaten Schlüssel verwenden.',
      /** {phrase} is confirmations.exportPrivateKey. */
      confirmLabel: (phrase: string) => `Zur Bestätigung ${phrase} eingeben`,
      submit: 'Unverschlüsselt exportieren',
      exported: {
        title: 'Privater Schlüssel exportiert',
        // Sicherheitsaussage
        message: 'Die Zieldatei liegt unverschlüsselt vor.',
      },
    },
    exportFailed: 'Export fehlgeschlagen',
    wifiQr: {
      cardTitle: 'WLAN-QR-Code anzeigen',
      // Sicherheitsaussage
      cardHint: 'Der QR-Code enthält SSID und Passwort und wird ausschließlich lokal erzeugt.',
      show: 'QR-Code anzeigen',
      failed: 'QR-Code konnte nicht erzeugt werden',
      title: 'WLAN-QR-Code',
      // Sicherheitsaussage
      description:
        'Der QR-Code enthält das WLAN-Passwort. Zeige ihn nur Personen, die Zugang erhalten sollen.',
      alt: (title: string) => `QR-Code für ${title}`,
      // Sicherheitsaussage
      warning:
        'Schließe diese Ansicht nach dem Scannen. Screenshots können von Kryptris nicht vollständig verhindert werden.',
    },
    attachments: {
      title: 'Anhänge',
      view: (name: string) => `${name} sicher ansehen`,
      export: (name: string) => `${name} exportieren`,
      none: 'Noch keine Anhänge.',
      add: 'Anhang hinzufügen',
      // Sicherheitsaussage
      added: 'Anhang verschlüsselt hinzugefügt',
      addFailed: 'Anhang konnte nicht hinzugefügt werden',
      removed: 'Anhang entfernt',
      removeFailed: 'Anhang konnte nicht entfernt werden',
      exported: {
        title: 'Anhang exportiert',
        // Sicherheitsaussage
        message: 'Die Zielkopie liegt unverschlüsselt vor.',
      },
      previewUnavailable: 'Vorschau nicht verfügbar',
    },
    security: {
      good: 'Keine unmittelbaren lokalen Risiken für diesen Eintrag erkannt.',
      /** {page} is the name of the Sicherheit page (nav.security). */
      hint: (page: string) => `Unter „${page}“ findest du konkrete lokale Empfehlungen.`,
      details: 'Details anzeigen',
    },
    created: (date: string) => `Erstellt ${date}`,
    lastChanged: (date: string) => `Zuletzt geändert ${date}`,
    reveal: {
      title: 'Geheimnis anzeigen',
      // Sicherheitsaussage
      description: (seconds: number) =>
        plural(seconds, {
          one: `Bestätige dein Master-Passwort. Der Wert wird nach ${number(seconds)} Sekunde wieder maskiert.`,
          other: `Bestätige dein Master-Passwort. Der Wert wird nach ${number(seconds)} Sekunden wieder maskiert.`,
        }),
    },
    purgeQuestion: {
      title: 'Eintrag endgültig löschen?',
      // Sicherheitsaussage
      description:
        'Diese Aktion kann nicht rückgängig gemacht werden. Bestätige mit deinem Master-Passwort.',
      confirm: 'Endgültig löschen',
    },
    preview: {
      title: 'Sichere Vorschau',
      // Sicherheitsaussage
      description: 'Die Vorschau existiert nur im entsperrten Arbeitsspeicher.',
      // Sicherheitsaussage
      notice:
        'Vorschauen können Dateiinhalte darstellen. Öffne nur Anhänge, deren Ursprung du kennst.',
    },
    moveDialog: {
      title: 'In Ordner verschieben',
      description: (title: string) => `„${title}“ kommt in den gewählten Ordner.`,
      submit: 'Verschieben',
    },
    transferDescription: (title: string) => `Die Aktion gilt für „${title}“.`,
    /** An image in a note: never loaded, only named by its description. */
    imageRemoved: (description: string | undefined) =>
      `[Bild entfernt: ${description ?? 'ohne Beschreibung'}]`,
  },
  /** The editor of one entry. */
  entryEditor: {
    createTitle: 'Neuen Eintrag anlegen',
    editTitle: 'Eintrag bearbeiten',
    // Sicherheitsaussage
    description: 'Geheimnisse bleiben standardmäßig maskiert und werden verschlüsselt gespeichert.',
    type: 'Typ',
    title: 'Titel',
    titleMissing: 'Gib dem Eintrag einen Titel.',
    updated: 'Eintrag aktualisiert',
    // Sicherheitsaussage
    created: 'Eintrag sicher gespeichert',
    /** The collapsible sections, besides the custom fields. */
    sections: {
      totp: 'Zwei-Faktor (TOTP)',
      tags: 'Tags & Favorit',
      note: 'Notiz',
      more: 'Weitere Angaben',
      lifecycle: 'Lebenszyklus & Rotation',
    },
    customFieldsSection: (count: number) => `Eigene Felder (${String(count)})`,
    noFolders: 'In diesem Tresor wurde noch kein Ordner angelegt.',
    tagsHint: 'Mehrere Tags mit Komma trennen.',
    tagsPlaceholder: 'z. B. Arbeit, Wichtig',
    markFavorite: 'Als Favorit markieren',
    notePlaceholder: 'Zusätzliche sichere Informationen …',
    // Sicherheitsaussage
    markdownHint: 'Sichere Markdown-Teilmenge, kein ausführbares HTML',
    noCustomFields: 'Noch keine eigenen Felder: Text, Geheimnis, URL, Zahl, Datum oder Ein/Aus.',
    addField: 'Feld hinzufügen',
    discard: {
      title: 'Änderungen verwerfen?',
      description: 'Deine Eingaben werden nicht gespeichert.',
      keepEditing: 'Weiter bearbeiten',
      confirm: 'Verwerfen',
    },
    lifecycle: {
      // Sicherheitsaussage
      hint: 'Lokale Erinnerungen ohne Passwort- oder Geheimnishistorie',
      exclude: 'Bewusst von Rotation ausnehmen',
      /** {rotationDue} is the name of the smart view (smartViews['rotation-due']). */
      excludeHint: (rotationDue: string) =>
        `Der Eintrag erscheint dann nicht als „${rotationDue}“.`,
      interval: 'Rotationsintervall (Tage)',
      intervalHint: 'Leer bedeutet: keine Erinnerung.',
      nextRotation: 'Nächste Rotation',
      twoFactor: 'Lokal bestätigter Zwei-Faktor-Status',
      // Sicherheitsaussage
      twoFactorHint: 'Diese Markierung prüft keinen Anbieter und speichert kein neues Geheimnis.',
      // Sicherheitsaussage
      expiryHint: 'Kryptris speichert nur das Datum und meldet es in der lokalen Übersicht.',
    },
    /** The labels of the values of each entry type. */
    fields: {
      username: 'Benutzername oder E-Mail',
      password: 'Passwort',
      generate: 'Generieren',
      content: 'Inhalt',
      cardholder: 'Karteninhaber',
      cardNumber: 'Kartennummer',
      expiryMonth: 'Ablaufmonat',
      expiryYear: 'Ablaufjahr',
      cvc: 'CVC/CVV',
      firstName: 'Vorname',
      lastName: 'Nachname',
      emails: 'E-Mail-Adressen',
      phones: 'Telefonnummern',
      ssid: 'SSID',
      wifiPassword: 'WLAN-Passwort',
      wifiSecurity: 'Sicherheitsart',
      product: 'Produkt',
      licenseKey: 'Lizenzschlüssel',
      licensedTo: 'Lizenziert für',
      host: 'Host',
      sshUsername: 'Benutzername',
      privateKey: 'Privater Schlüssel',
      passphrase: 'Passphrase',
      description: 'Beschreibung',
      appNames: 'App-Bezeichnungen',
      cardName: 'Kartenname',
      issuer: 'Herausgeber',
      pin: 'PIN',
      cardType: 'Kartentyp',
      servicePhone: 'Service-Telefon',
      billingAddress: 'Rechnungsadresse',
      salutation: 'Anrede',
      middleName: 'Weitere Vornamen',
      birthDate: 'Geburtsdatum',
      idNumber: 'Ausweisnummer',
      passportNumber: 'Reisepassnummer',
      taxNumber: 'Steuernummer',
      routerAddress: 'Router-Adresse',
      routerUsername: 'Router-Benutzername',
      hiddenNetwork: 'Verstecktes Netzwerk',
      manufacturer: 'Hersteller',
      version: 'Version',
      orderNumber: 'Bestellnummer',
      purchaseDate: 'Kaufdatum',
      activationDate: 'Aktivierungsdatum',
      expiryDate: 'Ablaufdatum',
      downloadUrl: 'Download-Adresse',
      purchasePrice: 'Kaufpreis',
      port: 'Port',
      keyType: 'Schlüsseltyp',
      fingerprint: 'Fingerabdruck',
      publicKey: 'Öffentlicher Schlüssel',
    },
    placeholders: {
      email: 'name@example.de',
      phone: '+49 …',
      appNames: 'z. B. Desktop-App',
      website: 'https://example.de',
    },
    listHint: 'Ein Wert pro Zeile',
    // Sicherheitsaussage
    sshKeyNotice:
      'Der private Schlüssel bleibt maskiert und erfordert für einen Export eine bewusste Bestätigung.',
    // Sicherheitsaussage
    fileNotice:
      'Anhänge können nach dem ersten Speichern hinzugefügt werden. Dateien werden in gestreamten, authentifizierten Chunks verschlüsselt. Das Größenlimit wird vor dem Hinzufügen geprüft.',
    /** The web address fields; the first is position 1. */
    website: (position: number) => (position === 1 ? 'Webseite' : `Webseite ${String(position)}`),
    addWebsite: 'Weitere Webseite',
    /** Hiding and showing a masked text area such as the private key. */
    hide: 'Ausblenden',
    reveal: 'Bewusst anzeigen',
    totp: {
      enable: 'TOTP-Code erzeugen',
      // Sicherheitsaussage
      enableHint: 'Seed bleibt verschlüsselt im Eintrag.',
      title: 'TOTP-Konfiguration',
      // Sicherheitsaussage
      localOnly: 'QR-Codes werden ausschließlich lokal ausgewertet.',
      fromFile: 'Aus Bilddatei',
      fromScreen: 'Bildschirmbereich',
      // Sicherheitsaussage
      imported: 'TOTP-Konfiguration lokal importiert',
      importFailed: 'QR-Code konnte nicht importiert werden',
      seed: 'TOTP-Seed',
      issuer: 'Aussteller',
      account: 'Konto',
      algorithm: 'Algorithmus',
      digits: 'Stellen',
      period: 'Zeitraum (Sekunden)',
    },
    customField: {
      /** {label} is the field's label, or `unnamed`. */
      order: (label: string) => `Reihenfolge für ${label}`,
      unnamed: 'eigenes Feld',
      moveUp: 'Eigenes Feld nach oben verschieben',
      moveDown: 'Eigenes Feld nach unten verschieben',
      label: 'Bezeichnung',
      type: 'Typ',
      value: 'Wert',
      mask: 'Maskieren',
      searchable: 'Durchsuchbar',
      remove: 'Eigenes Feld entfernen',
    },
    address: {
      /** The label a new address starts with; it is the user's data once added. */
      defaultLabel: 'Privat',
      title: 'Adressen',
      add: 'Adresse hinzufügen',
      label: 'Bezeichnung',
      street: 'Straße und Hausnummer',
      postalCode: 'PLZ',
      city: 'Ort',
      region: 'Region',
      country: 'Land',
      remove: 'Adresse entfernen',
    },
  },
  /** The password and passphrase generator of the entry editor. */
  generator: {
    title: 'Passwort- und Passphrasengenerator',
    // Sicherheitsaussage
    description:
      'Die Zufallswerte werden lokal über den kryptografisch sicheren Systemgenerator erzeugt und erst mit dem Eintrag gespeichert.',
    use: 'Übernehmen',
    generating: 'Wird sicher erzeugt …',
    /** {time} is main's estimate, such as "Jahrhunderte". */
    crackTime: (time: string) => `Geschätzte Knackzeit: ${time}`,
    failed: 'Generierung fehlgeschlagen',
    mode: 'Generatorart',
    password: 'Passwort',
    passphrase: 'Passphrase',
    regenerate: 'Neu erzeugen',
    length: (length: number) => `Länge: ${String(length)}`,
    /** The character sets; the first three show as "A–Z", "a–z" and "0–9". */
    characters: {
      uppercase: 'Großbuchstaben',
      lowercase: 'Kleinbuchstaben',
      numbers: 'Zahlen',
      symbols: 'Sonderzeichen',
    },
    advanced: 'Erweitert',
    avoidSimilar: 'Ähnliche Zeichen vermeiden',
    exclude: 'Zeichen ausschließen',
    require: 'Zwingend enthalten',
    minimum: {
      uppercase: 'Min. A–Z',
      lowercase: 'Min. a–z',
      numbers: 'Min. Zahlen',
      symbols: 'Min. Symbole',
    },
    /** Passphrases take German words in every language (ADR 0013); English says so here. */
    wordCount: (count: number) => `Wortanzahl: ${String(count)}`,
    separator: 'Trennzeichen',
    capitalise: 'Wörter großschreiben',
    addNumber: 'Zahl ergänzen',
  },
  /** The rating of a password (set by main from zxcvbn's score and estimated seconds). */
  strength: {
    /** By zxcvbn's score, 0 to 4. */
    labels: { 0: 'Sehr schwach', 1: 'Schwach', 2: 'Ausreichend', 3: 'Stark', 4: 'Sehr stark' },
    /**
     * The estimated time to crack, as zxcvbn's German translation words it: a whole number without
     * digit grouping, the singular only for 1.
     */
    crackTime: {
      lessThanSecond: 'weniger als eine Sekunde',
      seconds: (count: number) =>
        plural(count, { one: `${String(count)} Sekunde`, other: `${String(count)} Sekunden` }),
      minutes: (count: number) =>
        plural(count, { one: `${String(count)} Minute`, other: `${String(count)} Minuten` }),
      hours: (count: number) =>
        plural(count, { one: `${String(count)} Stunde`, other: `${String(count)} Stunden` }),
      days: (count: number) =>
        plural(count, { one: `${String(count)} Tag`, other: `${String(count)} Tage` }),
      months: (count: number) =>
        plural(count, { one: `${String(count)} Monat`, other: `${String(count)} Monate` }),
      years: (count: number) =>
        plural(count, { one: `${String(count)} Jahr`, other: `${String(count)} Jahre` }),
      centuries: 'Jahrhunderte',
    },
  },
  /** Settings, all four tabs (SettingsView); the language section's texts are under `language`. */
  settings: {
    loading: 'Einstellungen laden …',
    loadFailed: 'Einstellungen konnten nicht geladen werden',
    title: 'Einstellungen',
    // Sicherheitsaussage
    lead: 'Jede Änderung gilt sofort und wird lokal auf diesem Gerät gespeichert.',
    tabsLabel: 'Einstellungsbereiche',
    /** Next to a control for a moment after main saved it. */
    saved: 'Gespeichert',
    /** The range of a number field; both numbers arrive formatted. */
    allowed: (min: string, max: string) => `Erlaubt: ${min}–${max}`,
    enterNumber: (allowed: string) => `Gib eine Zahl ein. ${allowed}`,
    weaken: {
      title: 'Sicherheitseinstellungen abschwächen?',
      // Sicherheitsaussage
      description:
        'Bestätige dein Master-Passwort, bevor Schutzfristen verlängert oder Schutzfunktionen deaktiviert werden.',
      confirm: 'Änderung übernehmen',
    },
    autoLock: {
      title: 'Automatische Sperre',
      // Sicherheitsaussage
      description:
        'Aktive Schlüssel werden beim Sperren soweit technisch möglich aus dem Speicher entfernt.',
      label: 'Sperren nach Inaktivität',
      immediately: 'Sofort beim Verlassen der App',
      minutes: (minutes: number) =>
        plural(minutes, { one: `${number(minutes)} Minute`, other: `${number(minutes)} Minuten` }),
      recommended: (option: string) => `${option} (empfohlen)`,
      // Sicherheitsaussage
      immediatelyNotice:
        '„Sofort“ sperrt Kryptris, sobald die App verlassen oder minimiert wird. Während du aktiv in Kryptris arbeitest, bleibt der Tresor geöffnet.',
      onMinimize: {
        label: 'Beim Minimieren sperren',
        description: 'Empfohlen bei gemeinsam genutzten Geräten.',
      },
      onSystemLock: {
        label: 'Bei Windows-Sitzungssperre sperren',
        // Sicherheitsaussage
        description: 'Reagiert auf Benutzerwechsel und Win + L.',
      },
      onSuspend: {
        label: 'Bei Standby und Laptopdeckel sperren',
        // Sicherheitsaussage
        description: 'Schützt Schlüssel bei Suspend-Ereignissen.',
      },
      revealNeedsMasterPassword: {
        label: 'Master-Passwort zum Anzeigen verlangen',
        // Sicherheitsaussage
        description: 'Kopieren bleibt möglich, ohne den Wert anzuzeigen.',
      },
    },
    changePassword: {
      title: 'Master-Passwort ändern',
      // Sicherheitsaussage
      summary: 'Nur der Profil-Hauptschlüssel wird neu verschlüsselt.',
      open: 'Passwort ändern',
      // Sicherheitsaussage
      description:
        'Der Profil-Hauptschlüssel wird mit dem neuen Passwort neu verschlüsselt; Tresorinhalte müssen nicht komplett neu geschrieben werden.',
      current: 'Aktuelles Master-Passwort',
      repeat: 'Neues Passwort wiederholen',
      // Sicherheitsaussage
      tooShort: (minimum: number) =>
        `Das neue Passwort muss mindestens ${number(minimum)} Zeichen enthalten.`,
      changed: 'Master-Passwort geändert',
    },
    clipboard: {
      title: 'Zwischenablage',
      // Sicherheitsaussage
      description:
        'Kryptris löscht nur Inhalte, die es selbst gesetzt hat und die noch unverändert vorliegen.',
      // Sicherheitsaussage
      clearAfter: (seconds: number) =>
        plural(seconds, {
          one: `Zwischenablage nach ${number(seconds)} Sekunde leeren`,
          other: `Zwischenablage nach ${number(seconds)} Sekunden leeren`,
        }),
      clearNow: 'Jetzt leeren',
    },
    privacy: {
      title: 'Sichtschutz',
      description: 'Lege fest, welche Inhalte und Bewegungen auf dem Bildschirm sichtbar sind.',
      contentProtection: {
        label: 'Windows-Inhaltsschutz',
        // Sicherheitsaussage
        description:
          'Erschwert viele Bildschirmaufnahmen, kann sie aber nicht vollständig verhindern.',
      },
      focusMode: {
        label: 'Fokusmodus',
        // Sicherheitsaussage
        description:
          'Blendet Listensubtitel, Tags und Vorschau-Aktionen aus. Dies ist kein kryptografischer Schutz.',
      },
      reducedMotion: {
        label: 'Reduzierte Bewegung',
        description:
          'Deaktiviert nicht notwendige Übergänge und Animationen auch dann, wenn das System keine Präferenz meldet.',
      },
      // Sicherheitsaussage
      warningTitle: 'Sichtbarkeit ist kein kryptografischer Schutz',
      // Sicherheitsaussage
      warning:
        'Schadsoftware mit Benutzer- oder Administratorrechten, Kameras und ein manipuliertes Betriebssystem können Inhaltsschutz und Fokusmodus umgehen. Sperre Kryptris bei jeder Abwesenheit.',
    },
    backup: {
      title: 'Automatische Backups',
      // Sicherheitsaussage
      description: 'Native Backups bleiben vollständig verschlüsselt.',
      enable: {
        label: 'Automatische Backups aktivieren',
        // Sicherheitsaussage
        description: 'Sichert nach relevanten Änderungen in den gewählten Ordner.',
      },
      folder: 'Zielordner',
      noFolder: 'Noch kein Ordner gewählt',
      chooseFolder: 'Ordner wählen',
      chooseFailed: 'Ordner konnte nicht gewählt werden',
      daily: 'Tägliche Stände',
      weekly: 'Wöchentliche Stände',
      monthly: 'Monatliche Stände',
    },
    trash: {
      title: 'Papierkorb-Aufbewahrung',
      // Sicherheitsaussage
      description:
        'Kryptris leert den Papierkorb standardmäßig nie automatisch. Die Prüfung läuft nur, solange das Profil entsperrt ist.',
      label: 'Papierkorb automatisch leeren',
      hint: 'Die Frist beginnt mit dem Verschieben eines Eintrags in den Papierkorb.',
      never: 'Nie automatisch löschen (Standard)',
      afterDays: (days: number) =>
        plural(days, { one: `Nach ${number(days)} Tag`, other: `Nach ${number(days)} Tagen` }),
      // Sicherheitsaussage
      finalTitle: 'Endgültige Löschung benötigt ein vorhandenes Backup',
      // Sicherheitsaussage
      final:
        'Nach Ablauf der Frist werden betroffene Einträge endgültig gelöscht. Eine Wiederherstellung ist danach nur aus einem zuvor erstellten, gültigen verschlüsselten Backup möglich. Prüfe Backup-Ziel und Backup-Stand, bevor du diese Regel aktivierst.',
      // Sicherheitsaussage
      noAutomaticBackupsTitle: 'Automatische Backups sind nicht aktiv',
      // Sicherheitsaussage
      noAutomaticBackups:
        'Kryptris erstellt mit dieser Einstellung kein automatisches Backup vor dem Leeren. Erstelle selbst regelmäßig ein verschlüsseltes Backup oder aktiviere automatische Backups.',
      confirmTitle: 'Papierkorb automatisch leeren?',
      // Sicherheitsaussage
      confirmDescription: (days: number) =>
        plural(days, {
          one: `Einträge werden ${number(days)} Tag nach dem Verschieben in den Papierkorb endgültig gelöscht.`,
          other: `Einträge werden ${number(days)} Tage nach dem Verschieben in den Papierkorb endgültig gelöscht.`,
        }),
      // Sicherheitsaussage
      acknowledge:
        'Ich habe verstanden, dass abgelaufene Papierkorb-Einträge endgültig gelöscht werden und danach nur aus einem vorhandenen Backup wiederhergestellt werden können.',
      confirm: 'Automatisch leeren',
    },
    factors: {
      title: 'Zugang & Faktoren',
      // Sicherheitsaussage
      description:
        'Ein kompatibler PRF-Sicherheitsschlüssel ist stärker als die rein lokale TOTP-Sperre.',
      totp: 'TOTP-App',
      // Sicherheitsaussage
      totpDescription:
        'Lokale Zusatzsperre; kein Schutz gegen eine vollständige, kontrollierte Gerätekopie.',
      active: 'Aktiv',
      inactive: 'Inaktiv',
      notSetUp: 'Nicht eingerichtet',
      remove: 'Entfernen',
      setUp: 'Einrichten',
      replace: 'Ersetzen',
      // Sicherheitsaussage
      recoveryDescription: 'Separater kryptografischer Zugang. Sicher und getrennt aufbewahren.',
      securityKeys: 'Sicherheitsschlüssel',
      // Sicherheitsaussage
      securityKeysAdvice: 'Registriere idealerweise mindestens zwei Schlüssel.',
      registerKey: 'Schlüssel registrieren',
      noKeys: 'Noch kein FIDO2-/WebAuthn-Sicherheitsschlüssel eingerichtet.',
      /** {date} arrives formatted. */
      registered: (date: string) => `Registriert ${date}`,
      prfMode: 'Kryptografischer PRF-Modus',
      presenceOnly: 'Nur Anwesenheitsprüfung',
      /** {mode} is the name of the mode, presenceOnly. */
      // Sicherheitsaussage
      presenceWarning: (mode: string) =>
        `Ein Schlüssel im Modus „${mode}“ ist sichtbar schwächer und bindet keinen hardwarebasierten Geheimwert in die Entschlüsselung ein.`,
      /** The name of a registered key whose own name is unavailable; {number} counts from 1. */
      keyName: (number: number) => `Sicherheitsschlüssel ${String(number)}`,
      /** The same while locked, when only the cryptographic keys are known. */
      lockedKeyName: (number: number) => `Kryptografischer Sicherheitsschlüssel ${String(number)}`,
    },
    totp: {
      setUpTitle: 'TOTP-Zugangssperre einrichten',
      // Sicherheitsaussage
      setUpDescription:
        'Bestätige dein Master-Passwort. TOTP ist eine lokale Zusatzsperre, kein gleichwertiger kryptografischer Faktor.',
      setUpFailed: 'TOTP-Einrichtung fehlgeschlagen',
      codeFailed: 'Code konnte nicht bestätigt werden',
      enabled: 'TOTP-Zugangssperre aktiviert',
      removeTitle: 'TOTP-Zugangssperre entfernen?',
      // Sicherheitsaussage
      removeDescription:
        'Danach genügt wieder der verbleibende konfigurierte Zugang. Die Änderung wird protokolliert.',
      removeConfirm: 'TOTP entfernen',
      removeFailed: 'TOTP konnte nicht entfernt werden',
      removed: 'TOTP entfernt',
      connectTitle: 'TOTP-App verbinden',
      // Sicherheitsaussage
      connectDescription:
        'Scanne den QR-Code ausschließlich mit deiner gewünschten Authenticator-App.',
      qrAlt: 'QR-Code für TOTP-Einrichtung',
      setupKey: 'Alternativer Einrichtungsschlüssel',
      currentCode: 'Aktuellen Code zur Bestätigung',
      confirm: 'TOTP bestätigen',
      /** Shown by the setup next to the QR code (set by main). */
      // Sicherheitsaussage
      explanation:
        'TOTP ist eine zusätzliche lokale Zugangssperre. Es schützt nicht gleichwertig gegen eine vollständige Kopie und Manipulation des Geräts.',
      /** The account the authenticator app shows; set when TOTP is set up, then kept by the app. */
      accountName: 'Lokales Profil',
    },
    securityKey: {
      /** The prefilled name of a new key; once registered, the name is user data (ADR 0013). */
      defaultName: 'Mein Sicherheitsschlüssel',
      /** The user name a key registration names; the key may keep it, as of the registration. */
      userDisplayName: 'Kryptris – lokales Profil',
      title: 'Sicherheitsschlüssel registrieren',
      // Sicherheitsaussage
      description: 'Kryptris versucht den hardwaregebundenen PRF-/hmac-secret-Modus zu verwenden.',
      name: 'Anzeigename',
      prompt:
        'Windows öffnet nach dem Start eine native WebAuthn-Abfrage. Berühre oder entsperre dort deinen Schlüssel.',
      start: 'Registrierung starten',
      failed: 'Registrierung fehlgeschlagen',
      notConfirmed: 'Die WebAuthn-Antwort wurde nicht bestätigt.',
      // Sicherheitsaussage
      registeredPrf: 'Sicherheitsschlüssel kryptografisch registriert',
      // Sicherheitsaussage
      registeredPresence: 'Schlüssel nur als Anwesenheitsprüfung registriert',
      removeTitle: 'Sicherheitsschlüssel entfernen?',
      // Sicherheitsaussage
      removeDescription:
        'Stelle vorher sicher, dass mindestens ein anderer gültiger Zugang oder Wiederherstellungsschlüssel verfügbar ist.',
      removeConfirm: 'Schlüssel entfernen',
      removeFailed: 'Schlüssel konnte nicht entfernt werden',
      removed: 'Sicherheitsschlüssel entfernt',
      /** Main's warning after a key without the PRF extension was registered. */
      // Sicherheitsaussage
      presenceOnlyWarning:
        'Dieser Schlüssel unterstützt die PRF-Erweiterung nicht. Er dient nur als sichtbare Anwesenheitsprüfung und ist kryptografisch schwächer.',
    },
    /** ADR 0011, "Ehrliche Einordnung" and "Wann ein Slot ungültig wird". */
    keyUnlock: {
      toggle: 'Mit diesem Schlüssel direkt entsperren',
      toggleFor: (name: string) => `Mit „${name}“ direkt entsperren`,
      disabling: 'Die Direktentsperrung wird ausgeschaltet …',
      disabled: 'Direktentsperrung ausgeschaltet',
      disableFailed: 'Direktentsperrung konnte nicht ausgeschaltet werden',
      enabled: 'Direktentsperrung eingerichtet',
      // Sicherheitsaussage
      reachTitle: 'Was die Direktentsperrung freigibt',
      // Sicherheitsaussage
      description:
        'Dieser Sicherheitsschlüssel entsperrt Kryptris zusammen mit seiner eigenen PIN (oder seinem Fingerabdruck) ohne Master-Passwort – auf jedem PC, auf dem dieses Profil oder ein Backup davon liegt. Bewahre den Schlüssel sicher auf. Das Master-Passwort funktioniert weiterhin.',
      // Sicherheitsaussage
      reach:
        'Wer die Direktentsperrung einmal erfolgreich nutzt, kann alle Daten dieses Profils lesen – auch Backups. Ein späterer Passwortwechsel macht das nicht rückgängig.',
      // Sicherheitsaussage
      copies:
        'Ausschalten oder Entfernen des Schlüssels wirkt nur auf das aktuelle Profil: Kopien des Datenordners aus der Zeit davor öffnen sich weiter mit Schlüssel und PIN.',
      // Sicherheitsaussage
      withoutPin:
        'Der Sicherheitsschlüssel hat keine PIN. Bitte richte zuerst eine PIN für den Schlüssel ein.',
      setUp: 'Direktentsperrung einrichten',
      // Sicherheitsaussage
      prompt:
        'Windows fragt danach zweimal nach dem Schlüssel: Berühre ihn jedes Mal und gib seine PIN ein. Ein späterer Wechsel des Master-Passworts lässt die Direktentsperrung bestehen.',
    },
    /**
     * ADR 0011, "Die Windows-PIN", "Ehrliche Einordnung" and "Wann Windows Hello ungültig wird";
     * each sentence describes what Kryptris does, checked against the main process. The reasons
     * why Windows Hello is paused are the top-level `windowsHello` keys, shared with main.
     */
    windowsHello: {
      // Sicherheitsaussage
      lead: 'Schnell entsperren auf diesem PC, ohne das Master-Passwort einzutippen.',
      toggle: 'Schnell entsperren mit Windows Hello',
      disabling: 'Windows Hello wird ausgeschaltet …',
      disableFailed: 'Windows Hello konnte nicht ausgeschaltet werden',
      enabled: 'Windows Hello eingerichtet',
      /** {date} arrives formatted; {days} is WINDOWS_HELLO_VALIDITY_DAYS. */
      // Sicherheitsaussage
      validUntil: (date: string, days: number) =>
        plural(days, {
          one: `Windows Hello gilt bis ${date}. Jedes Entsperren mit dem Master-Passwort setzt den ${number(days)} Tag neu.`,
          other: `Windows Hello gilt bis ${date}. Jedes Entsperren mit dem Master-Passwort setzt die ${number(days)} Tage neu.`,
        }),
      // Sicherheitsaussage
      reachTitle: 'Was Windows Hello freigibt',
      // Sicherheitsaussage
      description:
        'Eine Windows-Hello-Geste (Gesicht, Fingerabdruck oder Windows-PIN) ersetzt beim Entsperren das Master-Passwort. Gilt nur auf diesem PC und in diesem Windows-Konto.',
      // Sicherheitsaussage
      pin: 'Wichtig: Windows Hello erlaubt immer auch deine Windows-PIN – wer sie kennt und an diesem PC in deinem Windows-Konto angemeldet ist, kann Kryptris entsperren, sofern weder Authenticator-Code noch Sicherheitsschlüssel eingerichtet sind. Beide bleiben mit Windows Hello erforderlich; wir empfehlen, mindestens eines davon vor Windows Hello einzurichten.',
      /** {days} is WINDOWS_HELLO_VALIDITY_DAYS, {attempts} WINDOWS_HELLO_MAX_ATTEMPTS. */
      // Sicherheitsaussage
      limits: (days: number, attempts: number) =>
        `${plural(days, { one: `Nach ${number(days)} Tag`, other: `Nach ${number(days)} Tagen` })} ohne Master-Passwort und nach ${plural(attempts, { one: `${number(attempts)} Versuch`, other: `${number(attempts)} Versuchen` })} ohne Erfolg pausiert Windows Hello bis zum nächsten Entsperren mit dem Master-Passwort. Über Remotedesktop ist Windows Hello gesperrt. Für Backups, auf anderen PCs und für die Wiederherstellung hilft Windows Hello nicht.`,
      // Sicherheitsaussage
      ends: 'Ein neues Master-Passwort, die Wiederherstellung mit dem Wiederherstellungsschlüssel, ein wiederhergestelltes Backup, ein importiertes Tresor-Paket und das Hinzufügen oder Entfernen von Authenticator-Code oder Sicherheitsschlüssel schalten Windows Hello aus; danach kannst du es neu einrichten.',
      // Sicherheitsaussage
      reach:
        'Wer die Schnellentsperrung einmal erfolgreich nutzt, kann alle Daten dieses Profils lesen – auch Backups. Ein späterer Passwortwechsel macht das nicht rückgängig.',
      setUp: 'Windows Hello einrichten',
      // Sicherheitsaussage
      tpm: 'Windows fragt danach ein- oder zweimal nach Windows Hello. Kryptris richtet Windows Hello nur ein, wenn Windows den Schlüssel nachweisbar in einem Sicherheitschip (TPM) ablegt.',
    },
    recovery: {
      replaceTitle: 'Wiederherstellungsschlüssel ersetzen',
      createTitle: 'Wiederherstellungsschlüssel erstellen',
      // Sicherheitsaussage
      description:
        'Nach dem Master-Passwort wird der neue Schlüssel einmal angezeigt. Aktiviert wird er erst nach einer zweiten Gruppenbestätigung.',
      // Sicherheitsaussage
      oldStaysTitle: 'Der bisherige Schlüssel bleibt vorerst gültig',
      // Sicherheitsaussage
      oldStays:
        'Erst die anschließende korrekte Gruppenbestätigung aktiviert den neuen Schlüssel und macht den alten ungültig.',
      /** Typed to confirm; only this dialog compares it, main never receives it. */
      replacePhrase: 'ERSETZEN',
      createPhrase: 'ERSTELLEN',
      typePhrase: (phrase: string) => `Zur Bestätigung ${phrase} eingeben`,
      showNewKey: 'Neuen Schlüssel anzeigen',
      createKey: 'Schlüssel erstellen',
      prepareFailed: 'Schlüssel konnte nicht vorbereitet werden',
      saveTitle: 'Neuen Wiederherstellungsschlüssel sichern',
      // Sicherheitsaussage
      saveDescription:
        'Der alte Schlüssel bleibt gültig, bis du die ausgewählten Gruppen korrekt bestätigst.',
      // Sicherheitsaussage
      keepHint:
        'Drucke den Schlüssel aus oder schreibe ihn vollständig ab und verwahre ihn getrennt vom Gerät. Nach erfolgreicher Bestätigung wird der alte Schlüssel ungültig.',
      // Sicherheitsaussage
      keepOld: 'Abbrechen und alten Schlüssel behalten',
      activate: 'Gruppen bestätigen und aktivieren',
      confirmFailed: 'Gruppenbestätigung fehlgeschlagen',
      activated: 'Neuer Wiederherstellungsschlüssel aktiviert',
    },
    window: {
      title: 'Fenster & Windows-Start',
      description: 'Lege fest, wie Kryptris im Infobereich bleibt und mit Windows startet.',
      noTray:
        'Nicht verfügbar: Kryptris konnte kein Symbol im Infobereich anlegen. Ein verborgenes Fenster ließe sich sonst nicht wieder öffnen.',
      minimizeToTray: {
        label: 'Beim Minimieren in den Infobereich ausblenden',
        // Sicherheitsaussage
        description:
          'Das Fenster wird verborgen; die Sitzung bleibt nur gemäß deiner Sperrregel geöffnet.',
      },
      closeToTray: {
        label: 'Beim Schließen in den Infobereich ausblenden',
        description: 'Beenden bleibt über das Kryptris-Menü im Infobereich möglich.',
      },
      startWithWindows: {
        label: 'Mit Windows starten',
        // Sicherheitsaussage
        description:
          'Startet Kryptris lokal mit deiner Windows-Sitzung. Der Tresor bleibt gesperrt.',
      },
      startMinimized: {
        label: 'Beim Windows-Start minimiert öffnen',
        /** {startWithWindows} is the label of that switch. */
        // Sicherheitsaussage
        description: (startWithWindows: string) =>
          `Wirkt nur zusammen mit „${startWithWindows}“ und öffnet nie einen entsperrten Tresor.`,
      },
    },
    reminders: {
      title: 'Lokale Erinnerungen',
      // Sicherheitsaussage
      description:
        'Hinweise werden nur auf diesem Gerät nach dem Entsperren erzeugt und enthalten keine Geheimwerte.',
      rotation: {
        label: 'An Passwortrotation erinnern',
        description: 'Zeigt einen allgemeinen lokalen Hinweis für fällige Rotationstermine.',
      },
      expiry: {
        label: 'An Ablaufdaten erinnern',
        description: 'Zeigt einen allgemeinen lokalen Hinweis für hinterlegte Ablaufdaten.',
      },
      backup: {
        label: 'An Backup-Prüfungen erinnern',
        // Sicherheitsaussage
        description: 'Erinnert lokal an eine fällige Backup-Prüfung ohne Tresor- oder Pfadangaben.',
      },
    },
    storage: {
      title: 'Speicher & Protokoll',
      // Sicherheitsaussage
      description: 'Grenzen für lokale Anhänge und das verschlüsselte Aktivitätsprotokoll.',
      attachmentLimit: 'Anhangslimit (MB)',
      maxEvents: 'Max. Ereignisse',
      retentionDays: 'Aufbewahrung (Tage)',
      // Sicherheitsaussage
      notice:
        'Fachliche Metadaten, Suchindex, Aktivitätsprotokoll und Anhangsnamen bleiben verschlüsselt. Diagnoseprotokolle enthalten keine Tresorinhalte.',
    },
    errorLog: {
      title: 'Fehlerprotokoll',
      // Sicherheitsaussage
      description:
        'Technische Fehler ohne Inhalte (keine Einträge, Titel, Pfade oder Passwörter). Die Datei bleibt auf diesem Gerät und wird nie gesendet.',
      open: 'Protokoll öffnen',
    },
  },
  /** The overview of the Security page (SecurityView). */
  security: {
    /** The groups of entry findings. */
    groups: {
      weak: 'Schwach',
      reused: 'Wiederverwendet',
      old: 'Alt/Rotation fällig',
      'two-factor': 'Ohne Zwei-Faktor-Schutz',
      expiry: 'Ablauf fällig',
      incomplete: 'Unvollständig',
      'unprotected-key': 'Schlüssel ohne Passphrase',
      'sensitive-field': 'Sichtbare sensible Felder',
    },
    /** Main's finding for one entry, by kind: what was found and what to do about it. */
    entryFindings: {
      'rotation-due': {
        title: 'Rotation fällig',
        recommendation: 'Bestätige nach dem Ändern des Geheimnisses die Rotation.',
        /** {date} is the due date as stored, YYYY-MM-DD. */
        recommendationSince: (date: string) =>
          `Bestätige nach dem Ändern des Geheimnisses die Rotation (fällig seit ${date}).`,
      },
      'two-factor-missing': {
        title: 'Kein lokal bestätigter Zwei-Faktor-Schutz',
        recommendation:
          'Prüfe den Anbieter und markiere den lokalen Zwei-Faktor-Status im Eintrag.',
      },
      'expiry-reminder-due': {
        title: 'Ablauf-Erinnerung fällig',
        recommendation:
          'Prüfe Laufzeit oder Gültigkeit und aktualisiere anschließend das Erinnerungsdatum.',
      },
      weak: {
        title: 'Schwaches Passwort',
        recommendation: 'Ersetze es durch ein langes, einzigartiges Passwort oder eine Passphrase.',
      },
      old: {
        title: 'Lange nicht geändert',
        /** {days} is the setting, at least 30. */
        recommendation: (days: number) =>
          plural(days, {
            one: `Prüfe, ob dieses Geheimnis nach mehr als ${String(days)} Tag erneuert werden sollte.`,
            other: `Prüfe, ob dieses Geheimnis nach mehr als ${String(days)} Tagen erneuert werden sollte.`,
          }),
      },
      incomplete: {
        title: 'Unvollständiger Eintrag',
        recommendation: 'Ergänze die für die Anmeldung erforderlichen Angaben.',
      },
      'unprotected-key': {
        title: 'Privater Schlüssel ohne Passphrase',
        recommendation: 'Schütze den privaten Schlüssel mit einer starken, separaten Passphrase.',
      },
      'sensitive-field': {
        title: 'Sichtbares sensibles Feld',
        /** {label} is the field's own label, user data. */
        recommendation: (label: string) => `Markiere das Feld „${label}“ als Geheimnis.`,
      },
      reused: {
        title: 'Mehrfach verwendetes Passwort',
        recommendation: 'Vergib für jeden Zugang ein eigenes zufälliges Passwort.',
      },
    },
    /** The areas of the overview and what each one rates. */
    cards: {
      credentials: {
        title: 'Zugangsdaten',
        // Sicherheitsaussage
        description: 'Bewertet schwache, wiederverwendete und veraltete Passwörter lokal.',
      },
      'data-quality': {
        title: 'Datenqualität',
        description: 'Findet unvollständige oder technisch auffällige Tresoreinträge.',
      },
      factors: {
        title: 'Zusätzliche Faktoren',
        description: 'Prüft, ob ein zusätzlicher lokaler Entsperrfaktor eingerichtet ist.',
      },
      backup: {
        title: 'Backups',
        description: 'Bewertet die lokale Backup-Konfiguration und den letzten Backup-Stand.',
      },
      recovery: {
        title: 'Wiederherstellung',
        description: 'Zeigt, ob der Wiederherstellungsschlüssel zuletzt erfolgreich geprüft wurde.',
      },
      kdf: {
        title: 'Schlüsselableitung',
        description: 'Prüft die lokalen Parameter der Master-Passwort-Ableitung.',
      },
      integrity: {
        title: 'Datenintegrität',
        // Sicherheitsaussage
        description: 'Prüft Container, Verweise und Anhänge ohne Geheimwerte auszugeben.',
      },
      'breach-list': {
        title: 'Lokaler Datenleckabgleich',
        // Sicherheitsaussage
        description: 'Vergleicht Passwörter ausschließlich mit einer lokal importierten Hashliste.',
      },
    },
    /** What an area found, by main's finding code. */
    findings: {
      'credential-findings': 'Zugangsdaten benötigen Aufmerksamkeit.',
      'data-quality-findings': 'Datenqualitätsbefunde liegen vor.',
      'additional-factor-missing': 'Kein zusätzlicher Entsperrfaktor ist eingerichtet.',
      'automatic-backup-disabled': 'Automatische Backups sind deaktiviert.',
      'automatic-backup-missing': 'Es wurde noch kein automatisches Backup erstellt.',
      'automatic-backup-stale': 'Das letzte automatische Backup ist veraltet.',
      'recovery-not-configured': 'Kein Wiederherstellungsschlüssel ist eingerichtet.',
      'recovery-never-tested': 'Der Wiederherstellungsschlüssel wurde noch nie geprüft.',
      'recovery-test-failed': 'Die letzte Wiederherstellungsprüfung ist fehlgeschlagen.',
      'recovery-test-stale': 'Die letzte erfolgreiche Wiederherstellungsprüfung ist veraltet.',
      'kdf-outdated': 'Die Parameter der Schlüsselableitung sollten aktualisiert werden.',
      'integrity-not-run': 'Die Datenintegrität wurde noch nicht geprüft.',
      'integrity-failed': 'Die letzte Integritätsprüfung hat Befunde ergeben.',
      'breach-list-not-configured': 'Es ist keine lokale Datenleckliste eingerichtet.',
      'breach-list-missing': 'Die eingerichtete Datenleckliste fehlt.',
      'breach-list-corrupt': 'Die lokale Datenleckliste ist beschädigt.',
      'breached-passwords-found': 'Der lokale Abgleich hat betroffene Passwörter erkannt.',
    },
    /** The button of an area; "none" stands in place of the button. */
    actions: {
      'review-credentials': 'Zugangsdaten prüfen',
      'review-data-quality': 'Datenqualität öffnen',
      'open-factor-settings': 'Faktoren verwalten',
      'open-backups': 'Backups öffnen',
      'test-recovery': 'Schlüssel testen',
      'change-master-password': 'Master-Passwort ändern',
      'run-integrity': 'Integrität prüfen',
      'configure-breach-list': 'Liste importieren',
      'review-breach-findings': 'Befunde anzeigen',
      none: 'Kein Handlungsbedarf',
    },
    /** A finding of the technical integrity check, by main's code. */
    integrityFindings: {
      'profile-invalid': 'Das Profilformat konnte nicht verifiziert werden.',
      'profile-metadata-invalid': 'Geschützte Profilmetadaten sind ungültig.',
      'profile-factor-invalid': 'Die Metadaten eines Zusatzfaktors sind ungültig.',
      'vault-registry-mismatch': 'Tresorregister und gespeicherte Tresore stimmen nicht überein.',
      'vault-container-invalid': 'Ein Tresorcontainer konnte nicht verifiziert werden.',
      'audit-invalid': 'Das lokale Aktivitätsprotokoll konnte nicht verifiziert werden.',
      'duplicate-vault-id': 'Eine Tresor-ID kommt mehrfach vor.',
      'duplicate-folder-id': 'Eine Ordner-ID kommt mehrfach vor.',
      'duplicate-entry-id': 'Eine Eintrags-ID kommt mehrfach vor.',
      'entry-vault-mismatch': 'Ein Eintrag verweist auf den falschen Tresor.',
      'folder-reference-invalid': 'Eine Ordnerzuordnung ist verwaist.',
      'saved-view-reference-invalid': 'Eine gespeicherte Ansicht enthält verwaiste Verweise.',
      'attachment-reference-duplicate': 'Eine Anhangsreferenz kommt mehrfach vor.',
      'attachment-missing': 'Eine referenzierte Anhangsdatei fehlt.',
      'attachment-orphan': 'Eine Anhangsdatei ist keinem Eintrag zugeordnet.',
      'attachment-container-invalid': 'Ein Anhangscontainer konnte nicht verifiziert werden.',
      'attachment-metadata-mismatch': 'Anhangscontainer und Metadaten stimmen nicht überein.',
    },
    /** Where an integrity finding lies. */
    scopes: {
      profile: 'Profil',
      vault: 'Tresor',
      audit: 'Protokoll',
      attachment: 'Anhang',
      reference: 'Verweis',
    },
    recoveryStates: {
      'not-configured': 'Nicht eingerichtet',
      'never-tested': 'Noch nie geprüft',
      failed: 'Letzter Test fehlgeschlagen',
      stale: 'Erfolgreicher Test ist veraltet',
      ready: 'Erfolgreich geprüft',
    },
    breachStates: {
      'not-configured': 'Nicht eingerichtet',
      ready: 'Bereit für lokalen Abgleich',
      missing: 'Lokale Listendatei fehlt',
      corrupt: 'Lokale Listendatei ist beschädigt',
    },
    /** The phase main reports for a running check. */
    phases: {
      entries: 'Einträge werden lokal bewertet',
      profile: 'Profilcontainer wird geprüft',
      vaults: 'Tresorcontainer werden geprüft',
      references: 'Lokale Verweise werden geprüft',
      attachments: 'Anhänge werden authentifiziert geprüft',
      audit: 'Aktivitätsprotokoll wird geprüft',
      'source-validate': 'Quelldatei wird validiert und indexiert',
      'index-validate': 'Lokaler Index wird verifiziert',
      'password-scan': 'Passwörter werden lokal abgeglichen',
    },
    /** The running check, by kind. */
    jobs: {
      'security-center': 'Sicherheitsbereiche werden bewertet',
      integrity: 'Datenintegrität wird geprüft',
      'breach-import': 'Datenleckliste wird importiert',
      'breach-scan': 'Lokaler Datenleckabgleich läuft',
    },
    job: {
      preparing: 'Lokale Aufgabe wird vorbereitet',
      running: 'Lokale Aufgabe läuft',
      progress: (completed: number, total: number) => `${String(completed)} von ${String(total)}`,
      completed: (completed: number, total: number) =>
        `${String(completed)} von ${String(total)} abgeschlossen`,
      waiting: 'Wird vorbereitet',
      /** The progress bar: the check and its phase. */
      label: (title: string, phase: string) => `${title}: ${phase}`,
    },
    preparing: 'Die lokale Sicherheitsbewertung wird vorbereitet …',
    /** {max} is the top of the scale. */
    score: {
      label: (score: number, max: number) =>
        `Lokaler Vorsorgewert ${String(score)} von ${String(max)}`,
      outOf: (max: number) => `von ${String(max)}`,
      good: 'Gute lokale Vorsorge',
      some: 'Einige Bereiche brauchen Aufmerksamkeit',
      open: 'Wichtige lokale Maßnahmen sind offen',
      // Sicherheitsaussage
      explanation: (date: string) =>
        `Berechnet am ${date}. Der Wert bewertet nur lokale Einstellungen und Tresordaten und ist keine Aussage über Malware, ein kompromittiertes Windows-System oder andere Programme.`,
      rescan: 'Neu bewerten',
    },
    /** Read out by screen readers while and after a check runs. */
    live: {
      centerStarted: 'Die lokale Sicherheitsbewertung wurde gestartet.',
      centerDone: (score: number, max: number) =>
        `Lokaler Vorsorgewert: ${String(score)} von ${String(max)}.`,
      centerFailed: 'Die lokale Sicherheitsbewertung konnte nicht abgeschlossen werden.',
      integrityStarted: 'Die lokale Integritätsprüfung wurde gestartet.',
      integrityClean: 'Die lokale Integritätsprüfung wurde ohne Befund abgeschlossen.',
      integrityFindings: (count: number) =>
        plural(count, {
          one: `Die Integritätsprüfung hat ${String(count)} Befund ergeben.`,
          other: `Die Integritätsprüfung hat ${String(count)} Befunde ergeben.`,
        }),
      integrityFailed: 'Die Integritätsprüfung konnte nicht abgeschlossen werden.',
      // Sicherheitsaussage
      breachImporting: 'Die lokale Datenleckliste wird validiert und indexiert.',
      breachImportEnded: 'Der Import wurde vor der Dateiauswahl beendet.',
      breachImportFailed: 'Die lokale Datenleckliste konnte nicht importiert werden.',
      // Sicherheitsaussage
      breachScanStarted: 'Der vollständig lokale Datenleckabgleich wurde gestartet.',
      breachScanClean: 'Der lokale Datenleckabgleich wurde ohne Befund abgeschlossen.',
      breachScanFindings: (count: number) =>
        plural(count, {
          one: `${String(count)} betroffener Eintrag wurde lokal erkannt.`,
          other: `${String(count)} betroffene Einträge wurden lokal erkannt.`,
        }),
      breachScanFailed: 'Der lokale Datenleckabgleich konnte nicht abgeschlossen werden.',
      cancelRequested: 'Der Abbruch wurde angefordert.',
      alreadyDone: 'Die lokale Prüfung war bereits abgeschlossen.',
    },
    notices: {
      recoveryReady: 'Wiederherstellungsschlüssel erfolgreich geprüft',
      recoveryNotReady: 'Wiederherstellungsprüfung nicht erfolgreich',
      breachImported: 'Lokale Datenleckliste importiert',
      // Sicherheitsaussage
      noNetwork: 'Es wurde kein Netzwerk verwendet.',
      breachRemoved: 'Lokale Datenleckliste entfernt',
      integritySaved: 'Technischer Integritätsbericht gespeichert',
    },
    actionFailed: 'Aktion nicht abgeschlossen',
    findingsTitle: 'Einträge mit Handlungsbedarf',
    noFindings: {
      title: 'Keine Eintragsbefunde',
      description: 'Die lokale Bewertung hat derzeit keine konkreten Eintragsempfehlungen.',
    },
    group: {
      /** The toggle of a group, read out with its count. */
      label: (label: string, count: number) =>
        plural(count, {
          one: `${label}, ${String(count)} Befund`,
          other: `${label}, ${String(count)} Befunde`,
        }),
      shown: (shown: number, total: number) =>
        plural(total, {
          one: `${String(shown)} von ${String(total)} Befund angezeigt`,
          other: `${String(shown)} von ${String(total)} Befunden angezeigt`,
        }),
      showAll: 'Alle anzeigen',
      showMore: (count: number) => `Weitere ${String(count)} anzeigen`,
    },
    /** Below the title of an entry with a finding: what was found and in which vault. */
    entryFinding: (finding: string, vault: string) => `${finding} · Tresor ${vault}`,
    areasTitle: 'Bereiche',
    areasLabel: 'Lokale Sicherheitsbereiche',
    /** After the findings of an area that main has not rated yet. */
    notCalculated: 'Noch nicht berechnet.',
    deeperTitle: 'Vertiefende Prüfungen',
    unavailable: 'Status nicht verfügbar.',
    recovery: {
      title: 'Wiederherstellungsbereitschaft',
      // Sicherheitsaussage
      description: 'Der Schlüssel selbst wird nie angezeigt oder im Bericht gespeichert.',
      loading: 'Wiederherstellungsstatus wird geladen …',
      lastTest: 'Letzter Test',
      never: 'Noch nie',
      dueAfter: 'Erneut fällig nach',
      days: (days: number) =>
        plural(days, { one: `${String(days)} Tag`, other: `${String(days)} Tagen` }),
      test: 'Schlüssel lokal testen',
      // Sicherheitsaussage
      notConfigured: 'Richte zuerst in den Einstellungen einen Wiederherstellungsschlüssel ein.',
      dialog: {
        title: 'Wiederherstellungsschlüssel testen',
        // Sicherheitsaussage
        description:
          'Der Schlüssel wird nur im Main-Prozess geprüft und weder gespeichert noch protokolliert.',
        // Sicherheitsaussage
        hint: 'Gib den vollständigen Schlüssel ein. Der normale Entsperrversuch und dieser Test besitzen getrennte Fehlversuchszähler.',
        failed: 'Prüfung fehlgeschlagen',
        submit: 'Schlüssel lokal prüfen',
      },
    },
    integrity: {
      title: 'Technische Integritätsprüfung',
      description: 'Prüft lokale Container, IDs, Verweise, Anhänge und Auditdaten.',
      noReport: 'In dieser Sitzung liegt noch kein Bericht vor.',
      clean: 'Ohne Befund abgeschlossen',
      findings: (count: number) =>
        plural(count, {
          one: `${String(count)} technischer Befund`,
          other: `${String(count)} technische Befunde`,
        }),
      /** {date} is when the check ran. */
      scanned: (vaults: number, entries: number, attachments: number, date: string) =>
        `${plural(vaults, { one: `${String(vaults)} Tresor`, other: `${String(vaults)} Tresore` })}, ${plural(entries, { one: `${String(entries)} Eintrag`, other: `${String(entries)} Einträge` })} und ${plural(attachments, { one: `${String(attachments)} Anhang`, other: `${String(attachments)} Anhänge` })} geprüft · ${date}`,
      /** Where the finding lies, and how severe it is. */
      scope: (scope: string, severity: string) => `Bereich: ${scope} · ${severity}`,
      save: 'Technischen Bericht speichern',
    },
    breach: {
      // Sicherheitsaussage
      description: 'Eine importierte Hashliste wird ausschließlich auf diesem Gerät verwendet.',
      loading: 'Status der lokalen Datenleckliste wird geladen …',
      source: 'Quelle',
      unnamed: 'Ohne Bezeichnung',
      asOf: 'Stand',
      unknown: 'Unbekannt',
      imported: 'Importiert',
      records: 'Datensätze',
      replace: 'Liste ersetzen',
      scan: 'Lokal abgleichen',
      remove: 'Liste entfernen',
      noScan: {
        title: 'Noch kein Abgleich in dieser Sitzung',
        // Sicherheitsaussage
        description: 'Der Abgleich gibt weder Passwörter noch Hashwerte aus.',
      },
      noMatches: 'Keine Treffer',
      affected: (count: number) =>
        plural(count, {
          one: `${String(count)} betroffener Eintrag`,
          other: `${String(count)} betroffene Einträge`,
        }),
      /** {date} is when the check ran. */
      checked: (passwords: number, entries: number, date: string) =>
        `${plural(passwords, { one: `${String(passwords)} Passwort`, other: `${String(passwords)} Passwörter` })} in ${plural(entries, { one: `${String(entries)} Eintrag`, other: `${String(entries)} Einträgen` })} geprüft · ${date}`,
      found: 'Passwort in lokaler Datenleckliste gefunden',
      change: 'Ändere dieses Passwort beim betroffenen Dienst.',
      importDialog: {
        title: 'Lokale Datenleckliste importieren',
        description:
          'Kryptris akzeptiert das dokumentierte SHA-1-Count-Format. Nach der Metadateneingabe wählst du eine lokale Datei aus.',
        sourceLabel: 'Bezeichnung der Quelle',
        sourceLabelHint:
          'Nur eine sachliche Bezeichnung, keine Webadresse oder vertrauliche Notiz.',
        sourceDate: 'Stand der Liste',
        sourceDateHint: 'Das veröffentlichte Datum des lokalen Datenbestands.',
        // Sicherheitsaussage
        local:
          'Der Import validiert und indexiert die Datei lokal. Kryptris lädt keine Liste aus dem Internet.',
        choose: 'Lokale Datei auswählen',
      },
      removeDialog: {
        title: 'Lokale Datenleckliste entfernen?',
        // Sicherheitsaussage
        description:
          'Der lokale Hashindex und seine Metadaten werden entfernt. Tresoreinträge bleiben unverändert.',
        reimportTitle: 'Erneuter Import erforderlich',
        reimport: 'Weitere Datenleckabgleiche sind erst nach einem neuen lokalen Import möglich.',
        confirm: 'Ich möchte die lokale Datenleckliste von diesem Gerät entfernen.',
      },
    },
  },
  /** Duplicates and data quality, the two checks on the tabs of the Sicherheit page. */
  dataQuality: {
    /** Why a pair of entries is shown, by main's reason code. */
    reasons: {
      title: 'Gleicher oder sehr ähnlicher Titel',
      'credential-username': 'Übereinstimmender Benutzername',
      'credential-website-host': 'Gleiche Website',
      'credential-app-name': 'Gleiche Anwendung',
      'credential-password': 'Übereinstimmendes Passwort',
      'credential-totp-secret': 'Gleiche Zwei-Faktor-Konfiguration',
      'secure-note-content': 'Übereinstimmender Notizinhalt',
      'credit-card-number': 'Gleiche Kartennummer',
      'credit-card-cardholder': 'Gleicher Karteninhaber',
      'credit-card-issuer': 'Gleicher Kartenaussteller',
      'credit-card-expiry': 'Gleiches Ablaufdatum',
      'credit-card-website-host': 'Gleiche Karten-Website',
      'identity-name': 'Übereinstimmender Name',
      'identity-email': 'Übereinstimmende E-Mail-Adresse',
      'identity-phone': 'Übereinstimmende Telefonnummer',
      'identity-address': 'Übereinstimmende Adresse',
      'identity-government-id': 'Übereinstimmendes Ausweisdokument',
      'wifi-ssid': 'Gleicher WLAN-Name',
      'wifi-router-host': 'Gleiche Router-Adresse',
      'wifi-router-username': 'Gleicher Router-Benutzername',
      'wifi-password': 'Übereinstimmendes WLAN-Passwort',
      'software-product': 'Gleiches Softwareprodukt',
      'software-order-number': 'Gleiche Bestellnummer',
      'software-download-host': 'Gleiche Download-Website',
      'software-license-key': 'Übereinstimmender Lizenzschlüssel',
      'ssh-host': 'Gleicher SSH-Host',
      'ssh-username': 'Gleicher SSH-Benutzername',
      'ssh-fingerprint': 'Übereinstimmender Fingerabdruck',
      'ssh-public-key': 'Übereinstimmender öffentlicher Schlüssel',
      'ssh-private-key': 'Übereinstimmender privater Schlüssel',
      'file-description': 'Übereinstimmende Dateibeschreibung',
      'file-attachment': 'Gleicher authentifizierter Anhang',
      'custom-description': 'Übereinstimmende Beschreibung',
      'custom-field': 'Übereinstimmendes eigenes Feld',
      'custom-secret-field': 'Übereinstimmendes geheimes Feld',
    },
    /** A data quality finding, by main's finding code. */
    findings: {
      'invalid-url': {
        title: 'Ungültige Webadresse',
        description:
          'Eine gespeicherte Webadresse kann nicht zuverlässig als URL verarbeitet werden.',
      },
      'url-needs-normalization': {
        title: 'Webadresse kann vereinheitlicht werden',
        description:
          'Leerzeichen oder ein fehlendes HTTPS-Schema verhindern eine einheitliche Darstellung.',
      },
      'duplicate-website': {
        title: 'Website doppelt eingetragen',
        description: 'Dieselbe Website ist in diesem Eintrag mehrfach hinterlegt.',
      },
      'similar-website': {
        title: 'Sehr ähnliche Websites',
        description:
          'Mehrere Websites dieses Eintrags sind sehr ähnlich und sollten bewusst geprüft werden.',
      },
      'empty-title': {
        title: 'Titel fehlt',
        description: 'Ein Eintrag besitzt keinen verständlichen Titel.',
      },
      'import-placeholder-title': {
        title: 'Platzhaltertitel aus Import',
        description: 'Ein importierter Eintrag verwendet noch einen allgemeinen Platzhaltertitel.',
      },
      'expired-credit-card': {
        title: 'Kreditkarte abgelaufen',
        description: 'Das hinterlegte Ablaufdatum dieser Kreditkarte liegt in der Vergangenheit.',
      },
      'expired-license': {
        title: 'Lizenz abgelaufen',
        description:
          'Das hinterlegte Ablaufdatum dieser Softwarelizenz liegt in der Vergangenheit.',
      },
      'unusual-totp-parameters': {
        title: 'Ungewöhnliche Zwei-Faktor-Einstellungen',
        description:
          'Zeitraum, Stellenzahl oder Algorithmus weichen von häufig verwendeten Einstellungen ab.',
      },
      'attachment-metadata-mismatch': {
        title: 'Anhangsmetadaten passen nicht',
        description: 'Gespeicherte Metadaten und authentifizierter Anhang stimmen nicht überein.',
      },
      'attachment-file-missing': {
        title: 'Anhangsdatei fehlt',
        description: 'Zu einem gespeicherten Anhang wurde keine zugehörige lokale Datei gefunden.',
      },
      'attachment-file-corrupt': {
        title: 'Anhang konnte nicht verifiziert werden',
        description: 'Die lokale Anhangsdatei hat die authentifizierte Prüfung nicht bestanden.',
      },
      'attachment-file-orphan': {
        title: 'Verwaiste Anhangsdatei',
        description: 'Eine lokale Anhangsdatei ist keinem vorhandenen Eintrag mehr zugeordnet.',
      },
      'orphan-folder-reference': {
        title: 'Ordnerzuordnung ist verwaist',
        description: 'Ein Eintrag verweist auf einen Ordner, der nicht mehr vorhanden ist.',
      },
      'saved-view-orphan-reference': {
        title: 'Gespeicherte Ansicht enthält verwaiste Verweise',
        description:
          'Eine gespeicherte Ansicht verweist auf einen nicht mehr vorhandenen Ordner oder Tag.',
      },
    },
    /** What a finding refers to. */
    references: { entry: 'Eintrag', 'saved-view': 'Gespeicherte Ansicht', attachment: 'Anhang' },
    /** The phase of a running check, by main's phase name. */
    phases: {
      indexing: 'Einträge werden vorbereitet',
      matching: 'Mögliche Dubletten werden verglichen',
      entries: 'Einträge werden geprüft',
      attachments: 'Anhänge werden authentifiziert geprüft',
      'saved-views': 'Gespeicherte Ansichten werden geprüft',
    },
    /** The running check, by kind; its progress texts are those of security.job. */
    jobs: {
      duplicates: 'Dubletten werden geprüft',
      'data-quality': 'Datenqualität wird geprüft',
    },
    preparing: 'Prüfung wird vorbereitet',
    running: 'Lokale Prüfung läuft',
    actionFailed: 'Aktion fehlgeschlagen',
    /** The accessible names of the two panels. */
    duplicatesLabel: 'Dubletten',
    dataQualityLabel: 'Datenqualität',
    checkNow: 'Jetzt prüfen',
    refresh: 'Aktualisieren',
    /** Read out by screen readers when a check or an action starts, ends or fails. */
    live: {
      duplicatesRefreshing: 'Dublettenprüfung wird aktualisiert.',
      duplicatesStarted: 'Dublettenprüfung wurde gestartet.',
      duplicatesFound: (count: number) =>
        plural(count, {
          one: 'Ein mögliches Dublettenpaar wurde gefunden.',
          other: `${String(count)} mögliche Dublettenpaare wurden gefunden.`,
        }),
      duplicatesFailed: 'Die Dublettenprüfung konnte nicht abgeschlossen werden.',
      qualityRefreshing: 'Datenqualitätsprüfung wird aktualisiert.',
      qualityStarted: 'Datenqualitätsprüfung wurde gestartet.',
      findingsFound: (count: number) =>
        plural(count, {
          one: 'Ein Datenqualitätsbefund wurde gefunden.',
          other: `${String(count)} Datenqualitätsbefunde wurden gefunden.`,
        }),
      qualityFailed: 'Die Datenqualitätsprüfung konnte nicht abgeschlossen werden.',
      cancelRequested: 'Abbruch wurde angefordert.',
      alreadyEnded: 'Die Prüfung war bereits abgeschlossen oder wurde schon beendet.',
      cancelFailed: 'Die Prüfung konnte nicht abgebrochen werden.',
      mergeOpened: 'Merge-Vorschau wurde geöffnet.',
      mergeLoadFailed: 'Die Merge-Vorschau konnte nicht geladen werden.',
      // Sicherheitsaussage
      merged: 'Die Einträge wurden zusammengeführt. Der doppelte Eintrag liegt im Papierkorb.',
      mergeFailed: 'Die Einträge konnten nicht zusammengeführt werden.',
      // Sicherheitsaussage
      keptSeparate:
        'Die beiden Einträge bleiben unverändert und wurden aus dieser Ergebnisliste ausgeblendet.',
      trashed: 'Der ausgewählte Eintrag wurde in den Papierkorb verschoben.',
      trashFailed: 'Der Eintrag konnte nicht in den Papierkorb verschoben werden.',
      previewOpened: 'Die Korrekturvorschau wurde geöffnet.',
      previewFailed: 'Die Korrekturvorschau konnte nicht geladen werden.',
      fixApplied: 'Die bestätigte Korrektur wurde angewendet.',
      fixFailed: 'Die Korrektur konnte nicht angewendet werden.',
    },
    duplicates: {
      title: 'Mögliche Dubletten',
      // Sicherheitsaussage
      description:
        'Gründe werden aus normalisierten Merkmalen abgeleitet. Werte bleiben im entsperrten Arbeitsspeicher.',
      mergedTitle: 'Einträge zusammengeführt',
      copiedAttachments: (count: number) =>
        plural(count, {
          one: 'Ein Anhang wurde übernommen.',
          other: `${String(count)} Anhänge wurden übernommen.`,
        }),
      deduplicatedAttachments: (count: number) =>
        plural(count, {
          one: 'Ein bereits vorhandener Anhang wurde nicht doppelt gespeichert.',
          other: `${String(count)} bereits vorhandene Anhänge wurden nicht doppelt gespeichert.`,
        }),
      searching: 'Dubletten werden lokal gesucht …',
      emptyTitle: 'Noch keine Dublettenprüfung',
      // Sicherheitsaussage
      emptyDescription: 'Starte die lokale Prüfung. Es wird nichts dauerhaft indiziert.',
      check: 'Dubletten prüfen',
      /** The figures above the list; each label stands under its number. */
      summary: {
        label: 'Zusammenfassung der Dublettenprüfung',
        checked: (count: number) =>
          plural(count, { one: 'aktiver Eintrag geprüft', other: 'aktive Einträge geprüft' }),
        pairs: (count: number) => plural(count, { one: 'mögliches Paar', other: 'mögliche Paare' }),
        limited: 'Begrenzt',
        complete: 'Vollständig',
        scope: 'Ergebnisumfang',
      },
      truncatedTitle: 'Ergebnisliste wurde begrenzt',
      truncated:
        'Es existieren weitere mögliche Paare. Bearbeite Treffer und aktualisiere die Prüfung anschließend.',
      noneTitle: 'Keine möglichen Dubletten',
      none: 'Für den aktuellen Stand wurden keine ausreichend ähnlichen Einträge gefunden.',
      likely: 'Wahrscheinliche Dublette',
      possible: 'Mögliche Dublette',
      reasonCount: (count: number) =>
        plural(count, {
          one: `${String(count)} nachvollziehbarer Grund`,
          other: `${String(count)} nachvollziehbare Gründe`,
        }),
      left: 'Eintrag links',
      right: 'Eintrag rechts',
      why: 'Warum dieses Paar angezeigt wird',
      keepSeparate: 'Getrennt behalten',
      leftAsMain: 'Links als Haupteintrag',
      rightAsMain: 'Rechts als Haupteintrag',
      untitled: 'Eintrag ohne Titel',
      noDescription: 'Keine zusätzliche Beschreibung',
      vault: (name: string) => `Tresor: ${name}`,
      changed: (date: string) => `Geändert: ${date}`,
      moveToTrash: 'In Papierkorb verschieben',
    },
    quality: {
      title: 'Lokale Datenqualitätsprüfung',
      // Sicherheitsaussage
      description:
        'Fachliche Korrekturen werden nie automatisch ausgeführt. Jede unterstützte Änderung erhält zuerst eine Vorschau.',
      fixedTitle: 'Korrektur angewendet',
      entriesAdjusted: (count: number) =>
        plural(count, {
          one: 'Ein Eintrag wurde angepasst.',
          other: `${String(count)} Einträge wurden angepasst.`,
        }),
      savedViewsCleaned: (count: number) =>
        plural(count, {
          one: 'Eine gespeicherte Ansicht wurde bereinigt.',
          other: `${String(count)} gespeicherte Ansichten wurden bereinigt.`,
        }),
      checkAgain: 'Starte die Prüfung erneut, um den aktuellen Stand zu sehen.',
      checking: 'Datenqualität wird lokal geprüft …',
      emptyTitle: 'Noch keine Datenqualitätsprüfung',
      // Sicherheitsaussage
      emptyDescription:
        'Die Prüfung untersucht Einträge, Anhänge und fachliche Referenzen ausschließlich lokal.',
      check: 'Datenqualität prüfen',
      /** The figures above the list; each label stands under its number or date. */
      summary: {
        label: 'Zusammenfassung der Datenqualitätsprüfung',
        checked: (count: number) =>
          plural(count, { one: 'Eintrag geprüft', other: 'Einträge geprüft' }),
        findings: (count: number) => plural(count, { one: 'Befund', other: 'Befunde' }),
        date: 'Stand der Prüfung',
      },
      noneTitle: 'Keine Datenqualitätsbefunde',
      none: 'Für den geprüften Stand wurden keine unterstützten Pflegeprobleme gefunden.',
      listLabel: 'Datenqualitätsbefunde',
      /** The badge of a finding, by its severity. */
      severity: { warning: 'Prüfen', info: 'Hinweis' },
      openEntry: 'Eintrag öffnen',
      manual: 'Manuell prüfen',
      reviewFix: 'Korrektur prüfen',
    },
    merge: {
      title: 'Dubletten zusammenführen',
      // Sicherheitsaussage
      description:
        'Wähle für jedes Feld nachvollziehbar die Quelle. Der Haupteintrag bleibt bestehen.',
      close: 'Merge-Vorschau schließen',
      submit: 'Auswahl zusammenführen',
      // Sicherheitsaussage
      survivorKept: 'Haupteintrag bleibt erhalten',
      // Sicherheitsaussage
      duplicateTrashed: 'Doppelter Eintrag kommt in den Papierkorb',
      fieldsTitle: 'Werte pro Feld wählen',
      // Sicherheitsaussage
      fieldsDescription:
        'Geheime Vorschauen bleiben so redigiert, wie der Main-Prozess sie liefert.',
      secretField: 'Geheimes Feld',
      fromSurvivor: 'Aus Haupteintrag',
      fromDuplicate: 'Aus doppeltem Eintrag',
      empty: 'Leer',
      collectionsTitle: 'Sammlungen zusammenführen',
      collectionsDescription: 'Wähle Haupteintrag, doppelten Eintrag oder die Vereinigungsmenge.',
      survivorOnly: 'Nur Haupteintrag',
      duplicateOnly: 'Nur doppelter Eintrag',
      union: 'Zusammenführen',
      unionHint: 'Einmalige Werte aus beiden Einträgen',
      /** How many values of a collection an entry holds. */
      present: (count: number) => `${String(count)} vorhanden`,
      attachmentsTitle: 'Anhangsprüfung',
      // Sicherheitsaussage
      attachments: (count: number) =>
        plural(count, {
          one: 'Ein möglicherweise gleicher Anhang wird vor dem Merge über den authentifizierten Inhaltspfad verifiziert.',
          other: `${String(count)} möglicherweise gleiche Anhänge werden vor dem Merge über den authentifizierten Inhaltspfad verifiziert.`,
        }),
      /** The merge preview's name of each field (set by main), by main's field key. */
      fields: {
        title: 'Titel',
        folderId: 'Ordner',
        favorite: 'Favorit',
        tags: 'Tags',
        note: 'Notiz',
        customFields: 'Eigene Felder',
        attachments: 'Anhänge',
        'credential.username': 'Benutzername',
        'credential.password': 'Passwort',
        'credential.totp': 'Zwei-Faktor-Konfiguration',
        'credential.websites': 'Websites',
        'credential.appNames': 'Anwendungsnamen',
        'credit-card.cardName': 'Kartenname',
        'credit-card.cardholder': 'Karteninhaber',
        'credit-card.number': 'Kartennummer',
        'credit-card.expiryMonth': 'Ablaufmonat',
        'credit-card.expiryYear': 'Ablaufjahr',
        'credit-card.cvc': 'Prüfnummer',
        'credit-card.pin': 'PIN',
        'credit-card.issuer': 'Herausgeber',
        'credit-card.cardType': 'Kartentyp',
        'credit-card.billingAddress': 'Rechnungsadresse',
        'credit-card.servicePhone': 'Servicetelefon',
        'credit-card.website': 'Website',
        'identity.salutation': 'Anrede',
        'identity.firstName': 'Vorname',
        'identity.middleName': 'Weitere Vornamen',
        'identity.lastName': 'Nachname',
        'identity.birthDate': 'Geburtsdatum',
        'identity.idNumber': 'Ausweisnummer',
        'identity.passportNumber': 'Reisepassnummer',
        'identity.taxNumber': 'Steuernummer',
        'identity.emails': 'E-Mail-Adressen',
        'identity.phones': 'Telefonnummern',
        'identity.addresses': 'Adressen',
        'wifi.ssid': 'Netzwerkname',
        'wifi.password': 'WLAN-Passwort',
        'wifi.security': 'WLAN-Sicherheit',
        'wifi.hidden': 'Verstecktes Netzwerk',
        'wifi.routerAddress': 'Router-Adresse',
        'wifi.routerUsername': 'Router-Benutzername',
        'software-license.product': 'Produkt',
        'software-license.manufacturer': 'Hersteller',
        'software-license.version': 'Version',
        'software-license.licenseKey': 'Lizenzschlüssel',
        'software-license.licensedTo': 'Lizenziert für',
        'software-license.purchaseDate': 'Kaufdatum',
        'software-license.activationDate': 'Aktivierungsdatum',
        'software-license.expiryDate': 'Ablaufdatum',
        'software-license.orderNumber': 'Bestellnummer',
        'software-license.downloadUrl': 'Download-Adresse',
        'software-license.purchasePrice': 'Kaufpreis',
        'ssh-key.host': 'SSH-Host',
        'ssh-key.port': 'SSH-Port',
        'ssh-key.username': 'SSH-Benutzername',
        'ssh-key.keyType': 'Schlüsseltyp',
        'ssh-key.fingerprint': 'Fingerabdruck',
        'ssh-key.publicKey': 'Öffentlicher Schlüssel',
        'ssh-key.privateKey': 'Privater Schlüssel',
        'ssh-key.passphrase': 'Passphrase',
        'file.description': 'Dateibeschreibung',
        'custom.description': 'Beschreibung',
        'secure-note.markdown': 'Notizinhalt',
      },
      /** A field without a name of its own. */
      fieldFallback: 'Eintragsfeld',
      /** What main shows of a non-secret value, or of a secret one without revealing it. */
      preview: {
        set: 'Gesetzt',
        noFolder: 'Kein Ordner',
        inFolder: 'Zugeordnet',
        /** A list value. */
        items: (count: number) =>
          plural(count, { one: `${String(count)} Element`, other: `${String(count)} Elemente` }),
        filled: 'Ausgefüllt',
      },
      confirmTitle: 'Merge verbindlich bestätigen',
      // Sicherheitsaussage
      confirm:
        'Ich habe die Feldquellen geprüft. Der doppelte Eintrag wird nach erfolgreichem, atomarem Merge in den Papierkorb verschoben.',
    },
    trash: {
      title: 'Eintrag in den Papierkorb verschieben',
      // Sicherheitsaussage
      description: 'Der andere Eintrag bleibt unverändert. Es werden keine Werte zusammengeführt.',
      close: 'Papierkorb-Bestätigung schließen',
      noticeTitle: 'Ausgewählten Eintrag verschieben',
      // Sicherheitsaussage
      restorable:
        'Der Eintrag kann über den Papierkorb wiederhergestellt werden. Dieses Dublettenpaar verschwindet anschließend aus der aktuellen Ergebnisliste.',
      failed: 'Verschieben fehlgeschlagen',
    },
    fix: {
      title: 'Korrekturvorschau',
      // Sicherheitsaussage
      description: 'Prüfe die fachliche Änderung, bevor Kryptris sie anwendet.',
      close: 'Korrekturvorschau schließen',
      confirm: 'Vorschau bestätigen',
      proposed: 'Vorgeschlagene Änderung',
      validUntil: (date: string) => `Vorschau gültig bis ${date}`,
      /** What each automatic fix does (set by main), by fix code. */
      plans: {
        'normalize-url-https-whitespace': {
          title: 'Webadresse normalisieren',
          description:
            'Leerzeichen werden entfernt und eine eindeutige HTTPS-Adresse wird gespeichert.',
        },
        'remove-exact-duplicate-url': {
          title: 'Doppelte Website entfernen',
          description: 'Nur die exakt doppelte Website-Zeile wird entfernt.',
        },
        'replace-unambiguous-title': {
          title: 'Eindeutigen Titel übernehmen',
          description:
            'Der Platzhalter wird durch einen lokal eindeutig ableitbaren Titel ersetzt.',
        },
        'clear-orphan-folder': {
          title: 'Ungültige Ordnerzuordnung lösen',
          description: 'Der Eintrag bleibt erhalten und wird keinem Ordner mehr zugeordnet.',
        },
        'remove-saved-view-references': {
          title: 'Verwaiste Ansichtsfilter bereinigen',
          description:
            'Nur nicht mehr vorhandene Ordner- und Tag-Verweise werden aus der Ansicht entfernt.',
        },
        'update-authenticated-attachment-metadata': {
          title: 'Anhangsmetadaten berichtigen',
          // Sicherheitsaussage
          description:
            'Größe und Prüfsumme werden aus dem authentifiziert gelesenen Anhang übernommen.',
        },
      },
    },
  },
  /** Import, export and the vault package (Werkzeuge › Importieren, Sichern & Exportieren). */
  transfer: {
    vault: 'Tresor',
    includeAttachments: 'Anhänge einschließen',
    import: {
      title: 'Daten importieren',
      description: 'Quelle auswählen, Felder prüfen und mögliche Dubletten bewusst behandeln.',
      /** The sources of an import, by format: the product and the kind of file it exports. */
      formats: {
        'bitwarden-json': { label: 'Bitwarden', description: 'JSON-Export' },
        'onepassword-csv': { label: '1Password', description: 'CSV-Export' },
        'lastpass-csv': { label: 'LastPass', description: 'CSV-Export' },
        'keepass-csv': { label: 'KeePass / KeePassXC', description: 'CSV-Export' },
        'protonpass-json': { label: 'Proton Pass', description: 'ZIP- oder JSON-Export' },
        'protonpass-csv': { label: 'Proton Pass', description: 'CSV-Export' },
        'dashlane-csv': { label: 'Dashlane', description: 'Credentials-CSV' },
        'nordpass-csv': { label: 'NordPass', description: 'CSV-Export' },
        'roboform-csv': { label: 'RoboForm', description: 'CSV-Export' },
        'chrome-csv': { label: 'Google Chrome', description: 'Passwort-CSV' },
        'edge-csv': { label: 'Microsoft Edge', description: 'Passwort-CSV' },
        'firefox-csv': { label: 'Mozilla Firefox', description: 'Passwort-CSV' },
        'generic-csv': { label: 'Generisches CSV', description: 'Felder selbst zuordnen' },
        'generic-json': { label: 'Generisches JSON', description: 'Felder selbst zuordnen' },
      },
      sourceTitle: 'Quelle und Datei',
      source: 'Quelle',
      chooseFile: 'Datei auswählen und lokal prüfen',
      dropOne: 'Bitte genau eine Importdatei ablegen',
      dropHere: 'Oder Datei hier ablegen',
      // Sicherheitsaussage
      dropLocal: 'Der Dateipfad bleibt im Preload und Main-Prozess; gelesen wird nur lokal.',
      sourceKept: {
        title: 'Quelldatei bleibt erhalten',
        // Sicherheitsaussage
        message:
          'Kryptris löscht Importdateien niemals automatisch. Behandle unverschlüsselte Exporte anschließend sicher.',
      },
      enpass: {
        title: 'Enpass als generisches CSV',
        /** {format} is the label of the generic CSV source. */
        message: (format: string) =>
          `Für Enpass gibt es kein verlässlich dokumentiertes natives Exportlayout. Wähle deshalb „${format}“ und ordne die Spalten selbst zu.`,
      },
      busy: {
        title: 'Ein Import läuft bereits',
        message: 'Schließe zuerst die offene Importvorschau und lege die Datei dann erneut ab.',
      },
      readFailed: 'Importdatei konnte nicht gelesen werden',
      /** The counts of the last import; each label stands after its bare figure. */
      last: {
        title: 'Letzter Import',
        // Sicherheitsaussage
        description: 'Die Zählwerte enthalten keine importierten Feldwerte oder Geheimnisse.',
        checkDuplicates: 'Dubletten prüfen',
        label: 'Importzusammenfassung',
        newEntries: 'neu',
        skipped: 'übersprungen',
        duplicates: 'Dubletten',
        notices: 'Hinweise',
      },
      steps: {
        label: 'Importschritte',
        source: 'Quelle',
        preview: '2 Vorschau',
        import: '3 Import',
      },
      found: (entries: number, errors: number) =>
        `${plural(entries, { one: `${String(entries)} erkannter Eintrag`, other: `${String(entries)} erkannte Einträge` })} · ${String(errors)} Fehler`,
      otherFile: 'Andere Datei',
      passwordUnmapped: {
        title: 'Keine Spalte ist dem Passwort zugeordnet',
        /** {section}, {field} and {apply} are the mapping heading, its password field and button. */
        message: (section: string, field: string, apply: string) =>
          `Die Einträge würden ohne Passwort importiert. Wähle unter „${section}“ bei „${field}“ die Spalte mit den Passwörtern und klicke auf „${apply}“. Enthält die Datei keine Passwörter, kannst du trotzdem importieren.`,
      },
      mapping: {
        title: 'Felder zuordnen',
        apply: 'Zuordnung anwenden',
        /** The fields of an entry a column can be mapped to; also the preview's column heads. */
        fields: {
          title: 'Titel',
          username: 'Benutzername',
          password: 'Passwort',
          url: 'Webseite',
          note: 'Notiz',
          folder: 'Ordner',
          tags: 'Tags',
        },
        skip: 'Nicht importieren',
        profilesFailed: 'Gespeicherte Zuordnungen konnten nicht geladen werden',
        profile: 'Gespeicherte Zuordnung',
        newProfile: 'Neue Zuordnung',
        name: 'Name der Zuordnung',
        update: 'Zuordnung aktualisieren',
        save: 'Zuordnung speichern',
        remove: 'Entfernen',
        // Sicherheitsaussage
        privacy:
          'Gespeichert werden nur Spaltennamen und Zuordnungen, niemals importierte Werte, Passwörter oder Notizen.',
        remapped: 'Felder neu zugeordnet',
        remapFailed: 'Zuordnung fehlgeschlagen',
        nameMissing: {
          title: 'Name für Feldzuordnung fehlt',
          message: 'Gib einen Namen für diese Zuordnung ein.',
        },
        profileSaved: 'Feldzuordnung gespeichert',
        profileSaveFailed: 'Feldzuordnung konnte nicht gespeichert werden',
        profileRemoved: 'Gespeicherte Feldzuordnung entfernt',
        profileRemoveFailed: 'Feldzuordnung konnte nicht entfernt werden',
      },
      /** The heading counts rows; one row can carry several errors. */
      rowsNotImported: (rows: number) =>
        plural(rows, {
          one: 'Eine Zeile wird nicht importiert',
          other: `${String(rows)} Zeilen werden nicht importiert`,
        }),
      /** {message} is main's text for the row. */
      rowError: (row: number, message: string) => `Zeile ${String(row)}: ${message}`,
      preview: {
        title: 'Importvorschau',
        selectAll: 'Alle auswählen',
        emptyTitle: 'Keine Einträge erkannt',
        emptyDescription: 'Prüfe Format und Feldzuordnung.',
        status: 'Status',
        shown: (visible: number, total: number) =>
          plural(total, {
            one: `${String(visible)} von ${String(total)} Zeile angezeigt`,
            other: `${String(visible)} von ${String(total)} Zeilen angezeigt`,
          }),
        showMore: (count: number) =>
          plural(count, {
            one: `Weitere ${String(count)} Zeile anzeigen`,
            other: `Weitere ${String(count)} Zeilen anzeigen`,
          }),
        selected: (selected: number, total: number) =>
          `${String(selected)} von ${String(total)} ausgewählt`,
        // Sicherheitsaussage
        submit: 'Auswahl verschlüsselt importieren',
        untitled: 'Ohne Titel',
        possibleDuplicate: 'Mögliche Dublette',
        ready: 'Bereit',
      },
      imported: (count: number) =>
        plural(count, {
          one: `${String(count)} Eintrag importiert`,
          other: `${String(count)} Einträge importiert`,
        }),
      skipped: (count: number) => `${String(count)} übersprungen`,
      failed: 'Import fehlgeschlagen',
    },
    packageImport: {
      title: 'Kryptris-Tresor-Paket importieren',
      // Sicherheitsaussage
      description:
        'Das Paket wird lokal geprüft und als neuer Tresor mit neuen Schlüsseln angelegt.',
      password: 'Exportpasswort des Pakets',
      // Sicherheitsaussage
      passwordHint: (minimum: number) =>
        `Mindestens ${number(minimum)} Zeichen; es wird nur für diese lokale Prüfung verwendet.`,
      choose: 'Paket auswählen und prüfen',
      exported: 'Exportiert',
      entries: 'Einträge',
      attachments: 'Anhänge',
      targetName: 'Name des neuen Tresors',
      allowSameName: 'Gleichen Tresornamen bewusst erlauben',
      // Sicherheitsaussage
      sameNameHint: 'Der bestehende Tresor wird nicht ersetzt oder zusammengeführt.',
      // Sicherheitsaussage
      newKeys:
        'Quelle, Pfad und alte Schlüssel werden nicht übernommen. Anhänge werden vor der Veröffentlichung mit neuen lokalen Schlüsseln verschlüsselt.',
      other: 'Anderes Paket',
      submit: 'Als neuen Tresor importieren',
      checkFailed: 'Tresor-Paket konnte nicht geprüft werden',
      imported: {
        title: 'Tresor-Paket importiert',
        // Sicherheitsaussage
        message: (entries: number, attachments: number) =>
          `${plural(entries, { one: `${String(entries)} Eintrag`, other: `${String(entries)} Einträge` })} und ${plural(attachments, { one: `${String(attachments)} Anhang`, other: `${String(attachments)} Anhänge` })} wurden lokal verschlüsselt angelegt.`,
      },
      failed: 'Tresor-Paket konnte nicht importiert werden',
    },
    export: {
      // Sicherheitsaussage
      lead: 'Das verschlüsselte Kryptris-Format ist immer die sicherste Wahl.',
      submit: 'Exportziel wählen',
      format: 'Format',
      formats: {
        'vaulta-backup': {
          title: 'Kryptris-Backup',
          // Sicherheitsaussage
          description: 'Verschlüsselt, vollständig und mit Integritätsprüfung',
        },
        json: {
          title: 'JSON',
          // Sicherheitsaussage
          description: 'Strukturiert, aber vollständig unverschlüsselt',
        },
        csv: {
          title: 'CSV',
          // Sicherheitsaussage
          description: 'Kompatibel, aber unverschlüsselt und reduziert',
        },
      },
      scopeCleartext: 'Tresore und Anhänge',
      scopeBackup: 'Vollständiger Backup-Umfang',
      vaultEntries: (count: number) =>
        plural(count, { one: `${String(count)} Eintrag`, other: `${String(count)} Einträge` }),
      // Sicherheitsaussage
      attachmentsCleartext: 'Anhänge werden separat und unverschlüsselt ausgegeben.',
      complete: {
        title: 'Immer vollständig',
        // Sicherheitsaussage
        message:
          'Ein natives Backup enthält alle Tresore, Einträge, Einstellungen, Anhänge und das verschlüsselte Aktivitätsprotokoll. Der Umfang ist absichtlich nicht reduzierbar, damit eine vollständige Wiederherstellung möglich bleibt.',
      },
      confirmTitle: 'Mehrstufige Klartextbestätigung',
      unprotected: {
        title: 'Export ist nicht geschützt',
        // Sicherheitsaussage
        message:
          'Jede Person und jedes Programm mit Zugriff auf den Zielordner kann Passwörter und andere Geheimnisse lesen.',
      },
      // Sicherheitsaussage
      understood: 'Ich verstehe, dass die Datei unverschlüsselt ist.',
      /** {phrase} is confirmations.exportCleartext. */
      confirmLabel: (phrase: string) => `Zur Bestätigung ${phrase} eingeben`,
      // Sicherheitsaussage
      cleartextAdvice:
        'Wähle einen sicheren Zielordner und lösche nicht mehr benötigte Klartextkopien.',
      // Sicherheitsaussage
      backupAdvice: 'Dieses Format bewahrt Verschlüsselung, Anhänge und Integritätsinformationen.',
      // Sicherheitsaussage
      skippedTitle: 'Backup erstellt. Nicht enthalten:',
      backupExported: 'Verschlüsseltes Backup exportiert',
      /** {path} is where the backup was written; {left} counts the attachments left out. */
      // Sicherheitsaussage
      backupIncomplete: (path: string, left: number) =>
        `${path} – ${plural(left, {
          one: `${String(left)} Anhang ist`,
          other: `${String(left)} Anhänge sind`,
        })} nicht enthalten.`,
      cleartextCreated: 'Klartextexport erstellt',
      failed: 'Export fehlgeschlagen',
    },
    packageExport: {
      // Sicherheitsaussage
      lead: 'Ein portables Paket enthält einen Tresor, aber niemals dein Profil oder lokale Keys.',
      submit: 'Paketexportziel wählen',
      title: 'Einzelnen Tresor als Paket exportieren',
      vaultOption: (name: string, count: number) =>
        `${name} (${plural(count, { one: `${String(count)} Eintrag`, other: `${String(count)} Einträge` })})`,
      password: 'Exportpasswort',
      // Sicherheitsaussage
      passwordHint: (minimum: number) =>
        `Mindestens ${number(minimum)} Zeichen; verwende ein eigenständiges Passwort.`,
      repeat: 'Exportpasswort wiederholen',
      // Sicherheitsaussage
      attachmentsEncrypted:
        'Anhänge bleiben im Paket verschlüsselt und werden beim Import neu verschlüsselt.',
      mismatch: 'Die beiden Exportpasswörter stimmen nicht überein.',
      // Sicherheitsaussage
      protection: 'Argon2id und ein eigener zufälliger Paketschlüssel schützen dieses Format.',
      exported: {
        title: 'Verschlüsseltes Tresor-Paket exportiert',
        // Sicherheitsaussage
        // {attachments} is null when the package holds no attachments.
        message: (entries: number, attachments: number | null) =>
          `${plural(entries, { one: `${String(entries)} Eintrag`, other: `${String(entries)} Einträge` })}${attachments === null ? '' : ` und ${plural(attachments, { one: `${String(attachments)} Anhang`, other: `${String(attachments)} Anhänge` })}`}; Pfad und Schlüssel bleiben lokal.`,
      },
      failed: 'Tresor-Paket konnte nicht exportiert werden',
    },
  },
  /** The backup page: create a backup, its status, the dry run and the restore. */
  backup: {
    // Sicherheitsaussage
    lead: 'Sichere alle Tresore und Anhänge in einem integritätsgeschützten nativen Format.',
    createNow: 'Backup jetzt erstellen',
    destination: {
      title: 'Backup-Ziel',
      askEachTime: 'Bei jedem Backup auswählen',
      change: 'In den Einstellungen ändern',
      // Sicherheitsaussage
      separateDrive:
        'Ein getrennt aufbewahrter USB-Datenträger schützt auch bei Ausfall der internen Festplatte.',
    },
    rotation: {
      title: 'Rotation',
      /** Each follows its number: "7 tägliche". */
      daily: 'tägliche',
      weekly: 'wöchentliche',
      monthly: 'monatliche',
      /** {settings} and {tab} are the names of the settings page and its backup tab. */
      automatic: (active: boolean, settings: string, tab: string) =>
        `Automatische Backups: ${active ? 'Aktiv' : 'Inaktiv'}. Ändern unter ${settings} › ${tab}.`,
    },
    health: {
      title: 'Backup-Status',
      // Sicherheitsaussage
      description: 'Lokale, pfadfreie Übersicht über Backups und Probeläufe.',
      loading: 'Backup-Status wird geladen.',
      refreshing: 'Backup-Status wird aktualisiert.',
      updated: 'Backup-Status wurde aktualisiert.',
      failed: 'Backup-Status konnte nicht aktualisiert werden',
      failedLive: 'Backup-Status konnte nicht aktualisiert werden.',
      // Sicherheitsaussage
      loadingLocally: 'Backup-Status wird lokal geladen.',
      reachable: {
        title: 'Backup-Ziel erreichbar',
        message: 'Die zuletzt geprüfte lokale Backup-Ablage ist erreichbar.',
      },
      unreachable: {
        title: 'Backup-Ziel nicht erreichbar',
        message: 'Richte ein Backup-Ziel ein oder verbinde den gewählten Datenträger erneut.',
      },
      sameDrive: {
        title: 'Getrennten Speicherort verwenden',
        // Sicherheitsaussage
        message:
          'Das Backup-Ziel liegt auf demselben Laufwerk wie das Profil. Ein separater Datenträger schützt besser vor Geräteausfällen.',
      },
      unreadable: {
        title: 'Nicht alle Backups lesbar',
        message: (count: number) =>
          plural(count, {
            one: 'Ein vorhandenes Backup konnte nicht als gültiges Kryptris-Backup geprüft werden.',
            other: `${String(count)} vorhandene Backups konnten nicht als gültige Kryptris-Backups geprüft werden.`,
          }),
      },
      summary: {
        label: 'Zusammenfassung der Backups',
        checked: 'Geprüfte Backups',
        totalSize: 'Gesamtgröße',
        daily: 'Tägliche Generationen',
        weekly: 'Wöchentliche Generationen',
        monthly: 'Monatliche Generationen',
        lastSuccess: 'Letztes erfolgreiches Backup',
        lastDryRun: 'Letzter Probelauf',
        none: 'Noch nicht vorhanden',
      },
      latest: {
        /** The heading of the list and its first label. */
        label: 'Letztes geprüftes Backup',
        noneTitle: 'Noch kein Backup geprüft',
        noneMessage:
          'Erstelle ein verschlüsseltes Backup, damit Kryptris den Backup-Stand bewerten kann.',
        mode: 'Art',
        automatic: 'Automatisch',
        manual: 'Manuell',
      },
      lastFailure: 'Letzter fehlgeschlagener Backup-Vorgang',
      /** What went wrong in the last failed backup operation, by its error code. */
      failures: {
        AUTH_FAILED: 'Zugang konnte nicht bestätigt werden',
        AUTH_FACTOR_REQUIRED: 'Ein zusätzlicher Entsperrfaktor fehlt',
        AUTH_RATE_LIMITED: 'Der Zugang ist vorübergehend begrenzt',
        CORRUPT_DATA: 'Das Backup konnte nicht vollständig geprüft werden',
        INVALID_INPUT: 'Die Backup-Anfrage war ungültig',
        LOCKED: 'Kryptris war gesperrt',
        NOT_FOUND: 'Ein benötigtes Backup fehlt',
        CANCELLED: 'Der Vorgang wurde abgebrochen',
        CONFLICT: 'Der Backup-Stand hat sich während des Vorgangs geändert',
        FILE_TOO_LARGE: 'Das Backup überschreitet eine Sicherheitsgrenze',
        UNSUPPORTED_FORMAT: 'Das Backup-Format wird nicht unterstützt',
        UNSAFE_PATH: 'Das Backup-Ziel wurde aus Sicherheitsgründen abgelehnt',
        FEATURE_DISABLED: 'Eine Funktion ist in dieser Version nicht verfügbar',
        INTERNAL: 'Der Backup-Vorgang konnte nicht abgeschlossen werden',
      },
    },
    /** The labels of a backup's figures, in the status and in the last backup of the session. */
    facts: {
      time: 'Zeitpunkt',
      size: 'Größe',
      vaults: 'Tresore',
      attachments: 'Anhänge',
    },
    checkDestination: 'Prüfe das Backup-Ziel und versuche es erneut.',
    created: {
      title: 'Verschlüsseltes Backup erstellt',
      refreshing: 'Der Backup-Status wird aktualisiert.',
      // Sicherheitsaussage
      notIncluded: (count: number) =>
        plural(count, {
          one: `${String(count)} Anhang ist nicht enthalten.`,
          other: `${String(count)} Anhänge sind nicht enthalten.`,
        }),
    },
    failed: 'Backup fehlgeschlagen',
    session: {
      title: 'Letztes Backup dieser Sitzung',
      // Sicherheitsaussage
      notIncludedTitle: 'Backup erstellt. Nicht enthalten:',
    },
    dryRun: {
      title: 'Backup probeweise prüfen',
      // Sicherheitsaussage
      description: 'Prüft ein ausgewähltes Backup vollständig, ohne Daten wiederherzustellen.',
      start: 'Probelauf starten',
      // Sicherheitsaussage
      note: 'Der Probelauf verwendet einen getrennten temporären Bereich und verwirft ihn nach Abschluss oder Abbruch. Der aktuelle Profilstand bleibt unverändert.',
      checked: 'Backup probeweise geprüft',
      // Sicherheitsaussage
      verified: (vaults: number, attachments: number) =>
        `${plural(vaults, { one: `${String(vaults)} Tresor`, other: `${String(vaults)} Tresore` })} und ${String(attachments)} ${plural(attachments, { one: 'Anhang', other: 'Anhänge' })} wurden lokal verifiziert.`,
      // Sicherheitsaussage
      missing: (count: number) =>
        `Probelauf bestanden – ${plural(count, { one: `${String(count)} Anhang fehlt`, other: `${String(count)} Anhänge fehlen` })} in diesem Backup (beim Erstellen übersprungen).`,
    },
    restore: {
      // Sicherheitsaussage
      description: 'Das Backup wird vollständig geprüft, bevor bestehende Tresore ersetzt werden.',
      wizard: 'Wiederherstellungsassistent',
      // Sicherheitsaussage
      warning:
        'Erstelle vor dem Wiederherstellen bei Bedarf selbst ein Backup des aktuellen Stands. Kryptris übernimmt niemals ein Backup mit ungültiger Version oder Integritätsprüfung.',
    },
  },
  /** The activity log page. The summary of each event is stored text from main (ADR 0013). */
  auditLog: {
    title: 'Aktivitätsprotokoll',
    // Sicherheitsaussage
    description:
      'Sicherheitsrelevante Ereignisse ohne Passwörter, Feldwerte oder Schlüsselmaterial.',
    events: 'Ereignisse',
    filter: 'Ereignistyp filtern',
    all: 'Alle Ereignisse',
    loadFailed: 'Protokoll konnte nicht geladen werden',
    empty: {
      title: 'Keine Ereignisse',
      description: 'Für diesen Filter liegen keine protokollierten Aktivitäten vor.',
    },
    loadMore: 'Weitere laden',
    /** The label of each event type; the list shows it in front of the stored summary. */
    types: {
      'profile-created': 'Profil erstellt',
      unlocked: 'Entsperrt',
      'unlock-failed': 'Entsperren fehlgeschlagen',
      locked: 'Gesperrt',
      'vault-created': 'Tresor erstellt',
      'vault-updated': 'Tresor geändert',
      'vault-deleted': 'Tresor gelöscht',
      'entry-created': 'Eintrag erstellt',
      'entry-updated': 'Eintrag geändert',
      'entry-moved-to-trash': 'In Papierkorb verschoben',
      'entry-restored': 'Eintrag wiederhergestellt',
      'entry-purged': 'Eintrag endgültig gelöscht',
      'entry-copied-to-vault': 'In anderen Tresor kopiert',
      'entry-moved-to-vault': 'In anderen Tresor verschoben',
      'entries-merged': 'Dubletten zusammengeführt',
      'data-quality-fixed': 'Datenqualität korrigiert',
      'trash-auto-purged': 'Papierkorb automatisch geleert',
      'attachment-added': 'Anhang hinzugefügt',
      'attachment-exported': 'Anhang exportiert',
      'private-key-exported': 'Privaten Schlüssel exportiert',
      'import-completed': 'Import abgeschlossen',
      'export-completed': 'Export abgeschlossen',
      'backup-created': 'Backup erstellt',
      'backup-restored': 'Backup wiederhergestellt',
      'backup-dry-run-completed': 'Backup probeweise geprüft',
      'import-mapping-profile-updated': 'Import-Feldzuordnung aktualisiert',
      'vault-package-exported': 'Verschlüsseltes Tresor-Paket exportiert',
      'vault-package-imported': 'Verschlüsseltes Tresor-Paket importiert',
      'settings-updated': 'Einstellungen geändert',
      'factor-added': 'Faktor hinzugefügt',
      'factor-removed': 'Faktor entfernt',
      'key-unlock-enabled': 'Direktentsperrung eingerichtet',
      'key-unlock-disabled': 'Direktentsperrung entfernt',
      'unlocked-with-key': 'Mit Sicherheitsschlüssel entsperrt',
      'windows-hello-enabled': 'Windows Hello eingerichtet',
      'windows-hello-disabled': 'Windows Hello entfernt',
      'unlocked-with-windows-hello': 'Mit Windows Hello entsperrt',
      'recovery-rotated': 'Wiederherstellungsschlüssel ersetzt',
      'recovery-used': 'Wiederherstellung verwendet',
      'recovery-readiness-succeeded': 'Recovery-Bereitschaft bestätigt',
      'recovery-readiness-failed': 'Recovery-Bereitschaft nicht bestätigt',
      'integrity-check-completed': 'Integritätsprüfung abgeschlossen',
      'breach-list-imported': 'Datenleckliste importiert',
      'breach-list-removed': 'Datenleckliste entfernt',
      'browser-credentials-handed-over': 'Anmeldedaten an Browser übergeben',
    },
    /**
     * The summary of each event type. The German one is stored with the event and never
     * rewritten; the list shows the summary of the current language (ADR 0013).
     */
    summaries: {
      'profile-created': 'Lokales Profil erstellt',
      unlocked: 'Kryptris entsperrt',
      'unlock-failed': 'Entsperrversuch fehlgeschlagen',
      locked: 'Kryptris gesperrt',
      'vault-created': 'Tresor erstellt',
      'vault-updated': 'Tresor geändert',
      'vault-deleted': 'Tresor gelöscht',
      'entry-created': 'Eintrag erstellt',
      'entry-updated': 'Eintrag geändert',
      'entry-moved-to-trash': 'Eintrag in den Papierkorb verschoben',
      'entry-restored': 'Eintrag wiederhergestellt',
      'entry-purged': 'Eintrag endgültig gelöscht',
      'entry-copied-to-vault': 'Eintrag in einen anderen Tresor kopiert',
      'entry-moved-to-vault': 'Eintrag in einen anderen Tresor verschoben',
      'entries-merged': 'Dubletten zusammengeführt',
      'data-quality-fixed': 'Bestätigte Datenqualitätskorrektur angewendet',
      'trash-auto-purged': 'Abgelaufene Papierkorbeinträge automatisch gelöscht',
      'attachment-added': 'Anhang hinzugefügt',
      'attachment-exported': 'Anhang exportiert',
      'private-key-exported': 'Privaten Schlüssel exportiert',
      'import-completed': 'Import abgeschlossen',
      'export-completed': 'Export abgeschlossen',
      'backup-created': 'Verschlüsseltes Backup erstellt',
      'backup-restored': 'Verschlüsseltes Backup wiederhergestellt',
      'backup-dry-run-completed': 'Verschlüsseltes Backup probeweise geprüft',
      'import-mapping-profile-updated': 'Import-Feldzuordnung aktualisiert',
      'vault-package-exported': 'Verschlüsseltes Tresor-Paket exportiert',
      'vault-package-imported': 'Verschlüsseltes Tresor-Paket importiert',
      'settings-updated': 'Sicherheitseinstellungen geändert',
      'factor-added': 'Zusätzlicher Entsperrfaktor registriert',
      'factor-removed': 'Zusätzlicher Entsperrfaktor entfernt',
      'key-unlock-enabled': 'Direktentsperrung mit Sicherheitsschlüssel eingerichtet',
      'key-unlock-disabled': 'Direktentsperrung mit Sicherheitsschlüssel entfernt',
      'unlocked-with-key': 'Mit Sicherheitsschlüssel entsperrt',
      'windows-hello-enabled': 'Schnellentsperrung mit Windows Hello eingerichtet',
      'windows-hello-disabled': 'Schnellentsperrung mit Windows Hello entfernt',
      'unlocked-with-windows-hello': 'Mit Windows Hello entsperrt',
      'recovery-rotated': 'Wiederherstellungsschlüssel ersetzt',
      'recovery-used': 'Wiederherstellungsschlüssel verwendet',
      'recovery-readiness-succeeded': 'Wiederherstellungsbereitschaft erfolgreich geprüft',
      'recovery-readiness-failed': 'Wiederherstellungsbereitschaft konnte nicht bestätigt werden',
      'integrity-check-completed': 'Vollständige Integritätsprüfung abgeschlossen',
      'breach-list-imported': 'Lokale Datenleckliste importiert',
      'breach-list-removed': 'Lokale Datenleckliste entfernt',
      'browser-credentials-handed-over': 'Anmeldedaten an Browser übergeben',
    },
  },
  /** The bar over the list while entries are selected, and its dialogs. */
  batch: {
    label: 'Batch-Aktionen',
    selected: (count: number) => `${String(count)} ausgewählt`,
    restore: 'Wiederherstellen',
    purge: 'Endgültig löschen',
    toFolder: 'In Ordner …',
    tags: 'Tags …',
    toTrash: 'In Papierkorb',
    more: 'Mehr',
    favorite: 'Favorisieren',
    unfavorite: 'Favorit entfernen',
    /** The menu item and the title of its dialog. */
    removeTags: 'Tags entfernen',
    copyToVault: 'In Tresor kopieren …',
    moveToVault: 'In Tresor verschieben …',
    selectAll: 'Alle auswählen',
    clear: 'Auswahl aufheben',
    // Sicherheitsaussage
    scope: (count: number) =>
      plural(count, {
        one: `Die Aktion gilt exakt für ${String(count)} ausgewählten Eintrag.`,
        other: `Die Aktion gilt exakt für ${String(count)} ausgewählte Einträge.`,
      }),
    addTags: 'Tags hinzufügen',
    apply: 'Anwenden',
    tagsLabel: 'Tags',
    tagsHint: 'Mehrere Tags mit Komma trennen.',
    purgeDialog: {
      title: 'Auswahl endgültig löschen',
      // Sicherheitsaussage
      description:
        'Diese Aktion kann nicht rückgängig gemacht werden. Bestätige Master-Passwort und Anzahl.',
      // Sicherheitsaussage
      warning: (count: number) =>
        plural(count, {
          one: `Es wird genau ${String(count)} Eintrag endgültig gelöscht.`,
          other: `Es werden genau ${String(count)} Einträge endgültig gelöscht.`,
        }),
      /** The figure the user types: unformatted, exactly as it must be typed. */
      count: (count: number) => `Anzahl eingeben (${String(count)})`,
      confirm: 'Endgültig löschen',
    },
  },
  /** Copying or moving entries into another vault of the profile. */
  vaultTransfer: {
    copyTitle: 'In anderen Tresor kopieren',
    moveTitle: 'In anderen Tresor verschieben',
    copy: 'Kopieren',
    move: 'Verschieben',
    target: 'Zieltresor',
  },
  /** The manager of saved views; its title is commands.labels.manageViews. */
  savedViewManager: {
    // Sicherheitsaussage
    description: 'Ansichten speichern Filterdefinitionen, niemals Ergebnislisten.',
    empty: 'Noch keine eigene Ansicht gespeichert.',
    name: (view: string) => `Name von ${view}`,
    up: 'Nach oben',
    down: 'Nach unten',
  },
  /** The tag manager; its title is entryList.filters.manageTags. */
  tagManager: {
    description: 'Schreibweise wird zentral normalisiert; der sichtbare Name bleibt erhalten.',
    empty: 'Dieser Tresor verwendet noch keine Tags.',
    rename: (tag: string) => `Tag ${tag} umbenennen`,
    usage: (count: number) =>
      plural(count, { one: `${String(count)} Eintrag`, other: `${String(count)} Einträge` }),
    renameButton: 'Umbenennen',
    merge: {
      title: 'Tags zusammenführen',
      source: 'Quell-Tag',
      target: 'Ziel-Tag',
      submit: 'Zusammenführen',
    },
  },
  /** What the keyboard shortcuts do, for the shortcut list and the help page. */
  shortcuts: {
    description: 'Alle Kürzel gelten nur im entsperrten Kryptris-Fenster.',
    openSwitcher: 'Schnellzugriff öffnen',
    focusSearch: 'Suche fokussieren',
    newEntry: 'Neuen Eintrag erstellen',
    save: 'Geöffneten Editor speichern',
    lock: 'Kryptris sofort sperren',
    close: 'Dialog, Editor oder Auswahl schließen',
    selectAll: 'Alle Einträge der Liste auswählen',
    addToSelection: 'Einzelne Listeneinträge zur Auswahl hinzufügen',
    selectRange: 'Zusammenhängenden Listenbereich auswählen',
    // Sicherheitsaussage
    switcherPrivacy:
      'Der Schnellzugriff zeigt von Einträgen nur Titel und Untertitel, nie Passwörter, TOTP-Codes oder andere maskierte Werte.',
    done: 'Verstanden',
  },
  /** The report tab of the Security page. */
  report: {
    description: 'Kennzahlen über alle Tresore.',
    /** {date} arrives formatted. */
    descriptionAt: (date: string) => `Kennzahlen über alle Tresore, Stand ${date}.`,
    recalculate: 'Neu berechnen',
    loading: 'Bericht wird berechnet …',
    /** The labels under the bare figures. */
    metrics: {
      entries: 'Einträge',
      vaults: 'Tresore',
      favorites: 'Favoriten',
      trash: 'Im Papierkorb',
      /** {size} arrives formatted. */
      attachments: (size: string) => `Anhänge · ${size}`,
      score: 'Sicherheitswert',
    },
    byType: 'Verteilung nach Typ',
    oldest: 'Am längsten unverändert',
    noEntries: {
      title: 'Noch keine Einträge',
      description: 'Der Bericht füllt sich mit deinen Daten.',
    },
    unavailable: {
      title: 'Kein Bericht verfügbar',
      description: 'Versuche die lokale Berechnung erneut.',
    },
  },
  templates: {
    title: 'Eigene Vorlagen',
    description: 'Wiederverwendbare Feldstrukturen für häufig benötigte Einträge.',
    create: 'Neue Vorlage',
    loadFailed: 'Vorlagen konnten nicht geladen werden',
    loading: 'Vorlagen werden geladen …',
    empty: {
      title: 'Noch keine Vorlagen',
      description: 'Lege eine wiederverwendbare Struktur mit eigenen Feldern an.',
      create: 'Erste Vorlage erstellen',
    },
    /** {type} is the entry type. */
    summary: (type: string, fields: number) =>
      plural(fields, {
        one: `${type} · ${String(fields)} Feld`,
        other: `${type} · ${String(fields)} Felder`,
      }),
    createEntry: 'Eintrag erstellen',
    edit: 'Bearbeiten',
    saved: 'Vorlage gespeichert',
    saveFailed: 'Vorlage konnte nicht gespeichert werden',
    deleted: 'Vorlage gelöscht',
    deleteFailed: 'Vorlage konnte nicht gelöscht werden',
    editor: {
      editTitle: 'Vorlage bearbeiten',
      createTitle: 'Vorlage erstellen',
      // Sicherheitsaussage
      description:
        'Vorlagen enthalten nur Feldstrukturen und Standardwerte, keine Eintragsanhänge.',
      name: 'Vorlagenname',
      baseType: 'Basistyp',
      fields: 'Felder',
      addField: 'Feld hinzufügen',
      fieldLabel: 'Bezeichnung',
      fieldType: 'Typ',
      removeField: 'Vorlagenfeld entfernen',
      save: 'Vorlage speichern',
    },
  },
  /**
   * The Werkzeuge page (nav.tools). Each card is named by the title of the place it opens, so the
   * cards and the help page use the same names.
   */
  tools: {
    description: 'Daten übernehmen und sichern, Ordnung halten, Änderungen nachvollziehen.',
    groups: { data: 'Daten', order: 'Ordnung', log: 'Protokoll & Hilfe' },
    /** One line per card. */
    cards: {
      import: 'Einträge aus Dateien anderer Passwortmanager übernehmen.',
      transfer: 'Backups anlegen, Daten exportieren, Tresore weitergeben.',
      vaults: 'Tresore anlegen, umbenennen und löschen.',
      folders: 'Ordner anlegen, umbenennen und löschen.',
      tags: 'Tags umbenennen, zusammenführen und löschen.',
      savedViews: 'Gespeicherte Ansichten umbenennen, ordnen und löschen.',
      templates: 'Vorlagen für neue Einträge anlegen und pflegen.',
      audit: 'Nachvollziehen, was wann geändert wurde.',
    },
    /** The accessible name of a direct link: card title and link label. */
    link: (card: string, link: string) => `${card}: ${link}`,
  },
  /**
   * The help page (nav.help). The places it points to arrive by their names (nav.*,
   * settingsTabs.*, the page and section titles), so they read as the navigation does.
   */
  help: {
    description: 'Antworten zu Sicherheit, Wiederherstellung und Datenschutz.',
    offline: {
      title: 'Offline-Zusage',
      // Sicherheitsaussage
      message:
        'Kryptris lädt aus dieser Hilfe keine Bilder, Links oder Inhalte nach. Es werden keine Telemetriedaten übertragen.',
    },
    lock: {
      title: 'Sicher arbeiten',
      // Sicherheitsaussage
      intro:
        'Sperre Kryptris sofort, bevor du deinen Platz verlässt. Beim Sperren werden entschlüsselte Ansichten und laufende lokale Aufgaben beendet oder ungültig.',
      // Sicherheitsaussage
      masterPassword: 'Nutze ein langes, einzigartiges Master-Passwort.',
      settings: (settings: string, security: string, privacy: string) =>
        `Prüfe die automatische Sperre unter ${settings} › ${security} und die Zwischenablage-Frist unter ${settings} › ${privacy}.`,
      overview: (security: string, overview: string) =>
        `Unter ${security} › ${overview} siehst du, welche Einträge Handlungsbedarf haben.`,
      // Sicherheitsaussage
      log: (tools: string, audit: string, settings: string, advanced: string) =>
        `Was Kryptris lokal protokolliert, zeigt ${tools} › ${audit}; Umfang und Aufbewahrung legst du unter ${settings} › ${advanced} fest.`,
    },
    privacy: {
      title: 'Sichtschutz',
      // Sicherheitsaussage
      focusMode:
        'Der Fokusmodus blendet in Listen Zusatztexte, Tags und Vorschau-Aktionen aus. Er reduziert sichtbare Informationen, verschlüsselt den geöffneten Tresor aber nicht zusätzlich.',
      // Sicherheitsaussage
      contentProtection: (settings: string, privacy: string) =>
        `Der Windows-Inhaltsschutz kann Bildschirmaufnahmen erschweren. Er verhindert keine Aufnahme durch jede Software oder ein anderes Gerät. Beides schaltest du unter ${settings} › ${privacy} ein.`,
      open: 'Sichtschutz öffnen',
    },
    recovery: {
      title: 'Wiederherstellung',
      // Sicherheitsaussage
      intro:
        'Richte einen Wiederherstellungsschlüssel ein, solange du den Tresor sicher öffnen kannst. Er ist ein separater Zugang und ersetzt kein Master-Passwort.',
      // Sicherheitsaussage
      /** {setUp} and {replace} are the buttons of settings.factors. */
      steps: (
        settings: string,
        security: string,
        factors: string,
        setUp: string,
        replace: string,
      ) =>
        `Öffne ${settings} › ${security} › ${factors}, wähle beim Wiederherstellungsschlüssel „${setUp}“ oder „${replace}“ und bewahre den neuen Schlüssel einmalig und getrennt vom Gerät auf. Teile ihn mit niemandem.`,
      open: 'Wiederherstellung öffnen',
    },
    backup: {
      title: 'Backups & Wiederherstellung',
      // Sicherheitsaussage
      create: (
        tools: string,
        transfer: string,
        backup: string,
        settings: string,
        backups: string,
      ) =>
        `Lege Backups unter ${tools} › ${transfer} › ${backup} an und prüfe dort mit einem Probelauf, ob ein aktuelles verschlüsseltes Backup lesbar ist. Automatische Backups stellst du unter ${settings} › ${backups} ein.`,
      // Sicherheitsaussage
      limits:
        'Ein Backup schützt nicht vor einem vergessenen Master-Passwort ohne gültigen Wiederherstellungsweg. Stelle nur aus einem erwarteten Backup wieder her und kontrolliere danach die Einträge. Bei endgültig gelöschten Papierkorb-Einträgen hilft nur ein zuvor erstelltes Backup.',
      open: 'Backups öffnen',
    },
    factors: {
      title: 'Zusätzliche Faktoren',
      // Sicherheitsaussage
      description: (settings: string, security: string, factors: string) =>
        `TOTP und kompatible Sicherheitsschlüssel können den Zugang unter ${settings} › ${security} › ${factors} zusätzlich absichern. Halte mindestens einen unabhängigen Wiederherstellungsweg bereit, bevor du einen Faktor entfernst oder ersetzt.`,
    },
    export: {
      title: 'Klartext-Exporte sind riskant',
      // Sicherheitsaussage
      where: (tools: string, transfer: string, exportTab: string) =>
        `CSV- und ähnliche Klartext-Exporte unter ${tools} › ${transfer} › ${exportTab} können Geheimnisse ohne Tresorverschlüsselung enthalten. Erstelle sie nur, wenn nötig, auf einem vertrauenswürdigen lokalen Ziel.`,
      // Sicherheitsaussage
      handling:
        'Öffne sie nicht in synchronisierten Diensten, Messenger-Anhängen oder ungeschützten Tabellen und lösche sie anschließend sicher. Bevorzuge das verschlüsselte Kryptris-Backup, wenn kein Klartextformat erforderlich ist.',
    },
    keyboard: {
      title: 'Tastatur',
      close: 'Offene Auswahl oder Navigation schließen',
    },
  },
  /** Windows surfaces that main shows itself: built from the catalogue each time they are shown. */
  desktop: {
    /** The tray menu and its tooltip: the status only, never a vault or an entry. */
    tray: {
      locked: 'Kryptris – gesperrt',
      unlocked: 'Kryptris – entsperrt',
      open: 'Öffnen',
      lockNow: 'Jetzt sperren',
      quit: 'Beenden',
    },
    /** The question after the window crashed repeatedly; the session is locked before it. */
    crash: {
      message: 'Die Anzeige von Kryptris ist wiederholt abgestürzt.',
      // Sicherheitsaussage
      detail: 'Kryptris wurde gesperrt. Du kannst die Anzeige neu laden oder Kryptris beenden.',
      reload: 'Neu laden',
      quit: 'Beenden',
    },
    /** The title of the error box when the start fails; the error's message and action follow. */
    startupFailed: 'Kryptris konnte nicht gestartet werden',
    /** Windows notifications. They never name an entry, a vault or a file. */
    notifications: {
      reminderDue:
        'Eine lokale Erinnerung ist fällig. Öffne Kryptris, um sie nach dem Entsperren zu prüfen.',
      /** Autofill: shown after each hand-over; {browserName} is the name the user gave the browser. */
      // Sicherheitsaussage
      credentialsHandedOver: (browserName: string) =>
        `Kryptris hat Anmeldedaten an ${browserName} übergeben.`,
    },
    /** The file dialogs of Windows. The file extensions stay in the code. */
    dialogs: {
      sshKeyExport: {
        title: 'Privaten SSH-Schlüssel exportieren',
        filter: 'SSH-Schlüssel',
      },
      attachmentAdd: { title: 'Datei verschlüsselt anhängen' },
      attachmentExport: {
        title: 'Anhang entschlüsselt exportieren',
        /** Only when the attachment's own name gives no usable file name. */
        fallbackName: 'Kryptris-Anhang',
      },
      totpQr: { title: 'TOTP-QR-Code lokal einlesen', filter: 'Bilder' },
      integrityReport: {
        title: 'Redigierten Integritätsbericht speichern',
        /** {date} is the day of the check, as YYYY-MM-DD; ".json" follows. */
        fileName: (date: string) => `Kryptris-Integritätsbericht-${date}`,
        filter: 'JSON-Bericht',
      },
      backupFilter: 'Kryptris-Backup',
      backupCreate: { title: 'Verschlüsseltes Kryptris-Backup erstellen' },
      backupDryRun: { title: 'Backup probeweise prüfen' },
      backupRestore: { title: 'Verschlüsseltes Kryptris-Backup wiederherstellen' },
      backupFolder: { title: 'Ordner für automatische Backups wählen' },
      importSource: {
        title: 'Passwortdaten importieren',
        filter: 'Passwort-Exporte',
        allFiles: 'Alle Dateien',
      },
      vaultPackageFilter: 'Kryptris-Tresor-Paket',
      vaultPackageExport: {
        title: 'Verschlüsseltes Tresor-Paket exportieren',
        /** {date} is today, as YYYY-MM-DD; ".kryptris-vault" follows. */
        fileName: (date: string) => `Kryptris-Tresor-${date}`,
      },
      vaultPackageOpen: { title: 'Kryptris-Tresor-Paket auswählen' },
      cleartextExport: {
        title: 'Unverschlüsselte Daten exportieren',
        /** The format's extension follows. */
        fileName: 'Kryptris-Klartext-Export',
      },
      breachList: { title: 'Lokale Datenleckliste importieren', filter: 'SHA-1-Hashliste' },
    },
    /** Asked after the backup has been checked and before anything is replaced. */
    restoreConfirmation: {
      // Sicherheitsaussage
      title: 'Lokale Daten ersetzen?',
      // Sicherheitsaussage
      message: 'Das geprüfte Backup ersetzt das aktuelle lokale Kryptris-Profil vollständig.',
      // Sicherheitsaussage
      detail:
        'Dieser Vorgang kann nicht rückgängig gemacht werden. Kryptris prüft Integrität und Zugangsschlüssel vor dem Austausch.',
      confirm: 'Wiederherstellen',
    },
    /**
     * Work that failed without a user action waiting for it. Rendered when reported; a warning
     * shown again after a reload keeps the language it was reported in.
     */
    warnings: {
      tray: {
        message:
          'Die Windows-Integration (Infobereich oder Autostart) konnte nicht vollständig ausgeführt werden.',
        action: 'Starte Kryptris neu, falls das Symbol im Infobereich oder der Autostart fehlt.',
      },
      trayRestore: {
        message:
          'Die Windows-Integration konnte nach einem fehlgeschlagenen Einstellungs-Speichervorgang nicht vollständig zurückgesetzt werden.',
        action: 'Starte Kryptris neu und prüfe die Einstellungen.',
      },
      reminders: {
        message: 'Lokale Erinnerungen konnten nicht geprüft oder angezeigt werden.',
        action: 'Prüfe Fälligkeiten nach dem Entsperren in der Übersicht.',
      },
      // Sicherheitsaussage
      trashSweep:
        'Die automatische Papierkorbbereinigung ist fehlgeschlagen. Es wurden keine Teiländerungen übernommen.',
      derivationInProcess: {
        message:
          'Die Schlüsselableitung läuft ausnahmsweise im Hauptprozess. Das Fenster kann kurz nicht reagieren.',
        action: 'Installiere Kryptris neu, falls dieser Hinweis wiederholt erscheint.',
      },
      lock: {
        // Sicherheitsaussage
        message: 'Kryptris ist gesperrt, aber nicht alle Aufräumschritte sind gelungen.',
        action: 'Prüfe die Zwischenablage und starte Kryptris neu, falls etwas auffällig ist.',
      },
      vaultPackageView:
        'Der Tresor-Paketimport wurde gespeichert, aber die lokale Ansicht konnte nicht aktualisiert werden. Bitte sperre und entsperre Kryptris erneut.',
      vaultPackageCleanup:
        'Verschlüsselte temporäre Paketdaten konnten nicht vollständig bereinigt werden. Bitte starte Kryptris neu.',
      auditDamaged:
        'Das Aktivitätsprotokoll ist beschädigt; neue Ereignisse werden nicht eingetragen.',
      /** {reason} is the message of the error, already in the current language. */
      auditWrite: (reason: string) =>
        `Das Aktivitätsprotokoll konnte nicht ergänzt werden; Kryptris holt das nach. ${reason}`,
      /** A count only: the warning never names an entry or a file. */
      missingAttachments: (count: number) =>
        plural(count, {
          one: `Nach der Wiederherstellung fehlt ${String(count)} Anhang. Die Einträge sind vollständig; der Anhang lässt sich nicht öffnen.`,
          other: `Nach der Wiederherstellung fehlen ${String(count)} Anhänge. Die Einträge sind vollständig; die Anhänge lassen sich nicht öffnen.`,
        }),
      statePush: {
        message: 'Die Anzahl der Einträge konnte nicht aktualisiert werden.',
        action: 'Sperre Kryptris und entsperre es erneut, falls die Zahlen veraltet wirken.',
      },
      /** {reason} is the message of the error, already in the current language. */
      usageWrite: (reason: string) =>
        `Die letzte Verwendung des Eintrags wurde nicht gespeichert. ${reason}`,
      automaticBackup: {
        unusableAttachment: {
          message:
            'Das automatische Backup ist fehlgeschlagen, weil ein Anhang beschädigt ist oder fehlt.',
          // Sicherheitsaussage
          action:
            'Erstelle ein Backup manuell; Kryptris fragt dann, ob ohne diesen Anhang gesichert werden soll.',
        },
        damaged: {
          message:
            'Das automatische Backup ist fehlgeschlagen, weil beschädigte Daten gefunden wurden.',
          action: 'Starte die Integritätsprüfung unter „Sicherheit“.',
        },
        failed: {
          message: 'Das automatische Backup ist fehlgeschlagen.',
          action: 'Prüfe Zielordner und freien Speicherplatz.',
        },
        statusNotSaved: 'Der Status des letzten Backups konnte lokal nicht aktualisiert werden.',
      },
      /** An uncaught exception in main; the session was locked before this is shown. */
      internalLock: {
        // Sicherheitsaussage
        message: 'Ein interner Fehler ist aufgetreten; Kryptris wurde gesperrt.',
        action: 'Entsperre Kryptris erneut. Falls das wiederholt passiert, starte Kryptris neu.',
      },
      internal: {
        message: 'Ein interner Fehler ist aufgetreten.',
        action: 'Falls sich Kryptris ungewöhnlich verhält, sperre es und starte es neu.',
      },
    },
    /** ADR-0009: shown once per old folder when both folders hold a vault; no action is offered. */
    legacyFolderHint: {
      title: 'Älterer Datenordner gefunden',
      // Sicherheitsaussage
      message:
        'Kryptris verwendet deinen Datenordner unter %APPDATA%\\Kryptris. Unter %APPDATA%\\Vaulta liegt noch ein älterer Datenordner mit einem Tresor aus einer früheren Version. Kryptris hat ihn nicht verändert und wird ihn auch nicht verändern. Wenn du ihn nicht mehr brauchst, kannst du ihn selbst sichern oder löschen.',
    },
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
    /** File-system errors of Node that the user can act on (shared/errors.ts); never a path. */
    fileSystem: {
      inUse: {
        message:
          'Eine Datei von Kryptris wird gerade von einem anderen Programm verwendet oder ist gesperrt (z. B. Virenscanner, OneDrive).',
        action: 'Warte einen Moment und versuche es erneut.',
      },
      diskFull: {
        message: 'Auf dem Datenträger ist kein Speicherplatz mehr frei.',
        action: 'Gib Speicherplatz frei und versuche es erneut.',
      },
      readOnly: {
        message: 'Der Speicherort ist schreibgeschützt.',
        action: 'Wähle einen beschreibbaren Ordner.',
      },
      pathTooLong: {
        message: 'Der Dateipfad ist zu lang.',
        action: 'Wähle einen kürzeren Ordnerpfad.',
      },
    },
    /** Any other failure in main: the user never sees its internal message. */
    internal: {
      message: 'Kryptris konnte die Aktion nicht abschließen.',
      action: 'Versuche es erneut. Falls der Fehler bleibt, starte Kryptris neu.',
    },
    /** The loopback server of the window could not start (renderer-server.ts). */
    rendererStart: { message: 'Die lokale Kryptris-Oberfläche konnte nicht gestartet werden.' },
    /** A request that main refuses before any handler runs (ipc/safe-handler.ts). */
    request: {
      foreignSender: { message: 'Die Anfrage stammt nicht aus dem Kryptris-Hauptfenster.' },
      invalid: {
        message: 'Die Anfrage enthält ungültige oder zu große Daten.',
        action: 'Prüfe die Eingaben und versuche es erneut.',
      },
    },
    /** A vault whose file is missing or damaged; the other vaults stay usable. */
    unavailableVault: {
      /** Main's errors and the vault lists of the renderer show the same action. */
      action: UNAVAILABLE_VAULT_ACTION,
      missing: { message: 'Die Datei dieses Tresors fehlt.', action: UNAVAILABLE_VAULT_ACTION },
      damaged: {
        message: 'Dieser Tresor ist beschädigt und kann nicht geöffnet werden.',
        action: UNAVAILABLE_VAULT_ACTION,
      },
      /** The name such a vault has in the vault list; its own name is inside the lost file. */
      listName: UNREADABLE_VAULT_NAME,
      /** A check over all vaults, which cannot say which one: the list does. */
      missingInCheck: {
        message: 'Die Datei eines Tresors fehlt.',
        action: UNAVAILABLE_VAULT_IN_LIST_ACTION,
      },
      damagedInCheck: {
        message: 'Ein Tresor ist beschädigt und kann nicht gelesen werden.',
        action: UNAVAILABLE_VAULT_IN_LIST_ACTION,
      },
    },
    /** Files found damaged at start; Kryptris then opens no profile until a restore. */
    startupProblem: {
      profile: {
        message: 'Das lokale Profil ist beschädigt.',
        // Sicherheitsaussage
        action: STARTUP_PROBLEM_ACTION,
      },
      'interrupted-change': {
        message: 'Eine unterbrochene Dateiänderung lässt sich nicht abschließen.',
        // Sicherheitsaussage
        action: STARTUP_PROBLEM_ACTION,
      },
    },
    audit: {
      damaged: {
        message: 'Das Aktivitätsprotokoll ist beschädigt.',
        action: 'Stelle das Aktivitätsprotokoll aus einem geprüften Backup wieder her.',
      },
      maxSize: { message: 'Die maximale Protokollgröße ist ungültig.' },
      retention: { message: 'Die Protokollaufbewahrung ist ungültig.' },
      eventRequired: { message: 'Mindestens ein Auditereignis ist erforderlich.' },
      excerptInvalid: { message: 'Der Protokollausschnitt ist ungültig.' },
    },
    /** The unlock session (authentication-session.ts) and every check that needs it unlocked. */
    session: {
      alreadyUnlocked: { message: 'Kryptris ist bereits entsperrt.' },
      unlockRunning: { message: 'Eine Entsperrung wird bereits ausgeführt.' },
      promptInactive: { message: 'Die Sicherheitsabfrage ist nicht mehr aktiv.' },
      unlockIncomplete: { message: 'Die Entsperrung wurde nicht vollständig abgeschlossen.' },
      locked: { message: 'Kryptris ist gesperrt.' },
      lockedDuringAction: { message: 'Kryptris wurde während des Vorgangs gesperrt.' },
      unlockCancelled: { message: 'Die Entsperrung wurde abgebrochen.' },
      // Sicherheitsaussage
      systemLocked: {
        message: 'Windows wurde gesperrt oder ging in den Standby. Entsperre Kryptris erneut.',
      },
      // Sicherheitsaussage
      systemLockedPassword: {
        message:
          'Windows wurde gesperrt oder ging in den Standby. Gib das Master-Passwort erneut ein.',
      },
      // Sicherheitsaussage
      rateLimited: {
        message: (seconds: number) =>
          plural(seconds, {
            one: `Zu viele fehlgeschlagene Versuche. Warte noch ${String(seconds)} Sekunde.`,
            other: `Zu viele fehlgeschlagene Versuche. Warte noch ${String(seconds)} Sekunden.`,
          }),
      },
      mainWindowUnavailable: { message: 'Das Kryptris-Hauptfenster ist nicht verfügbar.' },
    },
    masterPassword: {
      empty: { message: 'Das Master-Passwort darf nicht leer sein.' },
      // Sicherheitsaussage
      invalid: { message: 'Das Master-Passwort ist ungültig.' },
      // Sicherheitsaussage
      wrong: { message: 'Das Master-Passwort ist falsch.' },
      // Sicherheitsaussage
      currentWrong: { message: 'Das aktuelle Master-Passwort ist falsch.' },
      // Sicherheitsaussage
      requiredToReveal: {
        message: 'Zum Anzeigen ist das gültige Master-Passwort erforderlich.',
      },
      // Sicherheitsaussage
      requiredToWeaken: {
        message:
          'Zum Abschwächen von Sicherheitseinstellungen ist das gültige Master-Passwort erforderlich.',
      },
    },
    recoveryKey: {
      // Sicherheitsaussage
      invalid: { message: 'Der Wiederherstellungsschlüssel ist ungültig.' },
      // Sicherheitsaussage
      groupsMismatch: {
        message: 'Die abgefragten Gruppen des Wiederherstellungsschlüssels stimmen nicht überein.',
      },
      // Sicherheitsaussage
      notSetUp: { message: 'Für dieses Profil ist keine Wiederherstellung eingerichtet.' },
      rotationNotFound: { message: 'Die Wiederherstellungsrotation wurde nicht gefunden.' },
      readOnlySession: {
        message: 'Eine Recovery-Verifikationssitzung ist nur im schreibgeschützten Modus erlaubt.',
      },
      // Sicherheitsaussage
      newPasswordRequired: {
        message:
          'Nach Wiederherstellung mit dem Wiederherstellungsschlüssel ist ein neues Master-Passwort erforderlich.',
      },
      // Sicherheitsaussage
      notConfirmed: { message: 'Der Wiederherstellungsschlüssel konnte nicht bestätigt werden.' },
    },
    /** The test whether the recovery key still opens the profile (recovery-readiness-service.ts). */
    recoveryReadiness: {
      damaged: { message: 'Der gespeicherte Recovery-Bereitschaftsstatus ist beschädigt.' },
      running: { message: 'Ein Recovery-Bereitschaftstest wird bereits ausgeführt.' },
      // Sicherheitsaussage
      rateLimited: {
        message: (seconds: number) =>
          plural(seconds, {
            one: `Zu viele fehlgeschlagene Recovery-Tests. Warte noch ${String(seconds)} Sekunde.`,
            other: `Zu viele fehlgeschlagene Recovery-Tests. Warte noch ${String(seconds)} Sekunden.`,
          }),
      },
    },
    /** The local profile and its key wraps (profile-service.ts). */
    profile: {
      damaged: { message: 'Das lokale Profil ist beschädigt.' },
      kdfParameters: { message: 'Die gespeicherten Argon2id-Parameter sind ungültig.' },
      additionalWrapDamaged: { message: 'Ein zusätzlicher Schlüssel-Wrap ist beschädigt.' },
      recoveryWrapDamaged: { message: 'Der Wiederherstellungs-Wrap ist beschädigt.' },
      publicFactorDataInvalid: { message: 'Die öffentlichen Faktordaten sind ungültig.' },
      // Sicherheitsaussage
      publicFactorDataChanged: { message: 'Die öffentlichen Faktordaten wurden verändert.' },
      exists: { message: 'Es existiert bereits ein lokales Kryptris-Profil.' },
      notSetUp: { message: 'Es wurde noch kein Kryptris-Profil eingerichtet.' },
      pendingSetupNotFound: { message: 'Die ausstehende Einrichtung wurde nicht gefunden.' },
      // Sicherheitsaussage
      keyMismatch: { message: 'Der Sicherheitsschlüssel passt nicht zu diesem Profil.' },
      keyNotRegistered: { message: 'Der Sicherheitsschlüssel ist nicht registriert.' },
      // Sicherheitsaussage
      additionalFactorInvalid: { message: 'Der zusätzliche Entsperrfaktor ist ungültig.' },
      // Sicherheitsaussage
      keyRequired: {
        message: 'Zum Entsperren ist ein registrierter Sicherheitsschlüssel erforderlich.',
      },
      additionalSecretTooShort: { message: 'Das zusätzliche Schlüsselgeheimnis ist zu kurz.' },
      additionalKeyExists: { message: 'Dieser zusätzliche Schlüssel ist bereits registriert.' },
      additionalKeyNotFound: { message: 'Der zusätzliche Schlüssel wurde nicht gefunden.' },
      factorsChanged: {
        message: 'Die Zusatzfaktoren wurden zwischenzeitlich geändert. Bitte versuche es erneut.',
      },
      // Sicherheitsaussage
      lastCryptographicFactor: {
        message:
          'Der letzte kryptografische Zusatzfaktor kann nur mit Wiederherstellung des Master-Zugangs entfernt werden.',
      },
      readOnly: { message: 'Das schreibgeschützte Profil darf nicht verändert werden.' },
      metadataValueRequired: { message: 'Mindestens ein Metadatenwert ist erforderlich.' },
      metadataTooLarge: { message: 'Die geschützten Profilmetadaten sind zu groß.' },
      metadataInvalid: { message: 'Die geschützten Profilmetadaten sind ungültig.' },
      namespaceInvalid: { message: 'Der Metadaten-Namespace ist ungültig.' },
      tooManyNamespaces: {
        message: 'Zu viele geschützte Metadatenbereiche sollen invalidiert werden.',
      },
      // Sicherheitsaussage
      missingWithVaultData: {
        message: 'Im Datenordner liegen noch Tresordaten, aber das Profil dazu fehlt.',
        action:
          'Stelle das Profil aus einem geprüften Backup wieder her. Ein neues Profil könnte diese Daten nicht öffnen.',
      },
    },
    /** TOTP, security keys and key unlock (factor-service.ts, key-unlock-wrap.ts). */
    factors: {
      // Sicherheitsaussage
      codeStepExpired: {
        message: (restart: UnlockRestart) =>
          `Die Codeabfrage ist abgelaufen. ${UNLOCK_RESTART_HINTS[restart]}`,
      },
      // Sicherheitsaussage
      tooManyCodes: {
        message: (restart: UnlockRestart) =>
          `Zu viele ungültige TOTP-Codes. ${UNLOCK_RESTART_HINTS[restart]}`,
      },
      totpCodeRequired: { message: 'Ein gültiger TOTP-Code ist erforderlich.' },
      totpSetupFailed: {
        message: 'Der TOTP-Code ist ungültig oder die Einrichtung ist abgelaufen.',
      },
      // Sicherheitsaussage
      totpLockInconsistent: {
        message: 'Die TOTP-Sperre ist inkonsistent. Der Tresor bleibt gesperrt.',
      },
      promptExpired: { message: 'Die Sicherheitsabfrage ist abgelaufen.' },
      setupExpired: { message: 'Die Einrichtung ist abgelaufen.' },
      registrationExpired: { message: 'Die Registrierung ist abgelaufen.' },
      keyNotRegistered: { message: 'Dieser Sicherheitsschlüssel ist nicht registriert.' },
      keyRegistrationFailed: { message: 'Der Sicherheitsschlüssel wurde nicht registriert.' },
      keyNotFound: { message: 'Der Sicherheitsschlüssel wurde nicht gefunden.' },
      keyNotConfirmed: { message: 'Der Sicherheitsschlüssel wurde nicht bestätigt.' },
      // Sicherheitsaussage
      keyConfirmedWithoutPin: {
        message: 'Der Sicherheitsschlüssel wurde ohne seine PIN bestätigt.',
      },
      // Sicherheitsaussage
      keyRegisteredWithoutPin: {
        message:
          'Dieser Sicherheitsschlüssel wurde ohne PIN registriert. Entferne ihn und registriere ihn nach dem Einrichten einer PIN erneut.',
      },
      noPrfSecret: { message: 'Der Sicherheitsschlüssel liefert kein PRF-Geheimnis.' },
      prfInvalid: { message: 'Das PRF-Ergebnis ist ungültig.' },
      prfLength: { message: 'Das PRF-Ergebnis hat die falsche Länge.' },
      // Sicherheitsaussage
      keyUnlockNotSetUp: {
        message: 'Dieser Schlüssel ist nicht für die direkte Entsperrung eingerichtet.',
      },
      // Sicherheitsaussage
      keyUnlockNeedsPrf: {
        message:
          'Nur ein Sicherheitsschlüssel mit PRF-Erweiterung kann Kryptris direkt entsperren.',
      },
      keyUnlockAlreadySetUp: {
        message: 'Dieser Sicherheitsschlüssel entsperrt Kryptris bereits direkt.',
      },
      // Sicherheitsaussage
      keyUnlockLimit: {
        message: (max: number) =>
          plural(max, {
            one: `Höchstens ${String(max)} Sicherheitsschlüssel kann Kryptris direkt entsperren. Schalte die Direktentsperrung für einen anderen Schlüssel aus.`,
            other: `Höchstens ${String(max)} Sicherheitsschlüssel können Kryptris direkt entsperren. Schalte die Direktentsperrung für einen anderen Schlüssel aus.`,
          }),
      },
      // Sicherheitsaussage
      tampered: { message: 'Die Daten der Zusatzfaktoren wurden manipuliert.' },
      protectedDataInvalid: { message: 'Die geschützten Faktordaten sind ungültig.' },
      saveFailed: { message: 'Die Zusatzfaktoren konnten nicht gespeichert werden.' },
      keyUnlockUnavailable: {
        message:
          'Die Direktentsperrung mit Sicherheitsschlüssel ist in dieser Version nicht verfügbar.',
      },
    },
    /** Main's refusals of Windows Hello; the pauses are the texts of `windowsHello`. */
    windowsHello: {
      notSetUp: { message: 'Windows Hello ist für Kryptris auf diesem PC nicht eingerichtet.' },
      notAvailable: { message: 'Windows Hello ist auf diesem PC nicht verfügbar.' },
      // Sicherheitsaussage
      notInAccount: {
        message:
          'Windows Hello ist in diesem Windows-Konto nicht eingerichtet. Richte es in den Windows-Einstellungen unter „Konten“ > „Anmeldeoptionen“ ein.',
      },
      // Sicherheitsaussage
      noTpm: {
        message:
          'Windows Hello ist auf diesem Gerät nicht nachweisbar an einen Sicherheitschip (TPM) gebunden und wird deshalb nicht unterstützt.',
      },
      // Sicherheitsaussage
      tpmPending: {
        message:
          'Windows konnte gerade nicht nachweisen, dass Windows Hello an einen Sicherheitschip (TPM) gebunden ist. Kryptris hat nichts eingerichtet. Versuche es später erneut.',
      },
      unsupportedWindows: {
        message: 'Diese Windows-Version wird für Windows Hello nicht unterstützt.',
      },
      // Sicherheitsaussage
      removed: {
        message:
          'Windows Hello wurde für Kryptris entfernt, weil der Schlüssel in Windows fehlt oder nicht mehr passt (zum Beispiel nach dem Zurücksetzen der Windows-PIN). Entsperre Kryptris mit dem Master-Passwort und richte Windows Hello neu ein.',
      },
      // Sicherheitsaussage
      passwordAction: 'Entsperre Kryptris einmal mit dem Master-Passwort.',
      // Sicherheitsaussage
      deviceUnreadable: {
        message:
          'Kryptris kann die Windows-Hello-Daten auf diesem PC nicht lesen. Entsperre Kryptris mit dem Master-Passwort.',
        action: 'Entsperre Kryptris mit dem Master-Passwort.',
      },
      // Sicherheitsaussage
      mismatch: {
        message:
          'Windows Hello passt nicht zu diesem Profil. Entsperre Kryptris mit dem Master-Passwort.',
      },
      profileReplaced: { message: 'Das Profil wurde während der Einrichtung ersetzt.' },
      cancelled: { message: 'Windows Hello wurde abgebrochen.' },
      // Sicherheitsaussage
      cancelledForPassword: {
        message: 'Windows Hello wurde abgebrochen. Entsperre Kryptris mit dem Master-Passwort.',
      },
      // Sicherheitsaussage
      securityChipLocked: {
        message:
          'Der Sicherheitschip ist nach zu vielen falschen Eingaben vorübergehend gesperrt. Warte etwas oder entsperre Kryptris mit dem Master-Passwort.',
      },
      timeout: { message: 'Windows Hello hat nicht rechtzeitig geantwortet.' },
      setupFailed: { message: 'Windows Hello konnte nicht eingerichtet werden.' },
      notConfirmed: { message: 'Windows Hello hat die Entsperrung nicht bestätigt.' },
      notConfigured: { message: 'Windows Hello ist für Kryptris nicht eingerichtet.' },
      unavailable: {
        message: 'Die Entsperrung mit Windows Hello ist in dieser Version nicht verfügbar.',
      },
      alreadyOpen: { message: 'Windows Hello ist bereits geöffnet.' },
    },
    /** Argon2id, which derives the key from the master password (key-derivation.ts). */
    keyDerivation: {
      failed: {
        message: 'Die Schlüsselableitung konnte nicht ausgeführt werden.',
        action: 'Schließe speicherintensive Programme und versuche es erneut.',
      },
      componentMissing: {
        message: 'Eine Programmkomponente von Kryptris konnte nicht geladen werden.',
        action:
          'Installiere Kryptris neu; die Installation ist unvollständig oder wurde verändert.',
      },
      timeout: {
        message: 'Die Schlüsselableitung hat nicht rechtzeitig geantwortet.',
        action: 'Versuche es erneut. Falls das wiederholt passiert, starte Kryptris neu.',
      },
      invalidParameter: {
        message: (parameter: Argon2Parameter) =>
          `${ARGON2_PARAMETER_NAMES[parameter]} ist ungültig.`,
      },
      targetDuration: { message: 'Die Argon2id-Zieldauer ist ungültig.' },
      unsupported: { message: 'Die Argon2id-Parameter werden nicht unterstützt.' },
      // Sicherheitsaussage
      minimumMemory: {
        message: (mebibytes: number) =>
          `Produktive Argon2id-Parameter müssen mindestens ${String(mebibytes)} MiB Speicher verwenden.`,
      },
      // Sicherheitsaussage
      limits: {
        message: 'Die Argon2id-Parameter überschreiten die unterstützten Sicherheitsgrenzen.',
      },
      // Sicherheitsaussage
      calibrationFailed: {
        message: (mebibytes: number) =>
          `Das Gerät konnte die sichere Argon2id-Kalibrierung mit ${String(mebibytes)} MiB nicht zuverlässig ausführen.`,
        action: 'Schließe speicherintensive Programme und versuche die Einrichtung erneut.',
      },
      noCalibrationResult: { message: 'Die Argon2id-Kalibrierung lieferte kein Ergebnis.' },
      saltTooShort: { message: 'Der Argon2id-Salt ist zu kurz.' },
    },
    /** AES-256-GCM, HKDF and HMAC (crypto-service.ts). */
    crypto: {
      damaged: { message: 'Die verschlüsselten Daten sind beschädigt.' },
      // Sicherheitsaussage
      tampered: {
        message: 'Die verschlüsselten Daten wurden verändert oder sind beschädigt.',
        action: 'Verwende ein geprüftes Backup, falls der Fehler bestehen bleibt.',
      },
      algorithm: { message: 'Der Verschlüsselungsalgorithmus wird nicht unterstützt.' },
      keyLength: { message: 'Ein kryptografischer Schlüssel hat die falsche Länge.' },
      nonceLength: { message: 'Der AES-GCM-Nonce hat die falsche Länge.' },
      randomLength: { message: 'Die angeforderte Zufallsdatenlänge ist ungültig.' },
      hmacKeyEmpty: { message: 'Der HMAC-Schlüssel darf nicht leer sein.' },
      derivationIncomplete: { message: 'Die Schlüsselableitung ist unvollständig.' },
    },
    /** TOTP links and their settings (totp-service.ts). */
    totp: {
      link: { message: 'Der TOTP-Link ist ungültig.' },
      linkFormat: { message: 'Nur TOTP-Links im otpauth-Format werden unterstützt.' },
      algorithm: { message: 'Der TOTP-Algorithmus wird nicht unterstützt.' },
      digits: {
        message: (shorter: number, longer: number) =>
          `TOTP-Codes müssen ${String(shorter)} oder ${String(longer)} Stellen haben.`,
      },
      period: {
        message: (min: number, max: number) =>
          `Die TOTP-Periode muss zwischen ${String(min)} und ${String(max)} Sekunden liegen.`,
      },
      secretNotBase32: { message: 'Das TOTP-Geheimnis ist kein gültiges Base32.' },
      secretEmpty: { message: 'Das TOTP-Geheimnis ist leer.' },
      accountRequired: { message: 'Ein TOTP-Kontoname ist erforderlich.' },
      window: { message: 'Das TOTP-Prüffenster ist ungültig.' },
      time: { message: 'Der TOTP-Zeitpunkt ist ungültig.' },
      notSetUp: { message: 'Für diesen Eintrag ist kein TOTP eingerichtet.' },
      qrImageTooLarge: { message: 'Das QR-Bild ist zu groß.' },
      qrNotFound: { message: 'Im gewählten Bild wurde kein TOTP-QR-Code gefunden.' },
    },
    /** Options of the password generator that contradict each other or its limits. */
    generator: {
      length: {
        message: (min: number, max: number) =>
          `Die Passwortlänge muss zwischen ${String(min)} und ${String(max)} Zeichen liegen.`,
      },
      requiredExcluded: {
        message: 'Ein zwingend erforderliches Zeichen wurde zugleich ausgeschlossen.',
      },
      minimumInvalid: {
        message: (group: GeneratorCharacterGroup) =>
          `Die Mindestanzahl für ${GENERATOR_GROUP_NAMES[group]} ist ungültig.`,
      },
      minimumWhileDisabled: {
        message: (group: GeneratorCharacterGroup) =>
          `${GENERATOR_GROUP_NAMES[group]} sind deaktiviert, haben aber eine Mindestanzahl.`,
      },
      groupExcluded: {
        message: (group: GeneratorCharacterGroup) =>
          `Alle verfügbaren ${GENERATOR_GROUP_NAMES[group]} wurden ausgeschlossen.`,
      },
      noCharacters: {
        message: 'Aktiviere mindestens eine Zeichengruppe oder gib erforderliche Zeichen an.',
      },
      tooShort: {
        message: 'Länge, Mindestanzahlen und zwingende Zeichen passen nicht zusammen.',
      },
      wordCount: {
        message: (min: number, max: number) =>
          `Eine Passphrase muss aus ${String(min)} bis ${String(max)} Wörtern bestehen.`,
      },
      separator: { message: 'Das Trennzeichen ist zu lang oder enthält Steuerzeichen.' },
    },
    /** The file format of a vault's content and its key registry (vault-service.ts). */
    vaultContent: {
      containerDamaged: { message: 'Der Tresorcontainer ist beschädigt.' },
      versionInvalid: { message: 'Die Kryptris-Tresorinhalt-Formatversion ist ungültig.' },
      // Sicherheitsaussage
      newerVersion: {
        message: (found: number, supported: number) =>
          `Kryptris-Tresorinhalt verwendet die neuere Formatversion ${String(found)}; unterstützt wird Version ${String(supported)}.`,
        action: NEWER_VERSION_ACTION,
      },
      // Sicherheitsaussage
      v1ReaderVersion: {
        message: (found: number) =>
          `Der V1-Leser akzeptiert keine Tresorinhalte der Formatversion ${String(found)}.`,
        action: FILE_UNCHANGED,
      },
      v1Invalid: { message: 'Der V1-Tresorinhalt ist ungültig.' },
      // Sicherheitsaussage
      needsMigration: {
        message: (found: number, target: number) =>
          `Der Tresorinhalt verwendet Formatversion ${String(found)} und muss vor der normalen Verwendung auf Version ${String(target)} migriert werden.`,
        action: FILE_UNCHANGED,
      },
      v2Invalid: { message: 'Der V2-Tresorinhalt ist ungültig.' },
      // Sicherheitsaussage
      noMigrationNeeded: {
        message: 'Der V2-Tresorinhalt benötigt keine V1-zu-V2-Migration.',
        action: FILE_UNCHANGED,
      },
      keyRegistryDamaged: { message: 'Das Tresorschlüsselverzeichnis ist beschädigt.' },
      keyDamaged: { message: 'Ein gespeicherter Tresorschlüssel ist beschädigt.' },
      unconfirmedFile: {
        message: 'Der Tresorspeicher enthält einen nicht bestätigten Dateistand.',
      },
      strayFile: {
        message: 'Im Tresorordner liegt eine Datei, die zu keinem Tresor gehört.',
        action: INTEGRITY_CHECK_ACTION,
      },
    },
    /** Vaults as a whole (vault-service.ts, the controller). */
    vault: {
      notFound: { message: 'Der Tresor wurde nicht gefunden.' },
      notFoundOrErased: {
        message: 'Der Tresor wurde nicht gefunden oder kryptografisch gelöscht.',
      },
      idExists: { message: 'Ein Tresor mit dieser technischen ID existiert bereits.' },
      lockAtLeastOne: { message: 'Mindestens ein Tresor muss gesperrt werden.' },
      nameLength: {
        message: (max: number) => `Der Tresorname muss 1 bis ${String(max)} Zeichen lang sein.`,
      },
      colorInvalid: { message: 'Die Tresorfarbe muss eine gültige Hex-Farbe sein.' },
      lastCannotBeDeleted: { message: 'Der letzte Tresor kann nicht gelöscht werden.' },
      nameExists: {
        message: 'Ein Tresor mit diesem Namen existiert bereits. Bitte wähle einen anderen Namen.',
      },
    },
    /** Entries, their fields and the entry list (vault-service.ts, entry-view-service.ts). */
    entries: {
      notFound: { message: 'Der Eintrag wurde nicht gefunden.' },
      invalidValues: { message: 'Der Eintrag enthält ungültige Werte.' },
      idExists: { message: 'Ein Eintrag mit dieser ID existiert bereits.' },
      selectedNotFound: { message: 'Ein ausgewählter Eintrag wurde nicht gefunden.' },
      selectionInvalid: { message: 'Die Eintragsauswahl ist ungültig.' },
      fieldNotFound: { message: 'Das Feld wurde nicht gefunden.' },
      addressNotFound: { message: 'Die Adresse wurde nicht gefunden.' },
      fieldPathInvalid: { message: 'Der Feldpfad ist ungültig.' },
      listInvalidated: { message: 'Die Eintragsliste wurde zwischenzeitlich invalidiert.' },
      listBatchSize: { message: 'Die Batchgröße der Eintragsliste ist ungültig.' },
      alreadyInTrash: { message: 'Der Eintrag liegt bereits im Papierkorb.' },
      noWifiData: { message: 'Der Eintrag enthält keine WLAN-Daten.' },
    },
    /** Copying and moving entries between vaults (entry-transaction-service.ts). */
    transfer: {
      sameVault: { message: 'Quell- und Ziel-Tresor müssen verschieden sein.' },
      trashedEntries: {
        message: 'Einträge im Papierkorb können nicht zwischen Tresoren übertragen werden.',
      },
      attachmentMismatch: {
        message: 'Anhangsmetadaten und authentifizierter Inhalt stimmen nicht überein.',
      },
      stagingNotDirectory: { message: 'Das Transfer-Staging ist kein reguläres Verzeichnis.' },
      stagingOutside: { message: 'Das Transfer-Staging liegt außerhalb des Datenordners.' },
      stagingLink: { message: 'Das Transfer-Staging enthält einen Link.' },
      stagingUnknownFile: { message: 'Das Transfer-Staging enthält eine unbekannte Datei.' },
    },
    /** Rotation and reminder data of an entry (entry-lifecycle-service.ts). */
    lifecycle: {
      rotationInterval: { message: 'Das Rotationsintervall ist ungültig.' },
      twoFactorStatus: { message: 'Der lokale Zwei-Faktor-Status ist ungültig.' },
      nextRotationDate: { message: 'Das nächste Rotationsdatum ist ungültig.' },
      reminderDate: { message: 'Das Erinnerungsdatum ist ungültig.' },
      timestamp: { message: 'Ein Lebenszyklus-Zeitstempel ist ungültig.' },
      date: { message: 'Ein Lebenszyklus-Datum ist ungültig.' },
    },
    /** Attachments: files, their encryption and their storage (attachment-service.ts). */
    attachments: {
      missing: { message: 'Die Datei eines Anhangs fehlt.' },
      damaged: { message: 'Ein Anhang ist beschädigt.' },
      /** What to do about such an attachment when the backup could not name its entry yet. */
      unnamedEntryAction: (vault: string) =>
        `Öffne den Tresor „${vault}“ und starte das Backup erneut, dann nennt Kryptris den Eintrag. Oder stelle den Anhang aus einem Backup wieder her.`,
      namedEntryAction: (entry: string, vault: string) =>
        `Entferne den Anhang von „${entry}“ im Tresor „${vault}“ oder stelle ihn aus einem Backup wieder her.`,
      keyDamaged: { message: 'Der Anhangsschlüssel ist beschädigt.' },
      headerInvalid: { message: 'Der Anhangsheader ist ungültig.' },
      headerDamaged: { message: 'Der Anhangsheader ist beschädigt.' },
      nonceInvalid: { message: 'Der Anhangs-Nonce ist ungültig.' },
      incomplete: { message: 'Der verschlüsselte Anhang ist unvollständig.' },
      chunkSize: { message: 'Die Anhangs-Chunkgröße ist ungültig.' },
      regularFileOnly: { message: 'Als Anhang können nur reguläre Dateien gewählt werden.' },
      fileTooLarge: { message: 'Die Datei überschreitet das erlaubte Größenlimit.' },
      nameInvalid: { message: 'Der Anhangsname ist ungültig.' },
      mediaTypeInvalid: { message: 'Der Medientyp des Anhangs ist ungültig.' },
      grewWhileReading: {
        message: 'Die Datei ist während des Einlesens über das Größenlimit gewachsen.',
      },
      targetIdNotNew: { message: 'Die Ziel-Anhangs-ID muss neu sein.' },
      stagingPathNotAbsolute: { message: 'Der Staging-Pfad muss absolut sein.' },
      sourceAsStaging: { message: 'Der Quell-Anhang darf nicht als Staging-Ziel dienen.' },
      reencryptedMismatch: {
        message: 'Der neu verschlüsselte Anhang stimmt nicht mit der Quelle überein.',
      },
      targetVaultKeyInvalid: { message: 'Der Ziel-Tresorschlüssel ist ungültig.' },
      packageStagingNotOwned: { message: 'Der Paket-Staging-Pfad ist nicht controller-eigen.' },
      stagingIsLive: { message: 'Der Staging-Pfad darf kein Live-Anhang sein.' },
      packageAttachmentTooLarge: { message: 'Der Paket-Anhang überschreitet das Größenlimit.' },
      timeInvalid: { message: 'Der Anhangszeitpunkt ist ungültig.' },
      packageAttachmentMismatch: {
        message: 'Der verschlüsselte Paket-Anhang stimmt nicht mit dem geprüften Inhalt überein.',
      },
      previewLimit: { message: 'Das Vorschaulimit ist ungültig.' },
      tooLargeForPreview: { message: 'Der Anhang ist für eine Vorschau zu groß.' },
      metadataInvalid: { message: 'Die Anhangsmetadaten sind ungültig.' },
      metadataContentMismatch: {
        message: 'Anhangsmetadaten und authentifizierter Dateiinhalt stimmen nicht überein.',
      },
      integrityInterval: { message: 'Das Intervall der Integritätsprüfung ist ungültig.' },
      storageInvalidState: { message: 'Der Anhangsspeicher enthält einen ungültigen Stand.' },
      referencedTwice: { message: 'Ein Anhang wird mehrfach referenziert.' },
      unconfirmedFile: {
        message: 'Der Anhangsspeicher enthält einen nicht bestätigten Dateistand.',
      },
      strayFile: {
        message: 'Im Anhangsordner liegt eine Datei, die zu keinem Eintrag gehört.',
        action: INTEGRITY_CHECK_ACTION,
      },
      packageStagingUnsafe: { message: 'Das Paket-Stagingverzeichnis ist nicht sicher.' },
      packageStagingReplaced: { message: 'Das Paket-Stagingverzeichnis wurde ausgetauscht.' },
      stagedFileNotRegular: { message: 'Der Paket-Staging-Anhang ist keine reguläre Datei.' },
      stagedFileUnsafe: { message: 'Der Paket-Staging-Anhang ist nicht sicher.' },
      stagedFileReplaced: { message: 'Der Paket-Staging-Anhang wurde ausgetauscht.' },
      tooManyChunks: { message: 'Der Anhang enthält zu viele Chunks.' },
      encryptedNotFound: { message: 'Der verschlüsselte Anhang wurde nicht gefunden.' },
      formatInvalid: { message: 'Das Anhangsformat ist ungültig.' },
      chunksOutOfOrder: { message: 'Die Anhangschunks sind vertauscht oder ungültig.' },
      chunkLength: { message: 'Ein Anhangschunk hat eine ungültige Länge.' },
      footerDamaged: { message: 'Der Anhangsabschluss ist beschädigt.' },
      footerInvalid: { message: 'Der Anhangsabschluss ist ungültig.' },
      // Sicherheitsaussage
      truncated: { message: 'Der Anhang wurde gekürzt oder verändert.' },
      footerMissing: { message: 'Der authentifizierte Anhangsabschluss fehlt.' },
      notFound: { message: 'Der Anhang wurde nicht gefunden.' },
      /** A manual backup that stops to ask about such attachments; it never reaches the user. */
      unusableFound: { message: 'Ein Anhang ist beschädigt oder fehlt.' },
      deletedEntry: { message: 'An einen gelöschten Eintrag kann nichts angehängt werden.' },
      noSafePreview: { message: 'Für diesen Anhang ist keine sichere Vorschau verfügbar.' },
      typeContentMismatch: {
        message: 'Dateityp und Dateiinhalt des Anhangs stimmen nicht überein.',
      },
    },
    /** The automatic emptying of the trash (trash-retention-service.ts). */
    trash: {
      checkInterval: { message: 'Das Papierkorb-Prüfintervall ist ungültig.' },
      retention: { message: 'Die Papierkorb-Aufbewahrung ist ungültig.' },
      checkCancelled: { message: 'Die Papierkorb-Prüfung wurde abgebrochen.' },
    },
    /** Entry templates (template-service.ts); a field label is the user's own text. */
    templates: {
      notFound: { message: 'Die Vorlage wurde nicht gefunden.' },
      dataMismatch: { message: 'Die Ausgangsdaten passen nicht zum Eintragstyp der Vorlage.' },
      nameLength: {
        message: (max: number) =>
          `Der Vorlagenname muss zwischen 1 und ${String(max)} Zeichen lang sein.`,
      },
      typeInvalid: { message: 'Der Eintragstyp der Vorlage ist ungültig.' },
      tooManyFields: {
        message: (max: number) =>
          plural(max, {
            one: `Eine Vorlage darf höchstens ${String(max)} Feld enthalten.`,
            other: `Eine Vorlage darf höchstens ${String(max)} Felder enthalten.`,
          }),
      },
      fieldLabelInvalid: { message: 'Eine Feldbezeichnung ist ungültig.' },
      fieldLabelsNotUnique: { message: 'Feldbezeichnungen müssen eindeutig sein.' },
      toggleDefaultMissing: {
        message: (label: string) => `Das Feld „${label}“ benötigt einen Ein/Aus-Standardwert.`,
      },
      numberDefaultMissing: {
        message: (label: string) => `Das Feld „${label}“ benötigt einen numerischen Standardwert.`,
      },
      defaultInvalid: {
        message: (label: string) => `Der Standardwert für „${label}“ ist ungültig.`,
      },
      damaged: { message: 'Die gespeicherten Vorlagen sind beschädigt.' },
    },
    /** Saved views (productivity-service.ts). */
    savedViews: {
      nameInvalid: { message: 'Der Ansichtsname ist ungültig.' },
      notFound: { message: 'Die gespeicherte Ansicht wurde nicht gefunden.' },
      nameExists: { message: 'Eine Ansicht mit diesem Namen existiert bereits.' },
      orderMismatch: { message: 'Die Sortierung passt nicht zu den gespeicherten Ansichten.' },
      damaged: { message: 'Die gespeicherten Ansichten sind beschädigt.' },
      loadFailed: { message: 'Die gespeicherte Ansicht konnte nicht geladen werden.' },
    },
    /** Renaming, merging and deleting tags (productivity-service.ts). */
    tags: {
      nameInvalid: { message: 'Der Tagname ist ungültig.' },
      notFound: { message: 'Der Tag wurde nicht gefunden.' },
      targetExists: { message: 'Der Ziel-Tag existiert bereits. Verwende Zusammenführen.' },
      selectionInvalid: { message: 'Die Tag-Auswahl ist ungültig.' },
      someNotFound: { message: 'Mindestens ein Tag wurde nicht gefunden.' },
    },
    /** Actions on several selected entries (productivity-service.ts). */
    batch: {
      vaultMismatch: { message: 'Batch-Aktion und Tresor passen nicht zusammen.' },
      selectionInvalid: { message: 'Die Batch-Auswahl ist ungültig.' },
      crossVault: {
        message:
          'Tresorübergreifendes Kopieren und Verschieben wird durch den separaten Transfer-Service bereitgestellt.',
      },
      folderNotFound: { message: 'Der Zielordner wurde nicht gefunden.' },
      alreadyTrashed: {
        message: 'Bereits gelöschte Einträge können nicht erneut verschoben werden.',
      },
      trashedRestoreOrPurge: {
        message:
          'Einträge im Papierkorb können nur wiederhergestellt oder endgültig gelöscht werden.',
      },
      trashOnly: { message: 'Diese Aktion gilt nur für Einträge im Papierkorb.' },
      countMismatch: { message: 'Die bestätigte Anzahl stimmt nicht mit der Auswahl überein.' },
    },
    /** Finding and merging duplicates (duplicate-service.ts, duplicate-merge-coordinator.ts). */
    duplicates: {
      foreignFolder: {
        message: 'Ein Ordner aus einem anderen Tresor kann nicht direkt übernommen werden.',
      },
      comparisonStartFailed: { message: 'Der geschützte Dublettenvergleich konnte nicht starten.' },
      comparisonInactive: { message: 'Der Dublettenvergleich ist nicht mehr aktiv.' },
      referenceRepeated: { message: 'Eine Eintragsreferenz wurde mehrfach übergeben.' },
      fieldDecisionInvalid: {
        message: 'Eine Feldentscheidung ist für diesen Eintragstyp ungültig.',
      },
      fieldDecisionRepeated: { message: 'Eine Feldentscheidung wurde mehrfach angegeben.' },
      collectionDecisionInvalid: {
        message: 'Eine Sammlungsentscheidung ist für diesen Eintragstyp ungültig.',
      },
      collectionDecisionRepeated: {
        message: 'Eine Sammlungsentscheidung wurde mehrfach angegeben.',
      },
      fieldMappingMismatch: { message: 'Eine Merge-Feldzuordnung passt nicht zum Eintragstyp.' },
      customFieldIdCollision: {
        message: 'Eine ID-Kollision bei eigenen Feldern benötigt eine neue Ziel-ID.',
      },
      customFieldTargetIdTaken: { message: 'Eine Ziel-ID für eigene Felder ist bereits belegt.' },
      addressIdCollision: { message: 'Eine ID-Kollision bei Adressen benötigt eine neue Ziel-ID.' },
      addressTargetIdTaken: { message: 'Eine Ziel-ID für Adressen ist bereits belegt.' },
      attachmentNeedsReservedId: {
        message: 'Ein übernommener Anhang benötigt eine neue, zuvor reservierte Ziel-ID.',
      },
      attachmentTargetIdTaken: { message: 'Eine Ziel-ID für Anhänge ist bereits belegt.' },
      replacementConflict: {
        message: 'Eine ID-Ersetzung wurde mehrfach oder widersprüchlich angegeben.',
      },
      replacementForeign: {
        message: 'Mindestens eine ID-Ersetzung gehört nicht zur gewählten Zusammenführung.',
      },
      verifiedAttachmentUnionOnly: {
        message: 'Verifizierte Anhang-Dubletten sind nur bei einer Vereinigung zulässig.',
      },
      verifiedAttachmentRepeated: {
        message: 'Eine verifizierte Anhang-Dublette wurde mehrfach angegeben.',
      },
      verifiedAttachmentMismatch: {
        message: 'Eine verifizierte Anhang-Dublette passt nicht zu den Metadaten.',
      },
      comparisonValueInvalid: { message: 'Ein geschützter Vergleichswert ist ungültig.' },
      mergeWithItself: {
        message: 'Ein Eintrag kann nicht mit sich selbst zusammengeführt werden.',
      },
      mergeSameTypeOnly: { message: 'Nur Einträge desselben Typs können zusammengeführt werden.' },
      mergeTrashed: { message: 'Einträge im Papierkorb können nicht zusammengeführt werden.' },
      ambiguousId: {
        message: (collection: MergeCollection) =>
          `${MERGE_COLLECTION_NAMES[collection]} enthalten eine mehrdeutige ID.`,
      },
      localIdInvalid: { message: 'Eine lokale ID ist ungültig.' },
      mergeTime: { message: 'Der Merge-Zeitpunkt ist ungültig.' },
      candidateLimit: { message: 'Das Kandidatenlimit ist ungültig.' },
      scanCancelled: { message: 'Der Dublettenscan wurde abgebrochen.' },
      attachmentGone: { message: 'Der zu übernehmende Anhang ist nicht mehr vorhanden.' },
      reencryptedMismatch: {
        message: 'Der neu verschlüsselte Anhang stimmt nicht mit seinen Metadaten überein.',
      },
      mergeIntoItself: { message: 'Ein Eintrag kann nicht mit sich selbst verschmolzen werden.' },
      referenceInvalid: { message: 'Eine Dublettenreferenz ist ungültig.' },
      attachmentShared: {
        message: 'Ein Anhang wird im selben Tresor von mehreren Einträgen referenziert.',
      },
      stagingNotDirectory: { message: 'Das Dubletten-Staging ist kein reguläres Verzeichnis.' },
      stagingOutside: { message: 'Das Dubletten-Staging liegt außerhalb des Datenordners.' },
      stagingLink: { message: 'Das Dubletten-Staging enthält einen Link.' },
      stagingUnknownFile: { message: 'Das Dubletten-Staging enthält eine unbekannte Datei.' },
      changedSincePreview: { message: 'Die Dublette wurde seit der Vorschau verändert.' },
      mergeEntryGone: { message: 'Ein Merge-Eintrag ist nicht mehr vorhanden.' },
      preparedAttachmentMissing: { message: 'Ein vorbereiteter Anhang fehlt im Merge-Plan.' },
      mergeAttachmentMissing: { message: 'Ein Merge-Anhang fehlt.' },
      entryChanged: { message: 'Der Eintrag wurde seit der Dublettenprüfung geändert.' },
      previewStale: { message: 'Die Dubletten-Vorschau ist nicht mehr aktuell.' },
      selectedFieldInvalid: { message: 'Ein ausgewähltes Dublettenfeld ist ungültig.' },
      selectedCollectionInvalid: { message: 'Eine ausgewählte Dublettensammlung ist ungültig.' },
      candidateStale: {
        message: 'Ein Dublettenkandidat gehört nicht mehr zur geprüften Revision.',
      },
    },
    /** Data quality findings and their fixes (data-quality-service.ts, data-quality-fix-service.ts). */
    dataQuality: {
      findingGone: { message: 'Der Befund ist in der aktuellen Revision nicht mehr vorhanden.' },
      findingStale: { message: 'Der Befund verweist nicht auf die aktuelle Revision.' },
      fixCodeMismatch: { message: 'Der Fix-Code passt nicht zum aktuellen Befund.' },
      notFixable: {
        message: 'Für diesen Befund ist keine sichere automatische Korrektur erlaubt.',
      },
      documentInvalid: { message: 'Das Tresor-Dokument ist ungültig.' },
      batchSize: { message: 'Die Batch-Größe ist ungültig.' },
      attachmentResultInvalid: {
        message: 'Das authentifizierte Attachment-Prüfergebnis ist ungültig.',
      },
      revisionStale: { message: 'Die referenzierte Revision ist nicht mehr aktuell.' },
      attachmentResultStale: {
        message: 'Ein technisches Attachment-Prüfergebnis ist nicht mehr aktuell.',
      },
      snapshotsInvalid: { message: 'Die Datenqualitäts-Snapshots sind ungültig.' },
      attachmentIdsNotUnique: { message: 'Attachment-IDs sind nicht eindeutig.' },
      entryIdsNotUnique: { message: 'Eintrags-IDs sind nicht eindeutig.' },
      entryNotInDocument: { message: 'Der Eintrag gehört nicht zum Tresor-Dokument.' },
      savedViewIdsNotUnique: { message: 'Saved-View-IDs sind nicht eindeutig.' },
      changeTime: { message: 'Der Änderungszeitpunkt ist ungültig.' },
      planInconsistent: { message: 'Der Datenqualitäts-Fixplan ist inkonsistent.' },
      planStale: { message: 'Der Datenqualitäts-Fixplan ist nicht mehr aktuell.' },
      findingNotFound: {
        message: 'Der Datenqualitätsbefund wurde nicht gefunden. Bitte prüfe den Tresor erneut.',
      },
      previewExpired: {
        message: 'Die Korrekturvorschau ist abgelaufen. Bitte erstelle eine neue Vorschau.',
      },
    },
    /** Checks over the vault: their common inputs (security check, data quality). */
    check: {
      time: { message: 'Der Prüfzeitpunkt ist ungültig.' },
    },
    /** The security check over passwords (security-check-service.ts). */
    securityCheck: {
      batchSize: { message: 'Die Batchgröße der Sicherheitsprüfung ist ungültig.' },
      oldPasswordPeriod: { message: 'Der Zeitraum für alte Passwörter ist ungültig.' },
    },
    /** The security overview (security-center-service.ts). */
    securityCenter: {
      integrityStatusInvalid: { message: 'Der technische Integritätsstatus ist ungültig.' },
      integrityStatusDamaged: {
        message: 'Der gespeicherte technische Integritätsstatus ist beschädigt.',
      },
      assessmentTime: { message: 'Der Zeitpunkt der Sicherheitsbewertung ist ungültig.' },
      findingCount: { message: 'Die Anzahl der Datenqualitätsbefunde ist ungültig.' },
      dataChanged: {
        message: 'Die Sicherheitsdaten wurden während der lokalen Auswertung geändert.',
      },
    },
    /** The vault report (report-service.ts). */
    report: {
      time: { message: 'Der Berichtszeitpunkt ist ungültig.' },
      oldestCount: { message: 'Die Anzahl der ältesten Einträge ist ungültig.' },
    },
    /** Folders of a vault (the controller). */
    folders: {
      nameExists: { message: 'Ein Ordner mit diesem Namen existiert bereits.' },
      notFound: { message: 'Der Ordner wurde nicht gefunden.' },
    },
    /** The controller's checks around backups. */
    backup: {
      localPathRequired: {
        message: 'Automatische Backups benötigen einen lokalen absoluten Windows-Pfad.',
      },
      confirmationExpired: { message: 'Die Rückfrage ist abgelaufen. Erstelle das Backup erneut.' },
      folderNotChosen: {
        message:
          'Der Backup-Ordner muss unmittelbar zuvor im nativen Ordnerdialog ausgewählt werden.',
      },
      lastRunDamaged: {
        message: 'Der gespeicherte Zeitpunkt des automatischen Backups ist beschädigt.',
      },
      keyWrapDamaged: { message: 'Ein Backup-Schlüssel-Wrap ist beschädigt.' },
      accessHeaderInvalid: { message: 'Der technische Backup-Zugangsheader ist ungültig.' },
      argon2Invalid: { message: 'Die Argon2id-Parameter im Backup sind ungültig.' },
      recoveryAccessInvalid: { message: 'Der Recovery-Zugang im Backup ist ungültig.' },
      formatInvalid: { message: 'Das Backup-Format ist ungültig.' },
      headerInvalid: { message: 'Der Backup-Header ist ungültig.' },
      headerDamaged: { message: 'Der Backup-Header ist beschädigt.' },
      manifestInvalid: { message: 'Das Backup-Manifest ist ungültig.' },
      manifestDamaged: { message: 'Das Backup-Manifest ist beschädigt.' },
      manifestEntryInvalid: { message: 'Ein Backup-Manifesteintrag ist ungültig.' },
      manifestNotAtEnd: { message: 'Das Backup-Manifest steht nicht am Dateiende.' },
      manifestMismatch: { message: 'Das Backup-Manifest stimmt nicht mit den Dateien überein.' },
      fileIncomplete: { message: 'Die Backup-Datei ist unvollständig.' },
      fileNotFound: { message: 'Die Backup-Datei wurde nicht gefunden.' },
      targetExists: { message: 'Am Ziel existiert bereits eine Backup-Datei.' },
      profileHeaderMissing: { message: 'Der Profilheader fehlt im Backup.' },
      profileManifestMismatch: {
        message: 'Profilheader und Backup-Manifest passen nicht zusammen.',
      },
      snapshotEmpty: { message: 'Ein Migrations-Snapshot darf nicht leer sein.' },
      snapshotDuplicatePaths: { message: 'Der Migrations-Snapshot enthält doppelte Pfade.' },
      hashBindingForeignPath: {
        message: 'Die Migrations-Hashbindung enthält einen fremden Pfad.',
      },
      migrationSourceChanged: {
        message: (relativePath: string) =>
          `Die Migrationsquelle ${relativePath} wurde vor dem Snapshot verändert.`,
      },
      fileReplacedBeforeReading: {
        message: 'Eine Kryptris-Datei wurde vor dem Backup-Lesen ausgetauscht.',
      },
      fileChangedDuringBackup: {
        message:
          'Eine Kryptris-Datei wurde während des Backups verändert. Bitte wiederhole das Backup.',
      },
      // Sicherheitsaussage
      dataChangedNotReplaced: {
        message:
          'Die Kryptris-Daten wurden während des Backups verändert. Das Backup wurde nicht ersetzt.',
      },
      fileReplacedBeforeCheck: {
        message: 'Eine Kryptris-Datei wurde vor der Backup-Prüfung ausgetauscht.',
      },
      fileChangedDuringCheck: {
        message: 'Eine Kryptris-Datei wurde während der Backup-Prüfung verändert.',
      },
      attachmentsUnconfirmed: {
        message: 'Der Anhangsspeicher enthält einen nicht bestätigten Dateistand.',
      },
      managedFolderUnconfirmed: {
        message: 'Ein verwalteter Kryptris-Datenordner enthält einen nicht bestätigten Dateistand.',
      },
      sourceNotRegular: {
        message: 'Eine zu sichernde Kryptris-Datei ist kein regulärer Dateityp.',
      },
      // Sicherheitsaussage
      notVerifiedBeforeCommit: {
        message: 'Das Backup wurde vor dem Commit nicht vollständig verifiziert.',
      },
      checkTimeInvalid: { message: 'Der Zeitpunkt der Backup-Prüfung ist ungültig.' },
      rotationInvalid: { message: 'Die Backup-Rotation ist ungültig.' },
      // Sicherheitsaussage
      semanticCheckFailed: { message: 'Das Backup hat die semantische Prüfung nicht bestanden.' },
      // Sicherheitsaussage
      noRecoveryAccess: { message: 'Dieses Backup besitzt keinen Wiederherstellungszugang.' },
      // Sicherheitsaussage
      unlockFailed: { message: 'Das Backup konnte nicht entsperrt werden.' },
      recordsSwapped: { message: 'Die Backup-Datensätze sind vertauscht.' },
      recordTooLarge: { message: 'Ein Backup-Datensatz ist zu groß.' },
      tooManyRecords: { message: 'Das Backup enthält zu viele Datensätze.' },
      fileRecordNotClosed: { message: 'Ein Backup-Dateidatensatz wurde nicht abgeschlossen.' },
      fileStartDamaged: { message: 'Ein Backup-Dateianfang ist beschädigt.' },
      fileStartInvalid: { message: 'Ein Backup-Dateianfang ist ungültig.' },
      duplicatePaths: { message: 'Das Backup enthält doppelte Dateipfade.' },
      chunkWithoutFile: { message: 'Ein Backup-Datenchunk besitzt keine Datei.' },
      fileLargerThanAnnounced: { message: 'Eine Backup-Datei ist größer als angekündigt.' },
      fileEndWithoutFile: { message: 'Ein Backup-Dateiabschluss besitzt keine Datei.' },
      fileEndDamaged: { message: 'Ein Backup-Dateiabschluss ist beschädigt.' },
      fileIncompleteOrChanged: { message: 'Eine Backup-Datei ist unvollständig oder verändert.' },
      endRecordMissing: { message: 'Der authentifizierte Backup-Abschluss fehlt.' },
      pathNotAllowed: { message: 'Das Backup enthält einen unerlaubten Dateipfad.' },
    },
    /** Restoring a backup and its dry run in a separate working area. */
    restore: {
      // Sicherheitsaussage
      dryRunWriteForbidden: {
        message: 'Ein Restore-Probelauf darf keine Dateien im Staging verändern.',
      },
      dryRunRunning: {
        message:
          'Ein Restore-Probelauf läuft bereits. Warte auf dessen Abschluss oder brich ihn ab.',
      },
      dryRunCancelled: { message: 'Der Restore-Probelauf wurde abgebrochen.' },
      // Sicherheitsaussage
      targetHasData: {
        message:
          'Das Ziel enthält bereits Daten. Ein geprüftes Backup wird nur nach ausdrücklicher Bestätigung ersetzt.',
      },
      // Sicherheitsaussage
      rollbackAndCleanupFound: {
        message:
          'Restore-Recovery hat gleichzeitig Rollback- und Cleanup-Daten gefunden. Beide bleiben unangetastet.',
      },
      // Sicherheitsaussage
      targetAndRollbackFound: {
        message:
          'Restore-Recovery hat sowohl einen unverifizierten Zielstand als auch einen Rollback gefunden. Beide Stände bleiben unangetastet.',
      },
      stateChanged: { message: 'Der Restore-Zustand wurde während der Prüfung verändert.' },
      cleanupPending: { message: 'Ein Restore-Cleanup ist noch nicht abgeschlossen.' },
      workspaceUnresolvable: {
        message: 'Der Arbeitsbereich für den Restore-Probelauf ist nicht auflösbar.',
      },
      // Sicherheitsaussage
      workspaceInsideProfile: {
        message:
          'Der Arbeitsbereich für den Restore-Probelauf darf nicht im aktiven Profil liegen.',
      },
      workspaceUnavailable: {
        message: 'Der Arbeitsbereich für den Restore-Probelauf ist nicht sicher verfügbar.',
      },
      workspaceNotCreated: {
        message: 'Der Restore-Probelauf konnte keinen sicheren Arbeitsbereich anlegen.',
      },
      unexpectedOutputPath: {
        message: 'Der Restore-Probelauf enthält bereits einen unerwarteten Ausgabepfad.',
      },
      outputPathChanged: {
        message: 'Ein Restore-Ausgabepfad wurde während der Prüfung verändert.',
      },
      noProfileHeader: { message: 'Der Restore-Probelauf enthält keinen Profilheader.' },
      profileHeaderUnsafe: { message: 'Der Profilheader im Restore-Probelauf ist unsicher.' },
      profileHeaderChanged: { message: 'Der Profilheader im Restore-Probelauf wurde verändert.' },
      directoryLink: {
        message: 'Der Restore-Probelauf enthält eine unzulässige Verzeichnisverknüpfung.',
      },
      directoryOutside: {
        message: 'Der Restore-Probelauf enthält ein Verzeichnis außerhalb des Arbeitsbereichs.',
      },
      workspaceChanged: {
        message: 'Der temporäre Restore-Arbeitsbereich wurde während der Prüfung verändert.',
      },
      unsafeWorkspaceItem: {
        message: 'Der Restore-Probelauf enthält einen unsicheren Arbeitsbereichseintrag.',
      },
      workspaceItemOutsideStaging: {
        message:
          'Der Restore-Probelauf enthält einen Arbeitsbereichseintrag außerhalb des Stagings.',
      },
      workspaceInvalid: { message: 'Der temporäre Restore-Arbeitsbereich ist ungültig.' },
      rootReplace: { message: 'Das Wurzelverzeichnis darf nicht ersetzt werden.' },
      pathsNotLocal: {
        message: 'Restore-Pfade müssen lokale Verzeichnisse ohne symbolische Verknüpfungen sein.',
      },
    },
    /** The stored status of backups: last backup, last error, last check. */
    backupHealth: {
      dataInvalid: { message: 'Die Backup-Statusdaten sind ungültig.' },
      lastFailureInvalid: { message: 'Der letzte Backup-Fehler ist ungültig.' },
      lastBackupTimeInvalid: { message: 'Der letzte Backup-Zeitpunkt ist ungültig.' },
      lastCheckTimeInvalid: { message: 'Der letzte Prüfzeitpunkt ist ungültig.' },
      backupTimeInvalid: { message: 'Der Backup-Zeitpunkt ist ungültig.' },
      failureTimeInvalid: { message: 'Der Fehlerzeitpunkt ist ungültig.' },
      checkTimeInvalid: { message: 'Der Prüfzeitpunkt ist ungültig.' },
    },
    /** The confirmations of the exports that leave the encryption. */
    export: {
      // Sicherheitsaussage
      privateKeyConfirmation: { message: 'Die Exportbestätigung stimmt nicht.' },
      privateKeyNotFound: { message: 'Der private Schlüssel wurde nicht gefunden.' },
      // Sicherheitsaussage
      cleartextNotConfirmed: { message: 'Der Klartext-Export wurde nicht vollständig bestätigt.' },
      formatUnsupported: { message: 'Dieses Klartext-Exportformat wird nicht unterstützt.' },
    },
    /** The controller's checks of an import preview. */
    import: {
      formatNotRecognised: { message: 'Das Importformat wurde nicht erkannt.' },
      previewExpired: { message: 'Die Importvorschau ist abgelaufen.' },
      targetMismatch: { message: 'Importvorschau und Ziel-Tresor passen nicht zusammen.' },
      entryExists: { message: 'Ein zu importierender Eintrag existiert bereits.' },
      entryInvalid: {
        message: 'Ein Eintrag aus der Importdatei ist ungültig. Bitte die Vorschau neu laden.',
      },
      previewCancelled: { message: 'Die Importvorschau wurde abgebrochen.' },
      columnsNotDocumented: {
        message: 'Die Importdatei besitzt nicht die erwartete, dokumentierte Spaltenstruktur.',
      },
      protonCsvColumns: {
        message: 'Die Importdatei besitzt nicht die Spalten eines CSV-Exports von Proton Pass.',
        action:
          'Exportiere deine Daten in Proton Pass als CSV-Datei oder wähle das passende Format.',
      },
      tooManyRecords: { message: 'Die Importdatei enthält zu viele Datensätze.' },
      jsonInvalid: {
        message: 'Die JSON-Importdatei ist ungültig.',
        action:
          'Wähle das Format, in dem die Datei exportiert wurde (z. B. CSV), und versuche es erneut.',
      },
      notBitwarden: { message: 'Die Datei ist kein unterstützter Bitwarden-Export.' },
      bitwardenEncrypted: {
        message:
          'Verschlüsselte Bitwarden-Exporte müssen vor dem Import in Bitwarden entsperrt werden.',
      },
      notProton: { message: 'Die Datei ist kein Proton-Pass-Export.' },
      protonEmpty: { message: 'Der Proton-Pass-Export enthält keine Einträge.' },
      noEntryList: { message: 'Die JSON-Datei enthält keine Eintragsliste.' },
      /** {megabytes} comes from the import limit. */
      fileTooLarge: {
        message: (megabytes: number) => `Die Importdatei ist größer als ${number(megabytes)} MB.`,
      },
      mappingInvalid: { message: 'Die Importzuordnung ist ungültig.' },
    },
    /** The integrity check as the controller runs it. */
    integrity: {
      dataChanged: {
        message: 'Der lokale Datenbestand wurde während der Integritätsprüfung geändert.',
      },
      reportExpired: {
        message:
          'Der redigierte Integritätsbericht ist abgelaufen. Bitte führe die Prüfung erneut aus.',
      },
      timestampInvalid: { message: 'Der Zeitpunkt der Integritätsprüfung ist ungültig.' },
    },
    /** The local breach check as the controller runs it. */
    breach: {
      notSetUp: {
        message: 'Für den lokalen Datenleckabgleich ist noch keine Liste eingerichtet.',
      },
      listMissing: {
        message: 'Die lokale Datenleckliste fehlt und muss erneut importiert werden.',
      },
      listDamaged: {
        message: 'Die lokale Datenleckliste ist beschädigt und muss ersetzt werden.',
      },
      vaultChanged: {
        message: 'Die Tresordaten wurden während des Datenleckabgleichs geändert.',
      },
      listReplaced: { message: 'Die lokale Datenleckliste wurde während des Abgleichs ersetzt.' },
      findingStale: {
        message: 'Ein Datenleckbefund verweist auf eine veraltete Tresorrevision.',
      },
      manifestDamaged: {
        message: 'Die geschützten Metadaten der lokalen Datenleckliste sind beschädigt.',
      },
      manifestInvalid: { message: 'Die Metadaten der Datenleckliste sind ungültig.' },
    },
    /** The controller's own staging folder for imports and packages. */
    staging: {
      unsafeItem: { message: 'Das interne Stagingverzeichnis enthält einen unsicheren Eintrag.' },
      unsafe: { message: 'Das interne Stagingverzeichnis ist nicht sicher.' },
      changed: {
        message: 'Das interne Stagingverzeichnis wurde während der Paketverarbeitung geändert.',
      },
      unavailable: { message: 'Das interne Stagingverzeichnis ist nicht sicher verfügbar.' },
      notDirectory: { message: 'Das interne Stagingverzeichnis ist kein reguläres Verzeichnis.' },
    },
    /** Importing a vault package, as the controller stages it. */
    vaultPackage: {
      stagingCleanupFailed: {
        message: 'Das Paket-Staging konnte nicht vollständig bereinigt werden.',
      },
      importIncomplete: { message: 'Der Tresor-Paketimport wurde nicht abgeschlossen.' },
      stagingUnsafe: { message: 'Das interne Tresor-Paket-Stagingverzeichnis ist nicht sicher.' },
      stagingUnsafeItem: {
        message: 'Das interne Tresor-Paket-Stagingverzeichnis enthält einen unsicheren Eintrag.',
      },
      stagingInvalid: { message: 'Das interne Tresor-Paket-Stagingverzeichnis ist ungültig.' },
      stagingChanged: {
        message:
          'Das interne Tresor-Paket-Stagingverzeichnis wurde während der Paketverarbeitung geändert.',
      },
      stagingChangedDuringCleanup: {
        message:
          'Das interne Tresor-Paket-Stagingverzeichnis wurde während der Bereinigung geändert.',
      },
      targetUnsafe: { message: 'Das Paket-Stagingziel ist nicht sicher.' },
      targetUndetermined: { message: 'Das Paket-Stagingziel konnte nicht bestimmt werden.' },
      targetUnsafeItem: { message: 'Das Paket-Stagingziel enthält einen unsicheren Eintrag.' },
      targetInvalid: { message: 'Das Paket-Stagingziel ist ungültig.' },
      targetChanged: {
        message: 'Das Paket-Stagingziel wurde während der Paketverarbeitung geändert.',
      },
      targetChangedDuringCleanup: {
        message: 'Das Paket-Stagingziel wurde während der Bereinigung geändert.',
      },
      attachmentIdInvalid: { message: 'Die Paket-Anhangs-ID ist ungültig.' },
      attachmentPathInvalid: { message: 'Der Paket-Anhangspfad ist ungültig.' },
      encryptedNotCreated: { message: 'Der verschlüsselte Paket-Anhang wurde nicht angelegt.' },
      encryptedUnsafe: { message: 'Der verschlüsselte Paket-Anhang ist nicht sicher.' },
      encryptedReplaced: { message: 'Der verschlüsselte Paket-Anhang wurde ausgetauscht.' },
      encryptedReplacedBeforeImport: {
        message: 'Der verschlüsselte Paket-Anhang wurde vor dem Import ausgetauscht.',
      },
      encryptedReplacedDuringCleanup: {
        message: 'Der verschlüsselte Paket-Anhang wurde während der Bereinigung ausgetauscht.',
      },
      attachmentEncryptFailed: {
        message: 'Ein Paket-Anhang konnte nicht mit den geprüften Metadaten verschlüsselt werden.',
      },
      previewExpired: {
        message: 'Die Tresor-Paket-Vorschau ist abgelaufen. Bitte wähle das Paket erneut aus.',
      },
      notFound: { message: 'Das Tresor-Paket wurde nicht gefunden.' },
      notRegularFile: { message: 'Das Tresor-Paket ist keine reguläre Datei.' },
      changedSincePreview: {
        message: 'Das Tresor-Paket wurde seit der Vorschau geändert. Bitte prüfe es erneut.',
      },
      importDiscarded: { message: 'Der vorbereitete Tresorimport wurde bereits verworfen.' },
      vaultContentInvalid: { message: 'Der Tresorinhalt im Paket ist ungültig.' },
      vaultContentTooLarge: { message: 'Der Tresorinhalt im Paket ist zu groß.' },
      vaultContentMisplaced: { message: 'Der Tresorinhalt steht an einer ungültigen Stelle.' },
      keyEnvelopeInvalid: { message: 'Der Paketschlüssel-Umschlag ist ungültig.' },
      incomplete: { message: 'Das Tresor-Paket ist unvollständig.' },
      attachmentLimitInvalid: { message: 'Das Paket-Anhangslimit ist ungültig.' },
      exportFailed: {
        message: 'Das Tresor-Paket konnte nicht exportiert werden.',
        action: TRY_ACTION_AGAIN,
      },
      inspectFailed: {
        message: 'Das Tresor-Paket konnte nicht geprüft werden.',
        action: TRY_ACTION_AGAIN,
      },
      prepareFailed: {
        message: 'Das Tresor-Paket konnte nicht vorbereitet werden.',
        action: TRY_ACTION_AGAIN,
      },
      targetNeedsNewId: { message: 'Der Ziel-Tresor muss eine neue technische ID erhalten.' },
      targetNameExists: { message: 'Ein Tresor mit dem gewählten Zielnamen existiert bereits.' },
      generatedHeaderInvalid: { message: 'Der erzeugte Paketheader ist ungültig.' },
      vaultTooLarge: { message: 'Der Tresor ist für ein portables Paket zu groß.' },
      attachmentMetadataMismatch: {
        message: 'Ein Anhang stimmt nicht mit seinen Metadaten überein.',
      },
      generatedIncomplete: { message: 'Das erzeugte Tresor-Paket ist unvollständig.' },
      saltInvalid: { message: 'Der Paket-KDF-Salt ist ungültig.' },
      nonceInvalid: { message: 'Der Paket-Nonce ist ungültig.' },
      kdfInvalid: { message: 'Die Paket-KDF-Parameter sind ungültig.' },
      // Sicherheitsaussage
      passwordWrong: { message: 'Das Exportpasswort ist falsch.' },
      recordsInvalid: { message: 'Die Paketdatensätze sind vertauscht oder ungültig.' },
      recordTooLarge: { message: 'Ein Paketdatensatz ist zu groß.' },
      tooManyRecords: { message: 'Das Tresor-Paket enthält zu viele Datensätze.' },
      attachmentStartMisplaced: { message: 'Der Anhangsanfang steht an einer ungültigen Stelle.' },
      attachmentStartInvalid: { message: 'Der Anhangsanfang ist ungültig.' },
      duplicateAttachmentIds: { message: 'Das Paket enthält doppelte Anhangs-IDs.' },
      attachmentsOverTotalLimit: {
        message: 'Die Anhänge dieses Tresor-Pakets überschreiten das unterstützte Gesamtlimit.',
      },
      chunkWithoutAttachment: { message: 'Ein Anhangschunk besitzt keinen Anhang.' },
      attachmentLargerThanAnnounced: { message: 'Ein Anhang ist größer als angekündigt.' },
      attachmentEndWithoutAttachment: { message: 'Ein Anhangsabschluss besitzt keinen Anhang.' },
      attachmentEndMismatch: { message: 'Ein Anhang stimmt nicht mit seinem Abschluss überein.' },
      manifestNotAtEnd: { message: 'Das Paketmanifest steht nicht am Dateiende.' },
      manifestInvalid: { message: 'Das Paketmanifest ist ungültig.' },
      manifestDuplicateAttachmentIds: {
        message: 'Das Paketmanifest enthält doppelte Anhangs-IDs.',
      },
      manifestValueInvalid: { message: 'Ein Paket-Manifestwert ist ungültig.' },
      attachmentManifestValueInvalid: { message: 'Ein Paket-Anhangsmanifestwert ist ungültig.' },
      manifestMismatch: { message: 'Das Paketmanifest stimmt nicht mit den Daten überein.' },
      endRecordMissing: { message: 'Der authentifizierte Paketabschluss fehlt.' },
      notAPackage: { message: 'Die Datei ist kein Kryptris-Tresor-Paket.' },
      noPackageFormat: { message: 'Die Datei besitzt kein Kryptris-Tresor-Paketformat.' },
      headerInvalid: { message: 'Der Paketheader ist ungültig.' },
      headerDamaged: { message: 'Der Paketheader ist beschädigt.' },
      newerVersion: {
        message: (found: number) =>
          `Das Tresor-Paket verwendet die neuere Formatversion ${String(found)}.`,
      },
      formatUnsupported: { message: 'Das Tresor-Paketformat wird nicht unterstützt.' },
      timestampInvalid: { message: 'Der Paketzeitpunkt ist ungültig.' },
      attachmentIdMismatch: { message: 'Die Anhangs-ID stimmt nicht mit den Metadaten überein.' },
      attachmentSizeInvalid: { message: 'Die Anhangsgröße ist ungültig.' },
      attachmentMetadataInvalid: { message: 'Die Paket-Anhangsmetadaten sind ungültig.' },
      attachmentOverLimit: { message: 'Ein Paket-Anhang überschreitet das unterstützte Limit.' },
      attachmentTimeInvalid: { message: 'Der Anhangszeitpunkt ist ungültig.' },
      attachmentDataWithoutAttachments: {
        message: 'Ein Paket ohne Anhänge enthält Anhangsdaten.',
      },
      attachmentReferencesWithoutAttachments: {
        message: 'Ein Paket ohne Anhänge enthält Anhangsreferenzen.',
      },
      attachmentReferencesMismatch: {
        message: 'Paket-Anhangsdaten und Tresorreferenzen stimmen nicht überein.',
      },
      duplicateFolderIds: { message: 'Der Paket-Tresor enthält doppelte Ordner-IDs.' },
      duplicateEntryIds: { message: 'Der Paket-Tresor enthält doppelte Eintrags-IDs.' },
      entryForeign: { message: 'Ein Paket-Eintrag gehört nicht zum enthaltenen Tresor.' },
      entryUnknownFolder: { message: 'Ein Paket-Eintrag verweist auf einen unbekannten Ordner.' },
      packageAttachmentContradictory: {
        message: 'Ein Paket-Anhang besitzt widersprüchliche Metadaten.',
      },
      packageAttachmentReferencedTwice: { message: 'Ein Paket-Anhang wird mehrfach referenziert.' },
      attachmentContradictory: { message: 'Ein Anhang besitzt widersprüchliche Metadaten.' },
      attachmentReferencedTwice: { message: 'Ein Anhang wird mehrfach referenziert.' },
      attachmentMappingMissing: { message: 'Die Anhangszuordnung fehlt.' },
      targetPathInvalid: { message: 'Der Zielpfad des Tresor-Pakets ist ungültig.' },
      extensionRequired: {
        message: (extension: string) => `Das Tresor-Paket muss die Endung ${extension} besitzen.`,
      },
      targetNotFile: { message: 'Das Ziel des Tresor-Pakets ist keine reguläre Datei.' },
      targetExists: { message: 'Am Ziel existiert bereits ein Tresor-Paket.' },
      pathInvalid: { message: 'Der Pfad des Tresor-Pakets ist ungültig.' },
      replacedBeforeReading: { message: 'Das Tresor-Paket wurde vor dem Einlesen ausgetauscht.' },
      attachmentSelectionInvalid: {
        message: 'Die Anhangsauswahl des Tresor-Pakets ist ungültig.',
      },
      existingNamesInvalid: { message: 'Die vorhandenen Tresornamen sind ungültig.' },
      passwordLength: {
        message: (max: number) => `Das Exportpasswort muss 1 bis ${String(max)} Zeichen lang sein.`,
      },
      targetNameInvalid: { message: 'Der Ziel-Tresorname ist ungültig.' },
      targetNameLength: {
        message: (max: number) =>
          `Der Ziel-Tresorname muss 1 bis ${String(max)} Zeichen lang sein.`,
      },
      packageIdInvalid: { message: 'Die erzeugte Paket-ID ist ungültig.' },
      idNotGenerated: { message: 'Eine neue technische ID konnte nicht erzeugt werden.' },
      idNotMapped: {
        message: (label: IdentifierLabel) =>
          `Die ${IDENTIFIER_LABELS[label]} konnte nicht zugeordnet werden.`,
      },
    },
    settings: {
      damaged: { message: 'Die gespeicherten Einstellungen sind beschädigt.' },
    },
    /** The format version of a stored file, checked before it is read. */
    formatVersion: {
      invalid: {
        message: (format: FormatName) => `Die ${FORMAT_NAMES[format]}-Formatversion ist ungültig.`,
      },
      // Sicherheitsaussage
      newer: {
        message: (format: FormatName, found: number, supported: number) =>
          `${FORMAT_NAMES[format]} verwendet die neuere Formatversion ${String(found)}; unterstützt wird Version ${String(supported)}.`,
        action: NEWER_VERSION_ACTION,
      },
      // Sicherheitsaussage
      noMigrationPath: {
        message: (format: FormatName, found: number) =>
          `${FORMAT_NAMES[format]} verwendet Formatversion ${String(found)}; dafür ist kein verlustfreier Migrationspfad registriert.`,
        action: `${FILE_UNCHANGED} Stelle eine kompatible Kryptris-Version oder ein gültiges Backup bereit.`,
      },
    },
    /** Format migrations: the chain of steps and the transaction that installs their result. */
    migration: {
      formatVersionInvalid: {
        message: (format: FormatName) => `${FORMAT_NAMES[format]}-Formatversion ist ungültig.`,
      },
      currentVersionInvalid: { message: 'Aktuelle Formatversion ist ungültig.' },
      sourceVersionInvalid: { message: 'Quellversion ist ungültig.' },
      targetVersionInvalid: { message: 'Zielversion ist ungültig.' },
      stepNotSingle: {
        message: (format: FormatName) =>
          `${FORMAT_NAMES[format]}: Migrationen müssen genau eine Formatversion vorwärts führen.`,
      },
      chainContradictory: {
        message: (format: FormatName) =>
          `${FORMAT_NAMES[format]}: Die registrierte Migrationskette ist widersprüchlich.`,
      },
      stepWrongVersion: {
        message: (format: FormatName, from: number, to: number, actual: number) =>
          `${FORMAT_NAMES[format]}: Migration ${String(from)}→${String(to)} erzeugte Formatversion ${String(actual)}.`,
      },
      multipleAdapters: {
        message: (relativePath: string) =>
          `Für ${relativePath} sind mehrere Migrationsadapter registriert.`,
      },
      multipleEmbeddedAdapters: {
        message: (relativePath: string) =>
          `Für ${relativePath} sind mehrere eingebettete Migrationsadapter registriert.`,
      },
      dataChangedDuringPreparation: {
        message: 'Persistente Daten wurden während der Migrationsvorbereitung verändert.',
      },
      noChange: { message: 'Eine geplante Migration hat keine Änderung erzeugt.' },
      embeddedAdapterIncomplete: {
        message: 'Der eingebettete Migrationsadapter ist unvollständig.',
      },
      embeddedDataChanged: {
        message: 'Eingebettete Daten wurden während der Migrationsvorbereitung verändert.',
      },
      embeddedNoChange: {
        message: 'Eine geplante eingebettete Migration hat keine Änderung erzeugt.',
      },
      // Sicherheitsaussage
      needsUnlockedProfile: {
        message: 'Eine schreibende Datenmigration benötigt ein vollständig entsperrtes Profil.',
      },
      incompleteExists: { message: 'Es existiert bereits eine unvollständige Migration.' },
      rollbackNotExact: {
        message: 'Eine Migrations-Rollbackdatei wurde nicht bytegenau geschrieben.',
      },
      transactionDirectoryUnsafe: {
        message: 'Das Migrations-Transaktionsverzeichnis ist kein reguläres Verzeichnis.',
      },
      journalNotFile: { message: 'Das Migrationsjournal ist keine reguläre Datei.' },
      terminalNotFile: { message: 'Der Migrationsabschluss ist keine reguläre Datei.' },
      rollbackChanged: {
        message: (relativePath: string) =>
          `Die Rollbackdatei für ${relativePath} ist unvollständig oder verändert.`,
      },
      rollbackChangedDuringRecovery: {
        message: (relativePath: string) =>
          `Die Rollbackdatei für ${relativePath} wurde während der Recovery verändert.`,
      },
      recoveryNotExact: {
        message: (relativePath: string) => `Die Recovery für ${relativePath} ist nicht bytegenau.`,
      },
      recoveryNotConfirmed: {
        message: (relativePath: string) =>
          `Die Recovery für ${relativePath} konnte nicht bestätigt werden.`,
      },
      outcomeIncomplete: {
        message: (outcome: TransactionOutcome, relativePath: string) =>
          `Der ${TRANSACTION_OUTCOME_NAMES[outcome]} für ${relativePath} ist unvollständig.`,
      },
      journalDamaged: { message: 'Das Migrationsjournal ist beschädigt.' },
      journalInvalid: { message: 'Das Migrationsjournal ist ungültig.' },
      journalEntryInvalid: { message: 'Ein Migrationsjournaleintrag ist ungültig.' },
      journalDuplicates: { message: 'Das Migrationsjournal enthält doppelte Einträge.' },
      terminalDamaged: { message: 'Der Migrationsabschluss ist beschädigt.' },
      terminalInvalid: { message: 'Der Migrationsabschluss ist ungültig.' },
      terminalMismatch: {
        message: 'Der Migrationsabschluss gehört nicht zum vorhandenen Journal.',
      },
      journalUnsafePath: { message: 'Das Migrationsjournal enthält einen unsicheren Pfad.' },
      pathOutside: { message: 'Der Migrationspfad liegt außerhalb des Datenordners.' },
      sourceChanged: {
        message: (relativePath: string) =>
          `Die Migrationsquelle ${relativePath} wurde vor dem Commit verändert.`,
      },
      snapshotOutside: { message: 'Der Migrations-Snapshot liegt außerhalb des Datenordners.' },
      snapshotNotFound: { message: 'Der Migrations-Snapshot wurde nicht gefunden.' },
      snapshotNotFile: { message: 'Der Migrations-Snapshot ist keine reguläre Datei.' },
      notRegularFile: {
        message: (relativePath: string) => `${relativePath} ist keine reguläre Kryptris-Datei.`,
      },
      symbolicLink: {
        message: (relativePath: string) =>
          `${relativePath} ist eine unzulässige symbolische Verknüpfung.`,
      },
      adapterIdsNotUnique: { message: 'Migrationsadapter benötigen eindeutige IDs.' },
      embeddedAdapterChecksMissing: {
        message:
          'Schreibende eingebettete Migrationsadapter benötigen Byte-Prüfung und Zielvalidierung.',
      },
      vaultPathInvalid: { message: 'Der Tresor-Migrationspfad ist ungültig.' },
      profileFormatInvalid: { message: 'Das lokale Profilformat ist ungültig.' },
      containerFormatInvalid: { message: 'Das verschlüsselte Containerformat ist ungültig.' },
      profileVersionInvalid: { message: 'Die Profil-Formatversion ist ungültig.' },
      containerVersionInvalid: { message: 'Die Container-Formatversion ist ungültig.' },
      attachmentVersionInvalid: { message: 'Die Anhang-Formatversion ist ungültig.' },
      snapshotFileNotRegular: { message: 'Der Snapshot enthält keine reguläre Datei.' },
      snapshotFileChanged: { message: 'Eine Snapshot-Datei änderte sich während der Prüfung.' },
      fileIncomplete: { message: 'Die persistente Datei ist unvollständig.' },
    },
    /** The transaction that changes several files of the data folder together. */
    fileTransaction: {
      // Sicherheitsaussage
      rollbackFailed: {
        message:
          'Die Dateitransaktion ist fehlgeschlagen und konnte nicht vollständig zurückgesetzt werden.',
        action: `Kryptris wurde gesperrt. ${CLOSE_LOCKING_PROGRAMS} und entsperre Kryptris dann erneut.`,
      },
      changeCount: {
        message: (max: number) => `Eine Dateitransaktion benötigt 1 bis ${String(max)} Änderungen.`,
      },
      duplicatePath: {
        message: (relativePath: string) =>
          `Die Dateitransaktion enthält den Pfad ${relativePath} mehrfach.`,
      },
      contentsNotBuffer: { message: 'Der Schreibinhalt muss als Bytepuffer vorliegen.' },
      unknownAction: { message: 'Die Dateitransaktion enthält eine unbekannte Aktion.' },
      incompleteExists: { message: 'Es existiert bereits eine unvollständige Dateitransaktion.' },
      rollbackNotExact: {
        message: (relativePath: string) =>
          `Die Rollbackdatei für ${relativePath} wurde nicht bytegenau erstellt.`,
      },
      newStateIncomplete: {
        message: (relativePath: string) =>
          `Der neue Dateistand für ${relativePath} ist unvollständig.`,
      },
      directoryUnsafe: {
        message: 'Das technische Transaktionsverzeichnis ist kein reguläres Verzeichnis.',
      },
      rollbackChanged: {
        message: (relativePath: string) =>
          `Die Rollbackdatei für ${relativePath} ist unvollständig oder verändert.`,
      },
      recoveryNotExact: {
        message: (relativePath: string) => `Die Recovery für ${relativePath} ist nicht bytegenau.`,
      },
      outcomeIncomplete: {
        message: (outcome: TransactionOutcome, relativePath: string) =>
          `Der ${TRANSACTION_OUTCOME_NAMES[outcome]} für ${relativePath} ist unvollständig.`,
      },
      journalDamaged: { message: 'Das technische Transaktionsjournal ist beschädigt.' },
      journalInvalid: { message: 'Das technische Transaktionsjournal ist ungültig.' },
      journalEntryInvalid: { message: 'Ein technischer Journaleintrag ist ungültig.' },
      journalEntryContradictory: { message: 'Ein technischer Journaleintrag widerspricht sich.' },
      journalDirectoryInvalid: { message: 'Das Journal enthält ein ungültiges Verzeichnis.' },
      journalDirectoryUnexpected: {
        message: 'Das Journal enthält ein unerwartetes Recovery-Verzeichnis.',
      },
      markerDamaged: { message: 'Der technische Commit-Marker ist beschädigt.' },
      markerInvalid: { message: 'Der technische Commit-Marker ist ungültig.' },
      markerMismatch: {
        message: 'Der technische Commit-Marker gehört nicht zum vorhandenen Journal.',
      },
      unsafePath: { message: 'Die Dateitransaktion enthält einen unsicheren Pfad.' },
      preparedSourceNotAbsolute: {
        message: 'Die vorbereitete Transaktionsquelle muss einen absoluten Dateipfad besitzen.',
      },
      expectedVersionInvalid: { message: 'Die erwartete Dateiversion ist ungültig.' },
      notExpectedGeneration: {
        message: (relativePath: string) =>
          `Die Datei ${relativePath} entspricht nicht mehr der erwarteten Generation.`,
      },
      changedDuringTransaction: {
        message: (relativePath: string) =>
          `Die Datei ${relativePath} wurde während der Transaktion verändert.`,
      },
      dataFolderMissing: { message: 'Der Datenordner für die Dateitransaktion fehlt.' },
      dataFolderNotDirectory: { message: 'Der Datenordner ist kein reguläres Verzeichnis.' },
      fileMissing: { message: (relativePath: string) => `Die Datei ${relativePath} fehlt.` },
      pathHasLink: {
        message: (relativePath: string) => `Der Pfad ${relativePath} enthält einen Link.`,
      },
      pathNotRegular: {
        message: (relativePath: string) =>
          `Der Pfad ${relativePath} enthält keinen regulären Datei-Pfad.`,
      },
      atomicWriteIncomplete: {
        message: (relativePath: string) =>
          `Für ${relativePath} existiert bereits ein unvollständiger atomarer Schreibvorgang.`,
      },
      atomicTemporaryExists: {
        message: (relativePath: string) =>
          `Für ${relativePath} existiert bereits eine atomare Temporärdatei.`,
      },
      recoveryDirectoryReplaced: { message: 'Ein Recovery-Verzeichnis wurde unerwartet ersetzt.' },
      unexpectedFiles: {
        message: 'Das technische Transaktionsverzeichnis enthält unerwartete Dateien.',
      },
      recordInvalid: { message: 'Ein technischer Transaktionsdatensatz ist ungültig.' },
      sourceNotFile: { message: 'Die Transaktionsquelle ist keine reguläre Datei.' },
      fileChangedWhileReading: {
        message: 'Eine Transaktionsdatei wurde während des Lesens verändert.',
      },
      preparedSourceNotFile: {
        message: 'Die vorbereitete Transaktionsquelle ist keine reguläre Datei.',
      },
      preparedSourceReplacedBeforeReading: {
        message: 'Die vorbereitete Transaktionsquelle wurde vor dem Einlesen ausgetauscht.',
      },
      preparedSourceChangedWhileReading: {
        message: 'Die vorbereitete Transaktionsquelle wurde während des Einlesens verändert.',
      },
      preparedSourceNotGeneration: {
        message:
          'Die vorbereitete Transaktionsquelle entspricht nicht mehr der geprüften Generation.',
      },
      preparedSourceReplacedBeforeCopying: {
        message: 'Die vorbereitete Transaktionsquelle wurde vor dem Kopieren ausgetauscht.',
      },
      preparedSourceChangedWhileCopying: {
        message: 'Die vorbereitete Transaktionsquelle wurde während des Kopierens verändert.',
      },
      preparedPathInvalid: { message: 'Der vorbereitete Transaktionspfad ist ungültig.' },
      preparedSourceNotFound: {
        message: 'Die vorbereitete Transaktionsquelle wurde nicht gefunden.',
      },
      preparedPathHasLink: {
        message: 'Der vorbereitete Transaktionspfad enthält einen symbolischen Link.',
      },
      preparedPathNotRegular: {
        message: 'Der vorbereitete Transaktionspfad ist kein regulärer Dateipfad.',
      },
      preparedFileIncomplete: {
        message: 'Die vorbereitete Transaktionsdatei konnte nicht vollständig geschrieben werden.',
      },
      rollbackFileNotRegular: { message: 'Die Rollbackdatei ist keine reguläre Datei.' },
      directoryReplaced: { message: 'Ein Transaktionsverzeichnis wurde unerwartet ersetzt.' },
      // Sicherheitsaussage
      recoveryRequired: {
        message:
          'Kryptris muss eine unterbrochene Dateiänderung abschließen, bevor der Tresor wieder geöffnet oder geändert werden kann.',
        action: `${CLOSE_LOCKING_PROGRAMS} und versuche es erneut.`,
      },
    },
    /** The encrypted container that holds the profile secrets, a vault or the activity log. */
    container: {
      damaged: { message: 'Der verschlüsselte Container ist beschädigt.' },
      formatOrContextInvalid: { message: 'Containerformat oder Kontext ist ungültig.' },
      contentInvalid: { message: 'Der Containerinhalt ist ungültig.' },
      contextIncomplete: { message: 'Der Containerkontext ist unvollständig.' },
    },
    /** Paths inside the data folder and identifiers that become part of them. */
    paths: {
      unsafeIdentifier: {
        message: (label: IdentifierLabel) =>
          `${IDENTIFIER_LABELS[label]} enthält unzulässige Zeichen.`,
      },
      outsideDataFolder: { message: 'Der Dateipfad liegt außerhalb des Kryptris-Datenordners.' },
      unsafeBackupPath: { message: 'Das Backup enthält einen unsicheren Dateipfad.' },
    },
    /** The file an unencrypted export writes. */
    cleartextFile: {
      targetInvalid: { message: 'Das Exportziel ist ungültig.' },
      targetNotFile: { message: 'Das Exportziel ist keine reguläre Datei.' },
      targetExists: { message: 'Am Exportziel existiert bereits eine Datei.' },
      // Sicherheitsaussage
      targetCreatedMeanwhile: {
        message: 'Das Exportziel wurde zwischenzeitlich angelegt. Der Export wurde abgebrochen.',
      },
      openedTargetNotFile: { message: 'Das geöffnete Exportziel ist keine reguläre Datei.' },
      protectedRootInvalid: { message: 'Die geschützte Verzeichniswurzel ist ungültig.' },
      protectedRootUnavailable: {
        message: 'Die geschützte Verzeichniswurzel ist nicht sicher verfügbar.',
      },
      targetUnresolvable: { message: 'Das Exportziel ist nicht sicher auflösbar.' },
      // Sicherheitsaussage
      targetProtected: {
        message: 'Das Exportziel liegt in einem geschützten Kryptris-Datenordner.',
      },
    },
    /** The coordinator of local analyses (security, data quality, duplicates, backup status). */
    localJobs: {
      cancelled: { message: 'Die lokale Auswertung wurde abgebrochen.' },
      otherRevisionRunning: {
        message: 'Für diese Auswertung läuft bereits eine andere Datenrevision.',
      },
      cacheKeyInvalid: { message: 'Der lokale Cache-Schlüssel ist ungültig.' },
      requestInvalid: { message: 'Die lokale Auswertungsanfrage ist ungültig.' },
      progressInvalid: { message: 'Ein lokaler Fortschrittswert ist ungültig.' },
    },
    /** Reading the file chosen as import source, bound to the checked file. */
    importSource: {
      invalid: { message: 'Die Importquelle ist ungültig.' },
      notRegularFile: { message: 'Die Importquelle muss eine reguläre Datei sein.' },
      swapped: { message: 'Die Importquelle wurde vor dem Einlesen ausgetauscht.' },
      changed: { message: 'Die Importquelle wurde während des Einlesens verändert.' },
      openFailed: { message: 'Die Importquelle konnte nicht sicher geöffnet werden.' },
      notFound: { message: 'Die Importquelle wurde nicht gefunden.' },
      statusUnreadable: {
        message: 'Der Status der Importquelle konnte nicht sicher gelesen werden.',
      },
      sizeInvalid: { message: 'Die Größe der Importquelle ist ungültig.' },
      tooLarge: { message: 'Die Importdatei ist zu groß.' },
      notText: {
        message: 'Die Datei ist keine Textdatei.',
        action:
          'Wähle die CSV- oder JSON-Datei, die dein bisheriger Passwortmanager exportiert hat.',
      },
    },
    /** Reading a ZIP file, in memory. */
    zip: {
      zip64: { message: 'ZIP64-Archive werden nicht unterstützt.' },
      multiPart: { message: 'Mehrteilige ZIP-Archive werden nicht unterstützt.' },
      tooManyFiles: { message: 'Die ZIP-Datei enthält zu viele Dateien.' },
      fileLargerThanStated: { message: 'Eine Datei in der ZIP-Datei ist größer als angegeben.' },
      fileDamaged: {
        message: 'Eine Datei in der ZIP-Datei ist beschädigt (Prüfsumme oder Größe stimmt nicht).',
      },
      encrypted: { message: 'Verschlüsselte ZIP-Dateien werden nicht unterstützt.' },
      compressionUnsupported: {
        message: 'Die ZIP-Datei verwendet ein nicht unterstütztes Komprimierungsverfahren.',
      },
      fileTooLarge: { message: 'Eine Datei in der ZIP-Datei ist zu groß.' },
      unsafeName: { message: 'Die ZIP-Datei enthält einen unzulässigen Dateinamen.' },
      damaged: { message: 'Die ZIP-Datei ist beschädigt oder unvollständig.' },
      sizesInconsistent: { message: 'Die Größenangaben in der ZIP-Datei widersprechen sich.' },
    },
    /** The ZIP export of Proton Pass, the only ZIP file Kryptris imports. */
    protonArchive: {
      /** {megabytes} comes from the import limit. */
      tooLarge: {
        message: (megabytes: number) =>
          `Die ZIP-Datei ist größer als ${number(megabytes)} MB. Meist enthält sie Dateianhänge, die Kryptris nicht importiert.`,
        action: 'Exportiere in Proton Pass erneut ohne Dateianhänge oder als CSV-Datei.',
      },
      notCsv: {
        message: 'Die ZIP-Datei von Proton Pass ist kein CSV-Export.',
        action: `Wähle als Quelle ${PROTON_ARCHIVE_SOURCE} oder die CSV-Datei, die Proton Pass exportiert hat.`,
      },
      onlyProton: {
        message: 'Kryptris liest ZIP-Dateien nur als Proton-Pass-Export.',
        action: `Wähle als Quelle ${PROTON_ARCHIVE_SOURCE} oder die Datei, die dein bisheriger Passwortmanager als CSV oder JSON exportiert hat.`,
      },
      ambiguous: {
        message:
          'Die ZIP-Datei enthält mehr als eine Datei „data.json“ und ist kein eindeutiger Proton-Pass-Export.',
        action:
          'Exportiere deine Daten in Proton Pass erneut als unverschlüsselte ZIP-Datei oder als CSV-Datei.',
      },
      encrypted: {
        message:
          'Dieser Proton-Pass-Export ist mit PGP verschlüsselt (data.pgp) und kann nicht direkt gelesen werden.',
        action:
          'Exportiere in Proton Pass erneut als unverschlüsselte ZIP-Datei oder als CSV-Datei. Oder entschlüssle data.pgp, wie es die Hilfe von Proton beschreibt, und importiere die entschlüsselte JSON-Datei.',
      },
      noData: {
        message: 'Die ZIP-Datei enthält keinen Proton-Pass-Export (data.json fehlt).',
        action:
          'Wähle die ZIP-Datei, die Proton Pass unverschlüsselt exportiert hat, oder dessen CSV-Export.',
      },
    },
    /** Saved column mappings of the import. */
    importProfiles: {
      /** {maximum} comes from the service's limit. */
      limit: {
        message: (maximum: number) =>
          `Es können höchstens ${number(maximum)} Importprofile gespeichert werden.`,
      },
      snapshotUnknown: { message: 'Das Importprofil-Snapshot hat ein unbekanntes Format.' },
      snapshotTooMany: { message: 'Das Importprofil-Snapshot enthält zu viele Profile.' },
      profileInvalid: { message: 'Ein Importprofil ist ungültig.' },
      idInvalid: { message: 'Die Importprofil-ID ist ungültig.' },
      nameInvalid: { message: 'Der Name des Importprofils ist ungültig.' },
    },
    /** Building and reading the local breach list's offline index. */
    offlineBreach: {
      sourceLimitInvalid: { message: 'Das Größenlimit der Offline-Hashliste ist ungültig.' },
      recordLimitInvalid: { message: 'Das Datensatzlimit der Offline-Hashliste ist ungültig.' },
      lineLimitInvalid: { message: 'Das Zeilenlimit der Offline-Hashliste ist ungültig.' },
      chunkSizeInvalid: { message: 'Die Chunkgröße der Offline-Hashliste ist ungültig.' },
      yieldIntervalInvalid: {
        message: 'Das Freigabeintervall des Offline-Abgleichs ist ungültig.',
      },
      sameSourceAndStaging: { message: 'Quell- und Stagingdatei müssen verschieden sein.' },
      listEmpty: { message: 'Die Offline-Hashliste ist leer oder ungültig.' },
      listTooLarge: {
        message: 'Die Offline-Hashliste überschreitet das dokumentierte Größenlimit.',
      },
      stagingFileExists: { message: 'Die interne Stagingdatei existiert bereits.' },
      indexFileCreateFailed: { message: 'Die interne Indexdatei konnte nicht angelegt werden.' },
      stagingFileNotRegular: { message: 'Die interne Stagingdatei ist keine reguläre Datei.' },
      listChanged: { message: 'Die Offline-Hashliste wurde während des Imports verändert.' },
      lineTooLong: { message: 'Die Offline-Hashliste enthält eine zu lange Zeile.' },
      noRecord: { message: 'Die Offline-Hashliste enthält keinen Datensatz.' },
      preparedIndexUnverified: {
        message: 'Der vorbereitete Offline-Index konnte nicht verifiziert werden.',
      },
      prepareFailed: { message: 'Der Offline-Index konnte nicht sicher vorbereitet werden.' },
      inspectFailed: { message: 'Der Offline-Index konnte nicht sicher geprüft werden.' },
      checkFailed: {
        message: 'Der lokale Datenleckabgleich konnte nicht sicher abgeschlossen werden.',
      },
      lineInvalid: { message: 'Die Offline-Hashliste enthält eine ungültige Zeile.' },
      formatInvalid: {
        message: 'Die Offline-Hashliste entspricht nicht dem dokumentierten Format.',
      },
      countInvalid: { message: 'Die Offline-Hashliste enthält einen ungültigen Vorkommenswert.' },
      tooManyRecords: { message: 'Die Offline-Hashliste enthält zu viele Datensätze.' },
      listNotSorted: { message: 'Die Offline-Hashliste ist nicht streng sortiert und eindeutig.' },
      expectedChecksumInvalid: { message: 'Die erwartete Indexprüfsumme ist ungültig.' },
      indexTruncated: { message: 'Der Offline-Index ist abgeschnitten.' },
      notIndex: { message: 'Die Datei ist kein unterstützter Offline-Index.' },
      indexNewer: {
        message: 'Der Offline-Index verwendet eine neuere, nicht unterstützte Formatversion.',
      },
      indexVersionInvalid: { message: 'Die Formatversion des Offline-Indexes ist ungültig.' },
      indexHeaderInvalid: { message: 'Der technische Header des Offline-Indexes ist ungültig.' },
      indexCountInvalid: { message: 'Die Datensatzanzahl des Offline-Indexes ist ungültig.' },
      indexLengthInvalid: { message: 'Der Offline-Index besitzt eine ungültige Dateilänge.' },
      prefixTableInvalid: { message: 'Die Präfixtabelle des Offline-Indexes ist ungültig.' },
      indexRecordInvalid: { message: 'Der Offline-Index enthält einen ungültigen Datensatz.' },
      indexNotSorted: { message: 'Der Offline-Index ist nicht streng sortiert und eindeutig.' },
      prefixTableMismatch: {
        message: 'Die Präfixtabelle des Offline-Indexes passt nicht zu den Daten.',
      },
      indexChecksumMismatch: { message: 'Die Prüfsumme des Offline-Indexes stimmt nicht.' },
      referenceInvalid: { message: 'Ein technischer Passwortverweis ist ungültig.' },
      sourceNotFound: { message: 'Die ausgewählte Offline-Hashliste wurde nicht gefunden.' },
      indexNotFound: { message: 'Der lokale Offline-Index wurde nicht gefunden.' },
      sourceNotRegular: { message: 'Die ausgewählte Offline-Hashliste ist keine reguläre Datei.' },
      indexNotRegular: { message: 'Der lokale Offline-Index ist keine reguläre Datei.' },
      openFailed: { message: 'Die lokale Datei konnte nicht sicher geöffnet werden.' },
      fileSwapped: { message: 'Die lokale Datei wurde vor dem Einlesen ausgetauscht.' },
      fileChanged: { message: 'Die lokale Datei wurde während des Einlesens verändert.' },
      statusUnreadable: { message: 'Der lokale Dateistatus konnte nicht sicher gelesen werden.' },
      indexWriteIncomplete: {
        message: 'Die interne Indexdatei konnte nicht vollständig geschrieben werden.',
      },
      pathNotAbsolute: { message: 'Die lokale Datei benötigt einen absoluten Main-Prozess-Pfad.' },
      pathNotLocalDrive: {
        message: 'Die lokale Datei muss auf einem lokalen Windows-Laufwerk liegen.',
      },
      cancelled: { message: 'Die lokale Offline-Prüfung wurde abgebrochen.' },
    },
  },
  /** Texts that an import writes into the vault: stored data, in the language of the import. */
  imports: {
    /** The title of an entry that had none; data quality finds it in every language. */
    placeholderTitle: (index: number) => `Importierter Eintrag ${String(index)}`,
    /** Field labels an import creates for values without a place in the form. */
    labels: {
      expiryDate: 'Ablaufdatum',
      email: 'E-Mail',
      fullName: 'Vollständiger Name',
      address: 'Adresse',
    },
    /** Proton Pass identity fields kept as text fields, by Proton's own key. */
    identityFields: {
      gender: 'Geschlecht',
      organization: 'Organisation',
      floor: 'Etage',
      county: 'Landkreis',
      licenseNumber: 'Führerscheinnummer',
      website: 'Webseite',
      company: 'Firma',
      jobTitle: 'Berufsbezeichnung',
      personalWebsite: 'Persönliche Webseite',
    },
  },
  /** What an import preview says about the rows of the file; shown, never stored. */
  importPreview: {
    /** The name of an import source whose file name is empty. */
    sourceFallback: 'Importdatei',
    /** Why a row is not imported; never with an imported value. */
    rows: {
      unreadable: 'Dieser Datensatz konnte nicht gelesen werden.',
      limitExceeded:
        'Der Datensatz überschreitet eine Grenze von Kryptris und wurde nicht importiert.',
      /** {maximum} comes from the stored entry's limit. */
      fieldTooLong: (field: ImportLimitedField, maximum: number) =>
        `${IMPORT_LIMITED_FIELD_NAMES[field]} ist länger als ${number(maximum)} Zeichen. Der Datensatz wurde nicht importiert.`,
      protonAlias: 'Proton-Aliasse werden nicht importiert.',
      csvAmbiguous: 'Eine CSV-Zeile konnte nicht eindeutig gelesen werden.',
    },
    warnings: {
      totpOmitted: 'Der TOTP-Wert war ungültig und wurde ausgelassen.',
      protonUnknownType: 'Unbekannter Proton-Pass-Eintragstyp; als Zugangsdaten übernommen.',
      protonCsvContent:
        'Die Karten- oder Identitätsdaten waren nicht lesbar und wurden als sichere Notiz übernommen.',
      possibleDuplicate: 'Mögliche Dublette erkannt.',
      titleReplaced: 'Titel fehlte und wurde ersetzt.',
      attachmentsSeparate: 'Anhänge müssen über den geschützten Anhangsimport übernommen werden.',
      usernameMissing: 'Benutzername fehlt.',
      passwordMissing: 'Passwort fehlt.',
      websiteMissing: 'Webseite oder App-Bezeichnung fehlt.',
      /** {limit} comes from the stored entry's limit ("Zeichen" is the same for every count). */
      titleShortened: (limit: number) => `Titel wurde auf ${String(limit)} Zeichen gekürzt.`,
      fieldNamesShortened: (limit: number) =>
        `Zu lange Feldnamen wurden auf ${String(limit)} Zeichen gekürzt.`,
      totpLabelShortened: 'Die Bezeichnung des TOTP-Werts wurde gekürzt.',
      tagsTooLong: 'Zu lange Tags wurden ausgelassen.',
      tagsLimited: (limit: number) =>
        plural(limit, {
          one: 'Nur der erste Tag wurde übernommen.',
          other: `Nur die ersten ${String(limit)} Tags wurden übernommen.`,
        }),
    },
  },
  /** Texts an unencrypted export writes, in the language at export time. */
  exports: {
    /** The `warning` field at the top of the JSON export. */
    // Sicherheitsaussage
    jsonWarning: 'Diese Datei enthält unverschlüsselte Geheimnisse.',
    /** The folder for the decrypted attachments, between the export's name and a random suffix. */
    attachmentFolder: 'Anhänge',
    /** The file name of an attachment whose own name gives no usable one. */
    attachmentFallbackName: 'Anhang',
  },
  /**
   * The browser connection (ADR 0012): the setting, the dialog „Browser-Erweiterung verbinden?“
   * and „Verbundene Browser“. The extension names these places; en.ts keeps its English names.
   */
  browserBridge: {
    title: 'Browser-Anbindung (Chrome und Edge)',
    // Sicherheitsaussage
    description:
      'Erlaubt der Kryptris-Erweiterung, nach deinem Klick die Anmeldedaten für genau diese Website anzufordern. Kryptris baut dafür keine Netzwerkverbindung auf; die Verbindung läuft nur lokal auf diesem PC und nur, solange Kryptris entsperrt ist. Jede Übergabe wird dir angezeigt.',
    toggle: 'Browser-Anbindung',
    toggleDescription: 'Für die Kryptris-Erweiterung in Chrome und Edge.',
    busy: 'Wird umgestellt …',
    enabled: 'Browser-Anbindung eingeschaltet',
    disabled: 'Browser-Anbindung ausgeschaltet',
    failed: 'Die Browser-Anbindung konnte nicht umgestellt werden',
    loadFailed: 'Die Browser-Anbindung konnte nicht geladen werden',
    // Sicherheitsaussage
    enable: {
      title: 'Browser-Anbindung einschalten?',
      description:
        'Damit kann eine gekoppelte Browser-Erweiterung Anmeldedaten anfordern, solange Kryptris entsperrt ist. Das schwächt den Schutz; bestätige es mit deinem Master-Passwort.',
      confirm: 'Einschalten',
    },
    // Sicherheitsaussage
    disableNote: 'Ausschalten trennt alle verbundenen Browser.',
    // Sicherheitsaussage
    listening: 'Bereit: Die Erweiterung erreicht Kryptris, solange es entsperrt ist.',
    // Sicherheitsaussage
    notListening:
      'Eingeschaltet, aber nicht bereit. Kryptris nimmt gerade keine Anfragen der Erweiterung an.',
    /** Why this copy cannot switch it on, by the registration's reason. */
    // Sicherheitsaussage
    blocked: {
      'feature-off': 'Die Browser-Anbindung ist in dieser Version noch nicht verfügbar.',
      'not-windows': 'Die Browser-Anbindung gibt es nur unter Windows.',
      'not-installed':
        'Nur in der installierten Version: Die Browser-Anbindung braucht Kryptris, mit dem Installationsprogramm für dein Benutzerkonto am vorgeschlagenen Ort installiert, nicht die ZIP-Version.',
      'legacy-data-folder':
        'Kryptris nutzt noch den Datenordner einer früheren Version. Die Browser-Anbindung ist erst verfügbar, wenn Kryptris ihn beim Start übernehmen konnte. Starte Kryptris neu.',
      'no-extension-ids':
        'Die Browser-Erweiterung ist für diese Version von Kryptris noch nicht veröffentlicht.',
      'relay-missing':
        'Ein Teil der Browser-Anbindung fehlt in der Installation. Installiere Kryptris neu.',
      'relay-mismatch':
        'Ein Teil der Browser-Anbindung stimmt nicht mit dieser Version überein und wird nicht verwendet. Installiere Kryptris neu.',
    },
    /** Chrome or Edge start the relay of another Kryptris (ADR 0012, "Registrierung"). */
    // Sicherheitsaussage
    stale: {
      title: 'Chrome und Edge sind mit einem anderen Kryptris verbunden',
      message:
        'Die Einträge für Chrome und Edge zeigen auf Kryptris an einem anderen Ort, etwa auf eine ältere Installation. Kryptris ersetzt sie nur, wenn du es bestätigst.',
      review: 'Prüfen',
      confirmTitle: 'Browser-Anbindung auf diese Installation umstellen?',
      confirmDescription:
        'Chrome und Edge erreichen danach nur noch diese Installation von Kryptris. Stelle nur um, wenn du das andere Kryptris nicht mehr nutzt oder es nicht kennst.',
      confirm: 'Umstellen',
      done: 'Chrome und Edge sind jetzt mit dieser Installation verbunden.',
    },
    /** Background warnings from main. */
    warnings: {
      // Sicherheitsaussage
      squatted: {
        message:
          'Ein anderes Programm belegt den Verbindungsweg der Browser-Anbindung. Kryptris nimmt deshalb keine Anfragen der Erweiterung an.',
        action: 'Starte Windows neu. Bleibt die Meldung, prüfe den PC auf unbekannte Programme.',
      },
      notListening: {
        message: 'Die Browser-Anbindung ist eingeschaltet, konnte aber nicht starten.',
        action: 'Sperre Kryptris und entsperre es wieder.',
      },
      // Sicherheitsaussage
      stale: {
        message:
          'Chrome und Edge sind mit einem Kryptris an einem anderen Ort verbunden. Kryptris ersetzt die Einträge nur nach deiner Bestätigung.',
        action: (settings: string, security: string, title: string) =>
          `Öffne ${settings} › ${security} › „${title}“.`,
      },
      registration: {
        message: 'Die Browser-Anbindung konnte nicht in Windows eingetragen werden.',
        action: 'Sperre Kryptris und entsperre es wieder.',
      },
    },
    errors: {
      staleUnconfirmed: {
        message: 'Schalte die Browser-Anbindung zuerst ein.',
      },
      locked: { message: 'Kryptris ist gesperrt.', action: 'Entsperre Kryptris.' },
      notFound: { message: 'Dieser Browser ist nicht mehr verbunden.' },
      startFailed: {
        message: 'Die Browser-Anbindung konnte nicht starten.',
        action: 'Versuche es erneut.',
      },
      notEntered: { message: 'Gib zuerst den Code in der Erweiterung ein.' },
      tooEarly: { message: '„Verbinden“ ist erst nach einem kurzen Moment möglich.' },
      pairingEnded: { message: 'Diese Anfrage zum Verbinden ist nicht mehr offen.' },
    },
    /** The dialog „Browser-Erweiterung verbinden?“; the extension names its title and button. */
    pairing: {
      title: 'Browser-Erweiterung verbinden?',
      // Sicherheitsaussage
      intro:
        'Eine Browser-Erweiterung möchte sich mit Kryptris verbinden. Verbinde nur, wenn du das gerade selbst in Chrome oder Edge begonnen hast.',
      // Sicherheitsaussage
      codeLabel: 'Gib diesen Code in der Kryptris-Erweiterung ein:',
      nameLabel: 'Name dieses Browsers',
      namePlaceholder: 'z. B. Chrome privat',
      connect: 'Verbinden',
      reject: 'Ablehnen',
      enterFirst:
        '„Verbinden“ ist möglich, sobald du den Code in der Erweiterung eingegeben und dort auf „Bestätigen“ geklickt hast.',
      wait: '„Verbinden“ ist in einem Moment möglich.',
      // Sicherheitsaussage
      expires: 'Die Anfrage endet nach zwei Minuten und beim Sperren.',
      connected: 'Browser verbunden.',
      rejected: 'Verbindung abgelehnt.',
    },
    /** „Verbundene Browser“: the pairings, and the handovers since the unlock. */
    connected: {
      title: 'Verbundene Browser',
      empty: 'Noch kein Browser verbunden.',
      pairedAt: (date: string) => `Verbunden am ${date}`,
      lastUsedAt: (date: string) => `Letzte Übergabe: ${date}`,
      paused: 'Pausiert',
      // Sicherheitsaussage
      pausedNote:
        'Pausiert, weil dieser Browser mehr Anfragen gestellt hat als erlaubt. Prüfe die letzten Übergaben, bevor du ihn wieder aktivierst.',
      disconnect: 'Trennen',
      disconnectLabel: (browserName: string) => `${browserName} trennen`,
      reactivate: 'Wieder aktivieren',
      reactivateLabel: (browserName: string) => `${browserName} wieder aktivieren`,
      disconnected: (browserName: string) => `${browserName} getrennt.`,
      reactivated: (browserName: string) => `${browserName} wieder aktiviert.`,
      handoversTitle: 'Letzte Übergaben',
      // Sicherheitsaussage
      handoversNote:
        'Seit dem Entsperren. Kryptris hält diese Liste nur im Arbeitsspeicher und verwirft sie beim Sperren.',
      handoversEmpty: 'Seit dem Entsperren keine Übergabe.',
      handover: (time: string, browserName: string, host: string) =>
        `${time} · ${browserName} · ${host}`,
    },
  },
} as const satisfies CatalogueTree;

export type Messages = Shape<typeof de>;
