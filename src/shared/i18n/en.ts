/*
 * The English catalogue. One term per concept, as in the glossary of ADR 0013, which
 * tests/unit/user-copy.test.ts checks for this file:
 *
 *   Tresor = vault
 *   Eintrag, Einträge = entry, entries
 *   Zugangsdaten = logins
 *   Anmeldedaten (an einen Browser übergeben) = login details
 *   Master-Passwort = master password
 *   Wiederherstellungsschlüssel = recovery key
 *   Sicherheitsschlüssel = security key
 *   Direktentsperrung = key unlock
 *   Zugang & Faktoren = Access & factors
 *   sperren, entsperren = lock, unlock
 *   Papierkorb = trash
 *   Backup, wiederherstellen = backup, restore
 *   Wiederherstellung mit dem Wiederherstellungsschlüssel = recovery, recover
 *   Integritätsprüfung = integrity check
 *   Datenleckliste, Datenleckabgleich = breach list, breach check
 *   Datenqualität, Dubletten = data quality, duplicates
 *   Klartextexport = unencrypted export
 *   Zwischenablage = clipboard
 *   Aktivitätsprotokoll, Fehlerprotokoll = activity log, error log
 *   Infobereich = notification area
 *   Autostart = start with Windows
 *   Strg = Ctrl
 *   EXPORTIEREN = EXPORT
 *   PRIVATEN SCHLÜSSEL EXPORTIEREN = EXPORT PRIVATE KEY
 *   du = you
 *
 * Windows settings are named by their English names ("Settings > Accounts > Sign-in options").
 * Spelling is British, like the date format (en-GB): "minimise", "licence", "colour".
 */
import type {
  Argon2Parameter,
  FormatName,
  GeneratorCharacterGroup,
  IdentifierLabel,
  ImportLimitedField,
  LoadFailure,
  MergeCollection,
  Messages,
  TransactionOutcome,
  UnlockRestart,
} from './de';
import { listFor, pluralFor } from './shape';

const LOCALE = 'en-GB';
const plural = pluralFor<'one'>(LOCALE);
const number = (value: number): string => new Intl.NumberFormat(LOCALE).format(value);
/** "folders, tags and views" (British: no comma before "and"). */
const listOf = listFor(LOCALE);
/** "1 character", "12 characters": the minimum length of a password. */
const characters = (count: number): string =>
  plural(count, { one: `${number(count)} character`, other: `${number(count)} characters` });
/** Lower case: they stand inside the sentence, whose first letter is capitalised. */
const LOAD_FAILURE_NAMES: Readonly<Record<LoadFailure, string>> = {
  folders: 'folders',
  tags: 'tags',
  savedViews: 'views',
};
/** "1 entry", "12 entries". */
const entryCount = (count: number): string =>
  plural(count, { one: `${number(count)} entry`, other: `${number(count)} entries` });
/** "1 attachment", "3 attachments". */
const attachmentCount = (count: number): string =>
  plural(count, { one: `${number(count)} attachment`, other: `${number(count)} attachments` });
const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** Lower case, as they stand inside the generator's errors. */
const GENERATOR_GROUP_NAMES: Readonly<Record<GeneratorCharacterGroup, string>> = {
  uppercase: 'uppercase letters',
  lowercase: 'lowercase letters',
  numbers: 'numbers',
  symbols: 'symbols',
};

/** Inside a sentence after the field, which starts it with a capital letter. */
const IMPORT_LIMITED_FIELD_NAMES: Readonly<Record<ImportLimitedField, string>> = {
  note: 'The note',
  customFieldValue: 'The value of a custom field',
  username: 'The username',
  password: 'The password',
  website: 'A website',
  cardName: 'The card name',
  cardholder: 'The cardholder',
  cardNumber: 'The card number',
  cvc: 'The security code',
  pin: 'The PIN',
  issuer: 'The card issuer',
  cardType: 'The card type',
  salutation: 'The salutation',
  firstName: 'The first name',
  middleName: 'The middle name',
  lastName: 'The last name',
  email: 'An email address',
  phone: 'A phone number',
  passportNumber: 'The passport number',
  taxNumber: 'The tax number',
};
/** Where to choose the Proton Pass archive: the source as the import view names it. */
const PROTON_ARCHIVE_SOURCE = '“Proton Pass · ZIP or JSON export”';

/** How an unlock whose code step ended starts again. */
const UNLOCK_RESTART_HINTS: Readonly<Record<UnlockRestart, string>> = {
  password: 'Enter the master password again.',
  unlock: 'Unlock Kryptris again.',
};

/** Lower case: they stand inside the sentence "The Argon2id … is invalid." */
const ARGON2_PARAMETER_NAMES: Readonly<Record<Argon2Parameter, string>> = {
  memory: 'memory size',
  iterations: 'iteration count',
  parallelism: 'parallelism',
};

/** What the user can do about a vault whose file is missing or damaged. */
const UNAVAILABLE_VAULT_ACTION =
  'Restore the vault from a verified backup or open the integrity check under “Security”.';
/** The name of such a vault in the vault list, quoted by the action of a check over all vaults. */
const UNREADABLE_VAULT_NAME = 'Unreadable vault';
const UNAVAILABLE_VAULT_IN_LIST_ACTION = `The vault appears in the vault list as “${UNREADABLE_VAULT_NAME}”. Restore it from a verified backup.`;
const STARTUP_PROBLEM_ACTION =
  'Restore a verified backup. Kryptris has not changed the existing files.';
/** What to do about a file in a data folder that belongs to no vault or entry. */
const INTEGRITY_CHECK_ACTION =
  'Open the integrity check under “Security” or restore a verified backup.';
/** A file format Kryptris refuses: it has left the file as it was. */
const FILE_UNCHANGED = 'The file has not been changed.';
const NEWER_VERSION_ACTION =
  'Open this data with a newer version of Kryptris. The file has not been changed.';
/** After an unexpected failure that the user may simply repeat. */
const TRY_ACTION_AGAIN = 'Try the action again.';
/** Capitalised: they begin the sentence. */
const MERGE_COLLECTION_NAMES: Readonly<Record<MergeCollection, string>> = {
  customFields: 'Custom fields',
  addresses: 'Addresses',
  attachments: 'Attachments',
};

/** Lower case after "the": "The format version of the Kryptris profile is invalid." */
const FORMAT_NAMES: Readonly<Record<FormatName, string>> = {
  vaultContent: 'Kryptris vault content',
  profile: 'Kryptris profile',
  container: 'Kryptris container',
  attachment: 'Kryptris attachment',
  attachmentHeader: 'Kryptris attachment header',
  attachmentFooter: 'closing record of the Kryptris attachment',
  auditLog: 'Kryptris activity log',
};
/** Lower case after "the": "The vault ID contains characters that are not allowed." */
const IDENTIFIER_LABELS: Readonly<Record<IdentifierLabel, string>> = {
  id: 'ID',
  profileId: 'profile ID',
  keyId: 'key ID',
  vaultId: 'vault ID',
  sourceVaultId: 'source vault ID',
  targetVaultId: 'target vault ID',
  entryId: 'entry ID',
  folderId: 'folder ID',
  attachmentId: 'attachment ID',
  sourceAttachmentId: 'source attachment ID',
  targetAttachmentId: 'target attachment ID',
};
const TRANSACTION_OUTCOME_NAMES: Readonly<Record<TransactionOutcome, string>> = {
  committed: 'commit',
  'rolled-back': 'rollback',
};
/** What to do when other programs hold Kryptris files (the end of the sentence differs). */
const CLOSE_LOCKING_PROGRAMS =
  'Close programs that lock Kryptris files (for example a virus scanner or OneDrive)';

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
    recoveryKey: 'Recovery key',
    restoreBackup: 'Restore backup',
    save: 'Save',
    undo: 'Undo',
    import: 'Import',
    colour: 'Colour',
    colourValue: (value: string) => `Colour ${value}`,
    renameItem: (name: string) => `Rename ${name}`,
    editItem: (name: string) => `Edit ${name}`,
    deleteItem: (name: string) => `Delete ${name}`,
    removeItem: (name: string) => `Remove ${name}`,
    folder: 'Folder',
    noFolder: 'No folder',
    copyFailed: 'Copy failed',
    refresh: 'Refresh',
    figure: number,
    entryCount,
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
  entrySubtitles: {
    credential: 'Login',
    'secure-note': 'Secure note',
    'credit-card': 'Credit card',
    identity: 'Identity',
    wifi: 'Wi-Fi',
    'software-license': 'Software licence',
    'ssh-key': 'SSH key',
    file: 'File',
    custom: 'Other entry',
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
  loadFailures: (failures: readonly LoadFailure[]) =>
    capitalise(
      `${listOf(failures.map((failure) => LOAD_FAILURE_NAMES[failure]))} could not be loaded.`,
    ),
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
    title: 'Your secure, local vault',
    // Sicherheitsaussage
    lead: 'Set up a local profile. Your data does not leave this device.',
    formLabel: 'Set up Kryptris profile',
    vaultName: 'Name of the first vault',
    // Sicherheitsaussage
    passwordHint: (minimum: number) =>
      `At least ${characters(minimum)}. A long passphrase is easier to remember.`,
    repeatPassword: 'Repeat master password',
    createRecovery: 'Create recovery key',
    // Sicherheitsaussage
    createRecoveryHint: 'Recommended. It is shown in full only once.',
    // Sicherheitsaussage
    noBackdoor: 'No back door: keep your master password and key in a safe place.',
    submit: 'Set up profile securely',
    restoreHint: 'Already have an encrypted backup? {restore}',
    passwordsDiffer: 'The two passwords do not match.',
    // Sicherheitsaussage
    tooShort: (minimum: number) => `Use at least ${characters(minimum)} for your master password.`,
    ready: 'Kryptris is ready',
    // Sicherheitsaussage
    vaultCreated: 'Your first vault has been created securely.',
    recoveryConfirmed: 'Recovery key confirmed.',
    recovery: {
      title: 'Save your recovery key',
      // Sicherheitsaussage
      lead: 'Apart from your master password, this key is the only way into your data. Kryptris never stores it in plain text.',
      keepTitle: 'Keep it in a safe place now',
      // Sicherheitsaussage
      keepHint:
        'Print the key or copy it down in full. A photo on the same device is not a reliable backup.',
      print: 'Print key',
      confirmTitle: 'Confirm the selected groups',
      group: (position: number) => `Group ${number(position)}`,
      submit: 'Confirm key and open Kryptris',
      missingGroups: 'Confirm all requested groups of the recovery key.',
    },
  },
  damaged: {
    profile: 'The local profile is damaged.',
    interrupted: 'An interrupted file change cannot be completed.',
    // Sicherheitsaussage
    lead: 'Kryptris cannot open your data like this. A verified backup replaces the local data completely.',
    // Sicherheitsaussage
    notice:
      'Kryptris has not deleted or overwritten anything. Without a backup: copy the Kryptris data folder to a safe place before you change anything in it.',
  },
  unlock: {
    titles: {
      password: 'Welcome back',
      totp: 'Enter the additional code',
      'security-key': 'Use your security key',
      'key-unlock': 'Unlock with a security key',
      hello: 'Unlock with Windows Hello',
      recovery: 'Recover profile',
    },
    leads: {
      password: 'Unlock Kryptris with your master password.',
      totp: 'Open your TOTP app and confirm the current code.',
      'security-key': 'Connect your registered key and confirm the Windows prompt.',
      // Sicherheitsaussage
      'key-unlock':
        'Connect your security key and confirm with its PIN (or its fingerprint) and a touch. You do not need the master password for this.',
      // Sicherheitsaussage
      hello:
        'Confirm the Windows Hello prompt with your face, your fingerprint or your Windows PIN. If you have set up an authenticator code or a security key, Kryptris asks for it afterwards.',
      // Sicherheitsaussage
      recovery:
        'The recovery key replaces the current master password and removes additional factors.',
    },
    // Sicherheitsaussage
    restoreRolledBack:
      'The last restore was undone because the restored data could not be fully checked.',
    submit: 'Unlock Kryptris',
    submitting: 'Unlocking …',
    slow: 'Deriving the key is taking longer than usual …',
    withMasterPassword: 'Unlock with the master password',
    useRecoveryKey: 'Use the recovery key',
    unlocked: 'Vault unlocked',
    securityKeyNotConfirmed: 'The security key could not be confirmed.',
    securityKeyConfirmed: 'Security key confirmed',
    totp: {
      label: '6- or 8-digit TOTP code',
      // Sicherheitsaussage
      noticeTitle: 'Additional local lock',
      // Sicherheitsaussage
      notice:
        'TOTP protects against casual access, but against a complete copy of the device it is not an equivalent cryptographic factor.',
      submit: 'Confirm code',
    },
    recovery: {
      // Sicherheitsaussage
      noticeTitle: 'Security factors will be reset',
      // Sicherheitsaussage
      notice: 'After a successful recovery, you need to set up TOTP and security keys again.',
      newPassword: 'New master password',
      repeatNewPassword: 'Repeat new master password',
      submit: 'Recover and set new password',
      back: 'Back to sign-in',
      passwordsDiffer: 'The new passwords do not match.',
      // Sicherheitsaussage
      tooShort: (minimum: number) =>
        `The new master password must contain at least ${characters(minimum)}.`,
      doneTitle: 'Recovery complete',
      // Sicherheitsaussage
      doneMessage: 'Set up additional factors again.',
    },
  },
  restore: {
    title: 'Restore encrypted backup',
    dryRunTitle: 'Check encrypted backup in a dry run',
    // Sicherheitsaussage
    description:
      'Choose a .vaulta-backup file. Its version and integrity are checked completely before any data is replaced.',
    // Sicherheitsaussage
    freshDescription:
      'Restore a complete Kryptris profile on this fresh system from a .vaulta-backup file.',
    // Sicherheitsaussage
    dryRunDescription:
      'Choose a .vaulta-backup file. It is checked completely in a separate temporary area, without changing the current state of the profile.',
    backupPassword: 'Master password of the backup',
    dryRunBackupPassword: 'Master password of the backup for the dry run',
    newPasswordHint: (minimum: number) => `At least ${characters(minimum)}`,
    // Sicherheitsaussage
    notice:
      'After you choose the file, the backup is decrypted and checked in a separate area. If you cancel or an error occurs, the existing data stays unchanged.',
    // Sicherheitsaussage
    dryRunNotice:
      'After you choose the file, the backup is decrypted in a separate area and its content is checked for consistency. No vaults, attachments or profiles are restored.',
    passwordsDiffer: 'The two new master passwords do not match.',
    // Sicherheitsaussage
    restoredTitle: 'Backup fully restored',
    restoredWithMasterPassword: 'Unlock the restored profile with its master password.',
    // Sicherheitsaussage
    restoredWithRecoveryKey: 'The profile now uses your new master password.',
    submit: 'Choose backup and check it',
    dryRunSubmit: 'Choose backup and check it in a dry run',
    cancelDryRun: 'Cancel dry run',
    dryRun: {
      started: 'Backup dry run started.',
      pickerCancelled: 'Choosing the file for the backup dry run was cancelled.',
      // Sicherheitsaussage
      failed:
        'The backup dry run could not be completed. The current state of the profile was not changed.',
      failedShort: 'The backup dry run could not be completed.',
      cancelling: 'Requesting cancellation of the backup dry run.',
      cancelRequested: 'Cancelling the backup dry run has been requested.',
      alreadyEnded: 'The backup dry run had already completed or ended.',
      cancelFailed: 'The backup dry run could not be cancelled. Try again.',
      cancelFailedShort: 'The backup dry run could not be cancelled.',
    },
    progress: {
      label: 'Status of the backup dry run',
      running: 'Backup dry run in progress',
      bar: (status: string) => `Backup dry run: ${status}`,
      steps: (completed: number, total: number) =>
        plural(total, {
          one: `${number(completed)} of ${number(total)} step completed`,
          other: `${number(completed)} of ${number(total)} steps completed`,
        }),
      cancelling: 'Requesting cancellation',
      preparing: 'Preparing the local dry run',
      phases: {
        // Sicherheitsaussage
        entschluesseln: 'Decrypting the backup in a separate area',
        'semantisch-pruefen': 'Checking profile, vaults, attachments and activity log',
        abgeschlossen: 'Backup dry run completed',
      },
      unknownPhase: 'Local backup dry run in progress',
    },
  },
  onboarding: {
    title: 'Welcome to Kryptris',
    // Sicherheitsaussage
    description: 'Your vault stays on this device. This short introduction is optional.',
    skip: 'Skip introduction',
    start: 'Get started',
    lockTitle: 'Locking comes first',
    // Sicherheitsaussage
    lockHint: (shortcut: string) => `${shortcut} locks at once and closes secret views.`,
    recoveryTitle: 'Prepare for recovery',
    // Sicherheitsaussage
    recoveryHint: 'Keep a recovery key separate from this device.',
    privacyTitle: 'Choose your privacy screen deliberately',
    // Sicherheitsaussage
    privacyHint:
      'Focus mode and content protection reduce what can be seen, but they do not replace locking.',
    later: (tools: string, help: string, settings: string, privacy: string) =>
      `You can open these notes again later under ${tools} › ${help}, and the options under ${settings} › ${privacy}.`,
  },
  backupSkip: {
    title: 'Create backup without unusable attachments?',
    count: (count: number) =>
      plural(count, {
        one: 'One attachment is damaged or missing and cannot be backed up:',
        other: `${number(count)} attachments are damaged or missing and cannot be backed up:`,
      }),
    // Sicherheitsaussage
    rest: 'All other data is backed up. Nothing is written without your confirmation.',
    confirm: 'Back up without these attachments',
  },
  about: {
    title: 'About Kryptris',
    description: 'Version, licence and notices for the components used.',
    version: (version: string) => `Version ${version}`,
    // Sicherheitsaussage
    tagline: 'Local password manager for Windows that works completely offline.',
    // Sicherheitsaussage
    dataFolder: (folder: string) => `Your data is stored in ${folder}.`,
    licence: {
      title: 'Licence',
      notice:
        'Kryptris is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version.',
      warranty:
        'Kryptris is distributed in the hope that it will be useful, but WITHOUT ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for more details.',
      show: 'Show licence text',
      hide: 'Hide licence text',
      label: 'Licence text',
      source: (version: string) =>
        `Source code: the complete source code of this version is in the public GitHub repository github.com/Kryptris/Kryptris under the tag v${version}.`,
    },
    thirdParty: {
      title: 'Third-party components',
      intro:
        'Kryptris contains open-source components of other projects, including Electron, React, zod and zxcvbn-ts. Their licences and copyright notices are included here in full.',
      scoring:
        'The password rating uses data from the EFF word list (CC BY 4.0), the password collection of Mark Burnett (public domain) and German word frequencies from OpenSubtitles 2024 via OPUS (ODC-BY).',
      chromium:
        'The licences of Chromium and the components it contains are in the program folder in LICENSES.chromium.html, those of Electron in LICENSE.electron.txt.',
      show: 'Show notices',
      hide: 'Hide notices',
      label: 'Third-party notices',
    },
  },
  nav: {
    main: 'Main navigation',
    allEntries: 'All entries',
    favorites: 'Favourites',
    recent: 'Recently used',
    security: 'Security',
    trash: 'Trash',
    folders: 'Folders',
    createFolder: 'Create folder',
    manageFolders: 'Manage folders',
    noFolders: 'No folders yet',
    tools: 'Tools',
    help: 'Help & privacy',
    settings: 'Settings',
    needsAction: (label: string, count: number) =>
      plural(count, {
        one: `${label}, ${number(count)} entry needs attention`,
        other: `${label}, ${number(count)} entries need attention`,
      }),
    lockNow: (countdown: string) => `Lock now. Automatic lock in ${countdown}`,
    locksIn: (countdown: string) => `Locks in ${countdown}`,
  },
  workspace: {
    entries: 'Entries',
    newEntry: 'New entry',
    lock: 'Lock Kryptris',
    openNavigation: 'Open navigation',
    closeNavigation: 'Close navigation',
    search: {
      placeholder: 'Search',
      label: 'Search vault',
      clear: 'Clear search',
    },
    vaultPicker: {
      label: 'Choose active vault',
      title: 'Switch vault',
      available: (count: number) => `${number(count)} available`,
      options: 'Available vaults',
      active: 'Active vault',
      counts: (entries: number, deleted: number) =>
        `${entryCount(entries)} · ${number(deleted)} in the trash`,
    },
    noVault: {
      title: 'No vault yet',
      description: 'Create a local vault to add secure entries.',
      create: 'Create vault',
    },
    focusMode: {
      title: 'Focus mode is on',
      // Sicherheitsaussage
      message:
        'List subtitles, tags and preview actions are hidden. Lock Kryptris for cryptographic protection.',
    },
    securityPage: {
      description: 'Precautions, entries that need attention, duplicates, data quality and report.',
      overview: 'Overview',
      duplicates: 'Duplicates',
      dataQuality: 'Data quality',
      report: 'Report',
      duplicateCount: (count: number) =>
        plural(count, { one: `${number(count)} match`, other: `${number(count)} matches` }),
      findingCount: (count: number) =>
        plural(count, { one: `${number(count)} finding`, other: `${number(count)} findings` }),
    },
    transferPage: {
      title: 'Back up & export',
      description: 'Create and restore backups, export data, pass on vaults as a package.',
      backup: 'Backup',
      export: 'Export',
      package: 'Vault package',
    },
    saveView: {
      title: 'Save current view',
      // Sicherheitsaussage
      description: 'Only the filter definition is saved, not the list of results.',
      submit: 'Save view',
      name: 'View name',
    },
    reportFailed: 'Report could not be created',
    hiddenEntry: {
      title: 'Entry is hidden in this view',
      message:
        'Kryptris could not check which filter hides it. Reset the search and filters to see it in the list.',
    },
    vaultSwitchFailed: 'Vault could not be switched',
    restoreFailed: 'Restore failed',
    openEntryFailed: 'Entry could not be opened',
    favoriteAdded: 'Added to favourites',
    favoriteRemoved: 'Removed from favourites',
    favoriteFailed: 'Favourite could not be changed',
    editFailed: 'Edit view could not be opened',
    movedToTrash: (title: string) => `“${title}” moved to the trash`,
    deleteFailed: 'Entry could not be deleted',
    restored: 'Entry restored',
    purged: 'Entry permanently deleted',
    batchTrashed: (count: number) => `${entryCount(count)} moved to the trash`,
    batchUpdated: (count: number) => `${entryCount(count)} updated`,
    batchFailed: 'Batch action failed',
    viewSaved: 'View saved',
    viewSaveFailed: 'View could not be saved',
    viewFiltersMissing: {
      title: 'View contains filters that are no longer available',
      message: 'Missing folders and tags were skipped when the view was applied.',
    },
    viewRenamed: 'View renamed',
    viewRenameFailed: 'View could not be renamed',
    viewsReorderFailed: 'Views could not be reordered',
    viewDeleted: 'View deleted',
    viewDeleteFailed: 'View could not be deleted',
    tagEntriesUpdated: (count: number) => `${entryCount(count)} updated`,
    tagRenameFailed: 'Tag could not be renamed',
    tagsMergeFailed: 'Tags could not be merged',
    tagRemoved: (count: number) => `Tag removed from ${entryCount(count)}`,
    tagDeleteFailed: 'Tag could not be deleted',
    clipboardCleared: 'Clipboard cleared',
    clipboardClearFailed: 'Clipboard could not be cleared',
    errorLogEmpty: 'The log is empty.',
    errorLogOpened: 'Folder opened',
    errorLogFailed: 'Log could not be opened',
    duplicatesMerged: {
      title: 'Duplicates merged',
      // Sicherheitsaussage
      message: 'The duplicate entry is in the trash.',
    },
    candidateTrashed: 'Entry moved to the trash',
    fixApplied: 'Data quality fix applied',
  },
  commands: {
    labels: {
      duplicates: 'Check for duplicates',
      dataQuality: 'Check data quality',
      integrity: 'Check integrity',
      backupCreate: 'Create backup',
      backupDryRun: 'Backup dry run',
      export: 'Export',
      package: 'Export vault package',
      audit: 'Activity log',
      templates: 'Custom templates',
      shortcuts: 'Keyboard shortcuts',
      changeMasterPassword: 'Change master password',
      errorLog: 'Open error log',
      clearClipboard: 'Clear clipboard now',
      manageViews: 'Manage saved views',
      type: (type: string) => `Type: ${type}`,
      settingsTab: (tab: string) => `Settings: ${tab}`,
      switchVault: (vault: string) => `Switch vault: ${vault}`,
      folder: (folder: string) => `Folder: ${folder}`,
      tag: (tag: string) => `Tag: ${tag}`,
      savedView: (view: string) => `View: ${view}`,
    },
    keywords: {
      newEntry: 'new create add',
      search: 'search find',
      all: 'list navigation',
      favorites: 'star starred favorites navigation',
      recent: 'recently used history view',
      trash: 'deleted restore navigation',
      smartView: 'view smart views',
      type: 'types filter category',
      security: 'overview risks attention',
      duplicates: 'double duplicates security cleanup',
      dataQuality: 'incomplete security cleanup',
      report: 'figures statistics security',
      integrity: 'integrity check security damaged',
      tools: 'tools',
      import: 'import csv file take over tools',
      transfer: 'backup export tools',
      backupCreate: 'back up now',
      backupRestore: 'restore roll back',
      backupDryRun: 'backup trial check test',
      export: 'export csv json unencrypted',
      package: 'package share export',
      audit: 'events log history',
      templates: 'template fields',
      help: 'help privacy offline',
      about: 'about version licence license gpl third party source code copyright',
      shortcuts: 'keyboard shortcuts keys',
      settings: 'options preferences',
      changeMasterPassword: 'password settings security',
      errorLog: 'error log diagnostics settings',
      clearClipboard: 'copied clear',
      lock: 'lock protect',
      switchVault: 'vault switch',
      vaults: 'vault create rename delete',
      folders: 'folder create rename',
      newFolder: 'new folder create',
      tags: 'rename merge delete',
      saveView: 'filter saved view',
      manageViews: 'rename sort delete',
      savedView: 'saved view',
    },
  },
  switcher: {
    title: 'Quick access',
    searchLabel: 'Search entries and commands',
    placeholder: 'Search for an entry or command',
    results: 'Results',
    groups: {
      command: 'Commands',
      folder: 'Folders',
      tag: 'Tags',
      'saved-view': 'Saved views',
    },
    recent: 'Recently used',
    entries: 'Entries',
    passwordCopied: 'Password copied',
    usernameCopied: 'Username copied',
    // Sicherheitsaussage
    clipboardClears: 'The clipboard is cleared automatically.',
    noRecent: 'No recently used entries yet.',
    searchFailed: 'Entries could not be searched.',
    noMatches: 'No results.',
    hints: {
      select: 'Select',
      open: 'Open',
      copyPassword: 'Copy password',
      copyUsername: 'Copy username',
      commandsOnly: 'Commands only',
      close: 'Close',
    },
  },
  listViews: {
    smart: 'Smart views',
    dueCheckFailed: 'Due dates could not be checked.',
    saved: 'Saved views',
    saveCurrent: 'Save current view …',
    manage: 'Manage saved views …',
  },
  entryList: {
    label: 'Entry list',
    rows: 'Vault entries',
    view: (title: string) => `View: ${title}`,
    type: (type: string) => `Type: ${type}`,
    allTypes: 'All types',
    typeCount: (count: number) =>
      plural(count, { one: `${number(count)} type`, other: `${number(count)} types` }),
    filter: 'Filter entries',
    sort: 'Change sort order',
    sortModes: {
      used: 'Recently used',
      updated: 'Recently changed',
      title: 'Title A–Z',
      security: 'Security state',
    },
    loadFailed: 'Entries could not be loaded',
    decrypting: 'Decrypting entries …',
    select: (title: string) => `Select ${title}`,
    addFavorite: 'Add to favourites',
    removeFavorite: 'Remove from favourites',
    securityState: (state: string) => `Security state: ${state}`,
    empty: {
      clearFilters: 'Remove filters',
      noMatches: (search: string) => `No results for “${search}”`,
      noMatchesHint: 'Check the spelling or search for a different term.',
      clearSearch: 'Clear search',
      viewTitle: 'No entries in this view',
      viewHint: 'Entries that match this view appear here.',
      filtersTitle: 'No entries for these filters',
      filtersHint: 'Remove filters to see more entries again.',
      favoritesTitle: 'No favourites yet',
      favoritesHint: 'Mark entries with the star to see them here.',
      recentTitle: 'Nothing used yet',
      recentHint: 'Entries whose data you copy or show appear here.',
      trashTitle: 'The trash is empty',
      // Sicherheitsaussage
      trashHint: 'Deleted entries appear here and can be restored.',
      vaultTitle: 'No entries yet',
      vaultHint: 'Add your first entry or import existing logins.',
      create: 'Add first entry',
    },
    filters: {
      label: 'Filter',
      reset: 'Reset',
      saveView: 'Save view …',
      security: 'Security state',
      allFolders: 'All folders',
      tags: 'Tags',
      manageTags: 'Manage tags',
      active: 'Active filters',
      remove: (filter: string) => `Remove filter ${filter}`,
      resetAll: 'Reset all',
    },
  },
  folderManager: {
    description: 'Folders organise entries within the active vault. Tags are independent of them.',
    notice: 'An entry can belong to exactly one folder and have any number of tags.',
    create: 'New folder',
    name: 'Folder name',
    emptyHint: 'Create the first folder for this vault.',
    created: 'Folder created',
    renamed: 'Folder renamed',
    saveFailed: 'Folder could not be saved',
    deleted: {
      title: 'Folder deleted',
      // Sicherheitsaussage
      message: 'Its entries stay in the vault.',
    },
    deleteFailed: 'Folder could not be deleted',
  },
  vaultManager: {
    title: 'Manage vaults',
    // Sicherheitsaussage
    description:
      'Each vault has its own encrypted container file and cryptographically separate keys.',
    notice: 'A profile can hold several separate vaults, for example Private, Work or Archive.',
    create: 'New vault',
    name: 'Vault name',
    save: 'Save vault',
    open: 'Active',
    summary: (entries: number, deleted: number, changed: string) =>
      `${entryCount(entries)} · ${number(deleted)} in the trash · changed ${changed}`,
    missing: 'The file of this vault is missing.',
    damaged: 'This vault is damaged.',
    created: 'Vault created',
    updated: 'Vault updated',
    saveFailed: 'Vault could not be saved',
    deleteQuestion: {
      title: 'Delete vault permanently?',
      // Sicherheitsaussage
      description: (vault: string) =>
        `The vault “${vault}” and its cryptographic key will be permanently deleted. This cannot be undone.`,
      confirm: 'Delete vault permanently',
    },
    deleteFailed: 'Vault could not be deleted',
    deleted: 'Vault deleted',
  },
  twoFactorStatus: { unknown: 'Unknown', active: 'Active', inactive: 'Not active' },
  confirmations: {
    // Sicherheitsaussage
    exportPrivateKey: 'EXPORT PRIVATE KEY',
    // Sicherheitsaussage
    exportCleartext: 'EXPORT',
  },
  entryDetail: {
    label: (title: string) => `Details for ${title}`,
    decrypting: 'Decrypting entry …',
    choose: {
      title: 'Choose an entry',
      description: 'Choose an entry on the left to see its secure details.',
    },
    backToList: 'Back to the list',
    changed: (date: string) => `Changed ${date}`,
    restore: 'Restore',
    purge: 'Delete permanently',
    edit: 'Edit',
    copy: 'Copy',
    moreActions: 'More actions',
    moveToFolder: 'Move to folder …',
    copyToVault: 'Copy to another vault …',
    moveToVault: 'Move to another vault …',
    refresh: 'Refresh',
    moveToTrash: 'Move to trash',
    yes: 'Yes',
    no: 'No',
    labels: {
      username: 'Username',
      website: 'Website',
      websiteNumbered: (number: number) => `Website ${String(number)}`,
      app: 'App',
      appNumbered: (number: number) => `App ${String(number)}`,
      email: 'Email',
      emailNumbered: (number: number) => `Email ${String(number)}`,
      phone: 'Phone',
      phoneNumbered: (number: number) => `Phone ${String(number)}`,
      address: (number: number) => `Address ${String(number)}`,
      taxData: 'Tax details',
    },
    notStored: 'Not stored',
    maskedValue: 'Masked value',
    hideField: (label: string) => `Hide ${label}`,
    showField: (label: string) => `Show ${label}`,
    copyField: (label: string) => `Copy ${label}`,
    copied: (label: string) => `${label} copied`,
    revealFailed: 'Value could not be shown',
    totp: {
      label: 'TOTP code',
      remaining: (seconds: number) =>
        plural(seconds, {
          one: `${number(seconds)} second left`,
          other: `${number(seconds)} seconds left`,
        }),
      copy: 'Copy TOTP code',
      copied: 'TOTP code copied',
      failed: 'TOTP code could not be generated',
    },
    tags: 'Tags',
    notes: 'Notes',
    lifecycle: {
      title: 'Lifecycle',
      rotation: 'Rotation',
      excluded: 'Deliberately excluded',
      noReminder: 'No reminder',
      interval: (days: number, next: string | null) =>
        `${plural(days, { one: 'Every day', other: `Every ${number(days)} days` })}${next ? ` · next on ${next}` : ''}`,
      twoFactor: 'Two-factor status marked locally',
      expiry: 'Expiry reminder',
    },
    privateKey: {
      title: 'Export private key',
      // Sicherheitsaussage
      hint: 'The export is written unencrypted and needs the master password plus a deliberate confirmation.',
      prepare: 'Prepare export',
      // Sicherheitsaussage
      description:
        'The exported file is no longer encrypted by Kryptris. Keep it only as long as strictly necessary.',
      // Sicherheitsaussage
      warningTitle: 'Highly sensitive unencrypted export',
      // Sicherheitsaussage
      warning: 'Any person or program with access to the exported file can use the private key.',
      confirmLabel: (phrase: string) => `Type ${phrase} to confirm`,
      submit: 'Export unencrypted',
      exported: {
        title: 'Private key exported',
        // Sicherheitsaussage
        message: 'The exported file is not encrypted.',
      },
    },
    exportFailed: 'Export failed',
    wifiQr: {
      cardTitle: 'Show Wi-Fi QR code',
      // Sicherheitsaussage
      cardHint: 'The QR code contains the SSID and password and is generated locally only.',
      show: 'Show QR code',
      failed: 'QR code could not be generated',
      title: 'Wi-Fi QR code',
      // Sicherheitsaussage
      description:
        'The QR code contains the Wi-Fi password. Show it only to people who should get access.',
      alt: (title: string) => `QR code for ${title}`,
      // Sicherheitsaussage
      warning: 'Close this view after scanning. Kryptris cannot fully prevent screenshots.',
    },
    attachments: {
      title: 'Attachments',
      view: (name: string) => `View ${name} securely`,
      export: (name: string) => `Export ${name}`,
      none: 'No attachments yet.',
      add: 'Add attachment',
      // Sicherheitsaussage
      added: 'Attachment encrypted and added',
      addFailed: 'Attachment could not be added',
      removed: 'Attachment removed',
      removeFailed: 'Attachment could not be removed',
      exported: {
        title: 'Attachment exported',
        // Sicherheitsaussage
        message: 'The exported copy is not encrypted.',
      },
      previewUnavailable: 'Preview not available',
    },
    security: {
      good: 'No immediate local risks detected for this entry.',
      hint: (page: string) => `You will find specific local recommendations under “${page}”.`,
      details: 'Show details',
    },
    created: (date: string) => `Created ${date}`,
    lastChanged: (date: string) => `Last changed ${date}`,
    reveal: {
      title: 'Show secret',
      // Sicherheitsaussage
      description: (seconds: number) =>
        plural(seconds, {
          one: `Confirm your master password. The value is masked again after ${number(seconds)} second.`,
          other: `Confirm your master password. The value is masked again after ${number(seconds)} seconds.`,
        }),
    },
    purgeQuestion: {
      title: 'Delete entry permanently?',
      // Sicherheitsaussage
      description: 'This cannot be undone. Confirm with your master password.',
      confirm: 'Delete permanently',
    },
    preview: {
      title: 'Secure preview',
      // Sicherheitsaussage
      description: 'The preview exists only in memory while Kryptris is unlocked.',
      // Sicherheitsaussage
      notice: 'Previews can display file contents. Open only attachments whose origin you know.',
    },
    moveDialog: {
      title: 'Move to folder',
      description: (title: string) => `“${title}” will be moved to the folder you choose.`,
      submit: 'Move',
    },
    transferDescription: (title: string) => `The action applies to “${title}”.`,
    imageRemoved: (description: string | undefined) =>
      `[Image removed: ${description ?? 'no description'}]`,
  },
  entryEditor: {
    createTitle: 'Create new entry',
    editTitle: 'Edit entry',
    // Sicherheitsaussage
    description: 'Secrets stay masked by default and are stored encrypted.',
    type: 'Type',
    title: 'Title',
    titleMissing: 'Give the entry a title.',
    updated: 'Entry updated',
    // Sicherheitsaussage
    created: 'Entry saved securely',
    sections: {
      totp: 'Two-factor (TOTP)',
      tags: 'Tags & favourite',
      note: 'Note',
      more: 'More details',
      lifecycle: 'Lifecycle & rotation',
    },
    customFieldsSection: (count: number) => `Custom fields (${number(count)})`,
    noFolders: 'No folder has been created in this vault yet.',
    tagsHint: 'Separate several tags with commas.',
    tagsPlaceholder: 'e.g. Work, Important',
    markFavorite: 'Mark as favourite',
    notePlaceholder: 'Additional secure information …',
    // Sicherheitsaussage
    markdownHint: 'A safe subset of Markdown, no executable HTML',
    noCustomFields: 'No custom fields yet: text, secret, URL, number, date or on/off.',
    addField: 'Add field',
    discard: {
      title: 'Discard changes?',
      description: 'Your input will not be saved.',
      keepEditing: 'Keep editing',
      confirm: 'Discard',
    },
    lifecycle: {
      // Sicherheitsaussage
      hint: 'Local reminders, without a history of passwords or secrets',
      exclude: 'Deliberately exclude from rotation',
      excludeHint: (rotationDue: string) =>
        `The entry is then no longer listed under “${rotationDue}”.`,
      interval: 'Rotation interval (days)',
      intervalHint: 'Empty means no reminder.',
      nextRotation: 'Next rotation',
      twoFactor: 'Two-factor status confirmed locally',
      // Sicherheitsaussage
      twoFactorHint: 'This mark does not check with any provider and does not store a new secret.',
      // Sicherheitsaussage
      expiryHint: 'Kryptris stores only the date and reports it in the local overview.',
    },
    fields: {
      username: 'Username or email',
      password: 'Password',
      generate: 'Generate',
      content: 'Content',
      cardholder: 'Cardholder',
      cardNumber: 'Card number',
      expiryMonth: 'Expiry month',
      expiryYear: 'Expiry year',
      cvc: 'CVC/CVV',
      firstName: 'First name',
      lastName: 'Last name',
      emails: 'Email addresses',
      phones: 'Phone numbers',
      ssid: 'SSID',
      wifiPassword: 'Wi-Fi password',
      wifiSecurity: 'Security type',
      product: 'Product',
      licenseKey: 'Licence key',
      licensedTo: 'Licensed to',
      host: 'Host',
      sshUsername: 'Username',
      privateKey: 'Private key',
      passphrase: 'Passphrase',
      description: 'Description',
      appNames: 'App names',
      cardName: 'Card name',
      issuer: 'Issuer',
      pin: 'PIN',
      cardType: 'Card type',
      servicePhone: 'Service phone',
      billingAddress: 'Billing address',
      salutation: 'Salutation',
      middleName: 'Middle names',
      birthDate: 'Date of birth',
      idNumber: 'ID card number',
      passportNumber: 'Passport number',
      taxNumber: 'Tax number',
      routerAddress: 'Router address',
      routerUsername: 'Router username',
      hiddenNetwork: 'Hidden network',
      manufacturer: 'Manufacturer',
      version: 'Version',
      orderNumber: 'Order number',
      purchaseDate: 'Purchase date',
      activationDate: 'Activation date',
      expiryDate: 'Expiry date',
      downloadUrl: 'Download address',
      purchasePrice: 'Purchase price',
      port: 'Port',
      keyType: 'Key type',
      fingerprint: 'Fingerprint',
      publicKey: 'Public key',
    },
    placeholders: {
      email: 'name@example.com',
      phone: '+44 …',
      appNames: 'e.g. desktop app',
      website: 'https://example.com',
    },
    listHint: 'One value per line',
    // Sicherheitsaussage
    sshKeyNotice: 'The private key stays masked, and exporting it needs a deliberate confirmation.',
    // Sicherheitsaussage
    fileNotice:
      'Attachments can be added after the first save. Files are encrypted in streamed, authenticated chunks. The size limit is checked before a file is added.',
    website: (position: number) => (position === 1 ? 'Website' : `Website ${number(position)}`),
    addWebsite: 'Another website',
    hide: 'Hide',
    reveal: 'Reveal',
    totp: {
      enable: 'Generate TOTP codes',
      // Sicherheitsaussage
      enableHint: 'The seed stays encrypted in the entry.',
      title: 'TOTP configuration',
      // Sicherheitsaussage
      localOnly: 'QR codes are read locally only.',
      fromFile: 'From image file',
      fromScreen: 'Screen area',
      // Sicherheitsaussage
      imported: 'TOTP configuration imported locally',
      importFailed: 'QR code could not be imported',
      seed: 'TOTP seed',
      issuer: 'Issuer',
      account: 'Account',
      algorithm: 'Algorithm',
      digits: 'Digits',
      period: 'Period (seconds)',
    },
    customField: {
      order: (label: string) => `Order of ${label}`,
      unnamed: 'custom field',
      moveUp: 'Move custom field up',
      moveDown: 'Move custom field down',
      label: 'Label',
      type: 'Type',
      value: 'Value',
      mask: 'Mask',
      searchable: 'Searchable',
      remove: 'Remove custom field',
    },
    address: {
      defaultLabel: 'Home',
      title: 'Addresses',
      add: 'Add address',
      label: 'Label',
      street: 'Street and house number',
      postalCode: 'Postcode',
      city: 'Town or city',
      region: 'Region',
      country: 'Country',
      remove: 'Remove address',
    },
  },
  generator: {
    title: 'Password and passphrase generator',
    // Sicherheitsaussage
    description:
      'The random values are generated locally by the cryptographically secure system generator and are saved only with the entry.',
    use: 'Use',
    generating: 'Generating securely …',
    crackTime: (time: string) => `Estimated time to crack: ${time}`,
    failed: 'Generation failed',
    mode: 'Generator type',
    password: 'Password',
    passphrase: 'Passphrase',
    regenerate: 'Generate again',
    length: (length: number) => `Length: ${number(length)}`,
    characters: {
      uppercase: 'Uppercase letters',
      lowercase: 'Lowercase letters',
      numbers: 'Numbers',
      symbols: 'Symbols',
    },
    advanced: 'Advanced',
    avoidSimilar: 'Avoid similar characters',
    exclude: 'Exclude characters',
    require: 'Always include',
    minimum: {
      uppercase: 'Min. A–Z',
      lowercase: 'Min. a–z',
      numbers: 'Min. numbers',
      symbols: 'Min. symbols',
    },
    wordCount: (count: number) => `German words: ${number(count)}`,
    separator: 'Separator',
    capitalise: 'Capitalise words',
    addNumber: 'Add a number',
  },
  strength: {
    labels: { 0: 'Very weak', 1: 'Weak', 2: 'Fair', 3: 'Strong', 4: 'Very strong' },
    crackTime: {
      lessThanSecond: 'less than a second',
      seconds: (count: number) =>
        plural(count, { one: `${number(count)} second`, other: `${number(count)} seconds` }),
      minutes: (count: number) =>
        plural(count, { one: `${number(count)} minute`, other: `${number(count)} minutes` }),
      hours: (count: number) =>
        plural(count, { one: `${number(count)} hour`, other: `${number(count)} hours` }),
      days: (count: number) =>
        plural(count, { one: `${number(count)} day`, other: `${number(count)} days` }),
      months: (count: number) =>
        plural(count, { one: `${number(count)} month`, other: `${number(count)} months` }),
      years: (count: number) =>
        plural(count, { one: `${number(count)} year`, other: `${number(count)} years` }),
      centuries: 'centuries',
    },
  },
  settings: {
    loading: 'Loading settings …',
    loadFailed: 'Settings could not be loaded',
    title: 'Settings',
    // Sicherheitsaussage
    lead: 'Every change applies at once and is saved locally on this device.',
    tabsLabel: 'Settings sections',
    saved: 'Saved',
    allowed: (min: string, max: string) => `Allowed: ${min}–${max}`,
    enterNumber: (allowed: string) => `Enter a number. ${allowed}`,
    weaken: {
      title: 'Weaken security settings?',
      // Sicherheitsaussage
      description:
        'Confirm your master password before protection periods are extended or protective features are turned off.',
      confirm: 'Apply change',
    },
    autoLock: {
      title: 'Automatic lock',
      // Sicherheitsaussage
      description:
        'When Kryptris locks, active keys are removed from memory as far as technically possible.',
      label: 'Lock after inactivity',
      immediately: 'Immediately when leaving the app',
      minutes: (minutes: number) =>
        plural(minutes, { one: `${number(minutes)} minute`, other: `${number(minutes)} minutes` }),
      recommended: (option: string) => `${option} (recommended)`,
      // Sicherheitsaussage
      immediatelyNotice:
        '“Immediately” locks Kryptris as soon as you leave or minimise the app. While you are actively working in Kryptris, the vault stays open.',
      onMinimize: {
        label: 'Lock when minimised',
        description: 'Recommended on shared devices.',
      },
      onSystemLock: {
        label: 'Lock when the Windows session locks',
        // Sicherheitsaussage
        description: 'Reacts to switching users and to Win + L.',
      },
      onSuspend: {
        label: 'Lock on standby and when the laptop lid closes',
        // Sicherheitsaussage
        description: 'Protects keys when the device suspends.',
      },
      revealNeedsMasterPassword: {
        label: 'Require the master password to show values',
        // Sicherheitsaussage
        description: 'Copying remains possible without showing the value.',
      },
    },
    changePassword: {
      title: 'Change master password',
      // Sicherheitsaussage
      summary: 'Only the main key of the profile is encrypted again.',
      open: 'Change password',
      // Sicherheitsaussage
      description:
        'The main key of the profile is encrypted again with the new password; the vault contents do not have to be rewritten in full.',
      current: 'Current master password',
      repeat: 'Repeat new password',
      // Sicherheitsaussage
      tooShort: (minimum: number) =>
        `The new password must contain at least ${characters(minimum)}.`,
      changed: 'Master password changed',
    },
    clipboard: {
      title: 'Clipboard',
      // Sicherheitsaussage
      description: 'Kryptris only clears content that it set itself and that is still unchanged.',
      // Sicherheitsaussage
      clearAfter: (seconds: number) =>
        plural(seconds, {
          one: `Clear clipboard after ${number(seconds)} second`,
          other: `Clear clipboard after ${number(seconds)} seconds`,
        }),
      clearNow: 'Clear now',
    },
    privacy: {
      title: 'Privacy screen',
      description: 'Choose which content and motion can be seen on the screen.',
      contentProtection: {
        label: 'Windows content protection',
        // Sicherheitsaussage
        description: 'Makes many screen captures harder, but cannot fully prevent them.',
      },
      focusMode: {
        label: 'Focus mode',
        // Sicherheitsaussage
        description:
          'Hides list subtitles, tags and preview actions. This is not cryptographic protection.',
      },
      reducedMotion: {
        label: 'Reduced motion',
        description:
          'Turns off transitions and animations that are not needed, even when the system reports no preference.',
      },
      // Sicherheitsaussage
      warningTitle: 'Visibility is not cryptographic protection',
      // Sicherheitsaussage
      warning:
        'Malware with user or administrator rights, cameras and a manipulated operating system can get around content protection and focus mode. Lock Kryptris whenever you step away.',
    },
    backup: {
      title: 'Automatic backups',
      // Sicherheitsaussage
      description: 'Native backups stay fully encrypted.',
      enable: {
        label: 'Turn on automatic backups',
        // Sicherheitsaussage
        description: 'Backs up to the chosen folder after relevant changes.',
      },
      folder: 'Destination folder',
      noFolder: 'No folder chosen yet',
      chooseFolder: 'Choose folder',
      chooseFailed: 'Folder could not be chosen',
      daily: 'Daily versions',
      weekly: 'Weekly versions',
      monthly: 'Monthly versions',
    },
    trash: {
      title: 'Trash retention',
      // Sicherheitsaussage
      description:
        'By default, Kryptris never empties the trash automatically. The check only runs while the profile is unlocked.',
      label: 'Empty trash automatically',
      hint: 'The period starts when an entry is moved to the trash.',
      never: 'Never delete automatically (default)',
      afterDays: (days: number) =>
        plural(days, { one: `After ${number(days)} day`, other: `After ${number(days)} days` }),
      // Sicherheitsaussage
      finalTitle: 'Permanent deletion needs an existing backup',
      // Sicherheitsaussage
      final:
        'When the period is over, the entries concerned are permanently deleted. After that, they can only be restored from a valid encrypted backup made earlier. Check the backup destination and how recent your backups are before you turn on this rule.',
      // Sicherheitsaussage
      noAutomaticBackupsTitle: 'Automatic backups are not on',
      // Sicherheitsaussage
      noAutomaticBackups:
        'With this setting, Kryptris does not create an automatic backup before emptying the trash. Create an encrypted backup yourself regularly, or turn on automatic backups.',
      confirmTitle: 'Empty trash automatically?',
      // Sicherheitsaussage
      confirmDescription: (days: number) =>
        plural(days, {
          one: `Entries are permanently deleted ${number(days)} day after they are moved to the trash.`,
          other: `Entries are permanently deleted ${number(days)} days after they are moved to the trash.`,
        }),
      // Sicherheitsaussage
      acknowledge:
        'I understand that expired entries in the trash are permanently deleted and can then only be restored from an existing backup.',
      confirm: 'Empty automatically',
    },
    factors: {
      title: 'Access & factors',
      // Sicherheitsaussage
      description: 'A compatible PRF security key is stronger than the purely local TOTP lock.',
      totp: 'TOTP app',
      // Sicherheitsaussage
      totpDescription:
        'Additional local lock; no protection against a complete, controlled copy of the device.',
      active: 'Active',
      inactive: 'Inactive',
      notSetUp: 'Not set up',
      remove: 'Remove',
      setUp: 'Set up',
      replace: 'Replace',
      // Sicherheitsaussage
      recoveryDescription: 'Separate cryptographic access. Store it securely and separately.',
      securityKeys: 'Security keys',
      // Sicherheitsaussage
      securityKeysAdvice: 'Ideally, register at least two keys.',
      registerKey: 'Register key',
      noKeys: 'No FIDO2/WebAuthn security key set up yet.',
      registered: (date: string) => `Registered ${date}`,
      prfMode: 'Cryptographic PRF mode',
      presenceOnly: 'Presence check only',
      // Sicherheitsaussage
      presenceWarning: (mode: string) =>
        `A key in the mode “${mode}” is visibly weaker and does not bind a hardware-based secret into the decryption.`,
      keyName: (number: number) => `Security key ${String(number)}`,
      lockedKeyName: (number: number) => `Cryptographic security key ${String(number)}`,
    },
    totp: {
      setUpTitle: 'Set up TOTP access lock',
      // Sicherheitsaussage
      setUpDescription:
        'Confirm your master password. TOTP is an additional local lock, not an equivalent cryptographic factor.',
      setUpFailed: 'TOTP setup failed',
      codeFailed: 'Code could not be confirmed',
      enabled: 'TOTP access lock turned on',
      removeTitle: 'Remove TOTP access lock?',
      // Sicherheitsaussage
      removeDescription:
        'Afterwards, your remaining ways to unlock are enough again. The change is recorded in the activity log.',
      removeConfirm: 'Remove TOTP',
      removeFailed: 'TOTP could not be removed',
      removed: 'TOTP removed',
      connectTitle: 'Connect TOTP app',
      // Sicherheitsaussage
      connectDescription: 'Scan the QR code only with the authenticator app you want to use.',
      qrAlt: 'QR code for the TOTP setup',
      setupKey: 'Alternative setup key',
      currentCode: 'Current code to confirm',
      confirm: 'Confirm TOTP',
      // Sicherheitsaussage
      explanation:
        'TOTP is an additional local access lock. It does not give equivalent protection against a complete copy of the device and tampering with it.',
      accountName: 'Local profile',
    },
    securityKey: {
      defaultName: 'My security key',
      userDisplayName: 'Kryptris – local profile',
      title: 'Register security key',
      // Sicherheitsaussage
      description: 'Kryptris tries to use the hardware-bound PRF/hmac-secret mode.',
      name: 'Display name',
      prompt:
        'Once you start, Windows opens a native WebAuthn prompt. Touch or unlock your key there.',
      start: 'Start registration',
      failed: 'Registration failed',
      notConfirmed: 'The WebAuthn response was not confirmed.',
      // Sicherheitsaussage
      registeredPrf: 'Security key registered cryptographically',
      // Sicherheitsaussage
      registeredPresence: 'Key registered as a presence check only',
      removeTitle: 'Remove security key?',
      // Sicherheitsaussage
      removeDescription:
        'First make sure that at least one other valid way to unlock, or your recovery key, is available.',
      removeConfirm: 'Remove key',
      removeFailed: 'Key could not be removed',
      removed: 'Security key removed',
      // Sicherheitsaussage
      presenceOnlyWarning:
        'This key does not support the PRF extension. It serves only as a visible presence check and is cryptographically weaker.',
    },
    keyUnlock: {
      toggle: 'Unlock directly with this key',
      toggleFor: (name: string) => `Unlock directly with “${name}”`,
      disabling: 'Key unlock is being turned off …',
      disabled: 'Key unlock turned off',
      disableFailed: 'Key unlock could not be turned off',
      enabled: 'Key unlock set up',
      // Sicherheitsaussage
      reachTitle: 'What key unlock gives access to',
      // Sicherheitsaussage
      description:
        'This security key unlocks Kryptris together with its own PIN (or its fingerprint) without the master password – on every PC that holds this profile or a backup of it. Keep the key in a safe place. The master password keeps working.',
      // Sicherheitsaussage
      reach:
        'Anyone who uses key unlock successfully even once can read all data of this profile – backups included. A later password change does not undo this.',
      // Sicherheitsaussage
      copies:
        'Turning key unlock off or removing the key only affects the current profile: older copies of the data folder still open with the key and its PIN.',
      // Sicherheitsaussage
      withoutPin: 'The security key has no PIN. Set up a PIN for the key first.',
      setUp: 'Set up key unlock',
      // Sicherheitsaussage
      prompt:
        'Windows then asks for the key twice: touch it each time and enter its PIN. A later change of the master password leaves key unlock in place.',
    },
    windowsHello: {
      // Sicherheitsaussage
      lead: 'Unlock quickly on this PC without typing the master password.',
      toggle: 'Quick unlock with Windows Hello',
      disabling: 'Windows Hello is being turned off …',
      disableFailed: 'Windows Hello could not be turned off',
      enabled: 'Windows Hello set up',
      // Sicherheitsaussage
      validUntil: (date: string, days: number) =>
        plural(days, {
          one: `Windows Hello is valid until ${date}. Each unlock with the master password starts the ${number(days)} day again.`,
          other: `Windows Hello is valid until ${date}. Each unlock with the master password starts the ${number(days)} days again.`,
        }),
      // Sicherheitsaussage
      reachTitle: 'What Windows Hello gives access to',
      // Sicherheitsaussage
      description:
        'A Windows Hello gesture (face, fingerprint or Windows PIN) replaces the master password when you unlock. This only applies on this PC and in this Windows account.',
      // Sicherheitsaussage
      pin: 'Important: Windows Hello always accepts your Windows PIN as well – anyone who knows it and is signed in to your Windows account on this PC can unlock Kryptris, unless an authenticator code or a security key is set up. Both stay required with Windows Hello; we recommend setting up at least one of them before Windows Hello.',
      // Sicherheitsaussage
      limits: (days: number, attempts: number) =>
        `${plural(days, { one: `After ${number(days)} day`, other: `After ${number(days)} days` })} without the master password and after ${plural(attempts, { one: `${number(attempts)} unsuccessful attempt`, other: `${number(attempts)} unsuccessful attempts` })}, Windows Hello is paused until the next unlock with the master password. Windows Hello is blocked over Remote Desktop. Windows Hello does not help with backups, on other PCs or with recovery.`,
      // Sicherheitsaussage
      ends: 'A new master password, recovery with the recovery key, a restored backup, an imported vault package and adding or removing an authenticator code or security key turn Windows Hello off; you can then set it up again.',
      // Sicherheitsaussage
      reach:
        'Anyone who uses the quick unlock successfully even once can read all data of this profile – backups included. A later password change does not undo this.',
      setUp: 'Set up Windows Hello',
      // Sicherheitsaussage
      tpm: 'Windows then asks for Windows Hello once or twice. Kryptris only sets up Windows Hello if Windows verifiably stores the key in a security chip (TPM).',
    },
    recovery: {
      replaceTitle: 'Replace recovery key',
      createTitle: 'Create recovery key',
      // Sicherheitsaussage
      description:
        'After the master password, the new key is shown once. It only becomes active after a second confirmation of groups.',
      // Sicherheitsaussage
      oldStaysTitle: 'The current key stays valid for now',
      // Sicherheitsaussage
      oldStays:
        'Only the correct group confirmation that follows activates the new key and makes the old one invalid.',
      replacePhrase: 'REPLACE',
      createPhrase: 'CREATE',
      typePhrase: (phrase: string) => `Type ${phrase} to confirm`,
      showNewKey: 'Show new key',
      createKey: 'Create key',
      prepareFailed: 'Key could not be prepared',
      saveTitle: 'Save new recovery key',
      // Sicherheitsaussage
      saveDescription: 'The old key stays valid until you confirm the selected groups correctly.',
      // Sicherheitsaussage
      keepHint:
        'Print the key or copy it down in full, and keep it apart from the device. After a successful confirmation, the old key becomes invalid.',
      // Sicherheitsaussage
      keepOld: 'Cancel and keep the old key',
      activate: 'Confirm groups and activate',
      confirmFailed: 'Group confirmation failed',
      activated: 'New recovery key activated',
    },
    window: {
      title: 'Window & Windows startup',
      description: 'Choose how Kryptris stays in the notification area and starts with Windows.',
      noTray:
        'Not available: Kryptris could not add an icon to the notification area. A hidden window could not be opened again otherwise.',
      minimizeToTray: {
        label: 'Hide in the notification area when minimised',
        // Sicherheitsaussage
        description:
          'The window is hidden; the session stays open only as long as your lock rule allows.',
      },
      closeToTray: {
        label: 'Hide in the notification area when closed',
        description: 'You can still quit from the Kryptris menu in the notification area.',
      },
      startWithWindows: {
        label: 'Start with Windows',
        // Sicherheitsaussage
        description: 'Starts Kryptris locally with your Windows session. The vault stays locked.',
      },
      startMinimized: {
        label: 'Open minimised when Windows starts',
        // Sicherheitsaussage
        description: (startWithWindows: string) =>
          `Only works together with “${startWithWindows}” and never opens an unlocked vault.`,
      },
    },
    reminders: {
      title: 'Local reminders',
      // Sicherheitsaussage
      description:
        'Reminders are created only on this device after unlocking and contain no secret values.',
      rotation: {
        label: 'Remind me about password rotation',
        description: 'Shows a general local reminder for due rotation dates.',
      },
      expiry: {
        label: 'Remind me about expiry dates',
        description: 'Shows a general local reminder for stored expiry dates.',
      },
      backup: {
        label: 'Remind me about backup checks',
        // Sicherheitsaussage
        description: 'Reminds you locally of a due backup check, without naming vaults or paths.',
      },
    },
    storage: {
      title: 'Storage & log',
      // Sicherheitsaussage
      description: 'Limits for local attachments and the encrypted activity log.',
      attachmentLimit: 'Attachment limit (MB)',
      maxEvents: 'Max. events',
      retentionDays: 'Retention (days)',
      // Sicherheitsaussage
      notice:
        'Entry metadata, the search index, the activity log and attachment names stay encrypted. Diagnostic logs contain no vault contents.',
    },
    errorLog: {
      title: 'Error log',
      // Sicherheitsaussage
      description:
        'Technical errors without content (no entries, titles, paths or passwords). The file stays on this device and is never sent.',
      open: 'Open log',
    },
  },
  security: {
    groups: {
      weak: 'Weak',
      reused: 'Reused',
      old: 'Old/rotation due',
      'two-factor': 'Without two-factor protection',
      expiry: 'Expiry due',
      incomplete: 'Incomplete',
      'unprotected-key': 'Keys without a passphrase',
      'sensitive-field': 'Visible sensitive fields',
    },
    entryFindings: {
      'rotation-due': {
        title: 'Rotation due',
        recommendation: 'Once you have changed the secret, confirm the rotation.',
        recommendationSince: (date: string) =>
          `Once you have changed the secret, confirm the rotation (due since ${date}).`,
      },
      'two-factor-missing': {
        title: 'No locally confirmed two-factor protection',
        recommendation:
          'Check your account at the provider and mark the local two-factor status in the entry.',
      },
      'expiry-reminder-due': {
        title: 'Expiry reminder due',
        recommendation: 'Check the term or validity, then update the reminder date.',
      },
      weak: {
        title: 'Weak password',
        recommendation: 'Replace it with a long, unique password or a passphrase.',
      },
      old: {
        title: 'Not changed for a long time',
        recommendation: (days: number) =>
          plural(days, {
            one: `Check whether this secret should be renewed after more than ${number(days)} day.`,
            other: `Check whether this secret should be renewed after more than ${number(days)} days.`,
          }),
      },
      incomplete: {
        title: 'Incomplete entry',
        recommendation: 'Add the details needed to sign in.',
      },
      'unprotected-key': {
        title: 'Private key without a passphrase',
        recommendation: 'Protect the private key with a strong, separate passphrase.',
      },
      'sensitive-field': {
        title: 'Visible sensitive field',
        recommendation: (label: string) => `Mark the field “${label}” as a secret.`,
      },
      reused: {
        title: 'Reused password',
        recommendation: 'Use a separate random password for each login.',
      },
    },
    cards: {
      credentials: {
        title: 'Logins',
        // Sicherheitsaussage
        description: 'Rates weak, reused and outdated passwords locally.',
      },
      'data-quality': {
        title: 'Data quality',
        description: 'Finds incomplete or technically unusual vault entries.',
      },
      factors: {
        title: 'Additional factors',
        description: 'Checks whether an additional local unlock factor is set up.',
      },
      backup: {
        title: 'Backups',
        description: 'Rates the local backup configuration and how recent the last backup is.',
      },
      recovery: {
        title: 'Recovery',
        description: 'Shows whether the last check of the recovery key was successful.',
      },
      kdf: {
        title: 'Key derivation',
        description: 'Checks the local parameters used to derive keys from the master password.',
      },
      integrity: {
        title: 'Data integrity',
        // Sicherheitsaussage
        description:
          'Checks containers, references and attachments without revealing secret values.',
      },
      'breach-list': {
        title: 'Local breach check',
        // Sicherheitsaussage
        description: 'Compares passwords only with a locally imported hash list.',
      },
    },
    findings: {
      'credential-findings': 'Logins need attention.',
      'data-quality-findings': 'There are data quality findings.',
      'additional-factor-missing': 'No additional unlock factor is set up.',
      'automatic-backup-disabled': 'Automatic backups are turned off.',
      'automatic-backup-missing': 'No automatic backup has been created yet.',
      'automatic-backup-stale': 'The last automatic backup is out of date.',
      'recovery-not-configured': 'No recovery key is set up.',
      'recovery-never-tested': 'The recovery key has never been checked.',
      'recovery-test-failed': 'The last recovery check failed.',
      'recovery-test-stale': 'The last successful recovery check is out of date.',
      'kdf-outdated': 'The key derivation parameters should be updated.',
      'integrity-not-run': 'Data integrity has not been checked yet.',
      'integrity-failed': 'The last integrity check produced findings.',
      'breach-list-not-configured': 'No local breach list is set up.',
      'breach-list-missing': 'The breach list that was set up is missing.',
      'breach-list-corrupt': 'The local breach list is damaged.',
      'breached-passwords-found': 'The local check found affected passwords.',
    },
    actions: {
      'review-credentials': 'Review logins',
      'review-data-quality': 'Open data quality',
      'open-factor-settings': 'Manage factors',
      'open-backups': 'Open backups',
      'test-recovery': 'Test key',
      'change-master-password': 'Change master password',
      'run-integrity': 'Check integrity',
      'configure-breach-list': 'Import list',
      'review-breach-findings': 'Show findings',
      none: 'No action needed',
    },
    integrityFindings: {
      'profile-invalid': 'The profile format could not be verified.',
      'profile-metadata-invalid': 'Protected profile metadata is invalid.',
      'profile-factor-invalid': 'The metadata of an additional factor is invalid.',
      'vault-registry-mismatch': 'The vault registry and the stored vaults do not match.',
      'vault-container-invalid': 'A vault container could not be verified.',
      'audit-invalid': 'The local activity log could not be verified.',
      'duplicate-vault-id': 'A vault ID occurs more than once.',
      'duplicate-folder-id': 'A folder ID occurs more than once.',
      'duplicate-entry-id': 'An entry ID occurs more than once.',
      'entry-vault-mismatch': 'An entry refers to the wrong vault.',
      'folder-reference-invalid': 'A folder assignment points to nothing.',
      'saved-view-reference-invalid': 'A saved view contains references that point to nothing.',
      'attachment-reference-duplicate': 'An attachment reference occurs more than once.',
      'attachment-missing': 'A referenced attachment file is missing.',
      'attachment-orphan': 'An attachment file does not belong to any entry.',
      'attachment-container-invalid': 'An attachment container could not be verified.',
      'attachment-metadata-mismatch': 'An attachment container and its metadata do not match.',
    },
    scopes: {
      profile: 'Profile',
      vault: 'Vault',
      audit: 'Activity log',
      attachment: 'Attachment',
      reference: 'Reference',
    },
    recoveryStates: {
      'not-configured': 'Not set up',
      'never-tested': 'Never checked',
      failed: 'Last test failed',
      stale: 'Successful test is out of date',
      ready: 'Checked successfully',
    },
    breachStates: {
      'not-configured': 'Not set up',
      ready: 'Ready for a local check',
      missing: 'Local list file is missing',
      corrupt: 'Local list file is damaged',
    },
    phases: {
      entries: 'Rating entries locally',
      profile: 'Checking the profile container',
      vaults: 'Checking the vault containers',
      references: 'Checking local references',
      attachments: 'Verifying attachments',
      audit: 'Checking the activity log',
      'source-validate': 'Validating and indexing the source file',
      'index-validate': 'Verifying the local index',
      'password-scan': 'Checking passwords locally',
    },
    jobs: {
      'security-center': 'Rating the security areas',
      integrity: 'Checking data integrity',
      'breach-import': 'Importing the breach list',
      'breach-scan': 'Local breach check running',
    },
    job: {
      preparing: 'Preparing local task',
      running: 'Local task running',
      progress: (completed: number, total: number) => `${number(completed)} of ${number(total)}`,
      completed: (completed: number, total: number) =>
        `${number(completed)} of ${number(total)} completed`,
      waiting: 'Preparing',
      label: (title: string, phase: string) => `${title}: ${phase}`,
    },
    preparing: 'Preparing the local security rating …',
    score: {
      label: (score: number, max: number) =>
        `Local precaution score ${number(score)} out of ${number(max)}`,
      outOf: (max: number) => `out of ${number(max)}`,
      good: 'Good local precautions',
      some: 'Some areas need attention',
      open: 'Important local steps are still open',
      // Sicherheitsaussage
      explanation: (date: string) =>
        `Calculated on ${date}. The score only rates local settings and vault data. It says nothing about malware, a compromised Windows system or other programs.`,
      rescan: 'Rate again',
    },
    live: {
      centerStarted: 'The local security rating has started.',
      centerDone: (score: number, max: number) =>
        `Local precaution score: ${number(score)} out of ${number(max)}.`,
      centerFailed: 'The local security rating could not be completed.',
      integrityStarted: 'The local integrity check has started.',
      integrityClean: 'The local integrity check finished without findings.',
      integrityFindings: (count: number) =>
        plural(count, {
          one: `The integrity check produced ${number(count)} finding.`,
          other: `The integrity check produced ${number(count)} findings.`,
        }),
      integrityFailed: 'The integrity check could not be completed.',
      // Sicherheitsaussage
      breachImporting: 'The local breach list is being validated and indexed.',
      breachImportEnded: 'The import ended before a file was chosen.',
      breachImportFailed: 'The local breach list could not be imported.',
      // Sicherheitsaussage
      breachScanStarted: 'The fully local breach check has started.',
      breachScanClean: 'The local breach check finished without findings.',
      breachScanFindings: (count: number) =>
        plural(count, {
          one: `${number(count)} affected entry was found locally.`,
          other: `${number(count)} affected entries were found locally.`,
        }),
      breachScanFailed: 'The local breach check could not be completed.',
      cancelRequested: 'Cancellation was requested.',
      alreadyDone: 'The local check had already finished.',
    },
    notices: {
      recoveryReady: 'Recovery key checked successfully',
      recoveryNotReady: 'Recovery check not successful',
      breachImported: 'Local breach list imported',
      // Sicherheitsaussage
      noNetwork: 'No network was used.',
      breachRemoved: 'Local breach list removed',
      integritySaved: 'Technical integrity report saved',
    },
    actionFailed: 'Action not completed',
    findingsTitle: 'Entries that need attention',
    noFindings: {
      title: 'No entry findings',
      description: 'The local rating currently has no specific recommendations for entries.',
    },
    group: {
      label: (label: string, count: number) =>
        plural(count, {
          one: `${label}, ${number(count)} finding`,
          other: `${label}, ${number(count)} findings`,
        }),
      shown: (shown: number, total: number) =>
        plural(total, {
          one: `${number(shown)} of ${number(total)} finding shown`,
          other: `${number(shown)} of ${number(total)} findings shown`,
        }),
      showAll: 'Show all',
      showMore: (count: number) => `Show ${number(count)} more`,
    },
    entryFinding: (finding: string, vault: string) => `${finding} · Vault ${vault}`,
    areasTitle: 'Areas',
    areasLabel: 'Local security areas',
    notCalculated: 'Not calculated yet.',
    deeperTitle: 'In-depth checks',
    unavailable: 'Status not available.',
    recovery: {
      title: 'Recovery readiness',
      // Sicherheitsaussage
      description: 'The key itself is never shown or saved in the report.',
      loading: 'Loading the recovery status …',
      lastTest: 'Last test',
      never: 'Never',
      dueAfter: 'Due again after',
      days: (days: number) =>
        plural(days, { one: `${number(days)} day`, other: `${number(days)} days` }),
      test: 'Test key locally',
      // Sicherheitsaussage
      notConfigured: 'First set up a recovery key in the settings.',
      dialog: {
        title: 'Test recovery key',
        // Sicherheitsaussage
        description: 'The key is only checked in the main process and is neither saved nor logged.',
        // Sicherheitsaussage
        hint: 'Enter the full key. A normal unlock attempt and this test count failed attempts separately.',
        failed: 'Check failed',
        submit: 'Check key locally',
      },
    },
    integrity: {
      title: 'Technical integrity check',
      description: 'Checks local containers, IDs, references, attachments and the activity log.',
      noReport: 'There is no report in this session yet.',
      clean: 'Finished without findings',
      findings: (count: number) =>
        plural(count, {
          one: `${number(count)} technical finding`,
          other: `${number(count)} technical findings`,
        }),
      scanned: (vaults: number, entries: number, attachments: number, date: string) =>
        `Checked ${listOf([
          plural(vaults, { one: `${number(vaults)} vault`, other: `${number(vaults)} vaults` }),
          entryCount(entries),
          plural(attachments, {
            one: `${number(attachments)} attachment`,
            other: `${number(attachments)} attachments`,
          }),
        ])} · ${date}`,
      scope: (scope: string, severity: string) => `Area: ${scope} · ${severity}`,
      save: 'Save technical report',
    },
    breach: {
      // Sicherheitsaussage
      description: 'An imported hash list is used only on this device.',
      loading: 'Loading the status of the local breach list …',
      source: 'Source',
      unnamed: 'No name',
      asOf: 'As of',
      unknown: 'Unknown',
      imported: 'Imported',
      records: 'Records',
      replace: 'Replace list',
      scan: 'Check locally',
      remove: 'Remove list',
      noScan: {
        title: 'No check in this session yet',
        // Sicherheitsaussage
        description: 'The check shows neither passwords nor hash values.',
      },
      noMatches: 'No matches',
      affected: (count: number) =>
        plural(count, {
          one: `${number(count)} affected entry`,
          other: `${number(count)} affected entries`,
        }),
      checked: (passwords: number, entries: number, date: string) =>
        `Checked ${plural(passwords, {
          one: `${number(passwords)} password`,
          other: `${number(passwords)} passwords`,
        })} in ${entryCount(entries)} · ${date}`,
      found: 'Password found in the local breach list',
      change: 'Change this password with the service concerned.',
      importDialog: {
        title: 'Import local breach list',
        description:
          'Kryptris accepts the documented SHA-1 count format. After entering the details of the list, you choose a local file.',
        sourceLabel: 'Name of the source',
        sourceLabelHint: 'Only a factual name, no web address or confidential note.',
        sourceDate: 'List as of',
        sourceDateHint: 'The date on which the local data set was published.',
        // Sicherheitsaussage
        local:
          'The import validates and indexes the file locally. Kryptris does not download any list from the internet.',
        choose: 'Choose local file',
      },
      removeDialog: {
        title: 'Remove local breach list?',
        // Sicherheitsaussage
        description:
          'The local hash index and its metadata are removed. Vault entries stay unchanged.',
        reimportTitle: 'New import required',
        reimport: 'Further breach checks are only possible after a new local import.',
        confirm: 'I want to remove the local breach list from this device.',
      },
    },
  },
  dataQuality: {
    reasons: {
      title: 'Same or very similar title',
      'credential-username': 'Matching username',
      'credential-website-host': 'Same website',
      'credential-app-name': 'Same application',
      'credential-password': 'Matching password',
      'credential-totp-secret': 'Same two-factor configuration',
      'secure-note-content': 'Matching note content',
      'credit-card-number': 'Same card number',
      'credit-card-cardholder': 'Same cardholder',
      'credit-card-issuer': 'Same card issuer',
      'credit-card-expiry': 'Same expiry date',
      'credit-card-website-host': 'Same card website',
      'identity-name': 'Matching name',
      'identity-email': 'Matching email address',
      'identity-phone': 'Matching phone number',
      'identity-address': 'Matching address',
      'identity-government-id': 'Matching identity document',
      'wifi-ssid': 'Same Wi-Fi name',
      'wifi-router-host': 'Same router address',
      'wifi-router-username': 'Same router username',
      'wifi-password': 'Matching Wi-Fi password',
      'software-product': 'Same software product',
      'software-order-number': 'Same order number',
      'software-download-host': 'Same download website',
      'software-license-key': 'Matching licence key',
      'ssh-host': 'Same SSH host',
      'ssh-username': 'Same SSH username',
      'ssh-fingerprint': 'Matching fingerprint',
      'ssh-public-key': 'Matching public key',
      'ssh-private-key': 'Matching private key',
      'file-description': 'Matching file description',
      'file-attachment': 'Same authenticated attachment',
      'custom-description': 'Matching description',
      'custom-field': 'Matching custom field',
      'custom-secret-field': 'Matching secret field',
    },
    findings: {
      'invalid-url': {
        title: 'Invalid web address',
        description: 'A stored web address cannot be processed reliably as a URL.',
      },
      'url-needs-normalization': {
        title: 'Web address can be standardised',
        description: 'Spaces or a missing HTTPS scheme prevent a consistent display.',
      },
      'duplicate-website': {
        title: 'Website entered twice',
        description: 'The same website is stored more than once in this entry.',
      },
      'similar-website': {
        title: 'Very similar websites',
        description:
          'Several websites of this entry are very similar and should be reviewed with care.',
      },
      'empty-title': {
        title: 'Title missing',
        description: 'An entry has no meaningful title.',
      },
      'import-placeholder-title': {
        title: 'Placeholder title from an import',
        description: 'An imported entry still uses a generic placeholder title.',
      },
      'expired-credit-card': {
        title: 'Credit card expired',
        description: 'The stored expiry date of this credit card is in the past.',
      },
      'expired-license': {
        title: 'Licence expired',
        description: 'The stored expiry date of this software licence is in the past.',
      },
      'unusual-totp-parameters': {
        title: 'Unusual two-factor settings',
        description: 'Period, number of digits or algorithm differ from commonly used settings.',
      },
      'attachment-metadata-mismatch': {
        title: 'Attachment metadata does not match',
        description: 'Stored metadata and the authenticated attachment do not match.',
      },
      'attachment-file-missing': {
        title: 'Attachment file missing',
        description: 'No matching local file was found for a stored attachment.',
      },
      'attachment-file-corrupt': {
        title: 'Attachment could not be verified',
        description: 'The local attachment file failed the authenticated check.',
      },
      'attachment-file-orphan': {
        title: 'Orphaned attachment file',
        description: 'A local attachment file no longer belongs to any existing entry.',
      },
      'orphan-folder-reference': {
        title: 'Folder assignment is orphaned',
        description: 'An entry refers to a folder that no longer exists.',
      },
      'saved-view-orphan-reference': {
        title: 'Saved view contains orphaned references',
        description: 'A saved view refers to a folder or tag that no longer exists.',
      },
    },
    references: { entry: 'Entry', 'saved-view': 'Saved view', attachment: 'Attachment' },
    phases: {
      indexing: 'Preparing entries',
      matching: 'Comparing possible duplicates',
      entries: 'Checking entries',
      attachments: 'Verifying attachments',
      'saved-views': 'Checking saved views',
    },
    jobs: {
      duplicates: 'Checking for duplicates',
      'data-quality': 'Checking data quality',
    },
    preparing: 'Preparing the check',
    running: 'Local check running',
    actionFailed: 'Action failed',
    duplicatesLabel: 'Duplicates',
    dataQualityLabel: 'Data quality',
    checkNow: 'Check now',
    refresh: 'Refresh',
    live: {
      duplicatesRefreshing: 'Refreshing the duplicate check.',
      duplicatesStarted: 'The duplicate check has started.',
      duplicatesFound: (count: number) =>
        plural(count, {
          one: 'One possible pair of duplicates was found.',
          other: `${number(count)} possible pairs of duplicates were found.`,
        }),
      duplicatesFailed: 'The duplicate check could not be completed.',
      qualityRefreshing: 'Refreshing the data quality check.',
      qualityStarted: 'The data quality check has started.',
      findingsFound: (count: number) =>
        plural(count, {
          one: 'One data quality finding was found.',
          other: `${number(count)} data quality findings were found.`,
        }),
      qualityFailed: 'The data quality check could not be completed.',
      cancelRequested: 'Cancellation requested.',
      alreadyEnded: 'The check had already finished or had already been stopped.',
      cancelFailed: 'The check could not be cancelled.',
      mergeOpened: 'Merge preview opened.',
      mergeLoadFailed: 'The merge preview could not be loaded.',
      // Sicherheitsaussage
      merged: 'The entries were merged. The duplicate entry is in the trash.',
      mergeFailed: 'The entries could not be merged.',
      // Sicherheitsaussage
      keptSeparate: 'Both entries stay unchanged and were hidden from this list of results.',
      trashed: 'The selected entry was moved to the trash.',
      trashFailed: 'The entry could not be moved to the trash.',
      previewOpened: 'The fix preview was opened.',
      previewFailed: 'The fix preview could not be loaded.',
      fixApplied: 'The confirmed fix was applied.',
      fixFailed: 'The fix could not be applied.',
    },
    duplicates: {
      title: 'Possible duplicates',
      // Sicherheitsaussage
      description:
        'Reasons are derived from normalised characteristics. Values stay in the memory of the unlocked app.',
      mergedTitle: 'Entries merged',
      copiedAttachments: (count: number) =>
        plural(count, {
          one: 'One attachment was carried over.',
          other: `${number(count)} attachments were carried over.`,
        }),
      deduplicatedAttachments: (count: number) =>
        plural(count, {
          one: 'One attachment that already existed was not stored twice.',
          other: `${number(count)} attachments that already existed were not stored twice.`,
        }),
      searching: 'Searching for duplicates locally …',
      emptyTitle: 'No duplicate check yet',
      // Sicherheitsaussage
      emptyDescription: 'Start the local check. Nothing is indexed permanently.',
      check: 'Check for duplicates',
      summary: {
        label: 'Summary of the duplicate check',
        checked: (count: number) =>
          plural(count, { one: 'active entry checked', other: 'active entries checked' }),
        pairs: (count: number) => plural(count, { one: 'possible pair', other: 'possible pairs' }),
        limited: 'Limited',
        complete: 'Complete',
        scope: 'Scope of results',
      },
      truncatedTitle: 'The list of results was limited',
      truncated: 'There are more possible pairs. Work through the matches, then refresh the check.',
      noneTitle: 'No possible duplicates',
      none: 'No sufficiently similar entries were found in the current data.',
      likely: 'Likely duplicate',
      possible: 'Possible duplicate',
      reasonCount: (count: number) =>
        plural(count, {
          one: `${number(count)} reason given`,
          other: `${number(count)} reasons given`,
        }),
      left: 'Left entry',
      right: 'Right entry',
      why: 'Why this pair is shown',
      keepSeparate: 'Keep separate',
      leftAsMain: 'Left as main entry',
      rightAsMain: 'Right as main entry',
      untitled: 'Untitled entry',
      noDescription: 'No additional description',
      vault: (name: string) => `Vault: ${name}`,
      changed: (date: string) => `Changed: ${date}`,
      moveToTrash: 'Move to trash',
    },
    quality: {
      title: 'Local data quality check',
      // Sicherheitsaussage
      description:
        'Fixes to your data are never applied automatically. Each supported change is shown as a preview first.',
      fixedTitle: 'Fix applied',
      entriesAdjusted: (count: number) =>
        plural(count, {
          one: 'One entry was adjusted.',
          other: `${number(count)} entries were adjusted.`,
        }),
      savedViewsCleaned: (count: number) =>
        plural(count, {
          one: 'One saved view was cleaned up.',
          other: `${number(count)} saved views were cleaned up.`,
        }),
      checkAgain: 'Run the check again to see the current state.',
      checking: 'Checking data quality locally …',
      emptyTitle: 'No data quality check yet',
      // Sicherheitsaussage
      emptyDescription:
        'The check examines entries, attachments and the references between your data only locally.',
      check: 'Check data quality',
      summary: {
        label: 'Summary of the data quality check',
        checked: (count: number) =>
          plural(count, { one: 'entry checked', other: 'entries checked' }),
        findings: (count: number) => plural(count, { one: 'finding', other: 'findings' }),
        date: 'Date of the check',
      },
      noneTitle: 'No data quality findings',
      none: 'No supported maintenance issues were found in the checked data.',
      listLabel: 'Data quality findings',
      severity: { warning: 'Review', info: 'Note' },
      openEntry: 'Open entry',
      manual: 'Check manually',
      reviewFix: 'Review fix',
    },
    merge: {
      title: 'Merge duplicates',
      // Sicherheitsaussage
      description: 'Choose the source of each field one by one. The main entry is kept.',
      close: 'Close merge preview',
      submit: 'Merge selection',
      // Sicherheitsaussage
      survivorKept: 'Main entry is kept',
      // Sicherheitsaussage
      duplicateTrashed: 'Duplicate entry goes to the trash',
      fieldsTitle: 'Choose values per field',
      // Sicherheitsaussage
      fieldsDescription: 'Secret previews stay redacted exactly as the main process supplies them.',
      secretField: 'Secret field',
      fromSurvivor: 'From main entry',
      fromDuplicate: 'From duplicate entry',
      empty: 'Empty',
      collectionsTitle: 'Merge collections',
      collectionsDescription: 'Choose the main entry, the duplicate entry or the union of both.',
      survivorOnly: 'Main entry only',
      duplicateOnly: 'Duplicate entry only',
      union: 'Combine both',
      unionHint: 'Unique values from both entries',
      present: (count: number) =>
        plural(count, { one: `${number(count)} item`, other: `${number(count)} items` }),
      attachmentsTitle: 'Attachment check',
      // Sicherheitsaussage
      attachments: (count: number) =>
        plural(count, {
          one: 'One attachment that may be the same is verified through the authenticated content path before the merge.',
          other: `${number(count)} attachments that may be the same are verified through the authenticated content path before the merge.`,
        }),
      fields: {
        title: 'Title',
        folderId: 'Folder',
        favorite: 'Favourite',
        tags: 'Tags',
        note: 'Note',
        customFields: 'Custom fields',
        attachments: 'Attachments',
        'credential.username': 'Username',
        'credential.password': 'Password',
        'credential.totp': 'Two-factor configuration',
        'credential.websites': 'Websites',
        'credential.appNames': 'App names',
        'credit-card.cardName': 'Card name',
        'credit-card.cardholder': 'Cardholder',
        'credit-card.number': 'Card number',
        'credit-card.expiryMonth': 'Expiry month',
        'credit-card.expiryYear': 'Expiry year',
        'credit-card.cvc': 'Security code',
        'credit-card.pin': 'PIN',
        'credit-card.issuer': 'Issuer',
        'credit-card.cardType': 'Card type',
        'credit-card.billingAddress': 'Billing address',
        'credit-card.servicePhone': 'Service phone',
        'credit-card.website': 'Website',
        'identity.salutation': 'Salutation',
        'identity.firstName': 'First name',
        'identity.middleName': 'Middle names',
        'identity.lastName': 'Last name',
        'identity.birthDate': 'Date of birth',
        'identity.idNumber': 'ID card number',
        'identity.passportNumber': 'Passport number',
        'identity.taxNumber': 'Tax number',
        'identity.emails': 'Email addresses',
        'identity.phones': 'Phone numbers',
        'identity.addresses': 'Addresses',
        'wifi.ssid': 'Network name',
        'wifi.password': 'Wi-Fi password',
        'wifi.security': 'Wi-Fi security',
        'wifi.hidden': 'Hidden network',
        'wifi.routerAddress': 'Router address',
        'wifi.routerUsername': 'Router username',
        'software-license.product': 'Product',
        'software-license.manufacturer': 'Manufacturer',
        'software-license.version': 'Version',
        'software-license.licenseKey': 'Licence key',
        'software-license.licensedTo': 'Licensed to',
        'software-license.purchaseDate': 'Purchase date',
        'software-license.activationDate': 'Activation date',
        'software-license.expiryDate': 'Expiry date',
        'software-license.orderNumber': 'Order number',
        'software-license.downloadUrl': 'Download address',
        'software-license.purchasePrice': 'Purchase price',
        'ssh-key.host': 'SSH host',
        'ssh-key.port': 'SSH port',
        'ssh-key.username': 'SSH username',
        'ssh-key.keyType': 'Key type',
        'ssh-key.fingerprint': 'Fingerprint',
        'ssh-key.publicKey': 'Public key',
        'ssh-key.privateKey': 'Private key',
        'ssh-key.passphrase': 'Passphrase',
        'file.description': 'File description',
        'custom.description': 'Description',
        'secure-note.markdown': 'Note content',
      },
      fieldFallback: 'Entry field',
      preview: {
        set: 'Set',
        noFolder: 'No folder',
        inFolder: 'In a folder',
        items: (count: number) =>
          plural(count, { one: `${number(count)} item`, other: `${number(count)} items` }),
        filled: 'Filled in',
      },
      confirmTitle: 'Confirm the merge',
      // Sicherheitsaussage
      confirm:
        'I have checked the field sources. After a successful, atomic merge, the duplicate entry is moved to the trash.',
    },
    trash: {
      title: 'Move entry to the trash',
      // Sicherheitsaussage
      description: 'The other entry stays unchanged. No values are merged.',
      close: 'Close trash confirmation',
      noticeTitle: 'Move the selected entry',
      // Sicherheitsaussage
      restorable:
        'The entry can be restored from the trash. This pair of duplicates then disappears from the current list of results.',
      failed: 'Move failed',
    },
    fix: {
      title: 'Fix preview',
      // Sicherheitsaussage
      description: 'Review the change to your data before Kryptris applies it.',
      close: 'Close fix preview',
      confirm: 'Confirm preview',
      proposed: 'Proposed change',
      validUntil: (date: string) => `Preview valid until ${date}`,
      plans: {
        'normalize-url-https-whitespace': {
          title: 'Normalise web address',
          description: 'Spaces are removed and an unambiguous HTTPS address is saved.',
        },
        'remove-exact-duplicate-url': {
          title: 'Remove duplicate website',
          description: 'Only the website line that is an exact duplicate is removed.',
        },
        'replace-unambiguous-title': {
          title: 'Use the unambiguous title',
          description:
            'The placeholder is replaced with a title that can be derived unambiguously from local data.',
        },
        'clear-orphan-folder': {
          title: 'Remove invalid folder assignment',
          description: 'The entry is kept and is no longer assigned to a folder.',
        },
        'remove-saved-view-references': {
          title: 'Clean up orphaned view filters',
          description:
            'Only references to folders and tags that no longer exist are removed from the view.',
        },
        'update-authenticated-attachment-metadata': {
          title: 'Correct attachment metadata',
          // Sicherheitsaussage
          description:
            'The size and checksum are taken from the attachment, which was read with its authenticity verified.',
        },
      },
    },
  },
  transfer: {
    vault: 'Vault',
    includeAttachments: 'Include attachments',
    import: {
      title: 'Import data',
      description: 'Choose a source, check the fields and handle possible duplicates deliberately.',
      formats: {
        'bitwarden-json': { label: 'Bitwarden', description: 'JSON export' },
        'onepassword-csv': { label: '1Password', description: 'CSV export' },
        'lastpass-csv': { label: 'LastPass', description: 'CSV export' },
        'keepass-csv': { label: 'KeePass / KeePassXC', description: 'CSV export' },
        'protonpass-json': { label: 'Proton Pass', description: 'ZIP or JSON export' },
        'protonpass-csv': { label: 'Proton Pass', description: 'CSV export' },
        'dashlane-csv': { label: 'Dashlane', description: 'Logins CSV' },
        'nordpass-csv': { label: 'NordPass', description: 'CSV export' },
        'roboform-csv': { label: 'RoboForm', description: 'CSV export' },
        'chrome-csv': { label: 'Google Chrome', description: 'Passwords CSV' },
        'edge-csv': { label: 'Microsoft Edge', description: 'Passwords CSV' },
        'firefox-csv': { label: 'Mozilla Firefox', description: 'Passwords CSV' },
        'generic-csv': { label: 'Generic CSV', description: 'Map fields yourself' },
        'generic-json': { label: 'Generic JSON', description: 'Map fields yourself' },
      },
      sourceTitle: 'Source and file',
      source: 'Source',
      chooseFile: 'Choose a file and check it locally',
      dropOne: 'Drop exactly one import file',
      dropHere: 'Or drop a file here',
      // Sicherheitsaussage
      dropLocal:
        'The file path stays in the preload and the main process; the file is read only locally.',
      sourceKept: {
        title: 'The source file is kept',
        // Sicherheitsaussage
        message:
          'Kryptris never deletes import files automatically. Handle unencrypted exports safely afterwards.',
      },
      enpass: {
        title: 'Enpass as generic CSV',
        message: (format: string) =>
          `Enpass has no reliably documented native export layout. So choose “${format}” and map the columns yourself.`,
      },
      busy: {
        title: 'An import is already in progress',
        message: 'Close the open import preview first, then drop the file again.',
      },
      readFailed: 'Import file could not be read',
      last: {
        title: 'Last import',
        // Sicherheitsaussage
        description: 'The counts contain no imported field values or secrets.',
        checkDuplicates: 'Check for duplicates',
        label: 'Import summary',
        newEntries: 'new',
        skipped: 'skipped',
        duplicates: 'duplicates',
        notices: 'notices',
      },
      steps: {
        label: 'Import steps',
        source: 'Source',
        preview: '2 Preview',
        import: '3 Import',
      },
      found: (entries: number, errors: number) =>
        `${entryCount(entries)} found · ${plural(errors, {
          one: `${number(errors)} error`,
          other: `${number(errors)} errors`,
        })}`,
      otherFile: 'Other file',
      passwordUnmapped: {
        title: 'No column is mapped to the password',
        message: (section: string, field: string, apply: string) =>
          `The entries would be imported without a password. Under “${section}”, choose the column with the passwords for “${field}” and click “${apply}”. If the file contains no passwords, you can import anyway.`,
      },
      mapping: {
        title: 'Map fields',
        apply: 'Apply mapping',
        fields: {
          title: 'Title',
          username: 'Username',
          password: 'Password',
          url: 'Website',
          note: 'Note',
          folder: 'Folder',
          tags: 'Tags',
        },
        skip: 'Do not import',
        profilesFailed: 'Saved mappings could not be loaded',
        profile: 'Saved mapping',
        newProfile: 'New mapping',
        name: 'Mapping name',
        update: 'Update mapping',
        save: 'Save mapping',
        remove: 'Remove',
        // Sicherheitsaussage
        privacy:
          'Only column names and mappings are saved, never imported values, passwords or notes.',
        remapped: 'Fields remapped',
        remapFailed: 'Mapping failed',
        nameMissing: {
          title: 'The field mapping has no name',
          message: 'Enter a name for this mapping.',
        },
        profileSaved: 'Field mapping saved',
        profileSaveFailed: 'Field mapping could not be saved',
        profileRemoved: 'Saved field mapping removed',
        profileRemoveFailed: 'Field mapping could not be removed',
      },
      rowsNotImported: (rows: number) =>
        plural(rows, {
          one: 'One row will not be imported',
          other: `${number(rows)} rows will not be imported`,
        }),
      rowError: (row: number, message: string) => `Row ${number(row)}: ${message}`,
      preview: {
        title: 'Import preview',
        selectAll: 'Select all',
        emptyTitle: 'No entries found',
        emptyDescription: 'Check the format and the field mapping.',
        status: 'Status',
        shown: (visible: number, total: number) =>
          `Showing ${number(visible)} of ${plural(total, {
            one: `${number(total)} row`,
            other: `${number(total)} rows`,
          })}`,
        showMore: (count: number) =>
          plural(count, {
            one: `Show ${number(count)} more row`,
            other: `Show ${number(count)} more rows`,
          }),
        selected: (selected: number, total: number) =>
          `${number(selected)} of ${number(total)} selected`,
        // Sicherheitsaussage
        submit: 'Encrypt and import selection',
        untitled: 'Untitled',
        possibleDuplicate: 'Possible duplicate',
        ready: 'Ready',
      },
      imported: (count: number) =>
        plural(count, {
          one: `${number(count)} entry imported`,
          other: `${number(count)} entries imported`,
        }),
      skipped: (count: number) => `${number(count)} skipped`,
      failed: 'Import failed',
    },
    packageImport: {
      title: 'Import a Kryptris vault package',
      // Sicherheitsaussage
      description: 'The package is checked locally and created as a new vault with new keys.',
      password: 'Package export password',
      // Sicherheitsaussage
      passwordHint: (minimum: number) =>
        `At least ${characters(minimum)}; it is used only for this local check.`,
      choose: 'Choose and check package',
      exported: 'Exported',
      entries: 'Entries',
      attachments: 'Attachments',
      targetName: 'Name of the new vault',
      allowSameName: 'Allow the same vault name anyway',
      // Sicherheitsaussage
      sameNameHint: 'The existing vault is not replaced or merged.',
      // Sicherheitsaussage
      newKeys:
        'Source, path and old keys are not carried over. Attachments are encrypted with new local keys before the new vault is put in place.',
      other: 'Other package',
      submit: 'Import as new vault',
      checkFailed: 'Vault package could not be checked',
      imported: {
        title: 'Vault package imported',
        // Sicherheitsaussage
        message: (entries: number, attachments: number) =>
          `${entryCount(entries)} and ${attachmentCount(attachments)} were created and encrypted locally.`,
      },
      failed: 'Vault package could not be imported',
    },
    export: {
      // Sicherheitsaussage
      lead: 'The encrypted Kryptris format is always the safest choice.',
      submit: 'Choose export destination',
      format: 'Format',
      formats: {
        'vaulta-backup': {
          title: 'Kryptris backup',
          // Sicherheitsaussage
          description: 'Encrypted, complete and with an integrity check',
        },
        json: {
          title: 'JSON',
          // Sicherheitsaussage
          description: 'Structured, but completely unencrypted',
        },
        csv: {
          title: 'CSV',
          // Sicherheitsaussage
          description: 'Compatible, but unencrypted and reduced',
        },
      },
      scopeCleartext: 'Vaults and attachments',
      scopeBackup: 'Full backup scope',
      vaultEntries: entryCount,
      // Sicherheitsaussage
      attachmentsCleartext: 'Attachments are written separately and unencrypted.',
      complete: {
        title: 'Always complete',
        // Sicherheitsaussage
        message:
          'A native backup contains all vaults, entries, settings, attachments and the encrypted activity log. Its scope is fixed on purpose, so that a full restore stays possible.',
      },
      confirmTitle: 'Multi-step confirmation of the unencrypted export',
      unprotected: {
        title: 'The export is not protected',
        // Sicherheitsaussage
        message:
          'Anyone and any program with access to the destination folder can read passwords and other secrets.',
      },
      // Sicherheitsaussage
      understood: 'I understand that the file is unencrypted.',
      confirmLabel: (phrase: string) => `Type ${phrase} to confirm`,
      // Sicherheitsaussage
      cleartextAdvice:
        'Choose a safe destination folder and delete unencrypted copies you no longer need.',
      // Sicherheitsaussage
      backupAdvice:
        'This format keeps the encryption, the attachments and the integrity information.',
      // Sicherheitsaussage
      skippedTitle: 'Backup created. Not included:',
      backupExported: 'Encrypted backup exported',
      // Sicherheitsaussage
      backupIncomplete: (path: string, left: number) =>
        `${path} – ${plural(left, {
          one: `${number(left)} attachment is`,
          other: `${number(left)} attachments are`,
        })} not included.`,
      cleartextCreated: 'Unencrypted export created',
      failed: 'Export failed',
    },
    packageExport: {
      // Sicherheitsaussage
      lead: 'A portable package contains one vault, but never your profile or local keys.',
      submit: 'Choose package destination',
      title: 'Export a single vault as a package',
      vaultOption: (name: string, count: number) => `${name} (${entryCount(count)})`,
      password: 'Export password',
      // Sicherheitsaussage
      passwordHint: (minimum: number) =>
        `At least ${characters(minimum)}; use a separate password.`,
      repeat: 'Repeat export password',
      // Sicherheitsaussage
      attachmentsEncrypted:
        'Attachments stay encrypted in the package and are encrypted again on import.',
      mismatch: 'The two export passwords do not match.',
      // Sicherheitsaussage
      protection: 'Argon2id and a random package key of its own protect this format.',
      exported: {
        title: 'Encrypted vault package exported',
        // Sicherheitsaussage
        message: (entries: number, attachments: number | null) =>
          `${entryCount(entries)}${attachments === null ? '' : ` and ${attachmentCount(attachments)}`}; path and keys stay local.`,
      },
      failed: 'Vault package could not be exported',
    },
  },
  backup: {
    // Sicherheitsaussage
    lead: 'Back up all vaults and attachments in a native, integrity-protected format.',
    createNow: 'Back up now',
    destination: {
      title: 'Backup destination',
      askEachTime: 'Choose for each backup',
      change: 'Change in Settings',
      // Sicherheitsaussage
      separateDrive:
        'A USB drive kept in a separate place also protects your backups if the internal hard drive fails.',
    },
    rotation: {
      title: 'Rotation',
      daily: 'daily',
      weekly: 'weekly',
      monthly: 'monthly',
      automatic: (active: boolean, settings: string, tab: string) =>
        `Automatic backups: ${active ? 'On' : 'Off'}. Change under ${settings} › ${tab}.`,
    },
    health: {
      title: 'Backup status',
      // Sicherheitsaussage
      description: 'A local overview of backups and dry runs, without any paths.',
      loading: 'Loading the backup status.',
      refreshing: 'Updating the backup status.',
      updated: 'The backup status was updated.',
      failed: 'Backup status could not be updated',
      failedLive: 'The backup status could not be updated.',
      // Sicherheitsaussage
      loadingLocally: 'Loading the backup status locally.',
      reachable: {
        title: 'Backup destination reachable',
        message: 'The local backup location checked last is reachable.',
      },
      unreachable: {
        title: 'Backup destination not reachable',
        message: 'Set up a backup destination or connect the chosen drive again.',
      },
      sameDrive: {
        title: 'Use a separate location',
        // Sicherheitsaussage
        message:
          'The backup destination is on the same drive as the profile. A separate drive protects better against device failure.',
      },
      unreadable: {
        title: 'Not all backups are readable',
        message: (count: number) =>
          plural(count, {
            one: 'One existing backup could not be checked as a valid Kryptris backup.',
            other: `${number(count)} existing backups could not be checked as valid Kryptris backups.`,
          }),
      },
      summary: {
        label: 'Backup summary',
        checked: 'Backups checked',
        totalSize: 'Total size',
        daily: 'Daily versions',
        weekly: 'Weekly versions',
        monthly: 'Monthly versions',
        lastSuccess: 'Last successful backup',
        lastDryRun: 'Last dry run',
        none: 'None yet',
      },
      latest: {
        label: 'Last checked backup',
        noneTitle: 'No backup checked yet',
        noneMessage: 'Create an encrypted backup so that Kryptris can assess your backups.',
        mode: 'Type',
        automatic: 'Automatic',
        manual: 'Manual',
      },
      lastFailure: 'Last failed backup operation',
      failures: {
        AUTH_FAILED: 'Access could not be confirmed',
        AUTH_FACTOR_REQUIRED: 'An additional unlock factor is missing',
        AUTH_RATE_LIMITED: 'Access is temporarily limited',
        CORRUPT_DATA: 'The backup could not be checked completely',
        INVALID_INPUT: 'The backup request was invalid',
        LOCKED: 'Kryptris was locked',
        NOT_FOUND: 'A required backup is missing',
        CANCELLED: 'The operation was cancelled',
        CONFLICT: 'The state of the backups changed during the operation',
        FILE_TOO_LARGE: 'The backup exceeds a safety limit',
        UNSUPPORTED_FORMAT: 'The backup format is not supported',
        UNSAFE_PATH: 'The backup destination was refused for security reasons',
        FEATURE_DISABLED: 'A feature is not available in this version',
        INTERNAL: 'The backup operation could not be completed',
      },
    },
    facts: {
      time: 'Time',
      size: 'Size',
      vaults: 'Vaults',
      attachments: 'Attachments',
    },
    checkDestination: 'Check the backup destination and try again.',
    created: {
      title: 'Encrypted backup created',
      refreshing: 'The backup status is being updated.',
      // Sicherheitsaussage
      notIncluded: (count: number) =>
        plural(count, {
          one: `${number(count)} attachment is not included.`,
          other: `${number(count)} attachments are not included.`,
        }),
    },
    failed: 'Backup failed',
    session: {
      title: 'Last backup of this session',
      // Sicherheitsaussage
      notIncludedTitle: 'Backup created. Not included:',
    },
    dryRun: {
      title: 'Check a backup in a dry run',
      // Sicherheitsaussage
      description: 'Checks a chosen backup completely, without restoring any data.',
      start: 'Start dry run',
      // Sicherheitsaussage
      note: 'The dry run uses a separate temporary area and discards it when the run finishes or is cancelled. The current state of the profile stays unchanged.',
      checked: 'Backup checked in a dry run',
      // Sicherheitsaussage
      verified: (vaults: number, attachments: number) =>
        `${plural(vaults, { one: `${number(vaults)} vault`, other: `${number(vaults)} vaults` })} and ${attachmentCount(attachments)} were verified locally.`,
      // Sicherheitsaussage
      missing: (count: number) =>
        `Dry run passed – ${plural(count, { one: `${number(count)} attachment is`, other: `${number(count)} attachments are` })} missing from this backup (skipped when it was created).`,
    },
    restore: {
      // Sicherheitsaussage
      description: 'The backup is checked completely before any existing vaults are replaced.',
      wizard: 'Restore wizard',
      // Sicherheitsaussage
      warning:
        'If you need to, make a backup of the current state yourself before you restore. Kryptris never accepts a backup with an invalid version or a failed integrity check.',
    },
  },
  auditLog: {
    title: 'Activity log',
    // Sicherheitsaussage
    description: 'Security-relevant events, without passwords, field values or key material.',
    events: 'Events',
    filter: 'Filter by event type',
    all: 'All events',
    loadFailed: 'Activity log could not be loaded',
    empty: {
      title: 'No events',
      description: 'No logged activity matches this filter.',
    },
    loadMore: 'Load more',
    types: {
      'profile-created': 'Profile created',
      unlocked: 'Unlocked',
      'unlock-failed': 'Unlock failed',
      locked: 'Locked',
      'vault-created': 'Vault created',
      'vault-updated': 'Vault changed',
      'vault-deleted': 'Vault deleted',
      'entry-created': 'Entry created',
      'entry-updated': 'Entry changed',
      'entry-moved-to-trash': 'Moved to the trash',
      'entry-restored': 'Entry restored',
      'entry-purged': 'Entry permanently deleted',
      'entry-copied-to-vault': 'Copied to another vault',
      'entry-moved-to-vault': 'Moved to another vault',
      'entries-merged': 'Duplicates merged',
      'data-quality-fixed': 'Data quality fixed',
      'trash-auto-purged': 'Trash emptied automatically',
      'attachment-added': 'Attachment added',
      'attachment-exported': 'Attachment exported',
      'private-key-exported': 'Private key exported',
      'import-completed': 'Import completed',
      'export-completed': 'Export completed',
      'backup-created': 'Backup created',
      'backup-restored': 'Backup restored',
      'backup-dry-run-completed': 'Backup checked in a dry run',
      'import-mapping-profile-updated': 'Import field mapping updated',
      'vault-package-exported': 'Encrypted vault package exported',
      'vault-package-imported': 'Encrypted vault package imported',
      'settings-updated': 'Settings changed',
      'factor-added': 'Factor added',
      'factor-removed': 'Factor removed',
      'key-unlock-enabled': 'Key unlock set up',
      'key-unlock-disabled': 'Key unlock removed',
      'unlocked-with-key': 'Unlocked with security key',
      'windows-hello-enabled': 'Windows Hello set up',
      'windows-hello-disabled': 'Windows Hello removed',
      'unlocked-with-windows-hello': 'Unlocked with Windows Hello',
      'recovery-rotated': 'Recovery key replaced',
      'recovery-used': 'Recovery key used',
      'recovery-readiness-succeeded': 'Recovery readiness confirmed',
      'recovery-readiness-failed': 'Recovery readiness not confirmed',
      'integrity-check-completed': 'Integrity check completed',
      'breach-list-imported': 'Breach list imported',
      'breach-list-removed': 'Breach list removed',
      'browser-credentials-handed-over': 'Login details handed over to a browser',
    },
    summaries: {
      'profile-created': 'Local profile created',
      unlocked: 'Kryptris unlocked',
      'unlock-failed': 'Unlock attempt failed',
      locked: 'Kryptris locked',
      'vault-created': 'Vault created',
      'vault-updated': 'Vault changed',
      'vault-deleted': 'Vault deleted',
      'entry-created': 'Entry created',
      'entry-updated': 'Entry changed',
      'entry-moved-to-trash': 'Entry moved to the trash',
      'entry-restored': 'Entry restored',
      'entry-purged': 'Entry permanently deleted',
      'entry-copied-to-vault': 'Entry copied to another vault',
      'entry-moved-to-vault': 'Entry moved to another vault',
      'entries-merged': 'Duplicates merged',
      'data-quality-fixed': 'Confirmed data quality fix applied',
      'trash-auto-purged': 'Expired trash entries deleted automatically',
      'attachment-added': 'Attachment added',
      'attachment-exported': 'Attachment exported',
      'private-key-exported': 'Private key exported',
      'import-completed': 'Import completed',
      'export-completed': 'Export completed',
      'backup-created': 'Encrypted backup created',
      'backup-restored': 'Encrypted backup restored',
      'backup-dry-run-completed': 'Encrypted backup checked in a dry run',
      'import-mapping-profile-updated': 'Import field mapping updated',
      'vault-package-exported': 'Encrypted vault package exported',
      'vault-package-imported': 'Encrypted vault package imported',
      'settings-updated': 'Security settings changed',
      'factor-added': 'Additional unlock factor registered',
      'factor-removed': 'Additional unlock factor removed',
      'key-unlock-enabled': 'Key unlock with a security key set up',
      'key-unlock-disabled': 'Key unlock with a security key removed',
      'unlocked-with-key': 'Unlocked with a security key',
      'windows-hello-enabled': 'Quick unlock with Windows Hello set up',
      'windows-hello-disabled': 'Quick unlock with Windows Hello removed',
      'unlocked-with-windows-hello': 'Unlocked with Windows Hello',
      'recovery-rotated': 'Recovery key replaced',
      'recovery-used': 'Recovery key used',
      'recovery-readiness-succeeded': 'Recovery readiness checked successfully',
      'recovery-readiness-failed': 'Recovery readiness could not be confirmed',
      'integrity-check-completed': 'Full integrity check completed',
      'breach-list-imported': 'Local breach list imported',
      'breach-list-removed': 'Local breach list removed',
      'browser-credentials-handed-over': 'Login details handed over to a browser',
    },
  },
  batch: {
    label: 'Batch actions',
    selected: (count: number) => `${number(count)} selected`,
    restore: 'Restore',
    purge: 'Delete permanently',
    toFolder: 'Move to folder …',
    tags: 'Tags …',
    toTrash: 'Move to trash',
    more: 'More',
    favorite: 'Add to favourites',
    unfavorite: 'Remove from favourites',
    removeTags: 'Remove tags',
    copyToVault: 'Copy to vault …',
    moveToVault: 'Move to vault …',
    selectAll: 'Select all',
    clear: 'Clear selection',
    // Sicherheitsaussage
    scope: (count: number) =>
      plural(count, {
        one: `The action applies to exactly ${number(count)} selected entry.`,
        other: `The action applies to exactly ${number(count)} selected entries.`,
      }),
    addTags: 'Add tags',
    apply: 'Apply',
    tagsLabel: 'Tags',
    tagsHint: 'Separate several tags with commas.',
    purgeDialog: {
      title: 'Delete selection permanently',
      // Sicherheitsaussage
      description:
        'This action cannot be undone. Confirm with your master password and the number of entries.',
      // Sicherheitsaussage
      warning: (count: number) =>
        plural(count, {
          one: `Exactly ${number(count)} entry will be permanently deleted.`,
          other: `Exactly ${number(count)} entries will be permanently deleted.`,
        }),
      count: (count: number) => `Enter the number (${String(count)})`,
      confirm: 'Delete permanently',
    },
  },
  vaultTransfer: {
    copyTitle: 'Copy to another vault',
    moveTitle: 'Move to another vault',
    copy: 'Copy',
    move: 'Move',
    target: 'Target vault',
  },
  savedViewManager: {
    // Sicherheitsaussage
    description: 'Views save filter definitions, never lists of results.',
    empty: 'No view of your own saved yet.',
    name: (view: string) => `Name of ${view}`,
    up: 'Move up',
    down: 'Move down',
  },
  tagManager: {
    description: 'Tag names are normalised for matching; the name you see is kept.',
    empty: 'This vault does not use any tags yet.',
    rename: (tag: string) => `Rename tag ${tag}`,
    usage: entryCount,
    renameButton: 'Rename',
    merge: {
      title: 'Merge tags',
      source: 'Source tag',
      target: 'Target tag',
      submit: 'Merge',
    },
  },
  shortcuts: {
    description: 'All shortcuts work only in the unlocked Kryptris window.',
    openSwitcher: 'Open quick access',
    focusSearch: 'Focus the search',
    newEntry: 'Create a new entry',
    save: 'Save the open editor',
    lock: 'Lock Kryptris at once',
    close: 'Close a dialog, the editor or the selection',
    selectAll: 'Select all entries in the list',
    addToSelection: 'Add single list entries to the selection',
    selectRange: 'Select a continuous range of the list',
    // Sicherheitsaussage
    switcherPrivacy:
      'Quick access shows only the title and subtitle of entries, never passwords, TOTP codes or other masked values.',
    done: 'Got it',
  },
  report: {
    description: 'Figures across all vaults.',
    descriptionAt: (date: string) => `Figures across all vaults, as of ${date}.`,
    recalculate: 'Recalculate',
    loading: 'Calculating the report …',
    metrics: {
      entries: 'Entries',
      vaults: 'Vaults',
      favorites: 'Favourites',
      trash: 'In the trash',
      attachments: (size: string) => `Attachments · ${size}`,
      score: 'Security score',
    },
    byType: 'Distribution by type',
    oldest: 'Not changed for the longest time',
    noEntries: {
      title: 'No entries yet',
      description: 'The report fills up with your data.',
    },
    unavailable: {
      title: 'No report available',
      description: 'Try the local calculation again.',
    },
  },
  templates: {
    title: 'Custom templates',
    description: 'Reusable field structures for entries you need often.',
    create: 'New template',
    loadFailed: 'Templates could not be loaded',
    loading: 'Loading templates …',
    empty: {
      title: 'No templates yet',
      description: 'Create a reusable structure with fields of your own.',
      create: 'Create first template',
    },
    summary: (type: string, fields: number) =>
      plural(fields, {
        one: `${type} · ${number(fields)} field`,
        other: `${type} · ${number(fields)} fields`,
      }),
    createEntry: 'Create entry',
    edit: 'Edit',
    saved: 'Template saved',
    saveFailed: 'Template could not be saved',
    deleted: 'Template deleted',
    deleteFailed: 'Template could not be deleted',
    editor: {
      editTitle: 'Edit template',
      createTitle: 'Create template',
      // Sicherheitsaussage
      description:
        'Templates contain only field structures and default values, no entry attachments.',
      name: 'Template name',
      baseType: 'Base type',
      fields: 'Fields',
      addField: 'Add field',
      fieldLabel: 'Label',
      fieldType: 'Type',
      removeField: 'Remove template field',
      save: 'Save template',
    },
  },
  tools: {
    description: 'Bring in and back up data, keep things organised, track changes.',
    groups: { data: 'Data', order: 'Organisation', log: 'Log & help' },
    cards: {
      import: 'Bring in entries from the files of other password managers.',
      transfer: 'Create backups, export data, pass on vaults.',
      vaults: 'Create, rename and delete vaults.',
      folders: 'Create, rename and delete folders.',
      tags: 'Rename, merge and delete tags.',
      savedViews: 'Rename, reorder and delete saved views.',
      templates: 'Create and maintain templates for new entries.',
      audit: 'See what was changed and when.',
    },
    link: (card: string, link: string) => `${card}: ${link}`,
  },
  help: {
    description: 'Answers about security, recovery and privacy.',
    offline: {
      title: 'Offline promise',
      // Sicherheitsaussage
      message:
        'Kryptris loads no images, links or other content for this help. No telemetry data is sent.',
    },
    lock: {
      title: 'Working safely',
      // Sicherheitsaussage
      intro:
        'Lock Kryptris at once before you leave your desk. Locking ends decrypted views and running local tasks, or makes them invalid.',
      // Sicherheitsaussage
      masterPassword: 'Use a long, unique master password.',
      settings: (settings: string, security: string, privacy: string) =>
        `Check the automatic lock under ${settings} › ${security} and the clipboard timeout under ${settings} › ${privacy}.`,
      overview: (security: string, overview: string) =>
        `${security} › ${overview} shows which entries need attention.`,
      // Sicherheitsaussage
      log: (tools: string, audit: string, settings: string, advanced: string) =>
        `${tools} › ${audit} shows what Kryptris logs locally; you set how many events it keeps and for how long under ${settings} › ${advanced}.`,
    },
    privacy: {
      title: 'Privacy screen',
      // Sicherheitsaussage
      focusMode:
        'Focus mode hides extra text, tags and preview actions in lists. It reduces what can be seen, but it does not add any encryption to the open vault.',
      // Sicherheitsaussage
      contentProtection: (settings: string, privacy: string) =>
        `Windows content protection can make screen captures harder. It does not prevent capture by every program or by another device. You turn both on under ${settings} › ${privacy}.`,
      open: 'Open privacy screen settings',
    },
    recovery: {
      title: 'Recovery',
      // Sicherheitsaussage
      intro:
        'Set up a recovery key while you can still open the vault safely. It is a separate way in and does not replace a master password.',
      // Sicherheitsaussage
      steps: (
        settings: string,
        security: string,
        factors: string,
        setUp: string,
        replace: string,
      ) =>
        `Open ${settings} › ${security} › ${factors}, choose “${setUp}” or “${replace}” for the recovery key, and keep the new key, which is shown only once, separate from this device. Do not share it with anyone.`,
      open: 'Open recovery settings',
    },
    backup: {
      title: 'Backups & restore',
      // Sicherheitsaussage
      create: (
        tools: string,
        transfer: string,
        backup: string,
        settings: string,
        backups: string,
      ) =>
        `Create backups under ${tools} › ${transfer} › ${backup}, and use a dry run there to check that a recent encrypted backup can be read. You set up automatic backups under ${settings} › ${backups}.`,
      // Sicherheitsaussage
      limits:
        'A backup does not help if you forget your master password and have no valid way to recover. Restore only from a backup you expect, and check the entries afterwards. For entries deleted permanently from the trash, only a backup made beforehand can help.',
      open: 'Open backups',
    },
    factors: {
      title: 'Additional factors',
      // Sicherheitsaussage
      description: (settings: string, security: string, factors: string) =>
        `TOTP and compatible security keys can add protection to access under ${settings} › ${security} › ${factors}. Keep at least one independent way to recover ready before you remove or replace a factor.`,
    },
    export: {
      title: 'Unencrypted exports are risky',
      // Sicherheitsaussage
      where: (tools: string, transfer: string, exportTab: string) =>
        `CSV and similar unencrypted exports under ${tools} › ${transfer} › ${exportTab} can contain secrets without the vault encryption. Create them only when you need to, and only in a trusted local destination.`,
      // Sicherheitsaussage
      handling:
        'Do not open them in synced services, messenger attachments or unprotected spreadsheets, and delete them safely afterwards. Prefer the encrypted Kryptris backup when no unencrypted format is required.',
    },
    keyboard: {
      title: 'Keyboard',
      close: 'Close an open selection or the navigation',
    },
  },
  desktop: {
    tray: {
      locked: 'Kryptris – locked',
      unlocked: 'Kryptris – unlocked',
      open: 'Open',
      lockNow: 'Lock now',
      quit: 'Quit',
    },
    crash: {
      message: 'The Kryptris window has crashed repeatedly.',
      // Sicherheitsaussage
      detail: 'Kryptris has been locked. You can reload the window or quit Kryptris.',
      reload: 'Reload',
      quit: 'Quit',
    },
    startupFailed: 'Kryptris could not be started',
    notifications: {
      reminderDue: 'A local reminder is due. Open Kryptris to check it after unlocking.',
      // Sicherheitsaussage
      credentialsHandedOver: (browserName: string) =>
        `Kryptris has handed login details over to ${browserName}.`,
    },
    dialogs: {
      sshKeyExport: {
        title: 'Export private SSH key',
        filter: 'SSH keys',
      },
      attachmentAdd: { title: 'Encrypt and attach a file' },
      attachmentExport: {
        title: 'Decrypt and export attachment',
        fallbackName: 'Kryptris-attachment',
      },
      totpQr: { title: 'Read TOTP QR code locally', filter: 'Images' },
      integrityReport: {
        title: 'Save redacted integrity report',
        fileName: (date: string) => `Kryptris-integrity-report-${date}`,
        filter: 'JSON report',
      },
      backupFilter: 'Kryptris backup',
      backupCreate: { title: 'Create encrypted Kryptris backup' },
      backupDryRun: { title: 'Check backup in a dry run' },
      backupRestore: { title: 'Restore encrypted Kryptris backup' },
      backupFolder: { title: 'Choose folder for automatic backups' },
      importSource: {
        title: 'Import password data',
        filter: 'Password exports',
        allFiles: 'All files',
      },
      vaultPackageFilter: 'Kryptris vault package',
      vaultPackageExport: {
        title: 'Export encrypted vault package',
        fileName: (date: string) => `Kryptris-vault-${date}`,
      },
      vaultPackageOpen: { title: 'Choose Kryptris vault package' },
      cleartextExport: {
        title: 'Export unencrypted data',
        fileName: 'Kryptris-unencrypted-export',
      },
      breachList: { title: 'Import local breach list', filter: 'SHA-1 hash list' },
    },
    restoreConfirmation: {
      // Sicherheitsaussage
      title: 'Replace local data?',
      // Sicherheitsaussage
      message: 'The verified backup completely replaces the current local Kryptris profile.',
      // Sicherheitsaussage
      detail:
        'This cannot be undone. Kryptris checks integrity and access keys before the replacement.',
      confirm: 'Restore',
    },
    warnings: {
      tray: {
        message:
          'The Windows integration (notification area or starting with Windows) could not be completed.',
        action:
          'Restart Kryptris if the icon in the notification area is missing or Kryptris no longer starts with Windows.',
      },
      trayRestore: {
        message: 'The Windows integration could not be fully reset after settings failed to save.',
        action: 'Restart Kryptris and check the settings.',
      },
      reminders: {
        message: 'Local reminders could not be checked or shown.',
        action: 'Check what is due in the overview after unlocking.',
      },
      // Sicherheitsaussage
      trashSweep: 'Automatic trash clean-up failed. No partial changes were applied.',
      derivationInProcess: {
        message:
          'Key derivation is running in the main process this time. The window may not respond for a moment.',
        action: 'Reinstall Kryptris if this notice appears repeatedly.',
      },
      lock: {
        // Sicherheitsaussage
        message: 'Kryptris is locked, but not all clean-up steps succeeded.',
        action: 'Check the clipboard and restart Kryptris if anything seems unusual.',
      },
      vaultPackageView:
        'The vault package import has been saved, but the local view could not be updated. Please lock and unlock Kryptris again.',
      vaultPackageCleanup:
        'Encrypted temporary package data could not be cleaned up completely. Please restart Kryptris.',
      auditDamaged: 'The activity log is damaged; new events are not being recorded.',
      auditWrite: (reason: string) =>
        `The activity log could not be updated; Kryptris will catch up later. ${reason}`,
      missingAttachments: (count: number) =>
        plural(count, {
          one: `After the restore, ${number(count)} attachment is missing. The entries are complete; the attachment cannot be opened.`,
          other: `After the restore, ${number(count)} attachments are missing. The entries are complete; the attachments cannot be opened.`,
        }),
      statePush: {
        message: 'The number of entries could not be updated.',
        action: 'Lock and unlock Kryptris again if the numbers look out of date.',
      },
      usageWrite: (reason: string) => `The last use of the entry was not saved. ${reason}`,
      automaticBackup: {
        unusableAttachment: {
          message: 'The automatic backup failed because an attachment is damaged or missing.',
          // Sicherheitsaussage
          action:
            'Create a backup manually; Kryptris will then ask whether to back up without this attachment.',
        },
        damaged: {
          message: 'The automatic backup failed because damaged data was found.',
          action: 'Start the integrity check under “Security”.',
        },
        failed: {
          message: 'The automatic backup failed.',
          action: 'Check the destination folder and the free disk space.',
        },
        statusNotSaved: 'The status of the last backup could not be updated locally.',
      },
      internalLock: {
        // Sicherheitsaussage
        message: 'An internal error occurred; Kryptris has been locked.',
        action: 'Unlock Kryptris again. If this keeps happening, restart Kryptris.',
      },
      internal: {
        message: 'An internal error occurred.',
        action: 'If Kryptris behaves unusually, lock it and restart it.',
      },
    },
    legacyFolderHint: {
      title: 'Older data folder found',
      // Sicherheitsaussage
      message:
        'Kryptris uses your data folder at %APPDATA%\\Kryptris. At %APPDATA%\\Vaulta there is still an older data folder with a vault from an earlier version. Kryptris has not changed it and will not change it. If you no longer need it, you can back it up or delete it yourself.',
    },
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
    fileSystem: {
      inUse: {
        message:
          'A Kryptris file is in use by another program or locked (for example by a virus scanner or OneDrive).',
        action: 'Wait a moment and try again.',
      },
      diskFull: {
        message: 'There is no free space left on the drive.',
        action: 'Free up some space and try again.',
      },
      readOnly: {
        message: 'The location is read-only.',
        action: 'Choose a folder that can be written to.',
      },
      pathTooLong: {
        message: 'The file path is too long.',
        action: 'Choose a shorter folder path.',
      },
    },
    internal: {
      message: 'Kryptris could not complete the action.',
      action: 'Try again. If the error persists, restart Kryptris.',
    },
    rendererStart: { message: 'The local Kryptris interface could not be started.' },
    request: {
      foreignSender: { message: 'The request does not come from the Kryptris main window.' },
      invalid: {
        message: 'The request contains data that is invalid or too large.',
        action: 'Check your input and try again.',
      },
    },
    unavailableVault: {
      action: UNAVAILABLE_VAULT_ACTION,
      missing: { message: 'The file of this vault is missing.', action: UNAVAILABLE_VAULT_ACTION },
      damaged: {
        message: 'This vault is damaged and cannot be opened.',
        action: UNAVAILABLE_VAULT_ACTION,
      },
      listName: UNREADABLE_VAULT_NAME,
      missingInCheck: {
        message: 'The file of a vault is missing.',
        action: UNAVAILABLE_VAULT_IN_LIST_ACTION,
      },
      damagedInCheck: {
        message: 'A vault is damaged and cannot be read.',
        action: UNAVAILABLE_VAULT_IN_LIST_ACTION,
      },
    },
    startupProblem: {
      profile: {
        message: 'The local profile is damaged.',
        // Sicherheitsaussage
        action: STARTUP_PROBLEM_ACTION,
      },
      'interrupted-change': {
        message: 'An interrupted file change cannot be completed.',
        // Sicherheitsaussage
        action: STARTUP_PROBLEM_ACTION,
      },
    },
    audit: {
      damaged: {
        message: 'The activity log is damaged.',
        action: 'Restore the activity log from a verified backup.',
      },
      maxSize: { message: 'The maximum size of the log is invalid.' },
      retention: { message: 'The retention period of the log is invalid.' },
      eventRequired: { message: 'At least one activity log event is required.' },
      excerptInvalid: { message: 'The requested part of the log is invalid.' },
    },
    session: {
      alreadyUnlocked: { message: 'Kryptris is already unlocked.' },
      unlockRunning: { message: 'An unlock is already in progress.' },
      promptInactive: { message: 'The security prompt is no longer active.' },
      unlockIncomplete: { message: 'The unlock was not completed.' },
      locked: { message: 'Kryptris is locked.' },
      lockedDuringAction: { message: 'Kryptris was locked while the action was running.' },
      unlockCancelled: { message: 'The unlock was cancelled.' },
      // Sicherheitsaussage
      systemLocked: {
        message: 'Windows was locked or went into standby. Unlock Kryptris again.',
      },
      // Sicherheitsaussage
      systemLockedPassword: {
        message: 'Windows was locked or went into standby. Enter the master password again.',
      },
      // Sicherheitsaussage
      rateLimited: {
        message: (seconds: number) =>
          plural(seconds, {
            one: `Too many failed attempts. Wait ${number(seconds)} more second.`,
            other: `Too many failed attempts. Wait ${number(seconds)} more seconds.`,
          }),
      },
      mainWindowUnavailable: { message: 'The main Kryptris window is not available.' },
    },
    masterPassword: {
      empty: { message: 'The master password must not be empty.' },
      // Sicherheitsaussage
      invalid: { message: 'The master password is incorrect.' },
      // Sicherheitsaussage
      wrong: { message: 'The master password is incorrect.' },
      // Sicherheitsaussage
      currentWrong: { message: 'The current master password is incorrect.' },
      // Sicherheitsaussage
      requiredToReveal: {
        message: 'The correct master password is required to show this.',
      },
      // Sicherheitsaussage
      requiredToWeaken: {
        message: 'The correct master password is required to weaken security settings.',
      },
    },
    recoveryKey: {
      // Sicherheitsaussage
      invalid: { message: 'The recovery key is invalid.' },
      // Sicherheitsaussage
      groupsMismatch: {
        message: 'The requested groups of the recovery key do not match.',
      },
      // Sicherheitsaussage
      notSetUp: { message: 'Recovery is not set up for this profile.' },
      rotationNotFound: { message: 'The pending change of the recovery key was not found.' },
      readOnlySession: {
        message: 'A recovery verification session is only allowed in read-only mode.',
      },
      // Sicherheitsaussage
      newPasswordRequired: {
        message: 'After recovery with the recovery key, a new master password is required.',
      },
      // Sicherheitsaussage
      notConfirmed: { message: 'The recovery key could not be confirmed.' },
    },
    recoveryReadiness: {
      damaged: { message: 'The stored recovery readiness status is damaged.' },
      running: { message: 'A recovery readiness test is already running.' },
      // Sicherheitsaussage
      rateLimited: {
        message: (seconds: number) =>
          plural(seconds, {
            one: `Too many failed recovery readiness tests. Wait ${number(seconds)} more second.`,
            other: `Too many failed recovery readiness tests. Wait ${number(seconds)} more seconds.`,
          }),
      },
    },
    profile: {
      damaged: { message: 'The local profile is damaged.' },
      kdfParameters: { message: 'The stored Argon2id parameters are invalid.' },
      additionalWrapDamaged: { message: 'The wrap of an additional key is damaged.' },
      recoveryWrapDamaged: { message: 'The recovery key wrap is damaged.' },
      publicFactorDataInvalid: { message: 'The public factor data is invalid.' },
      // Sicherheitsaussage
      publicFactorDataChanged: { message: 'The public factor data has been altered.' },
      exists: { message: 'A local Kryptris profile already exists.' },
      notSetUp: { message: 'No Kryptris profile has been set up yet.' },
      pendingSetupNotFound: { message: 'The pending setup was not found.' },
      // Sicherheitsaussage
      keyMismatch: { message: 'The security key does not match this profile.' },
      keyNotRegistered: { message: 'The security key is not registered.' },
      // Sicherheitsaussage
      additionalFactorInvalid: { message: 'The additional unlock factor is invalid.' },
      // Sicherheitsaussage
      keyRequired: {
        message: 'A registered security key is required to unlock.',
      },
      additionalSecretTooShort: { message: 'The secret of the additional key is too short.' },
      additionalKeyExists: { message: 'This additional key is already registered.' },
      additionalKeyNotFound: { message: 'The additional key was not found.' },
      factorsChanged: {
        message: 'The additional factors have changed in the meantime. Please try again.',
      },
      // Sicherheitsaussage
      lastCryptographicFactor: {
        message:
          'The last cryptographic additional factor can only be removed if unlocking with the master password alone is restored.',
      },
      readOnly: { message: 'The read-only profile must not be changed.' },
      metadataValueRequired: { message: 'At least one metadata value is required.' },
      metadataTooLarge: { message: 'The protected profile metadata is too large.' },
      metadataInvalid: { message: 'The protected profile metadata is invalid.' },
      namespaceInvalid: { message: 'The metadata namespace is invalid.' },
      tooManyNamespaces: {
        message: 'Too many protected metadata areas were requested for invalidation.',
      },
      // Sicherheitsaussage
      missingWithVaultData: {
        message: 'The data folder still contains vault data, but its profile is missing.',
        action:
          'Restore the profile from a verified backup. A new profile could not open this data.',
      },
    },
    factors: {
      // Sicherheitsaussage
      codeStepExpired: {
        message: (restart: UnlockRestart) =>
          `The code prompt has expired. ${UNLOCK_RESTART_HINTS[restart]}`,
      },
      // Sicherheitsaussage
      tooManyCodes: {
        message: (restart: UnlockRestart) =>
          `Too many invalid TOTP codes. ${UNLOCK_RESTART_HINTS[restart]}`,
      },
      totpCodeRequired: { message: 'A valid TOTP code is required.' },
      totpSetupFailed: {
        message: 'The TOTP code is invalid or the setup has expired.',
      },
      // Sicherheitsaussage
      totpLockInconsistent: {
        message: 'The TOTP lock is inconsistent. The vault stays locked.',
      },
      promptExpired: { message: 'The security prompt has expired.' },
      setupExpired: { message: 'The setup has expired.' },
      registrationExpired: { message: 'The registration has expired.' },
      keyNotRegistered: { message: 'This security key is not registered.' },
      keyRegistrationFailed: { message: 'The security key was not registered.' },
      keyNotFound: { message: 'The security key was not found.' },
      keyNotConfirmed: { message: 'The security key was not confirmed.' },
      // Sicherheitsaussage
      keyConfirmedWithoutPin: { message: 'The security key was confirmed without its PIN.' },
      // Sicherheitsaussage
      keyRegisteredWithoutPin: {
        message:
          'This security key was registered without a PIN. Remove it, set up a PIN and then register it again.',
      },
      noPrfSecret: { message: 'The security key does not provide a PRF secret.' },
      prfInvalid: { message: 'The PRF result is invalid.' },
      prfLength: { message: 'The PRF result has the wrong length.' },
      // Sicherheitsaussage
      keyUnlockNotSetUp: {
        message: 'Key unlock is not set up for this key.',
      },
      // Sicherheitsaussage
      keyUnlockNeedsPrf: {
        message: 'Only a security key with the PRF extension can unlock Kryptris with key unlock.',
      },
      keyUnlockAlreadySetUp: {
        message: 'Key unlock is already set up for this security key.',
      },
      // Sicherheitsaussage
      keyUnlockLimit: {
        message: (max: number) =>
          plural(max, {
            one: `At most ${number(max)} security key can unlock Kryptris with key unlock. Turn off key unlock for another key.`,
            other: `At most ${number(max)} security keys can unlock Kryptris with key unlock. Turn off key unlock for another key.`,
          }),
      },
      // Sicherheitsaussage
      tampered: { message: 'The data of the additional factors has been tampered with.' },
      protectedDataInvalid: { message: 'The protected factor data is invalid.' },
      saveFailed: { message: 'The additional factors could not be saved.' },
      keyUnlockUnavailable: {
        message: 'Key unlock with a security key is not available in this version.',
      },
    },
    windowsHello: {
      notSetUp: { message: 'Windows Hello is not set up for Kryptris on this PC.' },
      notAvailable: { message: 'Windows Hello is not available on this PC.' },
      // Sicherheitsaussage
      notInAccount: {
        message:
          'Windows Hello is not set up in this Windows account. Set it up in the Windows settings under “Accounts” > “Sign-in options”.',
      },
      // Sicherheitsaussage
      noTpm: {
        message:
          'On this device, Windows Hello is not verifiably bound to a security chip (TPM) and is therefore not supported.',
      },
      // Sicherheitsaussage
      tpmPending: {
        message:
          'Windows could not verify right now that Windows Hello is bound to a security chip (TPM). Kryptris has not set anything up. Try again later.',
      },
      unsupportedWindows: {
        message: 'This version of Windows is not supported for Windows Hello.',
      },
      // Sicherheitsaussage
      removed: {
        message:
          'Windows Hello has been removed for Kryptris because its key is missing in Windows or no longer matches (for example after the Windows PIN was reset). Unlock Kryptris with the master password and set up Windows Hello again.',
      },
      // Sicherheitsaussage
      passwordAction: 'Unlock Kryptris once with the master password.',
      // Sicherheitsaussage
      deviceUnreadable: {
        message:
          'Kryptris cannot read the Windows Hello data on this PC. Unlock Kryptris with the master password.',
        action: 'Unlock Kryptris with the master password.',
      },
      // Sicherheitsaussage
      mismatch: {
        message:
          'Windows Hello does not match this profile. Unlock Kryptris with the master password.',
      },
      profileReplaced: { message: 'The profile was replaced during the setup.' },
      cancelled: { message: 'Windows Hello was cancelled.' },
      // Sicherheitsaussage
      cancelledForPassword: {
        message: 'Windows Hello was cancelled. Unlock Kryptris with the master password.',
      },
      // Sicherheitsaussage
      securityChipLocked: {
        message:
          'The security chip is temporarily locked after too many incorrect entries. Wait a while or unlock Kryptris with the master password.',
      },
      timeout: { message: 'Windows Hello did not respond in time.' },
      setupFailed: { message: 'Windows Hello could not be set up.' },
      notConfirmed: { message: 'Windows Hello did not confirm the unlock.' },
      notConfigured: { message: 'Windows Hello is not set up for Kryptris.' },
      unavailable: { message: 'Unlocking with Windows Hello is not available in this version.' },
      alreadyOpen: { message: 'Windows Hello is already open.' },
    },
    keyDerivation: {
      failed: {
        message: 'The key derivation could not run.',
        action: 'Close programs that use a lot of memory and try again.',
      },
      componentMissing: {
        message: 'A component of Kryptris could not be loaded.',
        action: 'Reinstall Kryptris; the installation is incomplete or has been altered.',
      },
      timeout: {
        message: 'The key derivation did not respond in time.',
        action: 'Try again. If this keeps happening, restart Kryptris.',
      },
      invalidParameter: {
        message: (parameter: Argon2Parameter) =>
          `The Argon2id ${ARGON2_PARAMETER_NAMES[parameter]} is invalid.`,
      },
      targetDuration: { message: 'The Argon2id target duration is invalid.' },
      unsupported: { message: 'The Argon2id parameters are not supported.' },
      // Sicherheitsaussage
      minimumMemory: {
        message: (mebibytes: number) =>
          `Argon2id parameters for real use need at least ${number(mebibytes)} MiB of memory.`,
      },
      // Sicherheitsaussage
      limits: { message: 'The Argon2id parameters exceed the supported security limits.' },
      // Sicherheitsaussage
      calibrationFailed: {
        message: (mebibytes: number) =>
          `This device could not reliably run the secure Argon2id calibration with ${number(mebibytes)} MiB.`,
        action: 'Close programs that use a lot of memory and try the setup again.',
      },
      noCalibrationResult: { message: 'The Argon2id calibration returned no result.' },
      saltTooShort: { message: 'The Argon2id salt is too short.' },
    },
    crypto: {
      damaged: { message: 'The encrypted data is damaged.' },
      // Sicherheitsaussage
      tampered: {
        message: 'The encrypted data has been altered or is damaged.',
        action: 'Use a verified backup if the error persists.',
      },
      algorithm: { message: 'The encryption algorithm is not supported.' },
      keyLength: { message: 'A cryptographic key has the wrong length.' },
      nonceLength: { message: 'The AES-GCM nonce has the wrong length.' },
      randomLength: { message: 'The requested length of random data is invalid.' },
      hmacKeyEmpty: { message: 'The HMAC key must not be empty.' },
      derivationIncomplete: { message: 'The key derivation is incomplete.' },
    },
    totp: {
      link: { message: 'The TOTP link is invalid.' },
      linkFormat: { message: 'Only TOTP links in the otpauth format are supported.' },
      algorithm: { message: 'The TOTP algorithm is not supported.' },
      digits: {
        message: (shorter: number, longer: number) =>
          `TOTP codes must have ${number(shorter)} or ${number(longer)} digits.`,
      },
      period: {
        message: (min: number, max: number) =>
          `The TOTP period must be between ${number(min)} and ${number(max)} seconds.`,
      },
      secretNotBase32: { message: 'The TOTP secret is not valid Base32.' },
      secretEmpty: { message: 'The TOTP secret is empty.' },
      accountRequired: { message: 'A TOTP account name is required.' },
      window: { message: 'The TOTP verification window is invalid.' },
      time: { message: 'The TOTP time is invalid.' },
      notSetUp: { message: 'No TOTP is set up for this entry.' },
      qrImageTooLarge: { message: 'The QR image is too large.' },
      qrNotFound: { message: 'No TOTP QR code was found in the chosen image.' },
    },
    generator: {
      length: {
        message: (min: number, max: number) =>
          `The password length must be between ${number(min)} and ${number(max)} characters.`,
      },
      requiredExcluded: {
        message: 'A character that must be included is also excluded.',
      },
      minimumInvalid: {
        message: (group: GeneratorCharacterGroup) =>
          `The minimum for ${GENERATOR_GROUP_NAMES[group]} is invalid.`,
      },
      minimumWhileDisabled: {
        message: (group: GeneratorCharacterGroup) =>
          `${capitalise(GENERATOR_GROUP_NAMES[group])} are turned off but have a minimum.`,
      },
      groupExcluded: {
        message: (group: GeneratorCharacterGroup) =>
          `All available ${GENERATOR_GROUP_NAMES[group]} are excluded.`,
      },
      noCharacters: {
        message: 'Turn on at least one character set or enter characters that must be included.',
      },
      tooShort: {
        message:
          'The length, the minimums and the characters that must be included do not fit together.',
      },
      wordCount: {
        message: (min: number, max: number) =>
          `A passphrase must consist of ${number(min)} to ${number(max)} words.`,
      },
      separator: { message: 'The separator is too long or contains control characters.' },
    },
    vaultContent: {
      containerDamaged: { message: 'The vault container is damaged.' },
      versionInvalid: { message: 'The format version of the Kryptris vault content is invalid.' },
      // Sicherheitsaussage
      newerVersion: {
        message: (found: number, supported: number) =>
          `The Kryptris vault content uses the newer format version ${String(found)}; version ${String(supported)} is supported.`,
        action: NEWER_VERSION_ACTION,
      },
      // Sicherheitsaussage
      v1ReaderVersion: {
        message: (found: number) =>
          `The V1 reader does not accept vault content in format version ${String(found)}.`,
        action: FILE_UNCHANGED,
      },
      v1Invalid: { message: 'The V1 vault content is invalid.' },
      // Sicherheitsaussage
      needsMigration: {
        message: (found: number, target: number) =>
          `The vault content uses format version ${String(found)} and must be migrated to version ${String(target)} before normal use.`,
        action: FILE_UNCHANGED,
      },
      v2Invalid: { message: 'The V2 vault content is invalid.' },
      // Sicherheitsaussage
      noMigrationNeeded: {
        message: 'The V2 vault content does not need a migration from V1 to V2.',
        action: FILE_UNCHANGED,
      },
      keyRegistryDamaged: { message: 'The registry of vault keys is damaged.' },
      keyDamaged: { message: 'A stored vault key is damaged.' },
      unconfirmedFile: {
        message: 'The vault storage contains a file state that was not confirmed.',
      },
      strayFile: {
        message: 'The vault folder contains a file that belongs to no vault.',
        action: INTEGRITY_CHECK_ACTION,
      },
    },
    vault: {
      notFound: { message: 'The vault was not found.' },
      notFoundOrErased: {
        message: 'The vault was not found or has been cryptographically erased.',
      },
      idExists: { message: 'A vault with this technical ID already exists.' },
      lockAtLeastOne: { message: 'At least one vault must be locked.' },
      nameLength: {
        message: (max: number) =>
          `The vault name must be between 1 and ${number(max)} characters long.`,
      },
      colorInvalid: { message: 'The vault colour must be a valid hex colour.' },
      lastCannotBeDeleted: { message: 'The last vault cannot be deleted.' },
      nameExists: {
        message: 'A vault with this name already exists. Please choose another name.',
      },
    },
    entries: {
      notFound: { message: 'The entry was not found.' },
      invalidValues: { message: 'The entry contains invalid values.' },
      idExists: { message: 'An entry with this ID already exists.' },
      selectedNotFound: { message: 'A selected entry was not found.' },
      selectionInvalid: { message: 'The selection of entries is invalid.' },
      fieldNotFound: { message: 'The field was not found.' },
      addressNotFound: { message: 'The address was not found.' },
      fieldPathInvalid: { message: 'The field path is invalid.' },
      listInvalidated: { message: 'The entry list has become invalid in the meantime.' },
      listBatchSize: { message: 'The batch size of the entry list is invalid.' },
      alreadyInTrash: { message: 'The entry is already in the trash.' },
      noWifiData: { message: 'The entry contains no Wi-Fi data.' },
    },
    transfer: {
      sameVault: { message: 'The source and target vaults must be different.' },
      trashedEntries: {
        message: 'Entries in the trash cannot be transferred between vaults.',
      },
      attachmentMismatch: {
        message: 'The attachment metadata and the authenticated content do not match.',
      },
      stagingNotDirectory: { message: 'The transfer staging area is not a regular folder.' },
      stagingOutside: { message: 'The transfer staging area is outside the data folder.' },
      stagingLink: { message: 'The transfer staging area contains a link.' },
      stagingUnknownFile: { message: 'The transfer staging area contains an unknown file.' },
    },
    lifecycle: {
      rotationInterval: { message: 'The rotation interval is invalid.' },
      twoFactorStatus: { message: 'The local two-factor status is invalid.' },
      nextRotationDate: { message: 'The next rotation date is invalid.' },
      reminderDate: { message: 'The reminder date is invalid.' },
      timestamp: { message: 'A lifecycle timestamp is invalid.' },
      date: { message: 'A lifecycle date is invalid.' },
    },
    attachments: {
      missing: { message: 'The file of an attachment is missing.' },
      damaged: { message: 'An attachment is damaged.' },
      unnamedEntryAction: (vault: string) =>
        `Open the vault “${vault}” and start the backup again; Kryptris then names the entry. Or restore the attachment from a backup.`,
      namedEntryAction: (entry: string, vault: string) =>
        `Remove the attachment from “${entry}” in the vault “${vault}” or restore it from a backup.`,
      keyDamaged: { message: 'The attachment key is damaged.' },
      headerInvalid: { message: 'The attachment header is invalid.' },
      headerDamaged: { message: 'The attachment header is damaged.' },
      nonceInvalid: { message: 'The attachment nonce is invalid.' },
      incomplete: { message: 'The encrypted attachment is incomplete.' },
      chunkSize: { message: 'The attachment chunk size is invalid.' },
      regularFileOnly: { message: 'Only regular files can be chosen as attachments.' },
      fileTooLarge: { message: 'The file exceeds the permitted size limit.' },
      nameInvalid: { message: 'The attachment name is invalid.' },
      mediaTypeInvalid: { message: 'The media type of the attachment is invalid.' },
      grewWhileReading: { message: 'The file grew beyond the size limit while it was being read.' },
      targetIdNotNew: { message: 'The target attachment ID must be new.' },
      stagingPathNotAbsolute: { message: 'The staging path must be absolute.' },
      sourceAsStaging: { message: 'The source attachment must not be the staging target.' },
      reencryptedMismatch: {
        message: 'The re-encrypted attachment does not match its source.',
      },
      targetVaultKeyInvalid: { message: 'The key of the target vault is invalid.' },
      packageStagingNotOwned: {
        message: 'The package staging path does not belong to the Kryptris controller.',
      },
      stagingIsLive: { message: 'The staging path must not be a live attachment.' },
      packageAttachmentTooLarge: { message: 'The package attachment exceeds the size limit.' },
      timeInvalid: { message: 'The attachment time is invalid.' },
      packageAttachmentMismatch: {
        message: 'The encrypted package attachment does not match the verified content.',
      },
      previewLimit: { message: 'The preview limit is invalid.' },
      tooLargeForPreview: { message: 'The attachment is too large for a preview.' },
      metadataInvalid: { message: 'The attachment metadata is invalid.' },
      metadataContentMismatch: {
        message: 'The attachment metadata and the authenticated file content do not match.',
      },
      integrityInterval: { message: 'The interval of the integrity check is invalid.' },
      storageInvalidState: { message: 'The attachment storage is in an invalid state.' },
      referencedTwice: { message: 'An attachment is referenced more than once.' },
      unconfirmedFile: {
        message: 'The attachment storage contains a file state that was not confirmed.',
      },
      strayFile: {
        message: 'The attachment folder contains a file that belongs to no entry.',
        action: INTEGRITY_CHECK_ACTION,
      },
      packageStagingUnsafe: { message: 'The package staging folder is not safe.' },
      packageStagingReplaced: { message: 'The package staging folder has been replaced.' },
      stagedFileNotRegular: { message: 'The staged package attachment is not a regular file.' },
      stagedFileUnsafe: { message: 'The staged package attachment is not safe.' },
      stagedFileReplaced: { message: 'The staged package attachment has been replaced.' },
      tooManyChunks: { message: 'The attachment contains too many chunks.' },
      encryptedNotFound: { message: 'The encrypted attachment was not found.' },
      formatInvalid: { message: 'The attachment format is invalid.' },
      chunksOutOfOrder: { message: 'The attachment chunks are out of order or invalid.' },
      chunkLength: { message: 'An attachment chunk has an invalid length.' },
      footerDamaged: { message: 'The closing record of the attachment is damaged.' },
      footerInvalid: { message: 'The closing record of the attachment is invalid.' },
      // Sicherheitsaussage
      truncated: { message: 'The attachment has been truncated or altered.' },
      footerMissing: { message: 'The authenticated closing record of the attachment is missing.' },
      notFound: { message: 'The attachment was not found.' },
      unusableFound: { message: 'An attachment is damaged or missing.' },
      deletedEntry: { message: 'Nothing can be attached to a deleted entry.' },
      noSafePreview: { message: 'No safe preview is available for this attachment.' },
      typeContentMismatch: {
        message: 'The file type and the file content of the attachment do not match.',
      },
    },
    trash: {
      checkInterval: { message: 'The check interval of the trash is invalid.' },
      retention: { message: 'The retention period of the trash is invalid.' },
      checkCancelled: { message: 'The trash check was cancelled.' },
    },
    templates: {
      notFound: { message: 'The template was not found.' },
      dataMismatch: { message: 'The initial data does not match the entry type of the template.' },
      nameLength: {
        message: (max: number) =>
          `The template name must be between 1 and ${number(max)} characters long.`,
      },
      typeInvalid: { message: 'The entry type of the template is invalid.' },
      tooManyFields: {
        message: (max: number) =>
          plural(max, {
            one: `A template can contain at most ${number(max)} field.`,
            other: `A template can contain at most ${number(max)} fields.`,
          }),
      },
      fieldLabelInvalid: { message: 'A field label is invalid.' },
      fieldLabelsNotUnique: { message: 'Field labels must be unique.' },
      toggleDefaultMissing: {
        message: (label: string) => `The field “${label}” needs an on/off default value.`,
      },
      numberDefaultMissing: {
        message: (label: string) => `The field “${label}” needs a numeric default value.`,
      },
      defaultInvalid: {
        message: (label: string) => `The default value for “${label}” is invalid.`,
      },
      damaged: { message: 'The saved templates are damaged.' },
    },
    savedViews: {
      nameInvalid: { message: 'The view name is invalid.' },
      notFound: { message: 'The saved view was not found.' },
      nameExists: { message: 'A view with this name already exists.' },
      orderMismatch: { message: 'The order does not match the saved views.' },
      damaged: { message: 'The saved views are damaged.' },
      loadFailed: { message: 'The saved view could not be loaded.' },
    },
    tags: {
      nameInvalid: { message: 'The tag name is invalid.' },
      notFound: { message: 'The tag was not found.' },
      targetExists: { message: 'The target tag already exists. Use Merge.' },
      selectionInvalid: { message: 'The selection of tags is invalid.' },
      someNotFound: { message: 'At least one tag was not found.' },
    },
    batch: {
      vaultMismatch: { message: 'The batch action and the vault do not match.' },
      selectionInvalid: { message: 'The batch selection is invalid.' },
      crossVault: {
        message: 'Copying and moving between vaults is handled by the separate transfer service.',
      },
      folderNotFound: { message: 'The target folder was not found.' },
      alreadyTrashed: {
        message: 'Entries that are already deleted cannot be moved to the trash again.',
      },
      trashedRestoreOrPurge: {
        message: 'Entries in the trash can only be restored or permanently deleted.',
      },
      trashOnly: { message: 'This action only applies to entries in the trash.' },
      countMismatch: { message: 'The confirmed number does not match the selection.' },
    },
    duplicates: {
      foreignFolder: { message: 'A folder from another vault cannot be carried over directly.' },
      comparisonStartFailed: { message: 'The protected duplicate comparison could not start.' },
      comparisonInactive: { message: 'The duplicate comparison is no longer active.' },
      referenceRepeated: { message: 'An entry reference was passed more than once.' },
      fieldDecisionInvalid: { message: 'A field choice is invalid for this entry type.' },
      fieldDecisionRepeated: { message: 'A field choice was given more than once.' },
      collectionDecisionInvalid: { message: 'A collection choice is invalid for this entry type.' },
      collectionDecisionRepeated: { message: 'A collection choice was given more than once.' },
      fieldMappingMismatch: {
        message: 'A field mapping of the merge does not match the entry type.',
      },
      customFieldIdCollision: {
        message: 'An ID collision between custom fields needs a new target ID.',
      },
      customFieldTargetIdTaken: { message: 'A target ID for custom fields is already in use.' },
      addressIdCollision: { message: 'An ID collision between addresses needs a new target ID.' },
      addressTargetIdTaken: { message: 'A target ID for addresses is already in use.' },
      attachmentNeedsReservedId: {
        message: 'An attachment that is carried over needs a new target ID reserved beforehand.',
      },
      attachmentTargetIdTaken: { message: 'A target ID for attachments is already in use.' },
      replacementConflict: {
        message: 'An ID replacement was given more than once or contradicts another.',
      },
      replacementForeign: {
        message: 'At least one ID replacement does not belong to the chosen merge.',
      },
      verifiedAttachmentUnionOnly: {
        message: 'Verified duplicate attachments are only allowed when both are combined.',
      },
      verifiedAttachmentRepeated: {
        message: 'A verified duplicate attachment was given more than once.',
      },
      verifiedAttachmentMismatch: {
        message: 'A verified duplicate attachment does not match the metadata.',
      },
      comparisonValueInvalid: { message: 'A protected comparison value is invalid.' },
      mergeWithItself: { message: 'An entry cannot be merged with itself.' },
      mergeSameTypeOnly: { message: 'Only entries of the same type can be merged.' },
      mergeTrashed: { message: 'Entries in the trash cannot be merged.' },
      ambiguousId: {
        message: (collection: MergeCollection) =>
          `${MERGE_COLLECTION_NAMES[collection]} contain an ambiguous ID.`,
      },
      localIdInvalid: { message: 'A local ID is invalid.' },
      mergeTime: { message: 'The merge time is invalid.' },
      candidateLimit: { message: 'The candidate limit is invalid.' },
      scanCancelled: { message: 'The duplicate scan was cancelled.' },
      attachmentGone: { message: 'The attachment to be carried over no longer exists.' },
      reencryptedMismatch: {
        message: 'The re-encrypted attachment does not match its metadata.',
      },
      mergeIntoItself: { message: 'An entry cannot be merged with itself.' },
      referenceInvalid: { message: 'A duplicate reference is invalid.' },
      attachmentShared: {
        message: 'An attachment is referenced by several entries in the same vault.',
      },
      stagingNotDirectory: { message: 'The duplicate staging area is not a regular folder.' },
      stagingOutside: { message: 'The duplicate staging area is outside the data folder.' },
      stagingLink: { message: 'The duplicate staging area contains a link.' },
      stagingUnknownFile: { message: 'The duplicate staging area contains an unknown file.' },
      changedSincePreview: { message: 'The duplicate has changed since the preview.' },
      mergeEntryGone: { message: 'An entry of the merge no longer exists.' },
      preparedAttachmentMissing: {
        message: 'A prepared attachment is missing from the merge plan.',
      },
      mergeAttachmentMissing: { message: 'An attachment of the merge is missing.' },
      entryChanged: { message: 'The entry has changed since the duplicate check.' },
      previewStale: { message: 'The duplicate preview is no longer current.' },
      selectedFieldInvalid: { message: 'A selected duplicate field is invalid.' },
      selectedCollectionInvalid: { message: 'A selected duplicate collection is invalid.' },
      candidateStale: {
        message: 'A duplicate candidate no longer belongs to the checked revision.',
      },
    },
    dataQuality: {
      findingGone: { message: 'The finding no longer exists in the current revision.' },
      findingStale: { message: 'The finding does not refer to the current revision.' },
      fixCodeMismatch: { message: 'The fix code does not match the current finding.' },
      notFixable: { message: 'No safe automatic fix is allowed for this finding.' },
      documentInvalid: { message: 'The vault document is invalid.' },
      batchSize: { message: 'The batch size is invalid.' },
      attachmentResultInvalid: {
        message: 'The authenticated check result of an attachment is invalid.',
      },
      revisionStale: { message: 'The referenced revision is no longer current.' },
      attachmentResultStale: {
        message: 'A technical check result of an attachment is no longer current.',
      },
      snapshotsInvalid: { message: 'The data quality snapshots are invalid.' },
      attachmentIdsNotUnique: { message: 'Attachment IDs are not unique.' },
      entryIdsNotUnique: { message: 'Entry IDs are not unique.' },
      entryNotInDocument: { message: 'The entry does not belong to the vault document.' },
      savedViewIdsNotUnique: { message: 'Saved view IDs are not unique.' },
      changeTime: { message: 'The time of the change is invalid.' },
      planInconsistent: { message: 'The data quality fix plan is inconsistent.' },
      planStale: { message: 'The data quality fix plan is no longer current.' },
      findingNotFound: {
        message: 'The data quality finding was not found. Please check the vault again.',
      },
      previewExpired: {
        message: 'The fix preview has expired. Please create a new preview.',
      },
    },
    check: {
      time: { message: 'The time of the check is invalid.' },
    },
    securityCheck: {
      batchSize: { message: 'The batch size of the security check is invalid.' },
      oldPasswordPeriod: { message: 'The period for old passwords is invalid.' },
    },
    securityCenter: {
      integrityStatusInvalid: { message: 'The technical integrity status is invalid.' },
      integrityStatusDamaged: { message: 'The stored technical integrity status is damaged.' },
      assessmentTime: { message: 'The time of the security assessment is invalid.' },
      findingCount: { message: 'The number of data quality findings is invalid.' },
      dataChanged: {
        message: 'The security data changed during the local assessment.',
      },
    },
    report: {
      time: { message: 'The time of the report is invalid.' },
      oldestCount: { message: 'The number of oldest entries is invalid.' },
    },
    folders: {
      nameExists: { message: 'A folder with this name already exists.' },
      notFound: { message: 'The folder was not found.' },
    },
    backup: {
      localPathRequired: { message: 'Automatic backups need a local, absolute Windows path.' },
      confirmationExpired: { message: 'The confirmation has expired. Create the backup again.' },
      folderNotChosen: {
        message:
          'The backup folder must have been chosen in the Windows folder dialog just before.',
      },
      lastRunDamaged: { message: 'The stored time of the automatic backup is damaged.' },
      keyWrapDamaged: { message: 'A key wrap in the backup is damaged.' },
      accessHeaderInvalid: { message: 'The technical access header of the backup is invalid.' },
      argon2Invalid: { message: 'The Argon2id parameters in the backup are invalid.' },
      recoveryAccessInvalid: {
        message: 'The recovery key access in the backup is invalid.',
      },
      formatInvalid: { message: 'The backup format is invalid.' },
      headerInvalid: { message: 'The backup header is invalid.' },
      headerDamaged: { message: 'The backup header is damaged.' },
      manifestInvalid: { message: 'The backup manifest is invalid.' },
      manifestDamaged: { message: 'The backup manifest is damaged.' },
      manifestEntryInvalid: { message: 'An entry of the backup manifest is invalid.' },
      manifestNotAtEnd: { message: 'The backup manifest is not at the end of the file.' },
      manifestMismatch: { message: 'The backup manifest does not match the files.' },
      fileIncomplete: { message: 'The backup file is incomplete.' },
      fileNotFound: { message: 'The backup file was not found.' },
      targetExists: { message: 'A backup file already exists at the destination.' },
      profileHeaderMissing: { message: 'The profile header is missing from the backup.' },
      profileManifestMismatch: {
        message: 'The profile header and the backup manifest do not match.',
      },
      snapshotEmpty: { message: 'A migration snapshot must not be empty.' },
      snapshotDuplicatePaths: { message: 'The migration snapshot contains duplicate paths.' },
      hashBindingForeignPath: {
        message: 'The hash binding of the migration contains a path that does not belong to it.',
      },
      migrationSourceChanged: {
        message: (relativePath: string) =>
          `The migration source ${relativePath} was changed before the snapshot.`,
      },
      fileReplacedBeforeReading: {
        message: 'A Kryptris file was replaced before the backup read it.',
      },
      fileChangedDuringBackup: {
        message: 'A Kryptris file was changed during the backup. Create the backup again.',
      },
      // Sicherheitsaussage
      dataChangedNotReplaced: {
        message: 'The Kryptris data was changed during the backup. The backup was not replaced.',
      },
      fileReplacedBeforeCheck: {
        message: 'A Kryptris file was replaced before the backup check.',
      },
      fileChangedDuringCheck: { message: 'A Kryptris file was changed during the backup check.' },
      attachmentsUnconfirmed: {
        message: 'The attachment storage contains a file state that was not confirmed.',
      },
      managedFolderUnconfirmed: {
        message: 'A managed Kryptris data folder contains a file state that was not confirmed.',
      },
      sourceNotRegular: { message: 'A Kryptris file to back up is not a regular file.' },
      // Sicherheitsaussage
      notVerifiedBeforeCommit: {
        message: 'The backup was not fully verified before the commit.',
      },
      checkTimeInvalid: { message: 'The time of the backup check is invalid.' },
      rotationInvalid: { message: 'The backup rotation is invalid.' },
      // Sicherheitsaussage
      semanticCheckFailed: { message: 'The backup did not pass the check of its content.' },
      // Sicherheitsaussage
      noRecoveryAccess: { message: 'This backup cannot be opened with a recovery key.' },
      // Sicherheitsaussage
      unlockFailed: { message: 'The backup could not be unlocked.' },
      recordsSwapped: { message: 'The records of the backup are in the wrong order.' },
      recordTooLarge: { message: 'A backup record is too large.' },
      tooManyRecords: { message: 'The backup contains too many records.' },
      fileRecordNotClosed: { message: 'A file record in the backup was not closed.' },
      fileStartDamaged: { message: 'The start record of a file in the backup is damaged.' },
      fileStartInvalid: { message: 'The start record of a file in the backup is invalid.' },
      duplicatePaths: { message: 'The backup contains duplicate file paths.' },
      chunkWithoutFile: { message: 'A data chunk in the backup belongs to no file.' },
      fileLargerThanAnnounced: { message: 'A file in the backup is larger than announced.' },
      fileEndWithoutFile: { message: 'The end record of a file in the backup belongs to no file.' },
      fileEndDamaged: { message: 'The end record of a file in the backup is damaged.' },
      fileIncompleteOrChanged: {
        message: 'A file in the backup is incomplete or has been changed.',
      },
      endRecordMissing: { message: 'The authenticated closing record of the backup is missing.' },
      pathNotAllowed: { message: 'The backup contains a file path that is not allowed.' },
    },
    restore: {
      // Sicherheitsaussage
      dryRunWriteForbidden: {
        message: 'A restore dry run must not change any files in the staging area.',
      },
      dryRunRunning: {
        message: 'A restore dry run is already running. Wait for it to finish or cancel it.',
      },
      dryRunCancelled: { message: 'The restore dry run was cancelled.' },
      // Sicherheitsaussage
      targetHasData: {
        message:
          'The destination already contains data. A verified backup replaces it only after explicit confirmation.',
      },
      // Sicherheitsaussage
      rollbackAndCleanupFound: {
        message:
          'While cleaning up after an interrupted restore, Kryptris found both rollback and clean-up data. Both are left untouched.',
      },
      // Sicherheitsaussage
      targetAndRollbackFound: {
        message:
          'While cleaning up after an interrupted restore, Kryptris found both an unverified new state and a rollback. Both states are left untouched.',
      },
      stateChanged: { message: 'The state of the restore was changed during the check.' },
      cleanupPending: { message: 'The clean-up after a restore is not finished yet.' },
      workspaceUnresolvable: {
        message: 'The working area for the restore dry run cannot be resolved.',
      },
      // Sicherheitsaussage
      workspaceInsideProfile: {
        message: 'The working area for the restore dry run must not be inside the active profile.',
      },
      workspaceUnavailable: {
        message: 'The working area for the restore dry run is not safely available.',
      },
      workspaceNotCreated: { message: 'The restore dry run could not create a safe working area.' },
      unexpectedOutputPath: {
        message: 'The restore dry run already contains an unexpected output path.',
      },
      outputPathChanged: { message: 'An output path of the restore was changed during the check.' },
      noProfileHeader: { message: 'The restore dry run contains no profile header.' },
      profileHeaderUnsafe: { message: 'The profile header in the restore dry run is unsafe.' },
      profileHeaderChanged: {
        message: 'The profile header in the restore dry run has been changed.',
      },
      directoryLink: {
        message: 'The restore dry run contains a folder link, which is not allowed.',
      },
      directoryOutside: {
        message: 'The restore dry run contains a folder outside its working area.',
      },
      workspaceChanged: {
        message: 'The temporary working area of the restore was changed during the check.',
      },
      unsafeWorkspaceItem: {
        message: 'The restore dry run contains an unsafe item in its working area.',
      },
      workspaceItemOutsideStaging: {
        message:
          'The restore dry run contains an item of its working area outside the staging area.',
      },
      workspaceInvalid: { message: 'The temporary working area of the restore is invalid.' },
      rootReplace: { message: 'The root folder must not be replaced.' },
      pathsNotLocal: { message: 'Restore paths must be local folders without symbolic links.' },
    },
    backupHealth: {
      dataInvalid: { message: 'The backup status data is invalid.' },
      lastFailureInvalid: { message: 'The last backup error is invalid.' },
      lastBackupTimeInvalid: { message: 'The time of the last backup is invalid.' },
      lastCheckTimeInvalid: { message: 'The time of the last check is invalid.' },
      backupTimeInvalid: { message: 'The time of the backup is invalid.' },
      failureTimeInvalid: { message: 'The time of the error is invalid.' },
      checkTimeInvalid: { message: 'The time of the check is invalid.' },
    },
    export: {
      // Sicherheitsaussage
      privateKeyConfirmation: { message: 'The export confirmation does not match.' },
      privateKeyNotFound: { message: 'The private key was not found.' },
      // Sicherheitsaussage
      cleartextNotConfirmed: { message: 'The unencrypted export was not fully confirmed.' },
      formatUnsupported: { message: 'This unencrypted export format is not supported.' },
    },
    import: {
      formatNotRecognised: { message: 'The import format was not recognised.' },
      previewExpired: { message: 'The import preview has expired.' },
      targetMismatch: { message: 'The import preview and the target vault do not match.' },
      entryExists: { message: 'An entry to be imported already exists.' },
      entryInvalid: {
        message: 'An entry from the import file is invalid. Please reload the preview.',
      },
      previewCancelled: { message: 'The import preview was cancelled.' },
      columnsNotDocumented: {
        message: 'The import file does not have the expected, documented column structure.',
      },
      protonCsvColumns: {
        message: 'The import file does not have the columns of a Proton Pass CSV export.',
        action: 'Export your data from Proton Pass as a CSV file, or choose the matching format.',
      },
      tooManyRecords: { message: 'The import file contains too many records.' },
      jsonInvalid: {
        message: 'The JSON import file is invalid.',
        action: 'Choose the format the file was exported in (for example CSV) and try again.',
      },
      notBitwarden: { message: 'The file is not a supported Bitwarden export.' },
      bitwardenEncrypted: {
        message: 'Encrypted Bitwarden exports must be unlocked in Bitwarden before the import.',
      },
      notProton: { message: 'The file is not a Proton Pass export.' },
      protonEmpty: { message: 'The Proton Pass export contains no entries.' },
      noEntryList: { message: 'The JSON file contains no list of entries.' },
      fileTooLarge: {
        message: (megabytes: number) => `The import file is larger than ${number(megabytes)} MB.`,
      },
      mappingInvalid: { message: 'The import column mapping is invalid.' },
    },
    integrity: {
      dataChanged: { message: 'The local data changed during the integrity check.' },
      reportExpired: {
        message: 'The redacted integrity report has expired. Please run the check again.',
      },
      timestampInvalid: { message: 'The time of the integrity check is invalid.' },
    },
    breach: {
      notSetUp: { message: 'No list has been set up for the local breach check yet.' },
      listMissing: { message: 'The local breach list is missing and must be imported again.' },
      listDamaged: { message: 'The local breach list is damaged and must be replaced.' },
      vaultChanged: { message: 'The vault data changed during the breach check.' },
      listReplaced: { message: 'The local breach list was replaced during the check.' },
      findingStale: { message: 'A breach finding refers to an outdated vault revision.' },
      manifestDamaged: { message: 'The protected metadata of the local breach list is damaged.' },
      manifestInvalid: { message: 'The metadata of the breach list is invalid.' },
    },
    staging: {
      unsafeItem: { message: 'The internal staging folder contains an unsafe item.' },
      unsafe: { message: 'The internal staging folder is not safe.' },
      changed: {
        message: 'The internal staging folder changed while the package was being processed.',
      },
      unavailable: { message: 'The internal staging folder is not safely available.' },
      notDirectory: { message: 'The internal staging folder is not a regular folder.' },
    },
    vaultPackage: {
      stagingCleanupFailed: { message: 'The package staging area could not be fully cleaned up.' },
      importIncomplete: { message: 'The vault package import was not completed.' },
      stagingUnsafe: { message: 'The internal staging folder for vault packages is not safe.' },
      stagingUnsafeItem: {
        message: 'The internal staging folder for vault packages contains an unsafe item.',
      },
      stagingInvalid: { message: 'The internal staging folder for vault packages is invalid.' },
      stagingChanged: {
        message:
          'The internal staging folder for vault packages changed while the package was being processed.',
      },
      stagingChangedDuringCleanup: {
        message: 'The internal staging folder for vault packages changed during the clean-up.',
      },
      targetUnsafe: { message: 'The package staging target is not safe.' },
      targetUndetermined: { message: 'The package staging target could not be determined.' },
      targetUnsafeItem: { message: 'The package staging target contains an unsafe item.' },
      targetInvalid: { message: 'The package staging target is invalid.' },
      targetChanged: {
        message: 'The package staging target changed while the package was being processed.',
      },
      targetChangedDuringCleanup: {
        message: 'The package staging target changed during the clean-up.',
      },
      attachmentIdInvalid: { message: 'The ID of the package attachment is invalid.' },
      attachmentPathInvalid: { message: 'The path of the package attachment is invalid.' },
      encryptedNotCreated: { message: 'The encrypted package attachment was not created.' },
      encryptedUnsafe: { message: 'The encrypted package attachment is not safe.' },
      encryptedReplaced: { message: 'The encrypted package attachment has been replaced.' },
      encryptedReplacedBeforeImport: {
        message: 'The encrypted package attachment was replaced before the import.',
      },
      encryptedReplacedDuringCleanup: {
        message: 'The encrypted package attachment was replaced during the clean-up.',
      },
      attachmentEncryptFailed: {
        message: 'A package attachment could not be encrypted with the verified metadata.',
      },
      previewExpired: {
        message: 'The vault package preview has expired. Please choose the package again.',
      },
      notFound: { message: 'The vault package was not found.' },
      notRegularFile: { message: 'The vault package is not a regular file.' },
      changedSincePreview: {
        message: 'The vault package has changed since the preview. Please check it again.',
      },
      importDiscarded: { message: 'The prepared vault import has already been discarded.' },
      vaultContentInvalid: { message: 'The vault content in the package is invalid.' },
      vaultContentTooLarge: { message: 'The vault content in the package is too large.' },
      vaultContentMisplaced: { message: 'The vault content is in an invalid position.' },
      keyEnvelopeInvalid: { message: 'The key envelope of the package is invalid.' },
      incomplete: { message: 'The vault package is incomplete.' },
      attachmentLimitInvalid: { message: 'The attachment limit of the package is invalid.' },
      exportFailed: {
        message: 'The vault package could not be exported.',
        action: TRY_ACTION_AGAIN,
      },
      inspectFailed: {
        message: 'The vault package could not be checked.',
        action: TRY_ACTION_AGAIN,
      },
      prepareFailed: {
        message: 'The vault package could not be prepared.',
        action: TRY_ACTION_AGAIN,
      },
      targetNeedsNewId: { message: 'The target vault must get a new technical ID.' },
      targetNameExists: { message: 'A vault with the chosen target name already exists.' },
      generatedHeaderInvalid: { message: 'The generated package header is invalid.' },
      vaultTooLarge: { message: 'The vault is too large for a portable package.' },
      attachmentMetadataMismatch: { message: 'An attachment does not match its metadata.' },
      generatedIncomplete: { message: 'The generated vault package is incomplete.' },
      saltInvalid: { message: 'The KDF salt of the package is invalid.' },
      nonceInvalid: { message: 'The nonce of the package is invalid.' },
      kdfInvalid: { message: 'The KDF parameters of the package are invalid.' },
      // Sicherheitsaussage
      passwordWrong: { message: 'The export password is incorrect.' },
      recordsInvalid: { message: 'The records of the package are in the wrong order or invalid.' },
      recordTooLarge: { message: 'A package record is too large.' },
      tooManyRecords: { message: 'The vault package contains too many records.' },
      attachmentStartMisplaced: {
        message: 'The start record of an attachment is in an invalid position.',
      },
      attachmentStartInvalid: { message: 'The start record of the attachment is invalid.' },
      duplicateAttachmentIds: { message: 'The package contains duplicate attachment IDs.' },
      attachmentsOverTotalLimit: {
        message: 'The attachments of this vault package exceed the supported total limit.',
      },
      chunkWithoutAttachment: { message: 'An attachment chunk belongs to no attachment.' },
      attachmentLargerThanAnnounced: { message: 'An attachment is larger than announced.' },
      attachmentEndWithoutAttachment: {
        message: 'A closing record of an attachment belongs to no attachment.',
      },
      attachmentEndMismatch: { message: 'An attachment does not match its closing record.' },
      manifestNotAtEnd: { message: 'The package manifest is not at the end of the file.' },
      manifestInvalid: { message: 'The package manifest is invalid.' },
      manifestDuplicateAttachmentIds: {
        message: 'The package manifest contains duplicate attachment IDs.',
      },
      manifestValueInvalid: { message: 'A value in the package manifest is invalid.' },
      attachmentManifestValueInvalid: {
        message: 'An attachment value in the package manifest is invalid.',
      },
      manifestMismatch: { message: 'The package manifest does not match the data.' },
      endRecordMissing: { message: 'The authenticated closing record of the package is missing.' },
      notAPackage: { message: 'The file is not a Kryptris vault package.' },
      noPackageFormat: {
        message: 'The file does not have the format of a Kryptris vault package.',
      },
      headerInvalid: { message: 'The package header is invalid.' },
      headerDamaged: { message: 'The package header is damaged.' },
      newerVersion: {
        message: (found: number) =>
          `The vault package uses the newer format version ${String(found)}.`,
      },
      formatUnsupported: { message: 'The vault package format is not supported.' },
      timestampInvalid: { message: 'The time of the package is invalid.' },
      attachmentIdMismatch: { message: 'The attachment ID does not match the metadata.' },
      attachmentSizeInvalid: { message: 'The size of the attachment is invalid.' },
      attachmentMetadataInvalid: { message: 'The attachment metadata of the package is invalid.' },
      attachmentOverLimit: { message: 'An attachment in the package exceeds the supported limit.' },
      attachmentTimeInvalid: { message: 'The time of the attachment is invalid.' },
      attachmentDataWithoutAttachments: {
        message: 'A package without attachments contains attachment data.',
      },
      attachmentReferencesWithoutAttachments: {
        message: 'A package without attachments contains references to attachments.',
      },
      attachmentReferencesMismatch: {
        message: 'The attachment data of the package and the references in the vault do not match.',
      },
      duplicateFolderIds: { message: 'The vault in the package contains duplicate folder IDs.' },
      duplicateEntryIds: { message: 'The vault in the package contains duplicate entry IDs.' },
      entryForeign: {
        message: 'An entry in the package does not belong to the vault it contains.',
      },
      entryUnknownFolder: { message: 'An entry in the package refers to an unknown folder.' },
      packageAttachmentContradictory: {
        message: 'An attachment in the package has contradictory metadata.',
      },
      packageAttachmentReferencedTwice: {
        message: 'An attachment in the package is referenced more than once.',
      },
      attachmentContradictory: { message: 'An attachment has contradictory metadata.' },
      attachmentReferencedTwice: { message: 'An attachment is referenced more than once.' },
      attachmentMappingMissing: { message: 'The mapping of the attachments is missing.' },
      targetPathInvalid: { message: 'The destination path of the vault package is invalid.' },
      extensionRequired: {
        message: (extension: string) => `The vault package must have the extension ${extension}.`,
      },
      targetNotFile: { message: 'The destination of the vault package is not a regular file.' },
      targetExists: { message: 'A vault package already exists at the destination.' },
      pathInvalid: { message: 'The path of the vault package is invalid.' },
      replacedBeforeReading: { message: 'The vault package was replaced before it was read.' },
      attachmentSelectionInvalid: {
        message: 'The selection of attachments for the vault package is invalid.',
      },
      existingNamesInvalid: { message: 'The existing vault names are invalid.' },
      passwordLength: {
        message: (max: number) =>
          `The export password must be between 1 and ${number(max)} characters long.`,
      },
      targetNameInvalid: { message: 'The name of the target vault is invalid.' },
      targetNameLength: {
        message: (max: number) =>
          `The name of the target vault must be between 1 and ${number(max)} characters long.`,
      },
      packageIdInvalid: { message: 'The generated package ID is invalid.' },
      idNotGenerated: { message: 'A new technical ID could not be generated.' },
      idNotMapped: {
        message: (label: IdentifierLabel) => `The ${IDENTIFIER_LABELS[label]} could not be mapped.`,
      },
    },
    settings: {
      damaged: { message: 'The saved settings are damaged.' },
    },
    formatVersion: {
      invalid: {
        message: (format: FormatName) =>
          `The format version of the ${FORMAT_NAMES[format]} is invalid.`,
      },
      // Sicherheitsaussage
      newer: {
        message: (format: FormatName, found: number, supported: number) =>
          `The ${FORMAT_NAMES[format]} uses the newer format version ${String(found)}; version ${String(supported)} is supported.`,
        action: NEWER_VERSION_ACTION,
      },
      // Sicherheitsaussage
      noMigrationPath: {
        message: (format: FormatName, found: number) =>
          `The ${FORMAT_NAMES[format]} uses format version ${String(found)}, for which no lossless migration path is registered.`,
        action: `${FILE_UNCHANGED} Provide a compatible version of Kryptris or a valid backup.`,
      },
    },
    migration: {
      formatVersionInvalid: {
        message: (format: FormatName) =>
          `The format version of the ${FORMAT_NAMES[format]} is invalid.`,
      },
      currentVersionInvalid: { message: 'The current format version is invalid.' },
      sourceVersionInvalid: { message: 'The source version is invalid.' },
      targetVersionInvalid: { message: 'The target version is invalid.' },
      stepNotSingle: {
        message: (format: FormatName) =>
          `${capitalise(FORMAT_NAMES[format])}: each migration must move exactly one format version forward.`,
      },
      chainContradictory: {
        message: (format: FormatName) =>
          `${capitalise(FORMAT_NAMES[format])}: the registered migration chain is contradictory.`,
      },
      stepWrongVersion: {
        message: (format: FormatName, from: number, to: number, actual: number) =>
          `${capitalise(FORMAT_NAMES[format])}: migration ${String(from)}→${String(to)} produced format version ${String(actual)}.`,
      },
      multipleAdapters: {
        message: (relativePath: string) =>
          `Several migration adapters are registered for ${relativePath}.`,
      },
      multipleEmbeddedAdapters: {
        message: (relativePath: string) =>
          `Several embedded migration adapters are registered for ${relativePath}.`,
      },
      dataChangedDuringPreparation: {
        message: 'Stored data was changed while the migration was being prepared.',
      },
      noChange: { message: 'A planned migration did not change anything.' },
      embeddedAdapterIncomplete: { message: 'The embedded migration adapter is incomplete.' },
      embeddedDataChanged: {
        message: 'Embedded data was changed while the migration was being prepared.',
      },
      embeddedNoChange: { message: 'A planned embedded migration did not change anything.' },
      // Sicherheitsaussage
      needsUnlockedProfile: {
        message: 'A data migration that writes needs a fully unlocked profile.',
      },
      incompleteExists: { message: 'An incomplete migration already exists.' },
      rollbackNotExact: {
        message: 'A rollback file of the migration was not written byte for byte.',
      },
      transactionDirectoryUnsafe: {
        message: 'The transaction folder of the migration is not a regular folder.',
      },
      journalNotFile: { message: 'The migration journal is not a regular file.' },
      terminalNotFile: { message: 'The completion record of the migration is not a regular file.' },
      rollbackChanged: {
        message: (relativePath: string) =>
          `The rollback file for ${relativePath} is incomplete or has been changed.`,
      },
      rollbackChangedDuringRecovery: {
        message: (relativePath: string) =>
          `The rollback file for ${relativePath} was changed while the migration was being undone.`,
      },
      recoveryNotExact: {
        message: (relativePath: string) =>
          `The restored state of ${relativePath} does not match byte for byte.`,
      },
      recoveryNotConfirmed: {
        message: (relativePath: string) =>
          `The restored state of ${relativePath} could not be confirmed.`,
      },
      outcomeIncomplete: {
        message: (outcome: TransactionOutcome, relativePath: string) =>
          `The ${TRANSACTION_OUTCOME_NAMES[outcome]} for ${relativePath} is incomplete.`,
      },
      journalDamaged: { message: 'The migration journal is damaged.' },
      journalInvalid: { message: 'The migration journal is invalid.' },
      journalEntryInvalid: { message: 'An entry of the migration journal is invalid.' },
      journalDuplicates: { message: 'The migration journal contains duplicate entries.' },
      terminalDamaged: { message: 'The completion record of the migration is damaged.' },
      terminalInvalid: { message: 'The completion record of the migration is invalid.' },
      terminalMismatch: {
        message: 'The completion record of the migration does not belong to the existing journal.',
      },
      journalUnsafePath: { message: 'The migration journal contains an unsafe path.' },
      pathOutside: { message: 'The migration path is outside the data folder.' },
      sourceChanged: {
        message: (relativePath: string) =>
          `The migration source ${relativePath} was changed before the commit.`,
      },
      snapshotOutside: { message: 'The migration snapshot is outside the data folder.' },
      snapshotNotFound: { message: 'The migration snapshot was not found.' },
      snapshotNotFile: { message: 'The migration snapshot is not a regular file.' },
      notRegularFile: {
        message: (relativePath: string) => `${relativePath} is not a regular Kryptris file.`,
      },
      symbolicLink: {
        message: (relativePath: string) =>
          `${relativePath} is a symbolic link, which is not allowed.`,
      },
      adapterIdsNotUnique: { message: 'Migration adapters need unique IDs.' },
      embeddedAdapterChecksMissing: {
        message:
          'Embedded migration adapters that write need a byte check and a validation of the result.',
      },
      vaultPathInvalid: { message: 'The migration path of the vault is invalid.' },
      profileFormatInvalid: { message: 'The format of the local profile is invalid.' },
      containerFormatInvalid: { message: 'The format of the encrypted container is invalid.' },
      profileVersionInvalid: { message: 'The format version of the profile is invalid.' },
      containerVersionInvalid: { message: 'The format version of the container is invalid.' },
      attachmentVersionInvalid: { message: 'The format version of the attachment is invalid.' },
      snapshotFileNotRegular: { message: 'The snapshot contains a file that is not regular.' },
      snapshotFileChanged: { message: 'A snapshot file changed while it was being checked.' },
      fileIncomplete: { message: 'The stored file is incomplete.' },
    },
    fileTransaction: {
      // Sicherheitsaussage
      rollbackFailed: {
        message: 'The file transaction failed and could not be fully undone.',
        action: `Kryptris has been locked. ${CLOSE_LOCKING_PROGRAMS}, then unlock Kryptris again.`,
      },
      changeCount: {
        message: (max: number) => `A file transaction needs between 1 and ${number(max)} changes.`,
      },
      duplicatePath: {
        message: (relativePath: string) =>
          `The file transaction contains the path ${relativePath} more than once.`,
      },
      contentsNotBuffer: { message: 'The content to write must be a byte buffer.' },
      unknownAction: { message: 'The file transaction contains an unknown action.' },
      incompleteExists: { message: 'An incomplete file transaction already exists.' },
      rollbackNotExact: {
        message: (relativePath: string) =>
          `The rollback file for ${relativePath} was not created byte for byte.`,
      },
      newStateIncomplete: {
        message: (relativePath: string) => `The new state of ${relativePath} is incomplete.`,
      },
      directoryUnsafe: { message: 'The technical transaction folder is not a regular folder.' },
      rollbackChanged: {
        message: (relativePath: string) =>
          `The rollback file for ${relativePath} is incomplete or has been changed.`,
      },
      recoveryNotExact: {
        message: (relativePath: string) =>
          `The restored state of ${relativePath} does not match byte for byte.`,
      },
      outcomeIncomplete: {
        message: (outcome: TransactionOutcome, relativePath: string) =>
          `The ${TRANSACTION_OUTCOME_NAMES[outcome]} for ${relativePath} is incomplete.`,
      },
      journalDamaged: { message: 'The technical transaction journal is damaged.' },
      journalInvalid: { message: 'The technical transaction journal is invalid.' },
      journalEntryInvalid: { message: 'A technical journal entry is invalid.' },
      journalEntryContradictory: { message: 'A technical journal entry contradicts itself.' },
      journalDirectoryInvalid: { message: 'The journal contains an invalid folder.' },
      journalDirectoryUnexpected: {
        message: 'The journal contains an unexpected folder to clean up.',
      },
      markerDamaged: { message: 'The technical commit marker is damaged.' },
      markerInvalid: { message: 'The technical commit marker is invalid.' },
      markerMismatch: {
        message: 'The technical commit marker does not belong to the existing journal.',
      },
      unsafePath: { message: 'The file transaction contains an unsafe path.' },
      preparedSourceNotAbsolute: {
        message: 'The prepared source of the transaction must have an absolute file path.',
      },
      expectedVersionInvalid: { message: 'The expected version of the file is invalid.' },
      notExpectedGeneration: {
        message: (relativePath: string) =>
          `The file ${relativePath} no longer matches the expected generation.`,
      },
      changedDuringTransaction: {
        message: (relativePath: string) =>
          `The file ${relativePath} was changed during the transaction.`,
      },
      dataFolderMissing: { message: 'The data folder for the file transaction is missing.' },
      dataFolderNotDirectory: { message: 'The data folder is not a regular folder.' },
      fileMissing: { message: (relativePath: string) => `The file ${relativePath} is missing.` },
      pathHasLink: {
        message: (relativePath: string) => `The path ${relativePath} contains a link.`,
      },
      pathNotRegular: {
        message: (relativePath: string) =>
          `The path ${relativePath} does not lead to a regular file.`,
      },
      atomicWriteIncomplete: {
        message: (relativePath: string) =>
          `An incomplete atomic write already exists for ${relativePath}.`,
      },
      atomicTemporaryExists: {
        message: (relativePath: string) =>
          `An atomic temporary file already exists for ${relativePath}.`,
      },
      recoveryDirectoryReplaced: {
        message: 'A folder to clean up was replaced unexpectedly.',
      },
      unexpectedFiles: { message: 'The technical transaction folder contains unexpected files.' },
      recordInvalid: { message: 'A technical transaction record is invalid.' },
      sourceNotFile: { message: 'The source of the transaction is not a regular file.' },
      fileChangedWhileReading: { message: 'A transaction file was changed while it was read.' },
      preparedSourceNotFile: {
        message: 'The prepared source of the transaction is not a regular file.',
      },
      preparedSourceReplacedBeforeReading: {
        message: 'The prepared source of the transaction was replaced before it was read.',
      },
      preparedSourceChangedWhileReading: {
        message: 'The prepared source of the transaction was changed while it was read.',
      },
      preparedSourceNotGeneration: {
        message: 'The prepared source of the transaction no longer matches the checked generation.',
      },
      preparedSourceReplacedBeforeCopying: {
        message: 'The prepared source of the transaction was replaced before it was copied.',
      },
      preparedSourceChangedWhileCopying: {
        message: 'The prepared source of the transaction was changed while it was copied.',
      },
      preparedPathInvalid: { message: 'The prepared path of the transaction is invalid.' },
      preparedSourceNotFound: {
        message: 'The prepared source of the transaction was not found.',
      },
      preparedPathHasLink: {
        message: 'The prepared path of the transaction contains a symbolic link.',
      },
      preparedPathNotRegular: {
        message: 'The prepared path of the transaction does not lead to a regular file.',
      },
      preparedFileIncomplete: {
        message: 'The prepared transaction file could not be written completely.',
      },
      rollbackFileNotRegular: { message: 'The rollback file is not a regular file.' },
      directoryReplaced: { message: 'A transaction folder was replaced unexpectedly.' },
      // Sicherheitsaussage
      recoveryRequired: {
        message:
          'Kryptris must complete an interrupted file change before the vault can be opened or changed again.',
        action: `${CLOSE_LOCKING_PROGRAMS} and try again.`,
      },
    },
    container: {
      damaged: { message: 'The encrypted container is damaged.' },
      formatOrContextInvalid: { message: 'The container format or context is invalid.' },
      contentInvalid: { message: 'The content of the container is invalid.' },
      contextIncomplete: { message: 'The container context is incomplete.' },
    },
    paths: {
      unsafeIdentifier: {
        message: (label: IdentifierLabel) =>
          `The ${IDENTIFIER_LABELS[label]} contains characters that are not allowed.`,
      },
      outsideDataFolder: { message: 'The file path is outside the Kryptris data folder.' },
      unsafeBackupPath: { message: 'The backup contains an unsafe file path.' },
    },
    cleartextFile: {
      targetInvalid: { message: 'The export destination is invalid.' },
      targetNotFile: { message: 'The export destination is not a regular file.' },
      targetExists: { message: 'A file already exists at the export destination.' },
      // Sicherheitsaussage
      targetCreatedMeanwhile: {
        message: 'The export destination was created in the meantime. The export was cancelled.',
      },
      openedTargetNotFile: { message: 'The opened export destination is not a regular file.' },
      protectedRootInvalid: { message: 'The protected root folder is invalid.' },
      protectedRootUnavailable: { message: 'The protected root folder is not safely available.' },
      targetUnresolvable: { message: 'The export destination cannot be resolved safely.' },
      // Sicherheitsaussage
      targetProtected: {
        message: 'The export destination is inside a protected Kryptris data folder.',
      },
    },
    localJobs: {
      cancelled: { message: 'The local analysis was cancelled.' },
      otherRevisionRunning: {
        message: 'This analysis is already running for another revision of the data.',
      },
      cacheKeyInvalid: { message: 'The local cache key is invalid.' },
      requestInvalid: { message: 'The request for a local analysis is invalid.' },
      progressInvalid: { message: 'A local progress value is invalid.' },
    },
    importSource: {
      invalid: { message: 'The import source is invalid.' },
      notRegularFile: { message: 'The import source must be a regular file.' },
      swapped: { message: 'The import source was replaced before it was read.' },
      changed: { message: 'The import source was changed while it was being read.' },
      openFailed: { message: 'The import source could not be opened safely.' },
      notFound: { message: 'The import source was not found.' },
      statusUnreadable: { message: 'The status of the import source could not be read safely.' },
      sizeInvalid: { message: 'The size of the import source is invalid.' },
      tooLarge: { message: 'The import file is too large.' },
      notText: {
        message: 'The file is not a text file.',
        action: 'Choose the CSV or JSON file that your previous password manager exported.',
      },
    },
    zip: {
      zip64: { message: 'ZIP64 archives are not supported.' },
      multiPart: { message: 'Multi-part ZIP archives are not supported.' },
      tooManyFiles: { message: 'The ZIP file contains too many files.' },
      fileLargerThanStated: { message: 'A file in the ZIP file is larger than stated.' },
      fileDamaged: {
        message: 'A file in the ZIP file is damaged (its checksum or size does not match).',
      },
      encrypted: { message: 'Encrypted ZIP files are not supported.' },
      compressionUnsupported: {
        message: 'The ZIP file uses a compression method that is not supported.',
      },
      fileTooLarge: { message: 'A file in the ZIP file is too large.' },
      unsafeName: { message: 'The ZIP file contains a file name that is not allowed.' },
      damaged: { message: 'The ZIP file is damaged or incomplete.' },
      sizesInconsistent: { message: 'The sizes stated in the ZIP file contradict each other.' },
    },
    protonArchive: {
      tooLarge: {
        message: (megabytes: number) =>
          `The ZIP file is larger than ${number(megabytes)} MB. It usually contains file attachments, which Kryptris does not import.`,
        action: 'Export from Proton Pass again without file attachments, or as a CSV file.',
      },
      notCsv: {
        message: 'The Proton Pass ZIP file is not a CSV export.',
        action: `Choose ${PROTON_ARCHIVE_SOURCE} as the source, or the CSV file that Proton Pass exported.`,
      },
      onlyProton: {
        message: 'Kryptris reads ZIP files only as Proton Pass exports.',
        action: `Choose ${PROTON_ARCHIVE_SOURCE} as the source, or the file that your previous password manager exported as CSV or JSON.`,
      },
      ambiguous: {
        message:
          'The ZIP file contains more than one “data.json” file and is not a clear Proton Pass export.',
        action:
          'Export your data from Proton Pass again as an unencrypted ZIP file or as a CSV file.',
      },
      encrypted: {
        message:
          'This Proton Pass export is encrypted with PGP (data.pgp) and cannot be read directly.',
        action:
          'Export from Proton Pass again as an unencrypted ZIP file or as a CSV file. Or decrypt data.pgp as Proton’s help describes and import the decrypted JSON file.',
      },
      noData: {
        message: 'The ZIP file does not contain a Proton Pass export (data.json is missing).',
        action: 'Choose the ZIP file that Proton Pass exported unencrypted, or its CSV export.',
      },
    },
    importProfiles: {
      limit: {
        message: (maximum: number) => `At most ${number(maximum)} saved mappings can be kept.`,
      },
      snapshotUnknown: { message: 'The saved mappings have an unknown format.' },
      snapshotTooMany: { message: 'There are too many saved mappings.' },
      profileInvalid: { message: 'A saved mapping is invalid.' },
      idInvalid: { message: 'The ID of a saved mapping is invalid.' },
      nameInvalid: { message: 'The name of the mapping is invalid.' },
    },
    offlineBreach: {
      sourceLimitInvalid: { message: 'The size limit of the offline hash list is invalid.' },
      recordLimitInvalid: { message: 'The record limit of the offline hash list is invalid.' },
      lineLimitInvalid: { message: 'The line limit of the offline hash list is invalid.' },
      chunkSizeInvalid: { message: 'The chunk size of the offline hash list is invalid.' },
      yieldIntervalInvalid: { message: 'The yield interval of the offline check is invalid.' },
      sameSourceAndStaging: { message: 'The source and staging files must be different.' },
      listEmpty: { message: 'The offline hash list is empty or invalid.' },
      listTooLarge: { message: 'The offline hash list exceeds the documented size limit.' },
      stagingFileExists: { message: 'The internal staging file already exists.' },
      indexFileCreateFailed: { message: 'The internal index file could not be created.' },
      stagingFileNotRegular: { message: 'The internal staging file is not a regular file.' },
      listChanged: { message: 'The offline hash list was changed during the import.' },
      lineTooLong: { message: 'The offline hash list contains a line that is too long.' },
      noRecord: { message: 'The offline hash list contains no record.' },
      preparedIndexUnverified: { message: 'The prepared offline index could not be verified.' },
      prepareFailed: { message: 'The offline index could not be prepared safely.' },
      inspectFailed: { message: 'The offline index could not be checked safely.' },
      checkFailed: { message: 'The local breach check could not be completed safely.' },
      lineInvalid: { message: 'The offline hash list contains an invalid line.' },
      formatInvalid: { message: 'The offline hash list does not match the documented format.' },
      countInvalid: { message: 'The offline hash list contains an invalid occurrence count.' },
      tooManyRecords: { message: 'The offline hash list contains too many records.' },
      listNotSorted: { message: 'The offline hash list is not strictly sorted and unique.' },
      expectedChecksumInvalid: { message: 'The expected index checksum is invalid.' },
      indexTruncated: { message: 'The offline index is truncated.' },
      notIndex: { message: 'The file is not a supported offline index.' },
      indexNewer: {
        message: 'The offline index uses a newer format version that is not supported.',
      },
      indexVersionInvalid: { message: 'The format version of the offline index is invalid.' },
      indexHeaderInvalid: { message: 'The technical header of the offline index is invalid.' },
      indexCountInvalid: { message: 'The record count of the offline index is invalid.' },
      indexLengthInvalid: { message: 'The offline index has an invalid file length.' },
      prefixTableInvalid: { message: 'The prefix table of the offline index is invalid.' },
      indexRecordInvalid: { message: 'The offline index contains an invalid record.' },
      indexNotSorted: { message: 'The offline index is not strictly sorted and unique.' },
      prefixTableMismatch: {
        message: 'The prefix table of the offline index does not match the data.',
      },
      indexChecksumMismatch: { message: 'The checksum of the offline index does not match.' },
      referenceInvalid: { message: 'A technical password reference is invalid.' },
      sourceNotFound: { message: 'The selected offline hash list was not found.' },
      indexNotFound: { message: 'The local offline index was not found.' },
      sourceNotRegular: { message: 'The selected offline hash list is not a regular file.' },
      indexNotRegular: { message: 'The local offline index is not a regular file.' },
      openFailed: { message: 'The local file could not be opened safely.' },
      fileSwapped: { message: 'The local file was replaced before it was read.' },
      fileChanged: { message: 'The local file was changed while it was being read.' },
      statusUnreadable: { message: 'The status of the local file could not be read safely.' },
      indexWriteIncomplete: { message: 'The internal index file could not be written completely.' },
      pathNotAbsolute: { message: 'The local file needs an absolute path from the main process.' },
      pathNotLocalDrive: { message: 'The local file must be on a local Windows drive.' },
      cancelled: { message: 'The local offline check was cancelled.' },
    },
  },
  imports: {
    placeholderTitle: (index: number) => `Imported entry ${String(index)}`,
    labels: {
      expiryDate: 'Expiry date',
      email: 'Email',
      fullName: 'Full name',
      address: 'Address',
    },
    identityFields: {
      gender: 'Gender',
      organization: 'Organisation',
      floor: 'Floor',
      county: 'County',
      licenseNumber: 'Driving licence number',
      website: 'Website',
      company: 'Company',
      jobTitle: 'Job title',
      personalWebsite: 'Personal website',
    },
  },
  importPreview: {
    sourceFallback: 'Import file',
    rows: {
      unreadable: 'This record could not be read.',
      limitExceeded: 'The record exceeds a limit of Kryptris and was not imported.',
      fieldTooLong: (field: ImportLimitedField, maximum: number) =>
        `${IMPORT_LIMITED_FIELD_NAMES[field]} is longer than ${characters(maximum)}. The record was not imported.`,
      protonAlias: 'Proton aliases are not imported.',
      csvAmbiguous: 'A CSV row could not be read unambiguously.',
    },
    warnings: {
      totpOmitted: 'The TOTP value was invalid and was left out.',
      protonUnknownType: 'Unknown Proton Pass item type; imported as a login.',
      protonCsvContent:
        'The card or identity details could not be read and were imported as a secure note.',
      possibleDuplicate: 'Possible duplicate found.',
      titleReplaced: 'The title was missing and has been replaced.',
      attachmentsSeparate: 'Attachments must be imported through the protected attachment import.',
      usernameMissing: 'Username is missing.',
      passwordMissing: 'Password is missing.',
      websiteMissing: 'Website or app name is missing.',
      titleShortened: (limit: number) => `The title was shortened to ${characters(limit)}.`,
      fieldNamesShortened: (limit: number) =>
        `Field names that were too long were shortened to ${characters(limit)}.`,
      totpLabelShortened: 'The name of the TOTP value was shortened.',
      tagsTooLong: 'Tags that were too long were left out.',
      tagsLimited: (limit: number) =>
        plural(limit, {
          one: 'Only the first tag was imported.',
          other: `Only the first ${number(limit)} tags were imported.`,
        }),
    },
  },
  exports: {
    // Sicherheitsaussage
    jsonWarning: 'This file contains unencrypted secrets.',
    attachmentFolder: 'Attachments',
    attachmentFallbackName: 'Attachment',
  },
  browserBridge: {
    title: 'Browser connection (Chrome and Edge)',
    // Sicherheitsaussage
    description:
      'Lets the Kryptris extension request the login details for exactly the website you are on, after you click it. Kryptris opens no network connection for this; the connection stays local on this PC and works only while Kryptris is unlocked. You are shown every handover.',
    toggle: 'Browser connection',
    toggleDescription: 'For the Kryptris extension in Chrome and Edge.',
    busy: 'Switching …',
    enabled: 'Browser connection switched on',
    disabled: 'Browser connection switched off',
    failed: 'The browser connection could not be switched',
    loadFailed: 'The browser connection could not be loaded',
    // Sicherheitsaussage
    enable: {
      title: 'Switch on the browser connection?',
      description:
        'A paired browser extension can then request login details while Kryptris is unlocked. This weakens the protection; confirm it with your master password.',
      confirm: 'Switch on',
    },
    // Sicherheitsaussage
    disableNote: 'Switching it off disconnects every connected browser.',
    // Sicherheitsaussage
    listening: 'Ready: the extension can reach Kryptris while it is unlocked.',
    // Sicherheitsaussage
    notListening:
      'Switched on, but not ready. Kryptris is not accepting requests from the extension at the moment.',
    // Sicherheitsaussage
    blocked: {
      'feature-off': 'The browser connection is not available in this version yet.',
      'not-windows': 'The browser connection is only available on Windows.',
      'not-installed':
        'Only in the installed version: the browser connection needs Kryptris installed with the installer for your user account in the suggested location, not the ZIP version.',
      'legacy-data-folder':
        'Kryptris still uses the data folder of an earlier version. The browser connection becomes available once Kryptris has taken it over at start. Restart Kryptris.',
      'no-extension-ids':
        'The browser extension has not been published for this version of Kryptris yet.',
      'relay-missing':
        'Part of the browser connection is missing from the installation. Reinstall Kryptris.',
      'relay-mismatch':
        'Part of the browser connection does not match this version and is not used. Reinstall Kryptris.',
    },
    // Sicherheitsaussage
    stale: {
      title: 'Chrome and Edge are connected to another Kryptris',
      message:
        'The entries for Chrome and Edge point to Kryptris in another location, for example an older installation. Kryptris replaces them only if you confirm it.',
      review: 'Review',
      confirmTitle: 'Switch the browser connection to this installation?',
      confirmDescription:
        'Chrome and Edge will then reach only this installation of Kryptris. Switch only if you no longer use the other Kryptris or do not recognise it.',
      confirm: 'Switch',
      done: 'Chrome and Edge are now connected to this installation.',
    },
    warnings: {
      // Sicherheitsaussage
      squatted: {
        message:
          'Another program is occupying the channel of the browser connection, so Kryptris is not accepting requests from the extension.',
        action: 'Restart Windows. If the message stays, check the PC for unknown programs.',
      },
      notListening: {
        message: 'The browser connection is switched on but could not start.',
        action: 'Lock Kryptris and unlock it again.',
      },
      // Sicherheitsaussage
      stale: {
        message:
          'Chrome and Edge are connected to a Kryptris in another location. Kryptris replaces the entries only after you confirm it.',
        action: (settings: string, security: string, title: string) =>
          `Open ${settings} › ${security} › “${title}”.`,
      },
      registration: {
        message: 'The browser connection could not be registered with Windows.',
        action: 'Lock Kryptris and unlock it again.',
      },
    },
    errors: {
      staleUnconfirmed: {
        message: 'Switch on the browser connection first.',
      },
      locked: { message: 'Kryptris is locked.', action: 'Unlock Kryptris.' },
      notFound: { message: 'This browser is no longer connected.' },
      startFailed: {
        message: 'The browser connection could not start.',
        action: 'Try again.',
      },
      notEntered: { message: 'Enter the code in the extension first.' },
      tooEarly: { message: '“Connect” is possible only after a short moment.' },
      pairingEnded: { message: 'This connection request is no longer open.' },
    },
    pairing: {
      title: 'Connect browser extension?',
      // Sicherheitsaussage
      intro:
        'A browser extension wants to connect to Kryptris. Connect only if you have just started this yourself in Chrome or Edge.',
      // Sicherheitsaussage
      codeLabel: 'Enter this code in the Kryptris extension:',
      nameLabel: 'Name of this browser',
      namePlaceholder: 'e.g. Chrome personal',
      connect: 'Connect',
      reject: 'Decline',
      enterFirst:
        '“Connect” becomes possible once you have entered the code in the extension and clicked “Confirm” there.',
      wait: '“Connect” will be possible in a moment.',
      // Sicherheitsaussage
      expires: 'The request ends after two minutes and when Kryptris locks.',
      connected: 'Browser connected.',
      rejected: 'Connection declined.',
    },
    connected: {
      title: 'Connected browsers',
      empty: 'No browser connected yet.',
      pairedAt: (date: string) => `Connected on ${date}`,
      lastUsedAt: (date: string) => `Last handover: ${date}`,
      paused: 'Paused',
      // Sicherheitsaussage
      pausedNote:
        'Paused because this browser made more requests than allowed. Check the latest handovers before you reactivate it.',
      disconnect: 'Disconnect',
      disconnectLabel: (browserName: string) => `Disconnect ${browserName}`,
      reactivate: 'Reactivate',
      reactivateLabel: (browserName: string) => `Reactivate ${browserName}`,
      disconnected: (browserName: string) => `${browserName} disconnected.`,
      reactivated: (browserName: string) => `${browserName} reactivated.`,
      handoversTitle: 'Latest handovers',
      // Sicherheitsaussage
      handoversNote:
        'Since the unlock. Kryptris keeps this list in memory only and discards it when it locks.',
      handoversEmpty: 'No handover since the unlock.',
      handover: (time: string, browserName: string, host: string) =>
        `${time} · ${browserName} · ${host}`,
    },
  },
};
