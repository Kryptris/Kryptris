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
 *   Wiederherstellung mit dem Wiederherstellungsschlüssel = recovery, recover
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
import type { LoadFailure, Messages } from './de';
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
const capitalise = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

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
      duplicates: 'Check duplicates',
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
