import type {
  AppState,
  AttachmentMetadata,
  AttachmentPreview,
  AuditEvent,
  AutoLockDeadlineEvent,
  BackgroundWarningEvent,
  BackupHealthSnapshot,
  BackupCreateResult,
  BackupCreateSkippingResult,
  BreachListStatusDto,
  BrowserBridgeStatusDto,
  BrowserPairingRequestDto,
  BreachScanReportDto,
  BatchEntryInput,
  BatchEntryResult,
  DataQualityFixPreviewDto,
  DataQualityFixResultDto,
  DataQualityReportDto,
  DuplicateEntryReferenceDto,
  DuplicateMergeChoiceDto,
  DuplicateMergeCollectionChoiceDto,
  DuplicateMergeDescriptionDto,
  DuplicateMergeResultDto,
  DuplicateScanDto,
  EntryDetail,
  EntryInput,
  EntryListQuery,
  EntrySummary,
  EntryTemplate,
  ExportFormat,
  FactorStatus,
  Folder,
  GeneratedSecret,
  ImportFormat,
  ImportMapping,
  ImportMappingProfile,
  ImportPreview,
  ImportSummary,
  IntegrityReportDto,
  KeyUnlockChallenge,
  KeyUnlockEnrolmentStarted,
  LocalReport,
  LocalJobProgressEvent,
  PasswordGeneratorOptions,
  RecoveryRotationStarted,
  RecoveryReadinessStatusDto,
  RestoreDryRunResult,
  SecurityCenterReportDto,
  SecurityReport,
  SavedView,
  SavedViewFilters,
  SetupStarted,
  TotpCode,
  TotpConfiguration,
  TagSummary,
  UnlockResult,
  VaultChangedEvent,
  VaultaSettings,
  VaultEntry,
  VaultPackageExportResult,
  VaultPackageImportResult,
  VaultPackagePreviewDto,
  VaultSummary,
  WebAuthnAuthenticationResult,
  WebAuthnRegistrationResult,
} from './models';
import type { SerializedVaultaError } from './errors';
// Type only: the preload must never bundle a catalogue (ADR 0013).
import type { Language } from './i18n';

export type IpcResult<T> = { ok: true; value: T } | { ok: false; error: SerializedVaultaError };

export const IPC_CHANNELS = {
  systemState: 'vaulta:system:state',
  systemLock: 'vaulta:system:lock',
  systemClearClipboard: 'vaulta:system:clear-clipboard',
  systemOpenErrorLog: 'vaulta:system:open-error-log',
  systemGetLanguage: 'vaulta:system:get-language',
  systemSetLanguage: 'vaulta:system:set-language',
  setupBegin: 'vaulta:setup:begin',
  setupComplete: 'vaulta:setup:complete',
  authUnlock: 'vaulta:auth:unlock',
  authTotpComplete: 'vaulta:auth:totp-complete',
  authTotpCancel: 'vaulta:auth:totp-cancel',
  authSecurityKeyComplete: 'vaulta:auth:security-key-complete',
  authSecurityKeyCancel: 'vaulta:auth:security-key-cancel',
  authKeyUnlockBegin: 'vaulta:auth:key-unlock-begin',
  authKeyUnlockComplete: 'vaulta:auth:key-unlock-complete',
  authHelloUnlock: 'vaulta:auth:hello-unlock',
  authRecover: 'vaulta:auth:recover',
  authChangeMasterPassword: 'vaulta:auth:change-master-password',
  vaultList: 'vaulta:vault:list',
  vaultCreate: 'vaulta:vault:create',
  vaultUpdate: 'vaulta:vault:update',
  vaultDelete: 'vaulta:vault:delete',
  vaultSelect: 'vaulta:vault:select',
  folderList: 'vaulta:folder:list',
  folderCreate: 'vaulta:folder:create',
  folderUpdate: 'vaulta:folder:update',
  folderDelete: 'vaulta:folder:delete',
  entryList: 'vaulta:entry:list',
  entryDetail: 'vaulta:entry:detail',
  entryEditModel: 'vaulta:entry:edit-model',
  entryCreate: 'vaulta:entry:create',
  entryUpdate: 'vaulta:entry:update',
  entryTrash: 'vaulta:entry:trash',
  entryRestore: 'vaulta:entry:restore',
  entryPurge: 'vaulta:entry:purge',
  entryToggleFavorite: 'vaulta:entry:toggle-favorite',
  entryReveal: 'vaulta:entry:reveal',
  entryCopy: 'vaulta:entry:copy',
  entryExportPrivateKey: 'vaulta:entry:export-private-key',
  entryWifiQr: 'vaulta:entry:wifi-qr',
  attachmentAdd: 'vaulta:attachment:add',
  attachmentRemove: 'vaulta:attachment:remove',
  attachmentExport: 'vaulta:attachment:export',
  attachmentPreview: 'vaulta:attachment:preview',
  generatorGenerate: 'vaulta:generator:generate',
  totpCode: 'vaulta:totp:code',
  totpCopy: 'vaulta:totp:copy',
  totpImportQr: 'vaulta:totp:import-qr',
  securityScan: 'vaulta:security:scan',
  securityCenterScan: 'vaulta:security:center-scan',
  securityRecoveryStatus: 'vaulta:security:recovery-status',
  securityRecoveryTest: 'vaulta:security:recovery-test',
  securityIntegrityScan: 'vaulta:security:integrity-scan',
  securityIntegritySaveReport: 'vaulta:security:integrity-save-report',
  securityBreachStatus: 'vaulta:security:breach-status',
  securityBreachImport: 'vaulta:security:breach-import',
  securityBreachScan: 'vaulta:security:breach-scan',
  securityBreachRemove: 'vaulta:security:breach-remove',
  backupCreate: 'vaulta:backup:create',
  backupCreateSkipping: 'vaulta:backup:create-skipping',
  backupHealth: 'vaulta:backup:health',
  backupDryRun: 'vaulta:backup:dry-run',
  backupRestore: 'vaulta:backup:restore',
  backupChooseFolder: 'vaulta:backup:choose-folder',
  importPreview: 'vaulta:import:preview',
  importPreviewDropped: 'vaulta:import:preview-dropped',
  importRemap: 'vaulta:import:remap',
  importExecute: 'vaulta:import:execute',
  importMappingProfiles: 'vaulta:import:mapping-profiles',
  importMappingProfileSave: 'vaulta:import:mapping-profile-save',
  importMappingProfileRemove: 'vaulta:import:mapping-profile-remove',
  vaultPackageExport: 'vaulta:vault-package:export',
  vaultPackagePreviewImport: 'vaulta:vault-package:preview-import',
  vaultPackageImport: 'vaulta:vault-package:import',
  exportExecute: 'vaulta:export:execute',
  auditList: 'vaulta:audit:list',
  settingsGet: 'vaulta:settings:get',
  settingsUpdate: 'vaulta:settings:update',
  factorStatus: 'vaulta:factor:status',
  factorTotpBegin: 'vaulta:factor:totp-begin',
  factorTotpComplete: 'vaulta:factor:totp-complete',
  factorTotpRemove: 'vaulta:factor:totp-remove',
  factorSecurityKeyBegin: 'vaulta:factor:security-key-begin',
  factorSecurityKeyComplete: 'vaulta:factor:security-key-complete',
  factorSecurityKeyRemove: 'vaulta:factor:security-key-remove',
  factorKeyUnlockBegin: 'vaulta:factor:key-unlock-begin',
  factorKeyUnlockComplete: 'vaulta:factor:key-unlock-complete',
  factorKeyUnlockDisable: 'vaulta:factor:key-unlock-disable',
  factorWindowsHelloEnable: 'vaulta:factor:windows-hello-enable',
  factorWindowsHelloDisable: 'vaulta:factor:windows-hello-disable',
  browserStatus: 'vaulta:browser:status',
  browserSetEnabled: 'vaulta:browser:set-enabled',
  browserConfirmReregistration: 'vaulta:browser:confirm-reregistration',
  browserRevoke: 'vaulta:browser:revoke',
  browserResume: 'vaulta:browser:resume',
  browserAnswerPairing: 'vaulta:browser:answer-pairing',
  recoveryRotate: 'vaulta:recovery:rotate',
  recoveryRotateComplete: 'vaulta:recovery:rotate-complete',
  templateList: 'vaulta:template:list',
  templateSave: 'vaulta:template:save',
  templateDelete: 'vaulta:template:delete',
  reportGenerate: 'vaulta:report:generate',
  productivityBatch: 'vaulta:productivity:batch',
  productivitySavedViewList: 'vaulta:productivity:saved-view-list',
  productivitySavedViewSave: 'vaulta:productivity:saved-view-save',
  productivitySavedViewReorder: 'vaulta:productivity:saved-view-reorder',
  productivitySavedViewDelete: 'vaulta:productivity:saved-view-delete',
  productivityTagList: 'vaulta:productivity:tag-list',
  productivityTagRename: 'vaulta:productivity:tag-rename',
  productivityTagMerge: 'vaulta:productivity:tag-merge',
  productivityTagDelete: 'vaulta:productivity:tag-delete',
  qualityDuplicateScan: 'vaulta:quality:duplicate-scan',
  qualityDuplicateDescribe: 'vaulta:quality:duplicate-describe',
  qualityDuplicateMerge: 'vaulta:quality:duplicate-merge',
  qualityDataScan: 'vaulta:quality:data-scan',
  qualityDataFixPreview: 'vaulta:quality:data-fix-preview',
  qualityDataFixApply: 'vaulta:quality:data-fix-apply',
  localJobCancel: 'vaulta:job:cancel',
  windowMinimize: 'vaulta:window:minimize',
  windowToggleMaximize: 'vaulta:window:toggle-maximize',
  windowClose: 'vaulta:window:close',
  eventLocked: 'vaulta:event:locked',
  eventStateChanged: 'vaulta:event:state-changed',
  eventVaultChanged: 'vaulta:event:vault-changed',
  eventAutoLockDeadline: 'vaulta:event:auto-lock-deadline',
  eventClipboardCleared: 'vaulta:event:clipboard-cleared',
  eventBackgroundWarning: 'vaulta:event:background-warning',
  eventLocalJobProgress: 'vaulta:event:local-job-progress',
  eventBrowserPairingRequest: 'vaulta:event:browser-pairing-request',
  eventBrowserBridgeChanged: 'vaulta:event:browser-bridge-changed',
} as const;

export interface VaultaApi {
  system: {
    getState(): Promise<AppState>;
    lock(): Promise<void>;
    clearClipboard(): Promise<boolean>;
    /** Shows the local error log in the file manager; its path stays in main. */
    openErrorLog(): Promise<{ empty: boolean }>;
    /** ADR 0013: the language of the interface; asked before any state. Always de while off. */
    getLanguage(): Promise<Language>;
    /**
     * Stores the language and switches main to it; works locked and without a profile.
     * FEATURE_DISABLED while LANGUAGE_CHOICE_AVAILABLE is off.
     */
    setLanguage(input: { language: Language }): Promise<AppState>;
  };
  setup: {
    begin(input: {
      masterPassword: string;
      vaultName: string;
      enableRecovery: boolean;
    }): Promise<SetupStarted>;
    complete(input: { pendingId: string; confirmation: Record<string, string> }): Promise<AppState>;
  };
  auth: {
    unlock(input: { masterPassword: string; totpCode?: string }): Promise<UnlockResult>;
    completeTotp(input: { pendingId: string; totpCode: string }): Promise<UnlockResult>;
    cancelTotp(input: { pendingId: string }): Promise<void>;
    completeSecurityKey(input: {
      challengeId: string;
      response: unknown;
      prfResult?: string;
    }): Promise<WebAuthnAuthenticationResult>;
    /** Also ends a direct-unlock challenge from `beginKeyUnlock`. */
    cancelSecurityKey(input: { challengeId: string }): Promise<void>;
    /** Direct unlock with a security key (ADR 0011); FEATURE_DISABLED while the switch is off. */
    beginKeyUnlock(): Promise<KeyUnlockChallenge>;
    completeKeyUnlock(input: {
      challengeId: string;
      response: unknown;
      prfResult?: string;
    }): Promise<WebAuthnAuthenticationResult>;
    /**
     * Unlock with Windows Hello (ADR 0011): answers like `unlock`, a code step or the key step
     * included. FEATURE_DISABLED while the switch is off.
     */
    unlockWithWindowsHello(): Promise<UnlockResult>;
    recover(input: { recoveryKey: string; newMasterPassword: string }): Promise<AppState>;
    changeMasterPassword(input: { currentPassword: string; newPassword: string }): Promise<void>;
  };
  vaults: {
    list(): Promise<VaultSummary[]>;
    create(input: { name: string; color: string }): Promise<VaultSummary>;
    update(input: { id: string; name: string; color: string }): Promise<VaultSummary>;
    delete(input: { id: string; masterPassword: string }): Promise<void>;
    select(id: string): Promise<void>;
    listFolders(vaultId: string): Promise<Folder[]>;
    createFolder(input: { vaultId: string; name: string; color: string }): Promise<Folder>;
    updateFolder(input: {
      vaultId: string;
      id: string;
      name: string;
      color: string;
    }): Promise<Folder>;
    deleteFolder(input: { vaultId: string; id: string }): Promise<void>;
  };
  entries: {
    list(query: EntryListQuery): Promise<EntrySummary[]>;
    getDetail(input: { vaultId: string; entryId: string }): Promise<EntryDetail>;
    getEditModel(input: { vaultId: string; entryId: string }): Promise<VaultEntry>;
    create(input: { vaultId: string; entry: EntryInput }): Promise<EntrySummary>;
    update(input: { vaultId: string; entryId: string; entry: EntryInput }): Promise<EntrySummary>;
    moveToTrash(input: { vaultId: string; entryId: string; updatedAt?: string }): Promise<void>;
    restore(input: { vaultId: string; entryId: string }): Promise<void>;
    purge(input: { vaultId: string; entryId: string; masterPassword: string }): Promise<void>;
    toggleFavorite(input: { vaultId: string; entryId: string }): Promise<boolean>;
    reveal(input: {
      vaultId: string;
      entryId: string;
      fieldPath: string;
      masterPassword?: string;
    }): Promise<string>;
    copy(input: { vaultId: string; entryId: string; fieldPath: string }): Promise<void>;
    exportPrivateKey(input: {
      vaultId: string;
      entryId: string;
      masterPassword: string;
      confirmation: string;
    }): Promise<boolean>;
    wifiQr(input: { vaultId: string; entryId: string }): Promise<string>;
  };
  attachments: {
    add(input: { vaultId: string; entryId: string }): Promise<AttachmentMetadata | null>;
    remove(input: { vaultId: string; entryId: string; attachmentId: string }): Promise<void>;
    export(input: { vaultId: string; entryId: string; attachmentId: string }): Promise<boolean>;
    preview(input: {
      vaultId: string;
      entryId: string;
      attachmentId: string;
    }): Promise<AttachmentPreview>;
  };
  generator: {
    generate(options: PasswordGeneratorOptions): Promise<GeneratedSecret>;
  };
  totp: {
    getCode(input: { vaultId: string; entryId: string }): Promise<TotpCode>;
    copy(input: { vaultId: string; entryId: string }): Promise<void>;
    importQr(source: 'file' | 'screen'): Promise<TotpConfiguration | null>;
  };
  security: {
    scan(vaultId?: string): Promise<SecurityReport>;
    scanCenter(input: { requestId: string; refresh?: boolean }): Promise<SecurityCenterReportDto>;
    getRecoveryReadiness(): Promise<RecoveryReadinessStatusDto>;
    testRecoveryReadiness(input: { recoveryKey: string }): Promise<RecoveryReadinessStatusDto>;
    scanIntegrity(input: { requestId: string; refresh?: boolean }): Promise<IntegrityReportDto>;
    saveIntegrityReport(input: { reportId: string }): Promise<boolean>;
    getBreachListStatus(): Promise<BreachListStatusDto>;
    importBreachList(input: {
      requestId: string;
      sourceLabel: string;
      sourceDate: string;
    }): Promise<BreachListStatusDto | null>;
    scanBreachList(input: { requestId: string; refresh?: boolean }): Promise<BreachScanReportDto>;
    removeBreachList(): Promise<BreachListStatusDto>;
  };
  backup: {
    /** A manual backup may first ask whether to leave unusable attachments out. */
    create(input?: { automatic?: boolean }): Promise<BackupCreateResult | null>;
    /** The answer "Ohne diese Anhänge sichern" to that question; the token is used once. */
    createSkipping(input: { token: string }): Promise<BackupCreateSkippingResult>;
    getHealth(input: { requestId: string; refresh?: boolean }): Promise<BackupHealthSnapshot>;
    dryRun(input: {
      requestId: string;
      credential: { type: 'master'; value: string } | { type: 'recovery'; value: string };
    }): Promise<RestoreDryRunResult | null>;
    restore(input: {
      credential: { type: 'master'; value: string } | { type: 'recovery'; value: string };
      newMasterPassword?: string;
    }): Promise<AppState | null>;
    chooseFolder(): Promise<string | null>;
  };
  transfer: {
    previewImport(input: {
      vaultId: string;
      format?: ImportFormat;
      mapping?: ImportMapping;
    }): Promise<ImportPreview | null>;
    /** A one-time, preload-minted token; the renderer never receives the file path. */
    previewDroppedImport(input: {
      token: string;
      vaultId: string;
      format?: ImportFormat;
      mapping?: ImportMapping;
    }): Promise<ImportPreview | null>;
    onDroppedImport(callback: (drop: { token: string }) => void): () => void;
    remapImport(input: { token: string; mapping: ImportMapping }): Promise<ImportPreview>;
    executeImport(input: { token: string; vaultId: string; selectedRows: number[] }): Promise<{
      imported: number;
      skipped: number;
      summary: ImportSummary;
      entryIds: string[];
    }>;
    listMappingProfiles(): Promise<ImportMappingProfile[]>;
    saveMappingProfile(input: {
      id?: string;
      name: string;
      mapping: ImportMapping;
    }): Promise<ImportMappingProfile>;
    removeMappingProfile(input: { id: string }): Promise<boolean>;
    exportVaultPackage(input: {
      vaultId: string;
      exportPassword: string;
      includeAttachments: boolean;
    }): Promise<VaultPackageExportResult | null>;
    previewVaultPackage(input: { exportPassword: string }): Promise<VaultPackagePreviewDto | null>;
    importVaultPackage(input: {
      token: string;
      exportPassword: string;
      targetVaultName: string;
      allowNameConflict: boolean;
    }): Promise<VaultPackageImportResult>;
    /** Cleartext only: the Kryptris backup format goes through backup.create and its question. */
    export(input: {
      format: Exclude<ExportFormat, 'vaulta-backup'>;
      vaultIds: string[];
      masterPassword?: string;
      warningAccepted: boolean;
      confirmation: string;
      includeAttachments: boolean;
    }): Promise<string | null>;
  };
  audit: {
    list(input?: { offset?: number; limit?: number }): Promise<AuditEvent[]>;
  };
  settings: {
    get(): Promise<VaultaSettings>;
    update(input: { settings: VaultaSettings; masterPassword?: string }): Promise<VaultaSettings>;
  };
  factors: {
    status(): Promise<FactorStatus>;
    beginTotp(input: { masterPassword: string }): Promise<{
      setupId: string;
      secret: string;
      uri: string;
      qrDataUrl: string;
      explanation: string;
    }>;
    completeTotp(input: { setupId: string; code: string }): Promise<void>;
    removeTotp(input: { masterPassword: string }): Promise<void>;
    beginSecurityKey(input: { name: string; masterPassword: string }): Promise<{
      challengeId: string;
      options: unknown;
      prfSalt: string;
    }>;
    completeSecurityKey(input: {
      challengeId: string;
      response: unknown;
      prfResult?: string;
    }): Promise<WebAuthnRegistrationResult>;
    removeSecurityKey(input: { id: string; masterPassword: string }): Promise<void>;
    /** Enabling direct unlock for a PRF key: master password again, then two touches. */
    beginKeyUnlock(input: {
      keyId: string;
      masterPassword: string;
    }): Promise<KeyUnlockEnrolmentStarted>;
    completeKeyUnlock(input: {
      enrolmentId: string;
      first: { response: unknown; prfResult?: string };
      second: { response: unknown; prfResult?: string };
    }): Promise<void>;
    /** Needs no master password: turning it off only strengthens protection. */
    disableKeyUnlock(input: { keyId: string }): Promise<void>;
    /** Enrolling Windows Hello on this PC: master password again, then the Hello prompt. */
    enableWindowsHello(input: { masterPassword: string }): Promise<void>;
    /** Needs no master password: turning it off only strengthens protection. */
    disableWindowsHello(): Promise<void>;
    rotateRecovery(input: { masterPassword: string }): Promise<RecoveryRotationStarted>;
    completeRecoveryRotation(input: {
      pendingId: string;
      confirmation: Record<string, string>;
    }): Promise<void>;
  };
  /**
   * ADR 0012: the browser connection. Every channel answers FEATURE_DISABLED while
   * BROWSER_BRIDGE_AVAILABLE is off, and LOCKED while Kryptris is locked.
   */
  browser: {
    /** The switch, the registration, the connected browsers and the open pairing request. */
    status(): Promise<BrowserBridgeStatusDto>;
    /** On needs the master password again; off does not and disconnects every browser. */
    setEnabled(input: {
      enabled: boolean;
      masterPassword?: string;
    }): Promise<BrowserBridgeStatusDto>;
    /** Lets keys that point to another Kryptris point to this installation. */
    confirmReregistration(): Promise<BrowserBridgeStatusDto>;
    /** "Trennen". */
    revoke(input: { pairingId: string }): Promise<BrowserBridgeStatusDto>;
    /** "Wieder aktivieren" after a pause. */
    resume(input: { pairingId: string }): Promise<BrowserBridgeStatusDto>;
    /**
     * "Verbinden" counts only once the extension has sent the code back and 1.5 s after the
     * request was shown; "Ablehnen" at once.
     */
    answerPairing(input: {
      requestId: string;
      accept: boolean;
      browserName?: string;
    }): Promise<void>;
  };
  templates: {
    list(): Promise<EntryTemplate[]>;
    save(
      template: Omit<EntryTemplate, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
    ): Promise<EntryTemplate>;
    delete(id: string): Promise<void>;
  };
  reports: {
    generate(): Promise<LocalReport>;
  };
  productivity: {
    batch(input: BatchEntryInput): Promise<BatchEntryResult>;
    listSavedViews(vaultId: string): Promise<SavedView[]>;
    saveSavedView(input: {
      id?: string;
      vaultId: string;
      name: string;
      filters: SavedViewFilters;
    }): Promise<SavedView>;
    reorderSavedViews(input: { vaultId: string; orderedIds: string[] }): Promise<SavedView[]>;
    deleteSavedView(input: { vaultId: string; id: string }): Promise<void>;
    listTags(vaultId: string): Promise<TagSummary[]>;
    renameTag(input: { vaultId: string; tag: string; name: string }): Promise<number>;
    mergeTags(input: {
      vaultId: string;
      sourceTags: string[];
      targetName: string;
    }): Promise<number>;
    deleteTag(input: { vaultId: string; tag: string }): Promise<number>;
  };
  quality: {
    scanDuplicates(input: {
      requestId: string;
      vaultId?: string | null;
      refresh?: boolean;
    }): Promise<DuplicateScanDto>;
    describeDuplicateMerge(input: {
      survivor: DuplicateEntryReferenceDto;
      duplicate: DuplicateEntryReferenceDto;
    }): Promise<DuplicateMergeDescriptionDto>;
    mergeDuplicates(input: {
      survivor: DuplicateEntryReferenceDto;
      duplicate: DuplicateEntryReferenceDto;
      fieldChoices: DuplicateMergeChoiceDto[];
      collectionChoices: DuplicateMergeCollectionChoiceDto[];
    }): Promise<DuplicateMergeResultDto>;
    scanDataQuality(input: {
      requestId: string;
      vaultId: string;
      refresh?: boolean;
    }): Promise<DataQualityReportDto>;
    previewDataQualityFix(input: {
      vaultId: string;
      findingId: string;
    }): Promise<DataQualityFixPreviewDto>;
    applyDataQualityFix(input: { token: string }): Promise<DataQualityFixResultDto>;
    cancelJob(input: { requestId: string }): Promise<boolean>;
  };
  window: {
    minimize(): Promise<void>;
    toggleMaximize(): Promise<boolean>;
    close(): Promise<void>;
  };
  events: {
    onLocked(callback: () => void): () => void;
    onStateChanged(callback: (state: AppState) => void): () => void;
    onVaultChanged(callback: (event: VaultChangedEvent) => void): () => void;
    onAutoLockDeadlineChanged(callback: (event: AutoLockDeadlineEvent) => void): () => void;
    onClipboardCleared(callback: () => void): () => void;
    onBackgroundWarning(callback: (warning: BackgroundWarningEvent) => void): () => void;
    onLocalJobProgress(callback: (event: LocalJobProgressEvent) => void): () => void;
    /** The open request of „Browser-Erweiterung verbinden?“, or null once it ended. */
    onBrowserPairingRequest(
      callback: (request: BrowserPairingRequestDto | null) => void,
    ): () => void;
    /** The switch, a pairing or the handovers changed; the list reads the status again. */
    onBrowserBridgeChanged(callback: () => void): () => void;
  };
}

declare global {
  interface Window {
    vaulta: VaultaApi;
  }
}
