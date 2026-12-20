import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, rm, rmdir, stat } from 'node:fs/promises';
import path from 'node:path';

import {
  clipboard,
  desktopCapturer,
  dialog,
  nativeImage,
  type BrowserWindow,
  type NativeImage,
} from 'electron';
import jsQR from 'jsqr';
import QRCode from 'qrcode';

import { type ErrorText, toVaultaError, VaultaError } from '../shared/errors';
import {
  BROWSER_BRIDGE_AVAILABLE,
  HELLO_CREDENTIAL_PREFIX,
  KEY_UNLOCK_AVAILABLE,
  WINDOWS_HELLO_AVAILABLE,
} from '../shared/features.generated';
import { isPhraseOfAnyLanguage, messages } from '../shared/i18n';
import { IPC_CHANNELS, type VaultaApi } from '../shared/ipc';
import {
  createDefaultEntryLifecycleMetadata,
  DEFAULT_SETTINGS,
  type AppPlatform,
  type AppState,
  type StartupProblem,
  type AttachmentMetadata,
  type AttachmentPreview,
  type AuditEvent,
  type AuditEventType,
  type AutoLockDeadlineEvent,
  type BackgroundWarningEvent,
  type BackupHealthSnapshot,
  type BackupCreateResult,
  type BackupCreateSkippingResult,
  type BackupInfo,
  type BackupNeedsConfirmation,
  type BrowserBridgeStatusDto,
  type BrowserPairingRequestDto,
  type UnusableAttachmentItem,
  type BatchEntryInput,
  type BatchEntryResult,
  type BreachListStatusDto,
  type BreachScanReportDto,
  type DataQualityFixPreviewDto,
  type DataQualityFixResultDto,
  type DataQualityReportDto,
  type DuplicateCandidateSideDto,
  type DuplicateMergeDescriptionDto,
  type DuplicateScanDto,
  type EntryDetail,
  type EntryListQuery,
  type EntrySummary,
  type EntryTemplate,
  type FactorStatus,
  type Folder,
  type KeyUnlockChallenge,
  type KeyUnlockEnrolmentStarted,
  type IntegrityReportDto,
  type LocalReport,
  type LocalJobKind,
  type RecoveryReadinessStatusDto,
  type SecurityCenterReportDto,
  type SecurityReport,
  type SavedView,
  type SavedViewRecord,
  type TagSummary,
  type TotpConfiguration,
  type UnlockResult,
  type VaultaSettings,
  type VaultChangedEvent,
  type VaultChangeKind,
  type VaultDocument,
  type VaultEntry,
  type VaultPackageExportResult,
  type VaultPackageImportResult,
  type VaultPackagePreviewDto,
  type VaultSummary,
  type WebAuthnAuthenticationResult,
  type WifiSecurity,
} from '../shared/models';
import {
  entryTemplateSchema,
  savedViewRecordSchema,
  vaultaSettingsSchema,
  vaultEntryV2Schema,
} from '../shared/schemas';
import { isSecurityWeakeningSettingsChange } from '../shared/settings-security';
import { normalizeTags } from '../shared/tags';
import { reportDiagnostic } from './diagnostics/diagnostics';
import { pathAfterMove } from './data-folder';
import { RegistryError } from './browser-registration';
import type { PipeTransport } from './native/browser-pipe';
import { createWindowsHelloLoader, type WindowsHelloAdapter } from './native/windows-hello';
import {
  AttachmentService,
  UnusableAttachmentError,
  type ExpectedAttachment,
  type UnusableAttachmentKind,
} from './services/attachment-service';
import { AuthenticationSession } from './services/authentication-session';
import {
  AUDIT_DOCUMENT_FORMAT_VERSION,
  type AuditRecordInput,
  AuditService,
} from './services/audit-service';
import { AutoLockService } from './services/auto-lock-service';
import { BackgroundWarnings, type BackgroundWarningKind } from './services/background-warnings';
import {
  BrowserBridgeError,
  BrowserBridgeService,
  type BrowserLoginCandidate,
} from './services/browser-bridge-service';
import {
  BrowserBridgeSetup,
  BrowserRegistrationBlockedError,
  type BrowserBridgeSetupOptions,
} from './services/browser-bridge-setup';
import { BrowserPairingAnswerError, BrowserPairingPrompt } from './services/browser-pairing-prompt';
import { BackupHealthService } from './services/backup-health-service';
import { BackupService } from './services/backup-service';
import {
  BREACH_LIST_INDEX_RELATIVE_PATH,
  BREACH_LIST_NAMESPACE,
  BreachListManifestService,
  type BreachListManifest,
} from './services/breach-list-manifest-service';
import { ClipboardService } from './services/clipboard-service';
import { DataQualityFixService } from './services/data-quality-fix-service';
import {
  DataQualityError,
  DataQualityService,
  type AttachmentTechnicalCheck,
  type DataQualityFinding,
  type DataQualityFixPlan,
} from './services/data-quality-service';
import { DuplicateMergeCoordinator } from './services/duplicate-merge-coordinator';
import type { DuplicateMergeRequest } from './services/duplicate-merge-coordinator';
import {
  DUPLICATE_MERGE_COLLECTION_FIELDS,
  DUPLICATE_MERGE_SCALAR_FIELDS,
  DuplicateService,
  type DuplicateMergeCollectionField,
  type DuplicateMergeDescription,
  type DuplicateMergeScalarField,
  type DuplicateScanResult,
} from './services/duplicate-service';
import { EntryTransactionService } from './services/entry-transaction-service';
import { EntryLifecycleService } from './services/entry-lifecycle-service';
import { entrySubtitle } from './services/entry-utils';
import { EntryViewService } from './services/entry-view-service';
import { ExportService } from './services/export-service';
import {
  FactorService,
  type CompleteKeyUnlockEnrolmentInput,
  type CompleteKeyUnlockInput,
  type UnlockMethod,
} from './services/factor-service';
import { ImportMappingProfileService } from './services/import-mapping-profile-service';
import { ImportService, type ImportPreparedEntry } from './services/import-service';
import { IntegrityCheckService } from './services/integrity-check-service';
import { LocalJobCoordinator, type LocalJobProgress } from './services/local-job-coordinator';
import { OfflineBreachService } from './services/offline-breach-service';
import { PasswordGeneratorService } from './services/password-generator-service';
import { clearPasswordStrengthMemo } from './services/password-strength';
import {
  createVaultDocumentEmbeddedMigrationAdapter,
  PersistentMigrationService,
} from './services/persistent-migration-service';
import { ProfileService, type ProtectedMetadataValue } from './services/profile-service';
import { ProductivityService } from './services/productivity-service';
import { QuickUnlockService } from './services/quick-unlock-service';
import {
  explainTooLargeZipImport,
  isZipImportSource,
  readProtonPassArchive,
  zipImportFormat,
} from './services/proton-pass-archive';
import { ReportService } from './services/report-service';
import {
  RECOVERY_READINESS_NAMESPACE,
  RecoveryReadinessService,
} from './services/recovery-readiness-service';
import { RevisionTokenService } from './services/revision-token-service';
import {
  INTEGRITY_STATUS_NAMESPACE,
  SecurityCenterService,
  type SecurityCenterIntegrityStatus,
} from './services/security-center-service';
import { SecurityCheckService } from './services/security-check-service';
import { decodeImportText, SafeImportSourceReader } from './services/safe-import-source-reader';
import { TemplateService } from './services/template-service';
import { createTimeSlicer } from './services/time-slice';
import { TotpService } from './services/totp-service';
import {
  TrashRetentionService,
  type TrashRetentionSweepContext,
} from './services/trash-retention-service';
import { VaultService, type VaultCommit } from './services/vault-service';
import {
  VaultPackageService,
  type PreparedVaultPackageImport,
} from './services/vault-package-service';
import {
  MultiFileTransactionService,
  type MultiFileChange,
} from './storage/multi-file-transaction';
import { AtomicFileWriter } from './storage/atomic-file';
import { SerialExecutor } from './storage/serial-executor';
import { writeExclusiveCleartextFile } from './storage/cleartext-file';
import {
  PRODUCT_ARGON2_MEMORY_KIB,
  setDerivationFallbackListener,
} from './security/key-derivation';

type SetupBeginInput = Parameters<VaultaApi['setup']['begin']>[0];
type SetupCompleteInput = Parameters<VaultaApi['setup']['complete']>[0];
type UnlockInput = Parameters<VaultaApi['auth']['unlock']>[0];
type CompleteTotpUnlockInput = Parameters<VaultaApi['auth']['completeTotp']>[0];
type CancelTotpUnlockInput = Parameters<VaultaApi['auth']['cancelTotp']>[0];
type CompleteSecurityKeyInput = Parameters<VaultaApi['auth']['completeSecurityKey']>[0];
type CancelSecurityKeyInput = Parameters<VaultaApi['auth']['cancelSecurityKey']>[0];
type RecoverInput = Parameters<VaultaApi['auth']['recover']>[0];
type ChangeMasterPasswordInput = Parameters<VaultaApi['auth']['changeMasterPassword']>[0];
type VaultCreateInput = Parameters<VaultaApi['vaults']['create']>[0];
type VaultUpdateInput = Parameters<VaultaApi['vaults']['update']>[0];
type VaultDeleteInput = Parameters<VaultaApi['vaults']['delete']>[0];
type FolderCreateInput = Parameters<VaultaApi['vaults']['createFolder']>[0];
type FolderUpdateInput = Parameters<VaultaApi['vaults']['updateFolder']>[0];
type FolderDeleteInput = Parameters<VaultaApi['vaults']['deleteFolder']>[0];
type EntryReference = { vaultId: string; entryId: string };
type EntryCreateInput = Parameters<VaultaApi['entries']['create']>[0];
type EntryUpdateInput = Parameters<VaultaApi['entries']['update']>[0];
type EntryTrashInput = Parameters<VaultaApi['entries']['moveToTrash']>[0];
type EntryPurgeInput = Parameters<VaultaApi['entries']['purge']>[0];
type EntryRevealInput = Parameters<VaultaApi['entries']['reveal']>[0];
type EntryCopyInput = Parameters<VaultaApi['entries']['copy']>[0];
type PrivateKeyExportInput = Parameters<VaultaApi['entries']['exportPrivateKey']>[0];
type AttachmentReference = Parameters<VaultaApi['attachments']['preview']>[0];
type BackupHealthInput = Parameters<VaultaApi['backup']['getHealth']>[0];
type BackupDryRunInput = Parameters<VaultaApi['backup']['dryRun']>[0];
type BackupRestoreInput = Parameters<VaultaApi['backup']['restore']>[0];
type ImportPreviewInput = Parameters<VaultaApi['transfer']['previewImport']>[0];
type DroppedImportPreviewInput = Omit<ImportPreviewInput, 'sourcePath'> & { sourcePath: string };
type ImportRemapInput = Parameters<VaultaApi['transfer']['remapImport']>[0];
type ImportExecuteInput = Parameters<VaultaApi['transfer']['executeImport']>[0];
type ImportMappingProfileSaveInput = Parameters<VaultaApi['transfer']['saveMappingProfile']>[0];
type ImportMappingProfileRemoveInput = Parameters<VaultaApi['transfer']['removeMappingProfile']>[0];
type VaultPackageExportInput = Parameters<VaultaApi['transfer']['exportVaultPackage']>[0];
type VaultPackagePreviewInput = Parameters<VaultaApi['transfer']['previewVaultPackage']>[0];
type VaultPackageImportInput = Parameters<VaultaApi['transfer']['importVaultPackage']>[0];
type ExportInput = Parameters<VaultaApi['transfer']['export']>[0];
type TotpBeginInput = Parameters<VaultaApi['factors']['beginTotp']>[0];
type TotpCompleteInput = Parameters<VaultaApi['factors']['completeTotp']>[0];
type SecurityKeyBeginInput = Parameters<VaultaApi['factors']['beginSecurityKey']>[0];
type SecurityKeyCompleteInput = Parameters<VaultaApi['factors']['completeSecurityKey']>[0];
type SettingsUpdateInput = Parameters<VaultaApi['settings']['update']>[0];
type SavedViewSaveInput = Parameters<VaultaApi['productivity']['saveSavedView']>[0];
type DuplicateScanInput = Parameters<VaultaApi['quality']['scanDuplicates']>[0];
type DuplicateDescribeInput = Parameters<VaultaApi['quality']['describeDuplicateMerge']>[0];
type DuplicateMergeInput = Parameters<VaultaApi['quality']['mergeDuplicates']>[0];
type DataQualityScanInput = Parameters<VaultaApi['quality']['scanDataQuality']>[0];
type DataQualityPreviewInput = Parameters<VaultaApi['quality']['previewDataQualityFix']>[0];
type DataQualityApplyInput = Parameters<VaultaApi['quality']['applyDataQualityFix']>[0];
type SecurityCenterScanInput = Parameters<VaultaApi['security']['scanCenter']>[0];
type IntegrityScanInput = Parameters<VaultaApi['security']['scanIntegrity']>[0];
type BreachImportInput = Parameters<VaultaApi['security']['importBreachList']>[0];
type BreachScanInput = Parameters<VaultaApi['security']['scanBreachList']>[0];

interface PendingDataQualityFix {
  readonly vaultId: string;
  readonly finding: DataQualityFinding;
  readonly plan: DataQualityFixPlan;
  readonly epoch: number;
  readonly expiresAt: number;
}

interface PendingIntegrityReport {
  readonly report: IntegrityReportDto;
  readonly epoch: number;
  readonly expiresAt: number;
}

interface PendingSkippingBackup {
  token: string;
  destination: string;
  /** 'vaultId/attachmentId' of every attachment the question listed. */
  skip: ReadonlySet<string>;
  items: UnusableAttachmentItem[];
  epoch: number;
  expiresAt: number;
}

interface PackageFileIdentity {
  readonly dev: number;
  readonly ino: number;
  readonly size: number;
  readonly mtimeMs: number;
  readonly ctimeMs: number;
}

interface DirectoryIdentity {
  readonly dev: number;
  readonly ino: number;
  /** Physical, junction-free path captured with the matching filesystem identity. */
  readonly canonicalPath: string;
}

/**
 * Capability for one controller-created package-import workspace. Every
 * operation re-checks the stored directory identities before it reads, writes
 * or removes a staged attachment. The paths never cross an IPC boundary.
 */
interface VaultPackageImportStagingDirectory {
  readonly securityDirectory: string;
  readonly securityIdentity: DirectoryIdentity;
  readonly stagingRoot: string;
  readonly stagingRootIdentity: DirectoryIdentity;
  readonly directory: string;
  readonly directoryIdentity: DirectoryIdentity;
}

interface VaultPackageStagedAttachment {
  readonly relativePath: string;
  readonly sourcePath: string;
  readonly identity: PackageFileIdentity;
}

interface PendingVaultPackageImport {
  readonly packagePath: string;
  readonly identity: PackageFileIdentity;
  readonly epoch: number;
  readonly expiresAt: number;
}

interface IntegrityRevisionSnapshot {
  readonly revision: string;
  /**
   * Excludes profile.json and audit.vaulta because the successful result commit
   * necessarily replaces both generations.
   */
  readonly dataRevision: string;
  /** Vault writers held while the final revision check and status commit happen. */
  readonly vaultIds: readonly string[];
}

interface IntegrityJobResult {
  readonly report: IntegrityReportDto;
  /** Null means the redacted report is usable, but persistence could not establish a safe cache key. */
  readonly cacheRevision: string | null;
}

interface SecurityCenterSnapshot {
  readonly headerUpdatedAt: string;
  readonly factorStatus: FactorStatus;
  readonly automaticBackups: boolean;
  readonly recovery: RecoveryReadinessStatusDto;
  readonly lastAutomaticBackupAt: string | null;
  readonly integrity: SecurityCenterIntegrityStatus | null;
  readonly breachList: BreachListStatusDto;
  readonly breachReport: BreachScanReportDto | null;
  readonly kdfCurrent: boolean;
}

const SETTINGS_NAMESPACE = 'settings';
const ACTIVE_VAULT_NAMESPACE = 'active-vault';
const TEMPLATES_NAMESPACE = 'templates';
const SAVED_VIEWS_NAMESPACE = 'saved-views';
const IMPORT_MAPPING_PROFILES_NAMESPACE = 'import-mapping-profiles-v1';
const LAST_BACKUP_NAMESPACE = 'last-automatic-backup';
const AUTOMATIC_BACKUP_INTERVAL_MS = 24 * 60 * 60 * 1_000;
const AUTOMATIC_BACKUP_CHECK_MS = 60 * 60 * 1_000;
const PENDING_SETUP_TIMEOUT_MS = 5 * 60 * 1_000;
const DAY_MS = 24 * 60 * 60 * 1_000;
const DAY_CHANGE_CHECK_INTERVAL_MS = 60 * 1_000;
const STATE_PUSH_RETRY_MS = 500;
/** The audit event of a finished unlock, by how it began. */
const UNLOCKED_AUDIT_TYPES = {
  password: 'unlocked',
  key: 'unlocked-with-key',
  'windows-hello': 'unlocked-with-windows-hello',
} as const satisfies Record<UnlockMethod, AuditEventType>;
const MAX_QR_IMAGE_BYTES = 20 * 1024 * 1024;
const DATA_QUALITY_FIX_TTL_MS = 5 * 60 * 1_000;
const INTEGRITY_REPORT_TTL_MS = 30 * 60 * 1_000;
const SKIPPING_BACKUP_TTL_MS = 2 * 60 * 1_000;
const BREACH_IMPORT_STAGING_FILE = /^\.breach-import-[0-9a-f-]{36}\.tmp$/iu;
const VAULT_PACKAGE_IMPORT_PREVIEW_TTL_MS = 5 * 60 * 1_000;
const VAULT_PACKAGE_IMPORT_STAGING_DIRECTORY = '.vault-package-import-staging';
const VAULT_PACKAGE_IMPORT_STAGING_ENTRY =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

function attachmentKey({ vaultId, attachmentId }: ExpectedAttachment): string {
  return `${vaultId}/${attachmentId}`;
}

type UnusableAttachmentEntry = UnusableAttachmentItem & { key: string };

/** Ends the uncommitted write of a manual backup that has to ask first; never leaves main. */
class UnusableAttachmentsFound extends VaultaError {
  public constructor(public readonly items: readonly UnusableAttachmentEntry[]) {
    super('CONFLICT', messages().errors.attachments.unusableFound.message);
  }
}

function sameDirectoryIdentity(
  left: Pick<DirectoryIdentity, 'dev' | 'ino'>,
  right: Pick<DirectoryIdentity, 'dev' | 'ino'>,
): boolean {
  return left.dev === right.dev && left.ino === right.ino;
}

function samePackageFileIdentity(left: PackageFileIdentity, right: PackageFileIdentity): boolean {
  return (
    left.dev === right.dev &&
    left.ino === right.ino &&
    left.size === right.size &&
    left.mtimeMs === right.mtimeMs &&
    left.ctimeMs === right.ctimeMs
  );
}

const EMPTY_FACTORS: FactorStatus = {
  totpEnabled: false,
  securityKeys: [],
  recoveryEnabled: false,
};

const MIME_BY_EXTENSION: Readonly<Record<string, string>> = {
  '.gif': 'image/gif',
  '.jpeg': 'image/jpeg',
  '.jpg': 'image/jpeg',
  '.md': 'text/markdown',
  '.pdf': 'application/pdf',
  '.png': 'image/png',
  '.txt': 'text/plain',
  '.webp': 'image/webp',
};

export interface VaultaControllerOptions {
  rootDir: string;
  version: string;
  getWindow: () => BrowserWindow | null;
  getOrigin: () => string;
  onStateChanged: (state: AppState) => void;
  /**
   * Something stored for a vault changed. The payload names the vault only; the
   * renderer pulls what it shows through the validated request channels.
   */
  onVaultChanged?: (event: VaultChangedEvent) => void;
  /** The auto-lock deadline while the user is active, at most once per second. */
  onAutoLockDeadlineChanged?: (event: AutoLockDeadlineEvent) => void;
  onLocked: () => void;
  onClipboardCleared: () => void;
  onBackgroundWarning: (warning: BackgroundWarningEvent) => void;
  /**
   * Main-process-only adapter for non-secret Windows behavior such as tray
   * and login-item policy. It deliberately is not part of the IPC API.
   */
  desktopSettingsPolicy?: DesktopSettingsPolicy;
  /** Defaults to the running platform; tests pass one to check platform-specific state. */
  platform?: NodeJS.Platform;
  /**
   * ADR-0009: the old and the new data folder after the move at start. A backup folder inside the
   * old one is moved along after unlock, so that no backup creates the old folder again.
   */
  movedDataFolder?: { readonly from: string; readonly to: string } | null;
  /**
   * ADR 0011: the folder of the Windows Hello device file (`%LOCALAPPDATA%\<name>\device`, the
   * test folder in e2e runs; null: no Windows Hello) and, for tests, the adapter in place of the
   * native module.
   */
  windowsHello?: {
    readonly deviceDir: string | null;
    readonly loadAdapter?: () => WindowsHelloAdapter | null;
  };
  /**
   * ADR 0012: what the browser bridge needs from the desktop: the registration of the relay, the
   * pipe, the Windows notification of a handover, the taskbar flash and the renderer's events.
   * Only used while BROWSER_BRIDGE_AVAILABLE is on; without it the bridge does not exist.
   */
  browserBridge?: BrowserBridgeAdapters | null;
}

export interface BrowserBridgeAdapters {
  readonly registration: BrowserBridgeSetupOptions['registration'];
  readonly loadTransport: () => PipeTransport | null;
  readonly pipeName: () => string | null;
  /** A Windows notification; the text never names the host. */
  readonly notify: (text: string) => void;
  /** Flashes the taskbar button instead of taking the focus. */
  readonly flash: (on: boolean) => void;
  /** The open request of the dialog „Browser-Erweiterung verbinden?“, or null once it ended. */
  readonly onPairingRequest: (request: BrowserPairingRequestDto | null) => void;
  /** The switch, a pairing or the handovers changed. */
  readonly onChanged: () => void;
}

interface BrowserBridgeParts {
  readonly service: BrowserBridgeService;
  readonly setup: BrowserBridgeSetup;
  readonly prompt: BrowserPairingPrompt;
}

/**
 * Applies the effective non-secret desktop policy for a persisted settings
 * snapshot. Calling this adapter again with the prior snapshot compensates a
 * policy change when the protected settings write cannot be committed.
 */
export interface DesktopSettingsPolicy {
  apply(settings: Readonly<VaultaSettings>): Promise<void> | void;
  /** Whether a tray icon exists that a hidden window can be brought back from. */
  isTrayAvailable?(): boolean;
}

function toAppPlatform(platform: NodeJS.Platform): AppPlatform {
  return platform === 'win32' || platform === 'darwin' ? platform : 'linux';
}

function protectedValue(value: unknown): ProtectedMetadataValue {
  return JSON.parse(JSON.stringify(value)) as ProtectedMetadataValue;
}

function rethrowIntegrityPersistenceInterruption(error: unknown): void {
  if (
    error instanceof VaultaError &&
    [
      'LOCKED',
      'CANCELLED',
      'AUTH_FAILED',
      'AUTH_FACTOR_REQUIRED',
      'AUTH_RATE_LIMITED',
      'CONFLICT',
    ].includes(error.code)
  ) {
    throw error;
  }
}

function cloneSettings(): VaultaSettings {
  return structuredClone(DEFAULT_SETTINGS);
}

function parseTemplates(value: ProtectedMetadataValue | null): EntryTemplate[] {
  if (value === null) return [];
  const parsed = entryTemplateSchema.array().safeParse(value);
  if (!parsed.success) throw VaultaError.from('CORRUPT_DATA', messages().errors.templates.damaged);
  return parsed.data;
}

function parseSavedViews(value: ProtectedMetadataValue | null): SavedViewRecord[] {
  if (value === null) return [];
  const parsed = savedViewRecordSchema.array().safeParse(value);
  if (!parsed.success) throw VaultaError.from('CORRUPT_DATA', messages().errors.savedViews.damaged);
  return parsed.data;
}

function firstAvailableVaultId(vaults: readonly VaultSummary[]): string | null {
  return vaults.find((vault) => vault.unavailable === undefined)?.id ?? null;
}

/** The vault entry an import stores for a prepared record; the preflight check builds the same. */
function importedVaultEntry(
  source: Omit<ImportPreparedEntry['entry'], 'id'>,
  placement: Pick<VaultEntry, 'id' | 'vaultId' | 'folderId'>,
  lifecycle: VaultEntry['lifecycle'],
  now: string,
): VaultEntry {
  return {
    ...source,
    tags: normalizeTags(source.tags),
    ...placement,
    attachments: [],
    lifecycle,
    createdAt: now,
    updatedAt: now,
    secretChangedAt: now,
    lastUsedAt: null,
    deletedAt: null,
  };
}

function requireEntry(document: VaultDocument, entryId: string): VaultEntry {
  const entry = document.entries.find((candidate) => candidate.id === entryId);
  if (entry === undefined) throw VaultaError.from('NOT_FOUND', messages().errors.entries.notFound);
  return entry;
}

function requireVaultDocument(
  documents: ReadonlyMap<string, VaultDocument>,
  vaultId: string,
): VaultDocument {
  const document = documents.get(vaultId);
  if (document === undefined) throw VaultaError.from('NOT_FOUND', messages().errors.vault.notFound);
  return document;
}

/** The merge preview's name of a field, in the current language. */
function duplicateFieldLabel(field: string): string {
  const merge = messages().dataQuality.merge;
  const labels: Readonly<Record<string, string>> = merge.fields;
  return Object.hasOwn(labels, field) ? labels[field]! : merge.fieldFallback;
}

function isDuplicateScalarField(value: string): value is DuplicateMergeScalarField {
  return (DUPLICATE_MERGE_SCALAR_FIELDS as readonly string[]).includes(value);
}

function isDuplicateCollectionField(value: string): value is DuplicateMergeCollectionField {
  return (DUPLICATE_MERGE_COLLECTION_FIELDS as readonly string[]).includes(value);
}

function duplicateScalarValue(entry: VaultEntry, field: DuplicateMergeScalarField): unknown {
  if (field === 'title') return entry.title;
  if (field === 'folderId') return entry.folderId;
  if (field === 'favorite') return entry.favorite;
  const separator = field.indexOf('.');
  if (separator < 1 || field.slice(0, separator) !== entry.data.type) return null;
  const property = field.slice(separator + 1);
  const value = entry.data.value as unknown;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  return (value as Record<string, unknown>)[property];
}

function hasDuplicatePreviewValue(value: unknown): boolean {
  if (typeof value === 'string') return value.trim().length > 0;
  if (Array.isArray(value)) return value.length > 0;
  return value !== null && value !== undefined;
}

function duplicateScalarPreview(
  entry: VaultEntry,
  field: DuplicateMergeScalarField,
  secret: boolean,
): string {
  const value = duplicateScalarValue(entry, field);
  const { merge } = messages().dataQuality;
  if (secret) return hasDuplicatePreviewValue(value) ? merge.preview.set : merge.empty;
  if (field === 'folderId') return value === null ? merge.preview.noFolder : merge.preview.inFolder;
  // The stored WiFi enum value is shown through the display table (ADR 0013).
  if (field === 'wifi.security' && entry.data.type === 'wifi')
    return messages().wifiSecurity[entry.data.value.security];
  if (typeof value === 'boolean')
    return value ? messages().entryDetail.yes : messages().entryDetail.no;
  if (typeof value === 'number') return String(value);
  if (typeof value === 'string') {
    const normalized = value.normalize('NFKC').trim();
    return normalized.length === 0 ? merge.empty : normalized.slice(0, 80);
  }
  if (Array.isArray(value)) return merge.preview.items(value.length);
  return hasDuplicatePreviewValue(value) ? merge.preview.filled : merge.empty;
}

function duplicateCollectionCount(entry: VaultEntry, field: DuplicateMergeCollectionField): number {
  if (field === 'tags') return entry.tags.length;
  if (field === 'note') return entry.note.trim().length > 0 ? 1 : 0;
  if (field === 'customFields') return entry.customFields.length;
  if (field === 'attachments') return entry.attachments.length;
  const separator = field.indexOf('.');
  if (separator < 1 || field.slice(0, separator) !== entry.data.type) return 0;
  const property = field.slice(separator + 1);
  const value = entry.data.value as unknown;
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 0;
  const collection = (value as Record<string, unknown>)[property];
  if (Array.isArray(collection)) return collection.length;
  return typeof collection === 'string' && collection.trim().length > 0 ? 1 : 0;
}

function dataQualityFindingKey(vaultId: string, findingId: string): string {
  return `${vaultId}:${findingId}`;
}

function toDataQualityError(error: unknown): never {
  if (!(error instanceof DataQualityError)) throw error;
  const code =
    error.code === 'FINDING_NOT_FOUND'
      ? 'NOT_FOUND'
      : error.code === 'STALE_REFERENCE'
        ? 'CONFLICT'
        : 'INVALID_INPUT';
  throw new VaultaError(code, error.message, null, { cause: error });
}

function safeFileName(value: string, fallback: string): string {
  const cleaned = Array.from(value.normalize('NFKC'), (character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 0x1f || '<>:"/\\|?*'.includes(character) ? '-' : character;
  })
    .join('')
    .replace(/[. ]+$/u, '')
    .trim()
    .slice(0, 120);
  return cleaned.length > 0 ? cleaned : fallback;
}

function mediaTypeFor(filePath: string): string {
  return MIME_BY_EXTENSION[path.extname(filePath).toLowerCase()] ?? 'application/octet-stream';
}

function normalizeLocalBackupFolder(value: string): string {
  if (!path.win32.isAbsolute(value) || !/^[A-Za-z]:[\\/]$/u.test(path.win32.parse(value).root)) {
    throw VaultaError.from('INVALID_INPUT', messages().errors.backup.localPathRequired);
  }
  return path.win32.normalize(value);
}

function sameWindowsPath(left: string, right: string): boolean {
  return left.toLocaleLowerCase('en-US') === right.toLocaleLowerCase('en-US');
}

/** The authentication type of the WiFi QR code for each stored security value. */
const WIFI_QR_SECURITY: Readonly<Record<WifiSecurity, 'WPA' | 'WEP' | 'nopass'>> = {
  WPA3: 'WPA',
  WPA2: 'WPA',
  WPA: 'WPA',
  WEP: 'WEP',
  Offen: 'nopass',
  Andere: 'WPA',
};

function wifiEscape(value: string): string {
  return value.replace(/[\\;,:]/gu, (match) => `\\${match}`);
}

function isExpectedMagic(buffer: Buffer, mediaType: string): boolean {
  if (mediaType === 'image/png')
    return buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'));
  if (mediaType === 'image/jpeg') return buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'));
  if (mediaType === 'image/gif') return /^GIF8[79]a/u.test(buffer.subarray(0, 6).toString('ascii'));
  if (mediaType === 'image/webp') {
    return (
      buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buffer.subarray(8, 12).toString('ascii') === 'WEBP'
    );
  }
  if (mediaType === 'application/pdf') return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
  if (mediaType === 'text/plain' || mediaType === 'text/markdown') return !buffer.includes(0);
  return false;
}

function decodeQrImage(image: NativeImage): string | null {
  const size = image.getSize();
  if (size.width < 1 || size.height < 1 || size.width * size.height > 40_000_000) return null;
  const bgra = image.toBitmap();
  if (bgra.length !== size.width * size.height * 4) return null;
  const rgba = new Uint8ClampedArray(bgra.length);
  for (let offset = 0; offset < bgra.length; offset += 4) {
    rgba[offset] = bgra[offset + 2] ?? 0;
    rgba[offset + 1] = bgra[offset + 1] ?? 0;
    rgba[offset + 2] = bgra[offset] ?? 0;
    rgba[offset + 3] = bgra[offset + 3] ?? 255;
  }
  return jsQR(rgba, size.width, size.height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
}

export class VaultaController {
  private readonly rootDir: string;
  private readonly version: string;
  private readonly getWindow: () => BrowserWindow | null;
  private readonly getOrigin: () => string;
  private readonly onStateChanged: (state: AppState) => void;
  private readonly onVaultChanged: (event: VaultChangedEvent) => void;
  private readonly onAutoLockDeadlineChanged: (event: AutoLockDeadlineEvent) => void;
  private vaultRevision = 0;
  private scheduledStatePush: NodeJS.Immediate | null = null;
  private statePushRetry: NodeJS.Timeout | null = null;
  private dayChangeTimer: NodeJS.Timeout | null = null;
  private readonly onLocked: () => void;
  private readonly backgroundWarnings: BackgroundWarnings;
  private readonly desktopSettingsPolicy: DesktopSettingsPolicy | null;
  private readonly platform: AppPlatform;
  private readonly movedDataFolder: { readonly from: string; readonly to: string } | null;
  private readonly profile: ProfileService;
  private readonly vaults: VaultService;
  private readonly attachments: AttachmentService;
  private readonly transactions: MultiFileTransactionService;
  /** Shared by every service that writes below the data root; refuses writes while a rollback is pending. */
  private readonly atomicWriter: AtomicFileWriter;
  private readonly entryTransactions: EntryTransactionService;
  private readonly duplicates = new DuplicateService();
  private readonly duplicateMerges: DuplicateMergeCoordinator;
  private readonly dataQuality = new DataQualityService();
  private readonly dataQualityFixes = new DataQualityFixService();
  private readonly localJobs = new LocalJobCoordinator();
  private readonly revisionTokens = new RevisionTokenService();
  private readonly trashRetention: TrashRetentionService;
  private readonly lifecycle = new EntryLifecycleService();
  private readonly securityCenter = new SecurityCenterService();
  private readonly backups: BackupService;
  private readonly backupHealth: BackupHealthService;
  private readonly migrations: PersistentMigrationService;
  private readonly factors: FactorService;
  private readonly quickUnlock: QuickUnlockService;
  private readonly generator = new PasswordGeneratorService();
  private readonly totp = new TotpService();
  private readonly security = new SecurityCheckService();
  private readonly importer = new ImportService();
  private readonly importSourceReader = new SafeImportSourceReader();
  private readonly importMappingProfiles = new ImportMappingProfileService();
  private readonly vaultPackages: VaultPackageService;
  private readonly exporter = new ExportService();
  private readonly reports = new ReportService();
  private readonly recoveryReadiness = new RecoveryReadinessService();
  private readonly offlineBreach = new OfflineBreachService();
  private readonly breachManifests = new BreachListManifestService();
  private readonly entryViews = new EntryViewService();
  private readonly clipboard: ClipboardService;
  private readonly autoLock: AutoLockService;
  private audit: AuditService;
  private templates = new TemplateService();
  private productivity = new ProductivityService();
  private settings: VaultaSettings = cloneSettings();
  private activeVaultId: string | null = null;
  /** Damaged local data found at startup; until a restore replaces it, nothing may open it. */
  private startupProblem: StartupProblem | null = null;
  /** Startup undid a restore that was never verified; the lock screen says so until an unlock. */
  private restoreRolledBack = false;
  private readonly pendingVaultNames = new Map<string, string>();
  private readonly dataQualityFindings = new Map<string, DataQualityFinding>();
  private readonly pendingDataQualityFixes = new Map<string, PendingDataQualityFix>();
  private readonly pendingIntegrityReports = new Map<string, PendingIntegrityReport>();
  private lastBreachReport: BreachScanReportDto | null = null;
  private lastBreachReportRevision: string | null = null;
  private breachListKnownCorrupt = false;
  private readonly importVaults = new Map<string, string>();
  private readonly pendingVaultPackageImports = new Map<string, PendingVaultPackageImport>();
  /** The in-process derivation hint is shown once until the next lock. */
  private derivationInProcessNoticed = false;
  private readonly removeDerivationFallbackListener: () => void;
  private failedUnlocks = 0;
  private blockedUntil = 0;
  private pendingFailedAuditEvents = 0;
  /** Counts Windows session locks and standbys; see `assertNoSystemLockSince`. */
  private systemLocks = 0;
  private pendingLockAuditEvents = 0;
  private pendingRestoredAuditEvent = false;
  /** Attachment files a just finished restore did not bring back; told once after the unlock. */
  private missingAttachmentsAfterRestore = 0;
  /** The one open question "Backup ohne unbrauchbare Anhänge erstellen?". */
  private pendingSkippingBackup: PendingSkippingBackup | null = null;
  /** 'unlocked' events in unlock order; a quick unlock has its own type. */
  private readonly pendingUnlockedAuditEvents: Array<
    'unlocked' | 'unlocked-with-key' | 'unlocked-with-windows-hello'
  > = [];
  /** A Windows Hello unlock or enrolment is running; a second click is refused, not queued. */
  private windowsHelloBusy = false;
  private pendingAuditFlush: Promise<void> | null = null;
  private backupTimer: NodeJS.Timeout | null = null;
  private authorizedBackupFolder: string | null = null;
  private pendingSetupTimer: NodeJS.Timeout | null = null;
  private pendingSetupSession: { pendingId: string; epoch: number } | null = null;
  private automaticBackupRunning = false;
  // Strength ratings are derived from secrets; no way into the locked state may keep them.
  private readonly authentication = new AuthenticationSession(clearPasswordStrengthMemo);
  private readonly authenticationOperations = new SerialExecutor();
  private readonly factorOperations = new SerialExecutor();
  private readonly settingsOperations = new SerialExecutor();
  private readonly productivityOperations = new SerialExecutor();
  private readonly backupOperations = new SerialExecutor();
  /** ADR 0012; null while BROWSER_BRIDGE_AVAILABLE is off or main passed no adapters. */
  private readonly browserBridge: BrowserBridgeParts | null;
  /** A recovery or a restored backup ends every pairing before the bridge listens again. */
  private forgetBrowserPairingsOnUnlock = false;
  private readonly importMappingProfileOperations = new SerialExecutor();
  private readonly vaultPackageOperations = new SerialExecutor();
  private readonly breachOperations = new SerialExecutor();

  public constructor(options: VaultaControllerOptions) {
    this.rootDir = path.resolve(options.rootDir);
    this.version = options.version;
    this.getWindow = options.getWindow;
    this.getOrigin = options.getOrigin;
    this.onStateChanged = options.onStateChanged;
    this.onVaultChanged = options.onVaultChanged ?? (() => undefined);
    this.onAutoLockDeadlineChanged = options.onAutoLockDeadlineChanged ?? (() => undefined);
    this.onLocked = options.onLocked;
    this.backgroundWarnings = new BackgroundWarnings(options.onBackgroundWarning);
    this.desktopSettingsPolicy = options.desktopSettingsPolicy ?? null;
    this.platform = toAppPlatform(options.platform ?? process.platform);
    this.movedDataFolder = options.movedDataFolder ?? null;
    this.transactions = new MultiFileTransactionService({
      rootDir: this.rootDir,
      onRollbackFailed: (recovered) => this.handleFailedRollback(recovered),
    });
    this.atomicWriter = new AtomicFileWriter({}, this.transactions);
    const atomicWriter = this.atomicWriter;
    this.profile = new ProfileService({ rootDir: this.rootDir, atomicWriter });
    this.vaults = new VaultService({
      rootDir: this.rootDir,
      profileService: this.profile,
      atomicWriter,
      onCommitted: (commit) => this.handleVaultCommit(commit),
    });
    this.attachments = new AttachmentService({
      rootDir: this.rootDir,
      vaultService: this.vaults,
      atomicWriter,
    });
    this.vaultPackages = new VaultPackageService({
      vaultService: this.vaults,
      attachmentService: this.attachments,
      atomicWriter,
    });
    this.entryTransactions = new EntryTransactionService({
      rootDir: this.rootDir,
      vaultService: this.vaults,
      attachmentService: this.attachments,
      transactions: this.transactions,
      getAuditService: () => this.audit,
    });
    this.backups = new BackupService({
      rootDir: this.rootDir,
      profileService: this.profile,
      atomicWriter,
    });
    this.backupHealth = new BackupHealthService({
      rootDir: this.rootDir,
      profile: this.profile,
      inspector: this.backups,
    });
    this.audit = this.createAuditService(this.settings);
    this.duplicateMerges = new DuplicateMergeCoordinator({
      rootDir: this.rootDir,
      vaultService: this.vaults,
      attachmentService: this.attachments,
      getAuditService: () => this.audit,
      transactions: this.transactions,
      duplicates: this.duplicates,
      lifecycle: this.lifecycle,
    });
    this.migrations = new PersistentMigrationService({
      rootDir: this.rootDir,
      profileService: this.profile,
      backupService: this.backups,
      atomicWriter,
      embeddedInspectors: [
        createVaultDocumentEmbeddedMigrationAdapter(this.vaults),
        {
          id: 'audit-document',
          formatName: 'auditLog',
          currentVersion: AUDIT_DOCUMENT_FORMAT_VERSION,
          matches: (relativePath) => relativePath === 'audit.vaulta',
          readVersion: () => this.audit.inspectStoredDocumentFormatVersion(),
        },
      ],
    });
    this.factors = new FactorService({
      profile: this.profile,
      origin: this.getOrigin,
      onAuthenticationExpired: (challengeId) => {
        if (!this.authentication.cancelChallenge(challengeId)) return;
        this.profile.lock();
        void this.emitState().catch(() => undefined);
      },
    });
    this.quickUnlock = new QuickUnlockService({
      factors: this.factors,
      profile: this.profile,
      loadAdapter: options.windowsHello?.loadAdapter ?? createWindowsHelloLoader(),
      deviceDir: options.windowsHello?.deviceDir ?? null,
      credentialPrefix: HELLO_CREDENTIAL_PREFIX,
    });
    this.clipboard = new ClipboardService({
      clipboard,
      onCleared: options.onClipboardCleared,
    });
    this.autoLock = new AutoLockService({
      onLock: async () => this.lock(),
      onDeadlineChanged: (autoLockAt) => {
        if (!this.authentication.isAuthenticated(this.profile.isUnlocked())) return;
        try {
          this.onAutoLockDeadlineChanged({ autoLockAt });
        } catch {
          // A closing window must not disturb the lock timer.
        }
      },
    });
    this.trashRetention = new TrashRetentionService({
      onError: (error) =>
        this.backgroundWarnings.report(
          'trash-sweep',
          messages().desktop.warnings.trashSweep,
          error,
        ),
    });
    this.removeDerivationFallbackListener = setDerivationFallbackListener(() =>
      this.reportDerivationInProcess(),
    );
    this.browserBridge =
      BROWSER_BRIDGE_AVAILABLE && options.browserBridge
        ? this.createBrowserBridge(options.browserBridge)
        : null;
  }

  /** The Argon2id worker could not start; the derivation runs in the main process instead. */
  private reportDerivationInProcess(): void {
    if (this.derivationInProcessNoticed) return;
    this.derivationInProcessNoticed = true;
    this.backgroundWarnings.report(
      'derivation-in-process',
      messages().desktop.warnings.derivationInProcess,
    );
  }

  public async initialize(): Promise<AppState> {
    let recovering = true;
    try {
      await mkdir(this.rootDir, { recursive: true, mode: 0o700 });
      await this.entryTransactions.recoverInterruptedTransaction();
      await this.cleanupBreachImportStaging();
      await this.cleanupVaultPackageImportStaging();
      await this.duplicateMerges.recoverOrphanedStaging();
      await this.backups.recoverInterruptedRestore(undefined, () => {
        this.restoreRolledBack = true;
      });
      await this.migrations.recoverInterruptedWrites();
      recovering = false;
      await this.migrations.inspect();
      if ((await this.profile.hasProfile()) && this.profile.isUnlocked()) {
        const epoch = this.authentication.begin();
        try {
          await this.loadUnlockedData(epoch);
          this.authentication.complete(this.profile.isUnlocked(), epoch);
          this.startAuthenticatedServices();
        } catch (error) {
          this.authentication.reset();
          this.factors.clearPending();
          throw error;
        }
      }
    } catch (error) {
      const problem = await this.startupProblemFor(error, recovering);
      // A raw file-system error names the path; startup shows the mapped German text instead.
      if (problem === null) throw toVaultaError(error);
      reportDiagnostic('storage.damaged', error, { reason: problem });
      this.startupProblem = problem;
    }
    return this.getState();
  }

  /**
   * A damaged profile, or an interrupted file change whose journal or rollback copy is itself
   * damaged, does not heal on the next start. The app starts into the restore screen instead.
   * Other failures (a locked or unreadable folder) stay startup errors that a retry may fix.
   */
  private async startupProblemFor(
    error: unknown,
    recovering: boolean,
  ): Promise<StartupProblem | null> {
    const headerError = await this.profile.readPublicHeader().then(
      () => null,
      (caught: unknown) => caught,
    );
    if (headerError instanceof VaultaError && headerError.code === 'CORRUPT_DATA') return 'profile';
    const reason = toVaultaError(error);
    return recovering && (reason.code === 'CORRUPT_DATA' || reason.code === 'CONFLICT')
      ? 'interrupted-change'
      : null;
  }

  /**
   * Vault, audit or attachment files without profile.json belong to a lost profile. A new
   * profile could never open them, so setup waits for a restore instead of starting over them.
   */
  private async assertNoDataWithoutProfile(): Promise<void> {
    if (await this.profile.hasProfile()) return;
    const missingAsEmpty = (error: unknown): string[] => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    };
    const [vaultFiles, attachmentFolders, auditFile] = await Promise.all([
      readdir(path.join(this.rootDir, 'vaults')).catch(missingAsEmpty),
      readdir(path.join(this.rootDir, 'attachments')).catch(missingAsEmpty),
      stat(path.join(this.rootDir, 'audit.vaulta')).then(() => ['audit.vaulta'], missingAsEmpty),
    ]);
    if (vaultFiles.length + attachmentFolders.length + auditFile.length === 0) return;
    throw VaultaError.from('CONFLICT', messages().errors.profile.missingWithVaultData);
  }

  private assertNoStartupProblem(): void {
    if (this.startupProblem === null) return;
    throw VaultaError.from('CORRUPT_DATA', messages().errors.startupProblem[this.startupProblem]);
  }

  public dispose(): void {
    // Quitting must not wait for an open Windows Hello prompt (ADR 0011).
    this.cancelWindowsHelloPrompt();
    // quitApplication locked first; this only covers a quit that skipped it.
    this.browserBridge?.prompt.cancel();
    void this.browserBridge?.setup.lock().catch(() => undefined);
    this.removeDerivationFallbackListener();
    this.authorizedBackupFolder = null;
    this.pendingSkippingBackup = null;
    this.clearPendingSetupSession();
    this.authentication.reset();
    this.cancelScheduledStatePush();
    this.cancelDayChangeSignal();
    this.autoLock.stop();
    this.clipboard.dispose();
    this.factors.clearPending();
    this.importer.clear();
    this.importMappingProfiles.clear();
    this.pendingVaultPackageImports.clear();
    this.localJobs.clear();
    this.recoveryReadiness.resetAfterRecoveryRotation();
    this.lastBreachReport = null;
    this.lastBreachReportRevision = null;
    this.trashRetention.stop();
    this.dataQualityFindings.clear();
    this.pendingDataQualityFixes.clear();
    this.pendingIntegrityReports.clear();
    this.entryViews.clearCaches();
    this.templates = new TemplateService();
    this.productivity = new ProductivityService();
    this.vaults.clearCachedDocuments?.();
    this.profile.lock();
    if (this.backupTimer !== null) clearInterval(this.backupTimer);
    this.backupTimer = null;
  }

  public async getState(): Promise<AppState> {
    if (this.startupProblem !== null) {
      return {
        hasProfile: true,
        locked: true,
        activeVaultId: null,
        vaults: [],
        factorStatus: structuredClone(EMPTY_FACTORS),
        settings: null,
        autoLockAt: null,
        version: this.version,
        platform: this.platform,
        trayAvailable: this.isTrayAvailable(),
        profileDamaged: this.startupProblem,
      };
    }
    const hasProfile = await this.profile.hasProfile();
    const locked = !this.authentication.isAuthenticated(this.profile.isUnlocked());
    const epoch = locked
      ? null
      : this.authentication.requireAuthenticated(this.profile.isUnlocked());
    const factorStatus = hasProfile
      ? await this.readFactorStatus(!locked)
      : structuredClone(EMPTY_FACTORS);
    const vaults = locked ? [] : await this.vaults.listVaults();
    if (epoch !== null) this.assertAuthenticated(epoch);
    if (
      !locked &&
      this.activeVaultId !== null &&
      !vaults.some((vault) => vault.id === this.activeVaultId && vault.unavailable === undefined)
    ) {
      this.activeVaultId = firstAvailableVaultId(vaults);
    }
    return {
      hasProfile,
      locked,
      activeVaultId: locked ? null : this.activeVaultId,
      vaults,
      factorStatus,
      settings: locked ? null : structuredClone(this.settings),
      autoLockAt: locked ? null : this.autoLock.getDeadline(),
      version: this.version,
      platform: this.platform,
      trayAvailable: this.isTrayAvailable(),
      ...(locked && this.restoreRolledBack ? { restoreRolledBack: true as const } : {}),
    };
  }

  private isTrayAvailable(): boolean {
    return this.desktopSettingsPolicy?.isTrayAvailable?.() === true;
  }

  /**
   * ADR 0013: main builds its display texts (entry details, findings, password strength) in the
   * current language. After a switch nothing cached in the old one is served again, and the
   * renderer gets the state, for instance the name of an unreadable vault, in the new one.
   */
  public onLanguageChanged(): Promise<AppState> {
    this.entryViews.clearCaches();
    this.localJobs.discardResults();
    clearPasswordStrengthMemo();
    return this.emitState();
  }

  public activity(): void {
    if (this.authentication.isAuthenticated(this.profile.isUnlocked())) this.autoLock.activity();
  }

  /**
   * Locks the session. Every cleanup step runs on its own so that one failing step cannot keep
   * the keys alive: the key material is erased in a finally, the renderer is always told, and the
   * call never rejects. A failed cleanup step becomes one background warning of kind 'lock'.
   */
  public async lock(): Promise<void> {
    const previousState = this.authentication.getState();
    const wasAuthenticated = this.authentication.isAuthenticated(this.profile.isUnlocked());
    const failures: unknown[] = [];
    let clipboardCleared: Promise<boolean> = Promise.resolve(false);
    const attempt = (step: () => void): void => {
      try {
        step();
      } catch (error) {
        failures.push(error);
      }
    };
    try {
      this.authorizedBackupFolder = null;
      this.derivationInProcessNoticed = false;
      this.authentication.reset();
      if (wasAuthenticated) this.pendingLockAuditEvents += 1;
      attempt(() => this.clearPendingSetupSession());
      attempt(() => this.cancelWindowsHelloPrompt());
      attempt(() => {
        this.pendingSkippingBackup = null;
      });
      attempt(() => this.cancelScheduledStatePush());
      attempt(() => this.cancelDayChangeSignal());
      attempt(() => this.autoLock.stop());
      // Ownership and the timer end here; the asynchronous read and clear is awaited below.
      attempt(() => {
        clipboardCleared = this.clipboard.clearOwnedValue();
      });
      attempt(() => this.factors.clearPending());
      attempt(() => this.importer.clear());
      attempt(() => this.importMappingProfiles.clear());
      attempt(() => this.pendingVaultPackageImports.clear());
      attempt(() => this.localJobs.clear());
      this.lastBreachReport = null;
      this.lastBreachReportRevision = null;
      attempt(() => this.trashRetention.stop());
      attempt(() => this.dataQualityFindings.clear());
      attempt(() => this.pendingDataQualityFixes.clear());
      attempt(() => this.pendingIntegrityReports.clear());
      attempt(() => this.entryViews.clearCaches());
      this.templates = new TemplateService();
      this.productivity = new ProductivityService();
      attempt(() => this.importVaults.clear());
      attempt(() => this.pendingVaultNames.clear());
      // ADR 0012: the pipe closes and every session ends while the profile can still finish a
      // pairing it is writing; the bridge answers nothing once the session was reset above.
      attempt(() => this.browserBridge?.prompt.cancel());
      if (this.browserBridge !== null) {
        try {
          await this.browserBridge.setup.lock();
        } catch (error) {
          failures.push(error);
        }
      }
    } finally {
      this.authentication.reset();
      attempt(() => this.vaults.clearCachedDocuments?.());
      attempt(() => this.profile.lock());
      this.activeVaultId = null;
    }
    // The keys are gone; the renderer learns of the lock only once the clipboard is cleared.
    try {
      await clipboardCleared;
    } catch (error) {
      failures.push(error);
    }
    attempt(() => this.configureAutomaticBackups());
    if (previousState !== 'locked' || wasAuthenticated) attempt(() => this.onLocked());
    try {
      await this.emitState();
    } catch (error) {
      failures.push(error);
    }
    if (failures.length > 0) {
      this.backgroundWarnings.report('lock', messages().desktop.warnings.lock, failures[0]);
    }
  }

  public clearClipboard(): Promise<boolean> {
    return this.clipboard.clearManually();
  }

  /** Clears a copied secret and waits for running clipboard calls; will-quit awaits it. */
  public clearClipboardBeforeQuit(): Promise<void> {
    return this.clipboard.settle();
  }

  /** The desktop shell (tray, reminders) reports its background failures through the same rules. */
  public reportBackgroundWarning(
    kind: BackgroundWarningKind,
    warning: { message: string; action: string | null },
    cause?: unknown,
  ): void {
    this.backgroundWarnings.report(kind, warning, cause);
  }

  public async beginSetup(input: SetupBeginInput) {
    return this.authenticationOperations.run(async () => {
      this.assertNoStartupProblem();
      await this.assertNoDataWithoutProfile();
      const epoch = this.authentication.begin();
      try {
        const result = await this.profile.beginSetup(input.masterPassword, input.enableRecovery);
        this.authentication.assertEpoch(epoch);
        this.pendingVaultNames.set(result.pendingId, input.vaultName.trim());
        this.pendingSetupSession = { pendingId: result.pendingId, epoch };
        this.armPendingSetupTimeout(result.pendingId, epoch);
        return result;
      } catch (error) {
        this.clearPendingSetupSession();
        this.authentication.reset();
        this.pendingVaultNames.clear();
        this.profile.lock();
        throw error;
      }
    });
  }

  public async completeSetup(input: SetupCompleteInput): Promise<AppState> {
    return this.authenticationOperations.run(async () => {
      const pendingSetup = this.pendingSetupSession;
      if (pendingSetup === null || pendingSetup.pendingId !== input.pendingId) {
        throw VaultaError.from('NOT_FOUND', messages().errors.profile.pendingSetupNotFound);
      }
      const epoch = pendingSetup.epoch;
      this.authentication.assertEpoch(epoch);
      let profileWritten = false;
      // Once every file is written the setup is complete; a lock after that is not a failure.
      let setupWritten = false;
      try {
        const vaultName = this.pendingVaultNames.get(input.pendingId);
        if (vaultName === undefined)
          throw VaultaError.from('NOT_FOUND', messages().errors.profile.pendingSetupNotFound);
        await this.profile.completeSetup(input.pendingId, input.confirmation);
        profileWritten = true;
        // No device file of an earlier profile of this build survives a new one (ADR 0011).
        await this.forgetAllWindowsHello();
        this.authentication.assertEpoch(epoch);
        this.pendingVaultNames.delete(input.pendingId);
        this.settings = cloneSettings();
        await this.profile.setProtectedMetadata(SETTINGS_NAMESPACE, protectedValue(this.settings));
        this.authentication.assertEpoch(epoch);
        await this.profile.setProtectedMetadata(TEMPLATES_NAMESPACE, []);
        this.authentication.assertEpoch(epoch);
        await this.profile.setProtectedMetadata(SAVED_VIEWS_NAMESPACE, []);
        this.authentication.assertEpoch(epoch);
        await this.profile.setProtectedMetadata(
          IMPORT_MAPPING_PROFILES_NAMESPACE,
          this.importMappingProfiles.exportSnapshot(),
        );
        this.authentication.assertEpoch(epoch);
        const vault = await this.vaults.createVault(vaultName, '#14b8a6');
        this.authentication.assertEpoch(epoch);
        this.activeVaultId = vault.id;
        await this.profile.setProtectedMetadata(ACTIVE_VAULT_NAMESPACE, vault.id);
        this.authentication.assertEpoch(epoch);
        this.audit = this.createAuditService(this.settings);
        await this.audit.record({ type: 'profile-created' });
        this.authentication.assertEpoch(epoch);
        await this.audit.record({ type: 'vault-created', vaultId: vault.id });
        setupWritten = true;
        this.authentication.assertEpoch(epoch);
        await this.loadUnlockedData(epoch);
        this.authentication.assertEpoch(epoch);
        this.authentication.complete(this.profile.isUnlocked(), epoch);
        this.clearPendingSetupSession();
        this.startAuthenticatedServices();
        return this.emitState();
      } catch (error) {
        const stale = !this.authentication.isAuthenticating(epoch);
        if (stale || this.profile.isUnlocked()) {
          this.clearPendingSetupSession();
          this.authentication.reset();
          this.factors.clearPending();
          this.pendingVaultNames.clear();
          this.profile.lock();
        }
        if (profileWritten && !setupWritten) await this.discardIncompleteSetup();
        throw error;
      }
    });
  }

  /**
   * Setup is all or nothing: a profile it wrote but could not finish is removed with the
   * vault and audit files it created. Setup only starts on a data folder without these files
   * (see assertNoDataWithoutProfile), so nothing older is removed. Best effort: what stays
   * behind makes the next setup point to the restore instead.
   */
  private async discardIncompleteSetup(): Promise<void> {
    this.activeVaultId = null;
    await this.forgetAllWindowsHello();
    const vaultFiles = await readdir(path.join(this.rootDir, 'vaults')).catch(() => []);
    const files = [
      'profile.json',
      'audit.vaulta',
      ...vaultFiles.map((name) => path.join('vaults', name)),
    ];
    await Promise.all(
      files.flatMap((file) =>
        [file, `${file}.previous`].map((target) =>
          rm(path.join(this.rootDir, target), { force: true }).catch(() => undefined),
        ),
      ),
    );
  }

  public async unlock(input: UnlockInput) {
    return this.authenticationOperations.run(async () => {
      this.assertNoStartupProblem();
      this.assertNotRateLimited();
      await this.transactions.completePendingRecovery();
      const epoch = this.authentication.begin();
      const systemLocks = this.systemLocks;
      try {
        const result = await this.factors.beginUnlock(input.masterPassword, input.totpCode);
        this.authentication.assertEpoch(epoch);
        if (result.status === 'totp-required') this.assertNoSystemLockSince(systemLocks);
        if (result.status === 'unlocked') await this.finishUnlock(epoch);
        else if (result.status === 'security-key-required' && result.challengeId !== undefined)
          this.authentication.awaitChallenge(result.challengeId, epoch);
        else this.authentication.reset();
        return result;
      } catch (error) {
        this.authentication.reset();
        this.factors.cancelAuthentication();
        this.profile.lock();
        this.registerUnlockFailure(error);
        throw error;
      }
    });
  }

  /**
   * The code step of an unlock with TOTP. The gate from the password step waits in the factor
   * service while the session stays locked; a wrong code counts like a wrong password.
   */
  public async completeTotpUnlock(input: CompleteTotpUnlockInput) {
    return this.authenticationOperations.run(async () => {
      this.assertNoStartupProblem();
      this.assertNotRateLimited();
      await this.transactions.completePendingRecovery();
      const epoch = this.authentication.begin();
      const systemLocks = this.systemLocks;
      let challengeId: string | undefined;
      try {
        const result = await this.factors.completeTotpUnlock(input.pendingId, input.totpCode);
        challengeId = result.challengeId;
        this.authentication.assertEpoch(epoch);
        if (result.status !== 'unlocked') this.assertNoSystemLockSince(systemLocks);
        if (result.status === 'unlocked') await this.finishUnlock(epoch);
        else if (result.status === 'security-key-required' && result.challengeId !== undefined)
          this.authentication.awaitChallenge(result.challengeId, epoch);
        else this.authentication.reset();
        return result;
      } catch (error) {
        this.authentication.reset();
        // Only a challenge this step created is cancelled: after a wrong code the gate waits for
        // the next try, unless Windows locked or went to standby while the code was checked.
        if (this.systemLocks !== systemLocks) this.factors.cancelAuthentication();
        else if (challengeId !== undefined) this.factors.cancelAuthentication(challengeId);
        this.profile.lock();
        this.registerUnlockFailure(error);
        throw error;
      }
    });
  }

  /** 'Zurück' on the code step: the held gate key is erased now, not at expiry. */
  public async cancelTotpUnlock(input: CancelTotpUnlockInput): Promise<void> {
    // Queued behind a code check in flight, so it never races the step it would end.
    await this.authenticationOperations.run(() => {
      this.factors.cancelTotpUnlock(input.pendingId);
      return Promise.resolve();
    });
  }

  public async completeSecurityKey(input: CompleteSecurityKeyInput) {
    return this.authenticationOperations.run(async () => {
      this.assertNotRateLimited();
      const epoch = this.authentication.assertChallenge(input.challengeId);
      try {
        const result = await this.factors.completeUnlock(input);
        this.authentication.assertEpoch(epoch);
        if (result.unlocked) await this.finishUnlock(epoch);
        return result;
      } catch (error) {
        this.authentication.reset();
        this.factors.cancelAuthentication();
        this.profile.lock();
        this.registerUnlockFailure(error);
        throw error;
      }
    });
  }

  public async cancelSecurityKey(input: CancelSecurityKeyInput): Promise<void> {
    if (!this.authentication.cancelChallenge(input.challengeId)) return;
    this.factors.cancelAuthentication(input.challengeId);
    this.profile.lock();
    await this.emitState();
  }

  /**
   * Direct unlock with a security key (ADR 0011), step 1: one challenge for every key with a slot.
   * It waits like the key step after the password; `cancelSecurityKey` ends it as well.
   */
  public async beginKeyUnlock(): Promise<KeyUnlockChallenge> {
    this.assertKeyUnlockAvailable();
    return this.authenticationOperations.run(async () => {
      this.assertNoStartupProblem();
      this.assertNotRateLimited();
      await this.transactions.completePendingRecovery();
      const epoch = this.authentication.begin();
      try {
        const result = await this.factors.beginKeyUnlock();
        this.authentication.awaitChallenge(result.challengeId, epoch);
        return result;
      } catch (error) {
        this.authentication.reset();
        this.factors.cancelAuthentication();
        this.profile.lock();
        throw error;
      }
    });
  }

  /** Step 2: key, key PIN and slot open the session; no master password, no TOTP (F1). */
  public async completeKeyUnlock(
    input: CompleteKeyUnlockInput,
  ): Promise<WebAuthnAuthenticationResult> {
    this.assertKeyUnlockAvailable();
    return this.authenticationOperations.run(async () => {
      this.assertNotRateLimited();
      const epoch = this.authentication.assertChallenge(input.challengeId);
      try {
        const result = await this.factors.completeKeyUnlock(input);
        this.authentication.assertEpoch(epoch);
        await this.finishUnlock(epoch);
        return result;
      } catch (error) {
        this.authentication.reset();
        this.factors.cancelAuthentication();
        this.profile.lock();
        // A wrong key, a key without its PIN or a changed slot counts like a wrong password.
        this.registerUnlockFailure(error);
        throw error;
      }
    });
  }

  /** The KEY_UNLOCK_AVAILABLE guard; on in every variant since the owner's acceptance. */
  private assertKeyUnlockAvailable(): void {
    if (!KEY_UNLOCK_AVAILABLE) {
      throw VaultaError.from('FEATURE_DISABLED', messages().errors.factors.keyUnlockUnavailable);
    }
  }

  /**
   * Unlock with Windows Hello (ADR 0011): one Hello gesture replaces the master password; TOTP and
   * a registered security key are still asked, through the same steps as after the password.
   */
  public async quickUnlockHello(): Promise<UnlockResult> {
    this.assertWindowsHelloAvailable();
    return this.whileWindowsHelloIdle(() =>
      this.authenticationOperations.run(async () => {
        this.assertNoStartupProblem();
        this.assertNotRateLimited();
        await this.transactions.completePendingRecovery();
        const epoch = this.authentication.begin();
        const systemLocks = this.systemLocks;
        try {
          const result = await this.quickUnlock.unlock(() => this.windowForPrompt());
          this.authentication.assertEpoch(epoch);
          // The gate opened without the master password; Windows Hello stays usable.
          if (result.status !== 'unlocked')
            this.assertNoSystemLockSince(systemLocks, messages().errors.session.systemLocked);
          if (result.status === 'unlocked') await this.finishUnlock(epoch);
          else if (result.status === 'security-key-required' && result.challengeId !== undefined)
            this.authentication.awaitChallenge(result.challengeId, epoch);
          else this.authentication.reset();
          return result;
        } catch (error) {
          this.authentication.reset();
          this.factors.cancelAuthentication();
          this.profile.lock();
          this.registerUnlockFailure(error);
          throw error;
        }
      }),
    );
  }

  /** Enrolment needs the unlocked session and the master password again. */
  public async enableWindowsHello(input: { masterPassword: string }): Promise<void> {
    this.assertWindowsHelloAvailable();
    const epoch = this.requireUnlocked();
    await this.whileWindowsHelloIdle(() =>
      this.factorOperations.run(() =>
        this.quickUnlock.enable(
          input.masterPassword,
          () => this.windowForPrompt(),
          () => this.assertAuthenticated(epoch),
        ),
      ),
    );
    this.assertAuthenticated(epoch);
    await this.recordAfterSave({ type: 'windows-hello-enabled' });
    this.assertAuthenticated(epoch);
    await this.emitState();
  }

  /** Turning Windows Hello off needs no master password: it only strengthens protection. */
  public async disableWindowsHello(): Promise<void> {
    this.assertWindowsHelloAvailable();
    const epoch = this.requireUnlocked();
    const removed = await this.factorOperations.run(() => this.quickUnlock.disable());
    this.assertAuthenticated(epoch);
    if (!removed) {
      throw VaultaError.from('NOT_FOUND', messages().errors.windowsHello.notConfigured);
    }
    await this.recordAfterSave({ type: 'windows-hello-disabled' });
    this.assertAuthenticated(epoch);
    await this.emitState();
  }

  /** The WINDOWS_HELLO_AVAILABLE guard; on in every variant since the owner's acceptance. */
  private assertWindowsHelloAvailable(): void {
    if (!WINDOWS_HELLO_AVAILABLE) {
      throw VaultaError.from('FEATURE_DISABLED', messages().errors.windowsHello.unavailable);
    }
  }

  private async whileWindowsHelloIdle<T>(operation: () => Promise<T>): Promise<T> {
    if (this.windowsHelloBusy) {
      throw VaultaError.from('CONFLICT', messages().errors.windowsHello.alreadyOpen);
    }
    this.windowsHelloBusy = true;
    try {
      return await operation();
    } finally {
      this.windowsHelloBusy = false;
    }
  }

  /** Ends an open Windows Hello prompt; with the switch off none can be open. */
  private cancelWindowsHelloPrompt(): void {
    if (this.windowsHelloBusy) this.quickUnlock.cancelPrompts();
  }

  /**
   * Brings the Kryptris window to the front before a Windows Hello prompt, which Windows may
   * otherwise open behind it, and returns its native handle for the module (ADR 0011).
   */
  private windowForPrompt(): Buffer | null {
    const window = this.getWindow();
    if (window === null || window.isDestroyed()) return null;
    if (window.isMinimized()) window.restore();
    window.show();
    window.focus();
    return window.getNativeWindowHandle();
  }

  /**
   * Ends the Windows Hello enrolment of the unlocked profile after an event of ADR 0011's table
   * (password change, recovery, package import, a factor added or removed). Best effort: the
   * change itself is done; what stays behind is removed at the next unlock. Resolves with
   * whether an enrolment ended, so that a caller without its own state push can send one.
   */
  private async invalidateWindowsHello(): Promise<boolean> {
    if (!WINDOWS_HELLO_AVAILABLE) return false;
    try {
      const removed = await this.factorOperations.run(() => this.quickUnlock.disable());
      if (removed) await this.recordAfterSave({ type: 'windows-hello-disabled' });
      return removed;
    } catch (error) {
      reportDiagnostic('windows-hello.failed', error, { reason: 'invalidate' });
      return false;
    }
  }

  /** Every device file of this build ends with a new, discarded or restored profile. */
  private async forgetAllWindowsHello(): Promise<void> {
    if (!WINDOWS_HELLO_AVAILABLE) return;
    await this.quickUnlock.forgetAll().catch((error: unknown) => {
      reportDiagnostic('windows-hello.failed', error, { reason: 'forget-all' });
    });
  }

  // -------------------------------------------------------------------------------------------
  // Browser bridge (ADR 0012)

  private createBrowserBridge(adapters: BrowserBridgeAdapters): BrowserBridgeParts {
    const prompt = new BrowserPairingPrompt({
      show: adapters.onPairingRequest,
      flash: adapters.flash,
    });
    const service = new BrowserBridgeService({
      store: this.profile,
      logins: {
        candidates: () => this.browserLoginCandidates(),
        get: (entryId) => this.browserLogin(entryId),
      },
      loadTransport: adapters.loadTransport,
      pipeName: adapters.pipeName,
      isUnlocked: () => this.authentication.isAuthenticated(this.profile.isUnlocked()),
      verifyMasterPassword: async (password) => {
        if (!(await this.profile.verifyMasterPassword(password))) {
          throw VaultaError.from('AUTH_FAILED', messages().errors.masterPassword.wrong);
        }
      },
      confirmPairing: prompt.confirm,
      notify: adapters.notify,
      // Entry ID and pairing ID only: no address and no browser name (ADR 0001, invariant 7).
      recordHandover: async ({ entryId, pairingId }) => {
        await this.audit.record({ type: 'browser-credentials-handed-over', entryId, pairingId });
      },
      onUnavailable: (code) =>
        this.backgroundWarnings.report(
          'browser-bridge',
          code === 'squatted'
            ? messages().browserBridge.warnings.squatted
            : messages().browserBridge.warnings.notListening,
          new BrowserBridgeError(code === 'squatted' ? 'squatted' : 'start-failed'),
        ),
      onChanged: adapters.onChanged,
    });
    const setup = new BrowserBridgeSetup({
      bridge: service,
      registration: adapters.registration,
      onStale: () => {
        const m = messages();
        this.backgroundWarnings.report('browser-registration', {
          message: m.browserBridge.warnings.stale.message,
          action: m.browserBridge.warnings.stale.action(
            m.nav.settings,
            m.settingsTabs.security,
            m.browserBridge.title,
          ),
        });
        adapters.onChanged();
      },
      report: (error) =>
        this.backgroundWarnings.report(
          'browser-registration',
          messages().browserBridge.warnings.registration,
          error,
        ),
    });
    return { service, setup, prompt };
  }

  /** Login entries outside the trash, without passwords. */
  private async browserLoginCandidates(): Promise<BrowserLoginCandidate[]> {
    const documents = await this.readAllVaults();
    return documents.flatMap((document) =>
      document.entries.flatMap((entry) =>
        entry.deletedAt === null && entry.data.type === 'credential'
          ? [
              {
                entryId: entry.id,
                title: entry.title,
                username: entry.data.value.username,
                websites: [...entry.data.value.websites],
              },
            ]
          : [],
      ),
    );
  }

  private async browserLogin(
    entryId: string,
  ): Promise<{ websites: string[]; username: string; password: string } | null> {
    for (const document of await this.readAllVaults()) {
      const entry = document.entries.find((candidate) => candidate.id === entryId);
      if (entry === undefined) continue;
      if (entry.deletedAt !== null || entry.data.type !== 'credential') return null;
      const { websites, username, password } = entry.data.value;
      return { websites: [...websites], username, password };
    }
    return null;
  }

  /**
   * After every unlock (ADR 0012): first the pairings a recovery or a restored backup ended,
   * then the bridge listens if switched on and the registration follows the switch. Runs
   * beside the unlock; a failure goes to the error log and the bridge stays silent.
   */
  private syncBrowserBridgeAfterUnlock(): void {
    const bridge = this.browserBridge;
    if (bridge === null) return;
    void (async () => {
      if (this.forgetBrowserPairingsOnUnlock) {
        await bridge.service.forgetPairings();
        if (this.authentication.isAuthenticated(this.profile.isUnlocked())) {
          this.forgetBrowserPairingsOnUnlock = false;
        }
      }
      await bridge.setup.afterUnlock();
    })().catch((error: unknown) =>
      reportDiagnostic('browser-bridge.failed', error, { reason: 'after-unlock' }),
    );
  }

  private requireBrowserBridge(): BrowserBridgeParts {
    if (this.browserBridge === null) {
      throw new VaultaError('FEATURE_DISABLED', messages().browserBridge.blocked['feature-off']);
    }
    return this.browserBridge;
  }

  /** The setting, the connected browsers and the open pairing request; never a secret. */
  public async getBrowserBridgeStatus(): Promise<BrowserBridgeStatusDto> {
    const bridge = this.requireBrowserBridge();
    const epoch = this.requireUnlocked();
    const status = await this.browserBridgeCall(() => bridge.setup.status());
    const pairings = await bridge.service.pairings();
    this.assertAuthenticated(epoch);
    const registration = status.registration;
    return {
      enabled: status.enabled,
      listening: status.listening,
      registration: registration.state,
      blocker: registration.state === 'unavailable' ? registration.reason : null,
      pairings,
      handovers: bridge.service.handovers(),
      pairingRequest: bridge.prompt.current(),
    };
  }

  /** On needs the master password again (it weakens the protection); off does not. */
  public async setBrowserBridgeEnabled(input: {
    enabled: boolean;
    masterPassword?: string;
  }): Promise<BrowserBridgeStatusDto> {
    const bridge = this.requireBrowserBridge();
    const epoch = this.requireUnlocked();
    await this.browserBridgeCall(() =>
      bridge.setup.setEnabled(input.enabled, input.masterPassword ?? ''),
    );
    this.assertAuthenticated(epoch);
    return this.getBrowserBridgeStatus();
  }

  /** The user confirmed that keys pointing to another relay may point here. */
  public async confirmBrowserReregistration(): Promise<BrowserBridgeStatusDto> {
    const bridge = this.requireBrowserBridge();
    const epoch = this.requireUnlocked();
    await this.browserBridgeCall(() => bridge.setup.confirmReregistration());
    this.assertAuthenticated(epoch);
    return this.getBrowserBridgeStatus();
  }

  /** "Trennen": the pairing ends at once. */
  public async revokeBrowserPairing(input: { pairingId: string }): Promise<BrowserBridgeStatusDto> {
    const bridge = this.requireBrowserBridge();
    const epoch = this.requireUnlocked();
    await this.browserBridgeCall(() => bridge.service.revoke(input.pairingId));
    this.assertAuthenticated(epoch);
    return this.getBrowserBridgeStatus();
  }

  /** "Wieder aktivieren" after a pause. */
  public async resumeBrowserPairing(input: { pairingId: string }): Promise<BrowserBridgeStatusDto> {
    const bridge = this.requireBrowserBridge();
    const epoch = this.requireUnlocked();
    await this.browserBridgeCall(() => bridge.service.resume(input.pairingId));
    this.assertAuthenticated(epoch);
    return this.getBrowserBridgeStatus();
  }

  /** "Verbinden" (with the browser name) or "Ablehnen" in the pairing dialog. */
  public async answerBrowserPairing(input: {
    requestId: string;
    accept: boolean;
    browserName?: string;
  }): Promise<void> {
    const bridge = this.requireBrowserBridge();
    this.requireUnlocked();
    await this.browserBridgeCall(() => {
      bridge.prompt.answer(input);
      return Promise.resolve();
    });
  }

  /** The bridge's own errors carry codes only; the user gets the catalogue's text. */
  private async browserBridgeCall<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation();
    } catch (error) {
      throw this.toBrowserBridgeError(error);
    }
  }

  private toBrowserBridgeError(error: unknown): unknown {
    const text = messages().browserBridge;
    if (error instanceof BrowserRegistrationBlockedError) {
      return error.reason === 'stale-unconfirmed'
        ? VaultaError.from('CONFLICT', text.errors.staleUnconfirmed)
        : new VaultaError('FEATURE_DISABLED', text.blocked[error.reason]);
    }
    if (error instanceof BrowserBridgeError) {
      switch (error.code) {
        case 'locked':
          return VaultaError.from('LOCKED', text.errors.locked, { cause: error });
        case 'not-found':
          return VaultaError.from('NOT_FOUND', text.errors.notFound, { cause: error });
        case 'squatted':
          return VaultaError.from('CONFLICT', text.warnings.squatted, { cause: error });
        default:
          return VaultaError.from('INTERNAL', text.errors.startFailed, { cause: error });
      }
    }
    if (error instanceof BrowserPairingAnswerError) {
      switch (error.code) {
        case 'not-entered':
          return VaultaError.from('CONFLICT', text.errors.notEntered, { cause: error });
        case 'too-early':
          return VaultaError.from('CONFLICT', text.errors.tooEarly, { cause: error });
        default:
          return VaultaError.from('NOT_FOUND', text.errors.pairingEnded, { cause: error });
      }
    }
    if (error instanceof RegistryError) {
      return VaultaError.from('INTERNAL', text.warnings.registration, { cause: error });
    }
    return error;
  }

  public async recover(input: RecoverInput): Promise<AppState> {
    return this.authenticationOperations.run(async () => {
      this.assertNoStartupProblem();
      this.assertNotRateLimited();
      await this.transactions.completePendingRecovery();
      const epoch = this.authentication.begin();
      try {
        this.factors.clearPending();
        await this.profile.recover(input.recoveryKey, input.newMasterPassword);
        this.authentication.assertEpoch(epoch);
        await this.loadUnlockedData(epoch);
        this.authentication.assertEpoch(epoch);
        await this.audit.record({ type: 'recovery-used' });
        this.authentication.assertEpoch(epoch);
        await this.audit.record({ type: 'unlocked' });
        this.authentication.assertEpoch(epoch);
        this.authentication.complete(this.profile.isUnlocked(), epoch);
        // ADR 0012: a recovery ends every pairing.
        this.forgetBrowserPairingsOnUnlock = true;
        this.startAuthenticatedServices();
        this.resetUnlockFailures();
        // The recovery dropped every factor with the header's factor data (ADR 0011).
        await this.invalidateWindowsHello();
        return this.emitState();
      } catch (error) {
        this.authentication.reset();
        this.factors.clearPending();
        this.profile.lock();
        this.registerUnlockFailure(error);
        throw error;
      }
    });
  }

  public async changeMasterPassword(input: ChangeMasterPasswordInput): Promise<void> {
    const epoch = this.requireUnlocked();
    await this.profile.changeMasterPassword(input.currentPassword, input.newPassword, () =>
      this.assertAuthenticated(epoch),
    );
    // Windows Hello ends with the password (ADR 0011); its wrap no longer opens anyway. The push
    // shows the ended enrolment; the change itself is done, so a failed push only waits.
    if (await this.invalidateWindowsHello()) await this.emitState().catch(() => undefined);
  }

  public async listVaults(): Promise<VaultSummary[]> {
    const epoch = this.requireUnlocked();
    const vaults = await this.vaults.listVaults();
    this.assertAuthenticated(epoch);
    return vaults;
  }

  public async createVault(input: VaultCreateInput): Promise<VaultSummary> {
    this.requireUnlocked();
    const document = await this.vaults.createVault(input.name, input.color);
    this.activeVaultId = document.id;
    await this.profile.setProtectedMetadata(ACTIVE_VAULT_NAMESPACE, document.id);
    await this.recordAfterSave({ type: 'vault-created', vaultId: document.id });
    await this.emitState();
    return this.summaryForVault(document);
  }

  public async updateVault(input: VaultUpdateInput): Promise<VaultSummary> {
    this.requireUnlocked();
    const document = await this.vaults.updateVault(input.id, {
      name: input.name,
      color: input.color,
    });
    await this.recordAfterSave({ type: 'vault-updated', vaultId: input.id });
    await this.emitState();
    return this.summaryForVault(document);
  }

  public async deleteVault(input: VaultDeleteInput): Promise<void> {
    this.requireUnlocked();
    if (!(await this.profile.verifyMasterPassword(input.masterPassword))) {
      throw VaultaError.from('AUTH_FAILED', messages().errors.masterPassword.wrong);
    }
    const summaries = await this.listAvailableVaults();
    // A damaged or missing vault is not deleted: its file stays for a restore.
    if (!summaries.some((vault) => vault.id === input.id)) await this.vaults.readVault(input.id);
    if (summaries.length <= 1)
      throw VaultaError.from('CONFLICT', messages().errors.vault.lastCannotBeDeleted);
    await this.vaults.deleteVault(input.id);
    await rm(path.join(this.rootDir, 'attachments', input.id), { recursive: true, force: true });
    this.productivity.deleteSavedViewsForVault(input.id);
    await this.persistSavedViews();
    await this.recordAfterSave({ type: 'vault-deleted', vaultId: input.id });
    if (this.activeVaultId === input.id) {
      this.activeVaultId = summaries.find((vault) => vault.id !== input.id)?.id ?? null;
      await this.profile.setProtectedMetadata(ACTIVE_VAULT_NAMESPACE, this.activeVaultId);
    }
    await this.emitState();
  }

  public async selectVault(id: string): Promise<void> {
    this.requireUnlocked();
    const summaries = await this.vaults.listVaults();
    const selected = summaries.find((vault) => vault.id === id);
    if (selected === undefined)
      throw VaultaError.from('NOT_FOUND', messages().errors.vault.notFound);
    // Rejects with the reason and the action when the vault cannot be opened.
    if (selected.unavailable !== undefined) await this.vaults.readVault(id);
    this.activeVaultId = id;
    await this.profile.setProtectedMetadata(ACTIVE_VAULT_NAMESPACE, id);
    await this.emitState();
  }

  public async listFolders(vaultId: string): Promise<Folder[]> {
    const epoch = this.requireUnlocked();
    const folders = structuredClone((await this.vaults.readVault(vaultId)).folders);
    this.assertAuthenticated(epoch);
    return folders;
  }

  public async createFolder(input: FolderCreateInput): Promise<Folder> {
    this.requireUnlocked();
    const folder: Folder = {
      id: randomUUID(),
      name: input.name.trim(),
      color: input.color,
      createdAt: new Date().toISOString(),
    };
    await this.vaults.mutateVault(input.vaultId, (document) => {
      if (
        document.folders.some(
          (candidate) =>
            candidate.name.toLocaleLowerCase('de') === folder.name.toLocaleLowerCase('de'),
        )
      ) {
        throw VaultaError.from('CONFLICT', messages().errors.folders.nameExists);
      }
      document.folders.push(folder);
      return undefined;
    });
    return structuredClone(folder);
  }

  public async updateFolder(input: FolderUpdateInput): Promise<Folder> {
    this.requireUnlocked();
    return this.vaults.mutateVault(input.vaultId, (document) => {
      const folder = document.folders.find((candidate) => candidate.id === input.id);
      if (folder === undefined)
        throw VaultaError.from('NOT_FOUND', messages().errors.folders.notFound);
      const duplicate = document.folders.some(
        (candidate) =>
          candidate.id !== input.id &&
          candidate.name.toLocaleLowerCase('de') === input.name.trim().toLocaleLowerCase('de'),
      );
      if (duplicate) throw VaultaError.from('CONFLICT', messages().errors.folders.nameExists);
      folder.name = input.name.trim();
      folder.color = input.color;
      return structuredClone(folder);
    });
  }

  public async deleteFolder(input: FolderDeleteInput): Promise<void> {
    this.requireUnlocked();
    await this.vaults.mutateVault(input.vaultId, (document) => {
      if (!document.folders.some((folder) => folder.id === input.id))
        throw VaultaError.from('NOT_FOUND', messages().errors.folders.notFound);
      document.folders = document.folders.filter((folder) => folder.id !== input.id);
      for (const entry of document.entries) if (entry.folderId === input.id) entry.folderId = null;
      return undefined;
    });
  }

  public async listEntries(query: EntryListQuery): Promise<EntrySummary[]> {
    const epoch = this.requireUnlocked();
    for (;;) {
      this.assertAuthenticated(epoch);
      const document = await this.vaults.readVault(query.vaultId);
      this.assertAuthenticated(epoch);
      try {
        const entries = await this.entryViews.listAsync(document.entries, query, {
          assertAuthorized: () => this.assertAuthenticated(epoch),
        });
        this.assertAuthenticated(epoch);
        return entries;
      } catch (error) {
        // A vault-wide change (merge, batch, trash sweep) invalidated the shared
        // report mid-scan. The list did not fail, so it is built again from the
        // vault as it is now, like the single-vault check.
        if (!(error instanceof VaultaError) || error.code !== 'CANCELLED') throw error;
      }
    }
  }

  public async getEntryDetail(input: EntryReference): Promise<EntryDetail> {
    const epoch = this.requireUnlocked();
    const document = await this.vaults.readVault(input.vaultId);
    this.assertAuthenticated(epoch);
    const detail = this.entryViews.detail(requireEntry(document, input.entryId));
    this.assertAuthenticated(epoch);
    return detail;
  }

  public async getEntryEditModel(input: EntryReference): Promise<VaultEntry> {
    const epoch = this.requireUnlocked();
    const document = await this.vaults.readVault(input.vaultId);
    this.assertAuthenticated(epoch);
    const entry = structuredClone(requireEntry(document, input.entryId));
    this.assertAuthenticated(epoch);
    return entry;
  }

  public async createEntry(input: EntryCreateInput): Promise<EntrySummary> {
    const epoch = this.requireUnlocked();
    const entry = await this.vaults.createEntry(input.vaultId, input.entry);
    await this.recordAfterSave({
      type: 'entry-created',
      vaultId: input.vaultId,
      entryId: entry.id,
    });
    return this.summaryForSavedEntry(entry, epoch);
  }

  public async updateEntry(input: EntryUpdateInput): Promise<EntrySummary> {
    const epoch = this.requireUnlocked();
    const entry = await this.vaults.updateEntry(input.vaultId, input.entryId, input.entry);
    await this.recordAfterSave({
      type: 'entry-updated',
      vaultId: input.vaultId,
      entryId: input.entryId,
    });
    return this.summaryForSavedEntry(entry, epoch);
  }

  public async moveEntryToTrash(input: EntryTrashInput): Promise<void> {
    const epoch = this.requireUnlocked();
    await this.mutateVaultWithAudit(
      input.vaultId,
      (document) => {
        const entry = requireEntry(document, input.entryId);
        if (input.updatedAt !== undefined && entry.updatedAt !== input.updatedAt) {
          throw VaultaError.from('CONFLICT', messages().errors.duplicates.entryChanged);
        }
        if (entry.deletedAt !== null) {
          throw VaultaError.from('CONFLICT', messages().errors.entries.alreadyInTrash);
        }
        const timestamp = new Date().toISOString();
        entry.deletedAt = timestamp;
        entry.updatedAt = timestamp;
        return [entry.id];
      },
      'entry-moved-to-trash',
      epoch,
      (entryIds) => entryIds,
    );
  }

  public async restoreEntry(input: EntryReference): Promise<void> {
    this.requireUnlocked();
    await this.vaults.restoreEntry(input.vaultId, input.entryId);
    await this.recordAfterSave({
      type: 'entry-restored',
      vaultId: input.vaultId,
      entryId: input.entryId,
    });
  }

  public async purgeEntry(input: EntryPurgeInput): Promise<void> {
    const epoch = this.requireUnlocked();
    if (!(await this.profile.verifyMasterPassword(input.masterPassword)))
      throw VaultaError.from('AUTH_FAILED', messages().errors.masterPassword.wrong);
    this.assertAuthenticated(epoch);
    await this.entryTransactions.purge(
      input.vaultId,
      (document) =>
        this.productivity.applyBatch(document, {
          vaultId: input.vaultId,
          entryIds: [input.entryId],
          action: {
            type: 'purge',
            masterPassword: input.masterPassword,
            confirmationCount: 1,
          },
        }),
      () => this.assertAuthenticated(epoch),
    );
    this.assertAuthenticated(epoch);
  }

  public async toggleFavorite(input: EntryReference): Promise<boolean> {
    this.requireUnlocked();
    return this.vaults.toggleFavorite(input.vaultId, input.entryId);
  }

  public async revealEntryField(input: EntryRevealInput): Promise<string> {
    const epoch = this.requireUnlocked();
    if (this.settings.requireMasterForReveal) {
      if (
        input.masterPassword === undefined ||
        !(await this.profile.verifyMasterPassword(input.masterPassword))
      ) {
        throw VaultaError.from('AUTH_FAILED', messages().errors.masterPassword.requiredToReveal);
      }
      this.assertAuthenticated(epoch);
    }
    const document = await this.vaults.readVault(input.vaultId);
    this.assertAuthenticated(epoch);
    const value = this.entryViews.fieldValue(
      requireEntry(document, input.entryId),
      input.fieldPath,
    );
    await this.markEntryUsed(input.vaultId, input.entryId, epoch);
    this.assertAuthenticated(epoch);
    return value;
  }

  public async copyEntryField(input: EntryCopyInput): Promise<void> {
    const epoch = this.requireUnlocked();
    const document = await this.vaults.readVault(input.vaultId);
    this.assertAuthenticated(epoch);
    const value = this.entryViews.fieldValue(
      requireEntry(document, input.entryId),
      input.fieldPath,
    );
    this.assertAuthenticated(epoch);
    await this.clipboard.copySecret(value, this.settings.clipboardClearSeconds);
    await this.markEntryUsed(input.vaultId, input.entryId, epoch);
  }

  public async exportPrivateKey(input: PrivateKeyExportInput): Promise<boolean> {
    const epoch = this.requireUnlocked();
    if (!isPhraseOfAnyLanguage((m) => m.confirmations.exportPrivateKey, input.confirmation)) {
      throw VaultaError.from('INVALID_INPUT', messages().errors.export.privateKeyConfirmation);
    }
    if (!(await this.profile.verifyMasterPassword(input.masterPassword)))
      throw VaultaError.from('AUTH_FAILED', messages().errors.masterPassword.wrong);
    this.assertAuthenticated(epoch);
    const entry = requireEntry(await this.vaults.readVault(input.vaultId), input.entryId);
    this.assertAuthenticated(epoch);
    if (entry.data.type !== 'ssh-key' || entry.data.value.privateKey.length === 0)
      throw VaultaError.from('NOT_FOUND', messages().errors.export.privateKeyNotFound);
    const privateKey = entry.data.value.privateKey;
    const copy = messages().desktop.dialogs.sshKeyExport;
    const result = await dialog.showSaveDialog(this.requireWindow(), {
      title: copy.title,
      defaultPath: `${safeFileName(entry.title, 'vaulta-key')}.key`,
      filters: [{ name: copy.filter, extensions: ['key', 'pem'] }],
    });
    this.assertAuthenticated(epoch);
    if (result.canceled || result.filePath.length === 0) return false;
    let exportWritten = false;
    try {
      await writeExclusiveCleartextFile(
        result.filePath,
        async (handle) => {
          await handle.writeFile(privateKey, { encoding: 'utf8' });
          this.assertAuthenticated(epoch);
        },
        { replaceExisting: true },
      );
      exportWritten = true;
      this.assertAuthenticated(epoch);
      await this.recordAfterSave({
        type: 'private-key-exported',
        vaultId: input.vaultId,
        entryId: input.entryId,
      });
      this.assertAuthenticated(epoch);
      await this.markEntryUsed(input.vaultId, input.entryId, epoch);
      this.assertAuthenticated(epoch);
      return true;
    } catch (error) {
      if (exportWritten) await rm(result.filePath, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  public async wifiQr(input: EntryReference): Promise<string> {
    const epoch = this.requireUnlocked();
    const entry = requireEntry(await this.vaults.readVault(input.vaultId), input.entryId);
    this.assertAuthenticated(epoch);
    if (entry.data.type !== 'wifi')
      throw VaultaError.from('INVALID_INPUT', messages().errors.entries.noWifiData);
    const data = entry.data.value;
    const security = WIFI_QR_SECURITY[data.security];
    const payload = `WIFI:T:${security};S:${wifiEscape(data.ssid)};P:${wifiEscape(data.password)};H:${data.hidden ? 'true' : 'false'};;`;
    const result = await QRCode.toDataURL(payload, {
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 420,
    });
    this.assertAuthenticated(epoch);
    return result;
  }

  public async addAttachment(input: EntryReference): Promise<AttachmentMetadata | null> {
    this.requireUnlocked();
    requireEntry(await this.vaults.readVault(input.vaultId), input.entryId);
    const result = await dialog.showOpenDialog(this.requireWindow(), {
      title: messages().desktop.dialogs.attachmentAdd.title,
      properties: ['openFile'],
    });
    const sourcePath = result.filePaths[0];
    if (result.canceled || sourcePath === undefined) return null;
    const metadata = await this.attachments.encryptFile({
      vaultId: input.vaultId,
      sourcePath,
      name: path.basename(sourcePath),
      mediaType: mediaTypeFor(sourcePath),
      maxBytes: this.settings.attachmentMaxBytes,
    });
    try {
      await this.vaults.mutateVault(input.vaultId, (document) => {
        const entry = requireEntry(document, input.entryId);
        if (entry.deletedAt !== null)
          throw VaultaError.from('CONFLICT', messages().errors.attachments.deletedEntry);
        entry.attachments.push(metadata);
        entry.updatedAt = new Date().toISOString();
        return undefined;
      });
    } catch (error) {
      await this.attachments.remove(input.vaultId, metadata.id).catch(() => undefined);
      throw error;
    }
    await this.recordAfterSave({
      type: 'attachment-added',
      vaultId: input.vaultId,
      entryId: input.entryId,
    });
    return metadata;
  }

  public async removeAttachment(input: AttachmentReference): Promise<void> {
    this.requireUnlocked();
    await this.vaults.mutateVault(input.vaultId, (document) => {
      const entry = requireEntry(document, input.entryId);
      if (!entry.attachments.some((attachment) => attachment.id === input.attachmentId))
        throw VaultaError.from('NOT_FOUND', messages().errors.attachments.notFound);
      entry.attachments = entry.attachments.filter(
        (attachment) => attachment.id !== input.attachmentId,
      );
      entry.updatedAt = new Date().toISOString();
      return undefined;
    });
    await this.attachments.remove(input.vaultId, input.attachmentId);
  }

  public async exportAttachment(input: AttachmentReference): Promise<boolean> {
    const epoch = this.requireUnlocked();
    const entry = requireEntry(await this.vaults.readVault(input.vaultId), input.entryId);
    this.assertAuthenticated(epoch);
    const attachment = entry.attachments.find((candidate) => candidate.id === input.attachmentId);
    if (attachment === undefined)
      throw VaultaError.from('NOT_FOUND', messages().errors.attachments.notFound);
    const copy = messages().desktop.dialogs.attachmentExport;
    const result = await dialog.showSaveDialog(this.requireWindow(), {
      title: copy.title,
      defaultPath: safeFileName(attachment.name, copy.fallbackName),
    });
    this.assertAuthenticated(epoch);
    if (result.canceled || result.filePath.length === 0) return false;
    let exportWritten = false;
    try {
      await this.attachments.decryptToFile(
        input.vaultId,
        input.attachmentId,
        result.filePath,
        () => this.assertAuthenticated(epoch),
        { replaceExisting: true },
      );
      exportWritten = true;
      this.assertAuthenticated(epoch);
      await this.recordAfterSave({
        type: 'attachment-exported',
        vaultId: input.vaultId,
        entryId: input.entryId,
      });
      this.assertAuthenticated(epoch);
      return true;
    } catch (error) {
      if (exportWritten) await rm(result.filePath, { force: true }).catch(() => undefined);
      throw error;
    }
  }

  public async previewAttachment(input: AttachmentReference): Promise<AttachmentPreview> {
    const epoch = this.requireUnlocked();
    const entry = requireEntry(await this.vaults.readVault(input.vaultId), input.entryId);
    this.assertAuthenticated(epoch);
    const metadata = entry.attachments.find((attachment) => attachment.id === input.attachmentId);
    if (metadata === undefined || !metadata.previewable)
      throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.attachments.noSafePreview);
    const maximum = metadata.mediaType.startsWith('text/') ? 2 * 1024 * 1024 : 20 * 1024 * 1024;
    if (metadata.size > maximum)
      throw VaultaError.from('FILE_TOO_LARGE', messages().errors.attachments.tooLargeForPreview);
    const buffer = await this.attachments.readBuffer(input.vaultId, input.attachmentId, maximum);
    this.assertAuthenticated(epoch);
    if (!isExpectedMagic(buffer, metadata.mediaType))
      throw VaultaError.from('CORRUPT_DATA', messages().errors.attachments.typeContentMismatch);
    const preview: AttachmentPreview = metadata.mediaType.startsWith('text/')
      ? { kind: 'text', mediaType: metadata.mediaType, data: buffer.toString('utf8') }
      : {
          kind: metadata.mediaType === 'application/pdf' ? 'pdf' : 'image',
          mediaType: metadata.mediaType,
          data: `data:${metadata.mediaType};base64,${buffer.toString('base64')}`,
        };
    this.assertAuthenticated(epoch);
    return preview;
  }

  public generateSecret(options: Parameters<VaultaApi['generator']['generate']>[0]) {
    this.requireUnlocked();
    return this.generator.generate(options);
  }

  public async getTotpCode(input: EntryReference) {
    const epoch = this.requireUnlocked();
    const entry = requireEntry(await this.vaults.readVault(input.vaultId), input.entryId);
    this.assertAuthenticated(epoch);
    if (entry.data.type !== 'credential' || entry.data.value.totp === undefined)
      throw VaultaError.from('NOT_FOUND', messages().errors.totp.notSetUp);
    const code = this.totp.getCode(entry.data.value.totp);
    this.assertAuthenticated(epoch);
    return code;
  }

  public async copyTotp(input: EntryReference): Promise<void> {
    const epoch = this.requireUnlocked();
    const code = await this.getTotpCode(input);
    this.assertAuthenticated(epoch);
    await this.clipboard.copySecret(code.code, this.settings.clipboardClearSeconds);
    await this.markEntryUsed(input.vaultId, input.entryId, epoch);
  }

  public async importTotpQr(source: 'file' | 'screen'): Promise<TotpConfiguration | null> {
    const epoch = this.requireUnlocked();
    let values: string[] = [];
    if (source === 'file') {
      const copy = messages().desktop.dialogs.totpQr;
      const result = await dialog.showOpenDialog(this.requireWindow(), {
        title: copy.title,
        properties: ['openFile'],
        filters: [{ name: copy.filter, extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      });
      const filePath = result.filePaths[0];
      this.assertAuthenticated(epoch);
      if (result.canceled || filePath === undefined) return null;
      const info = await stat(filePath);
      this.assertAuthenticated(epoch);
      if (!info.isFile() || info.size > MAX_QR_IMAGE_BYTES)
        throw VaultaError.from('FILE_TOO_LARGE', messages().errors.totp.qrImageTooLarge);
      const decoded = decodeQrImage(nativeImage.createFromPath(filePath));
      if (decoded !== null) values = [decoded];
    } else {
      const sources = await desktopCapturer.getSources({
        types: ['screen'],
        thumbnailSize: { width: 3840, height: 2160 },
        fetchWindowIcons: false,
      });
      this.assertAuthenticated(epoch);
      values = sources.flatMap((capture) => {
        const decoded = decodeQrImage(capture.thumbnail);
        return decoded === null ? [] : [decoded];
      });
    }
    const otpUri = values.find((value) => value.startsWith('otpauth://totp/'));
    if (otpUri === undefined)
      throw VaultaError.from('NOT_FOUND', messages().errors.totp.qrNotFound);
    const configuration = this.totp.parseOtpAuthUri(otpUri);
    this.assertAuthenticated(epoch);
    return configuration;
  }

  public async scanSecurity(vaultId?: string): Promise<SecurityReport> {
    const epoch = this.requireUnlocked();
    if (vaultId !== undefined) return this.securityReportForVault(vaultId, epoch);
    const documents = await this.readAllVaults();
    this.assertAuthenticated(epoch);
    const report = await this.security.scanAsync(
      documents.flatMap((document) => document.entries).filter((entry) => entry.deletedAt === null),
      { assertAuthorized: () => this.assertAuthenticated(epoch) },
    );
    this.assertAuthenticated(epoch);
    return report;
  }

  public async scanSecurityCenter(
    input: SecurityCenterScanInput,
  ): Promise<SecurityCenterReportDto> {
    const epoch = this.requireUnlocked();
    const documents = await this.readAllVaults();
    const savedViews = this.productivity.snapshot();
    const snapshot = await this.readSecurityCenterSnapshot(epoch, documents);
    this.assertAuthenticated(epoch);
    const revision = this.securityCenterRevision(documents, savedViews, snapshot);
    const jobKey = 'security-center';
    if (input.refresh === true) this.localJobs.invalidate(jobKey);

    return this.localJobs.run(
      {
        requestId: input.requestId,
        jobKey,
        revision,
        onProgress: (progress) =>
          this.sendLocalJobProgress(input.requestId, 'security-center', progress),
      },
      async (context) => {
        const assertAuthorized = (): void => {
          context.assertActive();
          this.assertAuthenticated(epoch);
        };
        const activeEntries = documents.flatMap((document) =>
          document.entries.filter((entry) => entry.deletedAt === null),
        );
        const credentialReport = await this.security.scanAsync(activeEntries, {
          assertAuthorized,
          onProgress: (progress) =>
            context.reportProgress({
              phase: 'credentials',
              completed: progress.completed,
              total: progress.total,
            }),
          yieldControl: context.yieldToEventLoop,
        });
        assertAuthorized();

        const credentialReports = documents.map((document) => {
          const entryIds = new Set(document.entries.map((entry) => entry.id));
          return {
            vaultId: document.id,
            vaultName: document.name,
            report: {
              ...credentialReport,
              findings: credentialReport.findings.filter((finding) =>
                entryIds.has(finding.entryId),
              ),
            },
          };
        });

        let dataQualityFindingCount = 0;
        let dataQualityCalculatedAt: string | null = null;
        for (let documentIndex = 0; documentIndex < documents.length; documentIndex += 1) {
          const document = documents[documentIndex]!;
          const documentViews = savedViews.filter((view) => view.vaultId === document.id);
          const attachmentChecks = await this.collectAttachmentTechnicalChecks(
            document,
            assertAuthorized,
            (completed, total) =>
              context.reportProgress({
                phase: `data-quality-attachments-${String(documentIndex + 1)}`,
                completed,
                total,
              }),
          );
          let qualityReport;
          try {
            qualityReport = await this.dataQuality.scan(
              { document, savedViews: documentViews, attachmentChecks },
              {
                assertAuthorized,
                onProgress: (progress) =>
                  context.reportProgress({
                    phase: `data-quality-${progress.phase}-${String(documentIndex + 1)}`,
                    completed: progress.completed,
                    total: progress.total,
                  }),
                yieldControl: context.yieldToEventLoop,
              },
            );
          } catch (error) {
            toDataQualityError(error);
          }
          dataQualityFindingCount += qualityReport.findings.length;
          if (
            dataQualityCalculatedAt === null ||
            qualityReport.generatedAt > dataQualityCalculatedAt
          ) {
            dataQualityCalculatedAt = qualityReport.generatedAt;
          }
        }

        assertAuthorized();
        const currentDocuments = await this.readAllVaults();
        const currentSavedViews = this.productivity.snapshot();
        const currentSnapshot = await this.readSecurityCenterSnapshot(epoch, currentDocuments);
        assertAuthorized();
        if (
          this.securityCenterRevision(currentDocuments, currentSavedViews, currentSnapshot) !==
          revision
        ) {
          throw VaultaError.from('CONFLICT', messages().errors.securityCenter.dataChanged);
        }

        return this.securityCenter.build({
          credentialReports,
          dataQualityFindingCount,
          dataQualityCalculatedAt,
          factorStatus: snapshot.factorStatus,
          automaticBackups: snapshot.automaticBackups,
          lastAutomaticBackupAt: snapshot.lastAutomaticBackupAt,
          recovery: snapshot.recovery,
          kdfCurrent: snapshot.kdfCurrent,
          integrity: snapshot.integrity,
          breachList: snapshot.breachList,
          breachReport: snapshot.breachReport,
        });
      },
    );
  }

  public async scanIntegrity(input: IntegrityScanInput): Promise<IntegrityReportDto> {
    const epoch = this.requireUnlocked();
    const savedViews = this.productivity.snapshot();
    const initialRevision = await this.createIntegrityRevisionSnapshot(savedViews, epoch);
    const jobKey = 'integrity';
    if (input.refresh === true) this.localJobs.invalidate(jobKey);
    this.prunePendingIntegrityReports();

    const result = await this.localJobs.run<IntegrityJobResult>(
      {
        requestId: input.requestId,
        jobKey,
        revision: initialRevision.revision,
        onProgress: (progress) => this.sendLocalJobProgress(input.requestId, 'integrity', progress),
      },
      async (context) => {
        const assertAuthorized = (): void => {
          context.assertActive();
          this.assertAuthenticated(epoch);
        };
        const scanner = new IntegrityCheckService({
          profile: this.profile,
          vaults: this.vaults,
          attachments: this.attachments,
          audit: {
            inspectStoredDocumentFormatVersion: () =>
              this.audit.inspectStoredDocumentFormatVersion(),
          },
        });
        const coreReport = await scanner.scan({
          savedViews,
          assertAuthorized,
          onProgress: (progress) =>
            context.reportProgress({
              phase: progress.phase,
              completed: progress.completed,
              total: progress.total,
            }),
          yieldControl: context.yieldToEventLoop,
        });
        assertAuthorized();
        const currentRevision = await this.createIntegrityRevisionSnapshot(
          this.productivity.snapshot(),
          epoch,
        );
        assertAuthorized();
        if (currentRevision.revision !== initialRevision.revision) {
          throw VaultaError.from('CONFLICT', messages().errors.integrity.dataChanged);
        }

        const completed: IntegrityReportDto = {
          reportId: randomUUID(),
          ...coreReport,
        };
        const status = this.securityCenter.createIntegrityStatus(completed);
        let cacheRevision: string | null = null;
        try {
          cacheRevision = await this.withIntegrityCommitLocks(initialRevision.vaultIds, async () =>
            this.profile.withExclusiveWrite(() =>
              this.audit.withExclusiveWrite(async () => {
                assertAuthorized();
                const beforeCommit = await this.createIntegrityRevisionSnapshot(
                  this.productivity.snapshot(),
                  epoch,
                );
                assertAuthorized();
                this.assertIntegrityRevisionUnchanged(
                  initialRevision.revision,
                  beforeCommit.revision,
                );
                await this.commitProtectedMetadataWithAuditFullyLocked(
                  INTEGRITY_STATUS_NAMESPACE,
                  status,
                  'integrity-check-completed',
                  epoch,
                  assertAuthorized,
                );
                assertAuthorized();
                const afterCommit = await this.createIntegrityRevisionSnapshot(
                  this.productivity.snapshot(),
                  epoch,
                );
                assertAuthorized();
                this.assertIntegrityRevisionUnchanged(
                  initialRevision.dataRevision,
                  afterCommit.dataRevision,
                );
                return afterCommit.revision;
              }),
            ),
          );
          this.localJobs.invalidate('security-center');
        } catch (error) {
          rethrowIntegrityPersistenceInterruption(error);
          assertAuthorized();
          /*
           * A corrupt profile or audit container is itself an integrity finding.
           * It must not suppress the already-redacted diagnostic report merely
           * because the optional status/audit write cannot be prepared.
           */
        }
        assertAuthorized();
        return { report: completed, cacheRevision };
      },
    );
    this.assertAuthenticated(epoch);
    if (result.cacheRevision === null) this.localJobs.invalidate(jobKey);
    else this.localJobs.cacheResult(jobKey, result.cacheRevision, result);
    this.pendingIntegrityReports.set(result.report.reportId, {
      report: structuredClone(result.report),
      epoch,
      expiresAt: Date.now() + INTEGRITY_REPORT_TTL_MS,
    });
    return result.report;
  }

  public async saveIntegrityReport(input: { reportId: string }): Promise<boolean> {
    const epoch = this.requireUnlocked();
    this.prunePendingIntegrityReports();
    const pending = this.pendingIntegrityReports.get(input.reportId);
    if (pending === undefined || pending.epoch !== epoch) {
      throw VaultaError.from('CONFLICT', messages().errors.integrity.reportExpired);
    }
    const copy = messages().desktop.dialogs.integrityReport;
    const result = await dialog.showSaveDialog(this.requireWindow(), {
      title: copy.title,
      defaultPath: `${copy.fileName(pending.report.generatedAt.slice(0, 10))}.json`,
      filters: [{ name: copy.filter, extensions: ['json'] }],
    });
    this.assertAuthenticated(epoch);
    if (result.canceled || result.filePath.length === 0) return false;

    const serialized = Buffer.from(
      JSON.stringify(
        {
          format: 'kryptris-integrity-report',
          version: 1,
          ...pending.report,
        },
        null,
        2,
      ),
      'utf8',
    );
    let written = false;
    try {
      await writeExclusiveCleartextFile(
        result.filePath,
        async (handle) => {
          await handle.writeFile(serialized);
          this.assertAuthenticated(epoch);
        },
        { replaceExisting: true, forbiddenRoots: [this.rootDir] },
      );
      written = true;
      this.assertAuthenticated(epoch);
      return true;
    } catch (error) {
      if (written) await rm(result.filePath, { force: true }).catch(() => undefined);
      throw error;
    } finally {
      serialized.fill(0);
    }
  }

  public async scanDuplicates(input: DuplicateScanInput): Promise<DuplicateScanDto> {
    const epoch = this.requireUnlocked();
    const documents =
      input.vaultId === undefined || input.vaultId === null
        ? await this.readAllVaults()
        : [await this.vaults.readVault(input.vaultId)];
    this.assertAuthenticated(epoch);
    const scope = input.vaultId ?? 'all';
    const jobKey = `duplicates:${scope}`;
    if (input.refresh === true) this.localJobs.invalidate(jobKey);
    const revision = this.revisionTokens.create(documents);
    const entries = new Map(
      documents.flatMap((document) =>
        document.entries.map((entry) => [`${document.id}:${entry.id}`, entry] as const),
      ),
    );
    const vaultNames = new Map(documents.map((document) => [document.id, document.name] as const));
    return this.localJobs.run(
      {
        requestId: input.requestId,
        jobKey,
        revision,
        onProgress: (progress) =>
          this.sendLocalJobProgress(input.requestId, 'duplicates', progress),
      },
      async (context) => {
        const result = await this.duplicates.scan(
          documents.flatMap((document) => document.entries),
          {
            signal: context.signal,
            assertAuthorized: () => {
              context.assertActive();
              this.assertAuthenticated(epoch);
            },
            onProgress: (progress) =>
              context.reportProgress({
                phase: progress.phase,
                completed: progress.processed,
                total: progress.total,
              }),
          },
        );
        this.assertAuthenticated(epoch);
        return this.toDuplicateScanDto(result, entries, vaultNames);
      },
    );
  }

  public async describeDuplicateMerge(
    input: DuplicateDescribeInput,
  ): Promise<DuplicateMergeDescriptionDto> {
    const epoch = this.requireUnlocked();
    const documents = new Map<string, VaultDocument>();
    for (const vaultId of [...new Set([input.survivor.vaultId, input.duplicate.vaultId])].sort()) {
      documents.set(vaultId, await this.vaults.readVault(vaultId));
      this.assertAuthenticated(epoch);
    }
    const survivor = requireEntry(
      requireVaultDocument(documents, input.survivor.vaultId),
      input.survivor.entryId,
    );
    const duplicate = requireEntry(
      requireVaultDocument(documents, input.duplicate.vaultId),
      input.duplicate.entryId,
    );
    if (
      survivor.updatedAt !== input.survivor.updatedAt ||
      duplicate.updatedAt !== input.duplicate.updatedAt
    ) {
      throw VaultaError.from('CONFLICT', messages().errors.duplicates.previewStale);
    }
    this.assertAuthenticated(epoch);
    return this.toDuplicateMergeDescriptionDto(
      this.duplicates.describeMerge(survivor, duplicate),
      survivor,
      duplicate,
      documents.get(survivor.vaultId)?.name,
      documents.get(duplicate.vaultId)?.name,
    );
  }

  public async mergeDuplicates(input: DuplicateMergeInput) {
    const epoch = this.requireUnlocked();
    const fieldChoices = input.fieldChoices.map((choice) => {
      if (!isDuplicateScalarField(choice.field)) {
        throw VaultaError.from('INVALID_INPUT', messages().errors.duplicates.selectedFieldInvalid);
      }
      return { field: choice.field, source: choice.source };
    });
    const collectionChoices = input.collectionChoices.map((choice) => {
      if (!isDuplicateCollectionField(choice.field)) {
        throw VaultaError.from(
          'INVALID_INPUT',
          messages().errors.duplicates.selectedCollectionInvalid,
        );
      }
      return { field: choice.field, strategy: choice.strategy };
    });
    const request: DuplicateMergeRequest = {
      survivor: input.survivor,
      duplicate: input.duplicate,
      fieldChoices,
      collectionChoices,
    };
    const result = await this.duplicateMerges.merge(request, () => this.assertAuthenticated(epoch));
    this.assertAuthenticated(epoch);
    this.localJobs.invalidate();
    this.clearDataQualityState();
    this.entryViews.clearCaches();
    await this.emitState();
    return result;
  }

  public async scanDataQuality(input: DataQualityScanInput): Promise<DataQualityReportDto> {
    const epoch = this.requireUnlocked();
    const document = await this.vaults.readVault(input.vaultId);
    const savedViews = this.productivity
      .snapshot()
      .filter((view) => view.vaultId === input.vaultId);
    this.assertAuthenticated(epoch);
    const jobKey = `data-quality:${input.vaultId}`;
    if (input.refresh === true) this.localJobs.invalidate(jobKey);
    const revision = this.revisionTokens.create(
      [document],
      savedViews.map((view) => `${view.id}:${view.updatedAt}`),
    );
    return this.localJobs.run(
      {
        requestId: input.requestId,
        jobKey,
        revision,
        onProgress: (progress) =>
          this.sendLocalJobProgress(input.requestId, 'data-quality', progress),
      },
      async (context) => {
        const attachmentChecks = await this.collectAttachmentTechnicalChecks(
          document,
          () => {
            context.assertActive();
            this.assertAuthenticated(epoch);
          },
          (completed, total) =>
            context.reportProgress({
              phase: 'attachments',
              completed,
              total,
            }),
        );
        try {
          const report = await this.dataQuality.scan(
            { document, savedViews, attachmentChecks },
            {
              assertAuthorized: () => {
                context.assertActive();
                this.assertAuthenticated(epoch);
              },
              onProgress: (progress) =>
                context.reportProgress({
                  phase: progress.phase,
                  completed: progress.completed,
                  total: progress.total,
                }),
              yieldControl: context.yieldToEventLoop,
            },
          );
          this.assertAuthenticated(epoch);
          this.rememberDataQualityFindings(input.vaultId, report.findings);
          return {
            generatedAt: report.generatedAt,
            vaultId: report.vaultId,
            scannedEntries: report.scannedEntries,
            findings: report.findings.map((finding) => ({
              id: finding.id,
              code: finding.code,
              severity: finding.severity,
              reference: finding.reference,
              fixCode: finding.fixCode,
            })),
            networkUsed: false,
          };
        } catch (error) {
          toDataQualityError(error);
        }
      },
    );
  }

  public async previewDataQualityFix(
    input: DataQualityPreviewInput,
  ): Promise<DataQualityFixPreviewDto> {
    const epoch = this.requireUnlocked();
    const finding = this.dataQualityFindings.get(
      dataQualityFindingKey(input.vaultId, input.findingId),
    );
    if (finding === undefined) {
      throw VaultaError.from('NOT_FOUND', messages().errors.dataQuality.findingNotFound);
    }
    const document = await this.vaults.readVault(input.vaultId);
    const savedViews = this.productivity
      .snapshot()
      .filter((view) => view.vaultId === input.vaultId);
    const attachmentChecks = await this.collectAttachmentTechnicalChecks(document, () =>
      this.assertAuthenticated(epoch),
    );
    this.assertAuthenticated(epoch);
    let plan: DataQualityFixPlan;
    try {
      plan = this.dataQuality.previewFix({ document, savedViews, attachmentChecks }, finding, {
        assertAuthorized: () => this.assertAuthenticated(epoch),
      });
    } catch (error) {
      toDataQualityError(error);
    }
    const copy = messages().dataQuality.fix.plans[plan.fixCode];
    const token = randomUUID();
    const expiresAt = Date.now() + DATA_QUALITY_FIX_TTL_MS;
    this.pendingDataQualityFixes.set(token, {
      vaultId: input.vaultId,
      finding: structuredClone(finding),
      plan,
      epoch,
      expiresAt,
    });
    return {
      token,
      findingId: finding.id,
      title: copy.title,
      description: copy.description,
      expiresAt: new Date(expiresAt).toISOString(),
    };
  }

  public async applyDataQualityFix(input: DataQualityApplyInput): Promise<DataQualityFixResultDto> {
    const epoch = this.requireUnlocked();
    const pending = this.pendingDataQualityFixes.get(input.token);
    this.pendingDataQualityFixes.delete(input.token);
    if (pending === undefined || pending.epoch !== epoch || pending.expiresAt <= Date.now()) {
      throw VaultaError.from('CONFLICT', messages().errors.dataQuality.previewExpired);
    }
    const result = await this.commitDataQualityFix(pending, epoch);
    this.assertAuthenticated(epoch);
    this.localJobs.invalidate();
    this.clearDataQualityState();
    this.entryViews.clearCaches();
    await this.emitState();
    return result;
  }

  public cancelLocalJob(requestId: string): boolean {
    this.requireUnlocked();
    return this.localJobs.cancel(requestId);
  }

  public async createBackup(input?: { automatic?: boolean }): Promise<BackupCreateResult | null> {
    return this.backupOperations.run(async () => {
      if (input?.automatic === true) return this.createAutomaticBackupLocked();
      return this.createManualBackup();
    });
  }

  private async createManualBackup(): Promise<BackupCreateResult | null> {
    const epoch = this.requireUnlocked();
    this.pendingSkippingBackup = null;
    const copy = messages().desktop.dialogs;
    const result = await dialog.showSaveDialog(this.requireWindow(), {
      title: copy.backupCreate.title,
      defaultPath: `Kryptris-${new Date().toISOString().slice(0, 10)}.vaulta-backup`,
      filters: [{ name: copy.backupFilter, extensions: ['vaulta-backup'] }],
    });
    this.assertAuthenticated(epoch);
    if (result.canceled || result.filePath.length === 0) return null;
    const destination = result.filePath;
    let backup: BackupInfo;
    try {
      backup = await this.backups.createBackup({
        destination,
        replaceExisting: true,
        assertAuthorized: () => this.assertAuthenticated(epoch),
        validateLiveState: () => this.validateManualBackupLiveState(epoch, new Set()),
      });
    } catch (error) {
      return this.askToSkipUnusableAttachments(error, destination, epoch);
    }
    await this.recordManualBackup(backup, epoch);
    return backup;
  }

  /**
   * The answer "Ohne diese Anhänge sichern". The token is used once, only in the session that
   * asked and for two minutes. An attachment that became unusable since then asks again.
   */
  public async createBackupSkipping(input: { token: string }): Promise<BackupCreateSkippingResult> {
    return this.backupOperations.run(async () => {
      const epoch = this.requireUnlocked();
      const pending = this.pendingSkippingBackup;
      this.pendingSkippingBackup = null;
      if (
        pending === null ||
        pending.token !== input.token ||
        pending.epoch !== epoch ||
        Date.now() > pending.expiresAt
      ) {
        throw VaultaError.from('INVALID_INPUT', messages().errors.backup.confirmationExpired);
      }
      let backup: BackupInfo;
      try {
        backup = await this.backups.createBackup({
          destination: pending.destination,
          replaceExisting: true,
          assertAuthorized: () => this.assertAuthenticated(epoch),
          skipAttachmentPaths: new Set([...pending.skip].map((key) => `attachments/${key}.vatt`)),
          validateLiveState: () => this.validateManualBackupLiveState(epoch, pending.skip),
        });
      } catch (error) {
        return this.askToSkipUnusableAttachments(error, pending.destination, epoch);
      }
      await this.recordManualBackup(backup, epoch);
      return { ...backup, skippedAttachments: pending.items };
    });
  }

  /**
   * Like validateBackupLiveState, but one pass finds every missing or damaged attachment. Unless
   * all of them were accepted, nothing is committed and the caller asks about the full list.
   */
  private async validateManualBackupLiveState(
    epoch: number,
    accepted: ReadonlySet<string>,
  ): Promise<void> {
    const found: UnusableAttachmentEntry[] = [];
    await this.validateProtectedLiveState(
      () => this.assertAuthenticated(epoch),
      (attachment, kind) => {
        found.push({
          key: attachmentKey(attachment),
          kind,
          vaultName: attachment.vaultName,
          entryTitle: attachment.entryTitle,
          fileName: attachment.fileName,
        });
        return true;
      },
    );
    if (found.some(({ key }) => !accepted.has(key))) throw new UnusableAttachmentsFound(found);
  }

  private async recordManualBackup(backup: BackupInfo, epoch: number): Promise<void> {
    this.assertAuthenticated(epoch);
    await this.backupHealth.recordSuccessfulBackup(backup.createdAt);
    this.assertAuthenticated(epoch);
    this.localJobs.invalidate('backup-health');
    await this.recordAfterSave({ type: 'backup-created' });
    this.assertAuthenticated(epoch);
  }

  /**
   * Missing or damaged attachments turn a failed manual backup into a question; nothing was
   * written. The answer names entries and files only for the open vault and stays in this
   * invoke response: no log line, status, audit event or pushed event carries them.
   */
  private async askToSkipUnusableAttachments(
    error: unknown,
    destination: string,
    epoch: number,
  ): Promise<BackupNeedsConfirmation> {
    if (!(error instanceof UnusableAttachmentsFound)) {
      await this.rememberBackupFailure(error, epoch);
      throw error;
    }
    this.assertAuthenticated(epoch);
    const token = randomUUID();
    const items = error.items.map(({ kind, vaultName, entryTitle, fileName }) => ({
      kind,
      vaultName,
      entryTitle,
      fileName,
    }));
    this.pendingSkippingBackup = {
      token,
      destination,
      skip: new Set(error.items.map(({ key }) => key)),
      items,
      epoch,
      expiresAt: Date.now() + SKIPPING_BACKUP_TTL_MS,
    };
    return { status: 'needs-confirmation', token, items };
  }

  public async getBackupHealth(input: BackupHealthInput): Promise<BackupHealthSnapshot> {
    const epoch = this.requireUnlocked();
    const jobKey = 'backup-health';
    if (input.refresh === true) this.localJobs.invalidate(jobKey);
    const revision = this.backupHealthRevision();
    return this.backupOperations.run(() =>
      this.localJobs.run(
        {
          requestId: input.requestId,
          jobKey,
          revision,
          onProgress: (progress) =>
            this.sendLocalJobProgress(input.requestId, 'backup-health', progress),
        },
        async (context) => {
          const assertAuthorized = (): void => {
            context.assertActive();
            this.assertAuthenticated(epoch);
          };
          assertAuthorized();
          context.reportProgress({ phase: 'backup-target', completed: 0, total: 1 });
          const health = await this.backupHealth.inspect(
            this.settings.backupFolder,
            assertAuthorized,
          );
          assertAuthorized();
          context.reportProgress({ phase: 'backup-current', completed: 1, total: 1 });
          return health;
        },
      ),
    );
  }

  /**
   * Produces the deliberately redacted input for Windows-local reminders. This
   * remains Main-process-only: it returns aggregate counts and a boolean only,
   * never names, identifiers, paths, or decrypted field values. Callers must
   * provide their cancellation boundary so an immediate lock wins over the
   * periodic local check.
   */
  public async getLocalReminderSnapshot(assertActive: () => void = () => undefined): Promise<{
    rotationDue: number;
    expirationDue: number;
    staleBackup: boolean;
  }> {
    const epoch = this.requireUnlocked();
    const assertAuthorized = (): void => {
      assertActive();
      this.assertAuthenticated(epoch);
    };
    const preferences = this.settings.localReminders;
    let rotationDue = 0;
    let expirationDue = 0;

    if (preferences.rotation || preferences.expiry) {
      const summaries = await this.listAvailableVaults();
      assertAuthorized();
      let processedEntries = 0;
      for (const summary of summaries) {
        assertAuthorized();
        const document = await this.vaults.readVault(summary.id);
        assertAuthorized();
        for (const entry of document.entries) {
          assertAuthorized();
          if (entry.deletedAt !== null) continue;
          const lifecycle = this.lifecycle.status(entry);
          if (preferences.rotation && lifecycle.rotationDue) rotationDue += 1;
          if (preferences.expiry && lifecycle.reminderDue) expirationDue += 1;
          processedEntries += 1;
          // Keep a large local vault responsive and give locking/cancellation a
          // chance to invalidate this short-lived aggregate before it is used.
          if (processedEntries % 100 === 0) {
            await new Promise<void>((resolve) => setImmediate(resolve));
            assertAuthorized();
          }
        }
      }
    }

    let staleBackup = false;
    if (preferences.backup && this.settings.automaticBackups) {
      const health = await this.backupHealth.inspect(this.settings.backupFolder, assertAuthorized);
      assertAuthorized();
      const lastBackupAt = health.lastSuccessfulBackupAt;
      staleBackup =
        lastBackupAt === null ||
        !Number.isFinite(Date.parse(lastBackupAt)) ||
        Date.now() - Date.parse(lastBackupAt) > 48 * 60 * 60 * 1_000;
    }

    assertAuthorized();
    return { rotationDue, expirationDue, staleBackup };
  }

  public async dryRunBackup(input: BackupDryRunInput) {
    const epoch = this.requireUnlocked();
    const copy = messages().desktop.dialogs;
    const result = await dialog.showOpenDialog(this.requireWindow(), {
      title: copy.backupDryRun.title,
      properties: ['openFile'],
      filters: [{ name: copy.backupFilter, extensions: ['vaulta-backup'] }],
    });
    this.assertAuthenticated(epoch);
    const backupPath = result.filePaths[0];
    if (result.canceled || backupPath === undefined) return null;
    const revision = createHash('sha256')
      .update(`${this.authentication.getState()}\0${backupPath}`)
      .digest('hex');
    return this.backupOperations.run(async () => {
      const verified = await this.localJobs.run(
        {
          requestId: input.requestId,
          jobKey: 'backup-dry-run',
          revision,
          onProgress: (progress) =>
            this.sendLocalJobProgress(input.requestId, 'backup-dry-run', progress),
        },
        (context) =>
          this.backups.dryRunBackup({
            backupPath,
            credential: input.credential,
            assertAuthorized: () => {
              context.assertActive();
              this.assertAuthenticated(epoch);
            },
            signal: context.signal,
            onProgress: context.reportProgress,
          }),
      );
      this.assertAuthenticated(epoch);
      await this.backupHealth.recordSemanticVerification(verified.verifiedAt);
      this.assertAuthenticated(epoch);
      this.localJobs.invalidate('backup-health');
      await this.recordAfterSave({ type: 'backup-dry-run-completed' });
      this.assertAuthenticated(epoch);
      return verified;
    });
  }

  public async restoreBackup(input: BackupRestoreInput): Promise<AppState | null> {
    const dialogs = messages().desktop.dialogs;
    const result = await dialog.showOpenDialog(this.requireWindow(), {
      title: dialogs.backupRestore.title,
      properties: ['openFile'],
      filters: [{ name: dialogs.backupFilter, extensions: ['vaulta-backup'] }],
    });
    const backupPath = result.filePaths[0];
    if (result.canceled || backupPath === undefined) return null;
    if (input.credential.type === 'recovery' && input.newMasterPassword === undefined) {
      throw VaultaError.from('INVALID_INPUT', messages().errors.recoveryKey.newPasswordRequired);
    }
    await this.backups.inspectBackup(backupPath, input.credential);
    const copy = messages();
    const confirmation = await dialog.showMessageBox(this.requireWindow(), {
      type: 'warning',
      title: copy.desktop.restoreConfirmation.title,
      message: copy.desktop.restoreConfirmation.message,
      detail: copy.desktop.restoreConfirmation.detail,
      buttons: [copy.common.cancel, copy.desktop.restoreConfirmation.confirm],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    if (confirmation.response !== 1) return null;
    await this.lock();
    return this.authenticationOperations.run(async () => {
      // An unlock can enter this queue while the lock above still broadcasts its
      // state. It has completed by now, so the session it opened is locked again
      // here, where nothing can authenticate until the profile has been replaced.
      await this.lock();
      if (input.credential.type !== 'recovery') {
        try {
          await this.backups.restoreBackup({
            backupPath,
            credential: input.credential,
            replaceExisting: true,
          });
          // The restored profile brings back the quick unlock of the backup (key slots, the
          // Windows Hello pointer); it ends with the restore (ADR 0011). If that fails, the
          // previous profile comes back.
          await this.factors
            .removeQuickUnlockAfterRestore(input.credential.value)
            .catch(async (error: unknown) => {
              await this.backups.recoverInterruptedRestore();
              throw error;
            });
          await this.forgetAllWindowsHello();
          this.startupProblem = null;
          this.restoreRolledBack = false;
          this.pendingRestoredAuditEvent = true;
          this.settings = cloneSettings();
          this.activeVaultId = null;
          this.profile.lock();
          return this.emitState();
        } catch (error) {
          this.authentication.reset();
          this.factors.clearPending();
          this.profile.lock();
          await this.emitState();
          throw error;
        }
      }

      const epoch = this.authentication.begin();
      try {
        await this.backups.restoreBackup({
          backupPath,
          credential: input.credential,
          replaceExisting: true,
        });
        this.startupProblem = null;
        this.authentication.assertEpoch(epoch);
        this.pendingRestoredAuditEvent = true;
        await this.profile.recover(input.credential.value, input.newMasterPassword as string);
        this.authentication.assertEpoch(epoch);
        await this.loadUnlockedData(epoch);
        this.authentication.assertEpoch(epoch);
        await this.audit.record({ type: 'backup-restored' });
        this.authentication.assertEpoch(epoch);
        await this.audit.record({ type: 'recovery-used' });
        this.authentication.assertEpoch(epoch);
        await this.audit.record({ type: 'unlocked' });
        this.authentication.assertEpoch(epoch);
        this.pendingRestoredAuditEvent = false;
        this.authentication.complete(this.profile.isUnlocked(), epoch);
        this.startAuthenticatedServices();
        this.resetUnlockFailures();
        await this.forgetAllWindowsHello();
        return this.emitState();
      } catch (error) {
        this.authentication.reset();
        this.factors.clearPending();
        this.profile.lock();
        await this.emitState();
        throw error;
      }
    });
  }

  public async chooseBackupFolder(): Promise<string | null> {
    const epoch = this.requireUnlocked();
    this.authorizedBackupFolder = null;
    const result = await dialog.showOpenDialog(this.requireWindow(), {
      title: messages().desktop.dialogs.backupFolder.title,
      properties: ['openDirectory', 'createDirectory'],
    });
    this.assertAuthenticated(epoch);
    const selected = result.filePaths[0];
    if (result.canceled || selected === undefined) return null;
    const normalized = normalizeLocalBackupFolder(selected);
    this.authorizedBackupFolder = normalized;
    return normalized;
  }

  public async previewImport(input: ImportPreviewInput) {
    const epoch = this.requireUnlocked();
    try {
      const copy = messages().desktop.dialogs.importSource;
      const result = await dialog.showOpenDialog(this.requireWindow(), {
        title: copy.title,
        properties: ['openFile'],
        filters: [
          {
            name: copy.filter,
            // Only the Proton Pass export comes as a ZIP file.
            extensions:
              input.format === undefined || input.format === 'protonpass-json'
                ? ['zip', 'json', 'csv']
                : ['json', 'csv'],
          },
          { name: copy.allFiles, extensions: ['*'] },
        ],
      });
      this.assertAuthenticated(epoch);
      const sourcePath = result.filePaths[0];
      if (result.canceled || sourcePath === undefined) return null;
      return await this.previewImportSource(input, sourcePath, epoch);
    } catch (error) {
      if (!this.authentication.isAuthenticated(this.profile.isUnlocked())) {
        this.importer.clear();
        this.importVaults.clear();
      }
      throw error;
    }
  }

  public async previewDroppedImport(input: DroppedImportPreviewInput) {
    const epoch = this.requireUnlocked();
    try {
      return await this.previewImportSource(input, input.sourcePath, epoch);
    } catch (error) {
      if (!this.authentication.isAuthenticated(this.profile.isUnlocked())) {
        this.importer.clear();
        this.importVaults.clear();
      }
      throw error;
    }
  }

  private async previewImportSource(input: ImportPreviewInput, sourcePath: string, epoch: number) {
    const sourceBytes = await this.importSourceReader
      .readBytes(sourcePath, () => this.assertAuthenticated(epoch))
      .catch((error: unknown) => {
        throw explainTooLargeZipImport(error, path.basename(sourcePath));
      });
    let content: string;
    let requestedFormat = input.format;
    try {
      if (isZipImportSource(sourceBytes, path.basename(sourcePath))) {
        requestedFormat = zipImportFormat(input.format);
        content = await readProtonPassArchive(sourceBytes);
      } else {
        content = decodeImportText(sourceBytes);
      }
    } finally {
      sourceBytes.fill(0);
    }
    this.assertAuthenticated(epoch);
    const format =
      requestedFormat ?? this.importer.detectFormat(path.basename(sourcePath), content);
    if (format === null)
      throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.import.formatNotRecognised);
    const document = await this.vaults.readVault(input.vaultId);
    this.assertAuthenticated(epoch);
    const source = {
      format,
      content,
      sourceName: path.basename(sourcePath),
      existingEntries: document.entries,
      ...(input.mapping === undefined ? {} : { mapping: input.mapping }),
    };
    const preview = await this.importer.preview(source);
    this.importVaults.set(preview.token, input.vaultId);
    this.assertAuthenticated(epoch);
    return preview;
  }

  public async remapImport(input: ImportRemapInput) {
    const epoch = this.requireUnlocked();
    const vaultId = this.importVaults.get(input.token);
    if (vaultId === undefined)
      throw VaultaError.from('NOT_FOUND', messages().errors.import.previewExpired);
    const entries = (await this.vaults.readVault(vaultId)).entries;
    this.assertAuthenticated(epoch);
    const preview = await this.importer.remap(input.token, input.mapping, entries);
    this.assertAuthenticated(epoch);
    return preview;
  }

  public async executeImport(input: ImportExecuteInput): Promise<{
    imported: number;
    skipped: number;
    summary: ReturnType<ImportService['summary']>;
    entryIds: string[];
  }> {
    const epoch = this.requireUnlocked();
    if (this.importVaults.get(input.token) !== input.vaultId)
      throw VaultaError.from('INVALID_INPUT', messages().errors.import.targetMismatch);
    const previewSummary = this.importer.summary(input.token, input.selectedRows);
    const prepared = this.importer.materialize(input.token, input.selectedRows);
    await this.assertStorableImport(prepared, input.vaultId, epoch);
    const importedEntryIds: string[] = [];
    const imported = await this.mutateVaultWithAudit(
      input.vaultId,
      async (document) => {
        const now = new Date().toISOString();
        const foldersByName = new Map(
          document.folders.map((folder) => [folder.name.toLocaleLowerCase('de'), folder.id]),
        );
        const entryIds = new Set(document.entries.map((entry) => entry.id));
        const slice = createTimeSlicer();
        for (const candidate of prepared) {
          const folderName = candidate.folderName.trim().slice(0, 200);
          let folderId: string | null = null;
          if (folderName.length > 0) {
            const normalized = folderName.toLocaleLowerCase('de');
            folderId = foldersByName.get(normalized) ?? null;
            if (folderId === null) {
              folderId = randomUUID();
              document.folders.push({
                id: folderId,
                name: folderName,
                color: '#64748b',
                createdAt: now,
              });
              foldersByName.set(normalized, folderId);
            }
          }
          const { id: requestedId, ...source } = candidate.entry;
          const entryId = requestedId ?? randomUUID();
          if (entryIds.has(entryId)) {
            throw VaultaError.from('CONFLICT', messages().errors.import.entryExists);
          }
          entryIds.add(entryId);
          document.entries.push(
            importedVaultEntry(
              structuredClone(source),
              { id: entryId, vaultId: input.vaultId, folderId },
              this.lifecycle.afterSecretChange(
                source.data.type,
                source.lifecycle ?? createDefaultEntryLifecycleMetadata(),
                now,
              ),
              now,
            ),
          );
          importedEntryIds.push(entryId);
          if (await slice()) this.assertAuthenticated(epoch);
        }
        return prepared.length;
      },
      'import-completed',
      epoch,
      () => importedEntryIds,
    );
    this.assertAuthenticated(epoch);
    this.importer.discard(input.token);
    this.importVaults.delete(input.token);
    this.localJobs.invalidate();
    return {
      imported,
      skipped: Math.max(0, input.selectedRows.length - imported),
      summary: {
        ...previewSummary,
        newEntries: imported,
        skippedEntries: Math.max(0, input.selectedRows.length - imported),
      },
      entryIds: importedEntryIds,
    };
  }

  /**
   * Checks every entry of an import against the stored entry schema before the vault changes. The
   * preview leaves out records beyond a limit; one that still fails here, for example from a stale
   * preview, is reported as such and not as a damaged vault by the write path.
   */
  private async assertStorableImport(
    prepared: readonly ImportPreparedEntry[],
    vaultId: string,
    epoch: number,
  ): Promise<void> {
    const now = new Date().toISOString();
    const slice = createTimeSlicer();
    for (const candidate of prepared) {
      const { id: requestedId, ...source } = candidate.entry;
      const entry = importedVaultEntry(
        source,
        { id: requestedId ?? randomUUID(), vaultId, folderId: null },
        source.lifecycle ?? createDefaultEntryLifecycleMetadata(),
        now,
      );
      if (!vaultEntryV2Schema.safeParse(entry).success) {
        throw VaultaError.from('INVALID_INPUT', messages().errors.import.entryInvalid);
      }
      if (await slice()) this.assertAuthenticated(epoch);
    }
  }

  public listImportMappingProfiles() {
    this.requireUnlocked();
    return this.importMappingProfiles.list();
  }

  public saveImportMappingProfile(input: ImportMappingProfileSaveInput) {
    return this.importMappingProfileOperations.run(async () => {
      const epoch = this.requireUnlocked();
      const before = this.importMappingProfiles.exportSnapshot();
      const saved = this.importMappingProfiles.save(input);
      try {
        await this.commitProtectedMetadataWithAudit(
          IMPORT_MAPPING_PROFILES_NAMESPACE,
          this.importMappingProfiles.exportSnapshot(),
          'import-mapping-profile-updated',
          epoch,
        );
        this.assertAuthenticated(epoch);
        return saved;
      } catch (error) {
        this.importMappingProfiles.restoreSnapshot(before);
        throw error;
      }
    });
  }

  public removeImportMappingProfile(input: ImportMappingProfileRemoveInput) {
    return this.importMappingProfileOperations.run(async () => {
      const epoch = this.requireUnlocked();
      const before = this.importMappingProfiles.exportSnapshot();
      const removed = this.importMappingProfiles.remove(input.id);
      if (!removed) return false;
      try {
        await this.commitProtectedMetadataWithAudit(
          IMPORT_MAPPING_PROFILES_NAMESPACE,
          this.importMappingProfiles.exportSnapshot(),
          'import-mapping-profile-updated',
          epoch,
        );
        this.assertAuthenticated(epoch);
        return true;
      } catch (error) {
        this.importMappingProfiles.restoreSnapshot(before);
        throw error;
      }
    });
  }

  public async exportVaultPackage(
    input: VaultPackageExportInput,
  ): Promise<VaultPackageExportResult | null> {
    const epoch = this.requireUnlocked();
    return this.vaultPackageOperations.run(async () => {
      const copy = messages().desktop.dialogs;
      const result = await dialog.showSaveDialog(this.requireWindow(), {
        title: copy.vaultPackageExport.title,
        defaultPath: `${copy.vaultPackageExport.fileName(new Date().toISOString().slice(0, 10))}.kryptris-vault`,
        filters: [{ name: copy.vaultPackageFilter, extensions: ['kryptris-vault'] }],
      });
      this.assertAuthenticated(epoch);
      if (result.canceled || result.filePath.length === 0) return null;

      const exported = await this.vaultPackages.exportPackage({
        ...input,
        destination: result.filePath,
        replaceExisting: true,
        assertAuthorized: () => this.assertAuthenticated(epoch),
      });
      this.assertAuthenticated(epoch);
      await this.recordAfterSave({ type: 'vault-package-exported', vaultId: input.vaultId });
      this.assertAuthenticated(epoch);
      return {
        createdAt: exported.createdAt,
        entryCount: exported.entryCount,
        attachmentCount: exported.attachmentCount,
        includesAttachments: exported.includesAttachments,
      };
    });
  }

  public async previewVaultPackage(
    input: VaultPackagePreviewInput,
  ): Promise<VaultPackagePreviewDto | null> {
    const epoch = this.requireUnlocked();
    return this.vaultPackageOperations.run(async () => {
      const copy = messages().desktop.dialogs;
      const result = await dialog.showOpenDialog(this.requireWindow(), {
        title: copy.vaultPackageOpen.title,
        properties: ['openFile'],
        filters: [{ name: copy.vaultPackageFilter, extensions: ['kryptris-vault'] }],
      });
      this.assertAuthenticated(epoch);
      const packagePath = result.filePaths[0];
      if (result.canceled || packagePath === undefined) return null;

      const existingVaultNames = (await this.vaults.listVaults()).map((vault) => vault.name);
      this.assertAuthenticated(epoch);
      const preview = await this.vaultPackages.inspectPackage({
        packagePath,
        exportPassword: input.exportPassword,
        existingVaultNames,
        assertAuthorized: () => this.assertAuthenticated(epoch),
      });
      this.assertAuthenticated(epoch);
      const identity = await this.readVaultPackageIdentity(packagePath);
      this.assertAuthenticated(epoch);
      this.prunePendingVaultPackageImports();
      const token = randomUUID();
      this.pendingVaultPackageImports.set(token, {
        packagePath,
        identity,
        epoch,
        expiresAt: Date.now() + VAULT_PACKAGE_IMPORT_PREVIEW_TTL_MS,
      });
      return { token, ...preview };
    });
  }

  public async importVaultPackage(
    input: VaultPackageImportInput,
  ): Promise<VaultPackageImportResult> {
    const epoch = this.requireUnlocked();
    return this.vaultPackageOperations.run(async () => {
      const pending = this.takePendingVaultPackageImport(input.token, epoch);
      await this.assertVaultPackageIdentityUnchanged(pending.packagePath, pending.identity);
      this.assertAuthenticated(epoch);

      const existingVaultNames = (await this.vaults.listVaults()).map((vault) => vault.name);
      this.assertAuthenticated(epoch);
      let plan: PreparedVaultPackageImport | null = null;
      let stagingDirectory: VaultPackageImportStagingDirectory | null = null;
      let committed = false;
      let importFailure: unknown = null;
      let cleanupFailure: unknown = null;
      let imported: VaultPackageImportResult | null = null;
      try {
        const preparedPlan = await this.vaultPackages.prepareImport({
          packagePath: pending.packagePath,
          exportPassword: input.exportPassword,
          existingVaultNames,
          targetVaultId: randomUUID(),
          targetVaultName: input.targetVaultName,
          allowNameConflict: input.allowNameConflict,
          assertAuthorized: () => this.assertAuthenticated(epoch),
        });
        plan = preparedPlan;
        this.assertAuthenticated(epoch);
        const preparedStagingDirectory = await this.createVaultPackageImportStagingDirectory();
        stagingDirectory = preparedStagingDirectory;
        this.assertAuthenticated(epoch);

        const result = await this.vaults.withExclusiveRegistryWrite(async () => {
          const currentVaults = await this.vaults.listVaults();
          this.assertAuthenticated(epoch);
          return this.vaults.withExclusiveVaults(
            [...currentVaults.map((vault) => vault.id), preparedPlan.document.id],
            async () =>
              this.profile.withExclusiveWrite(() =>
                this.audit.withExclusiveWrite(async () => {
                  const assertAuthorized = () => this.assertAuthenticated(epoch);
                  assertAuthorized();
                  await this.assertVaultPackageIdentityUnchanged(
                    pending.packagePath,
                    pending.identity,
                  );
                  assertAuthorized();
                  if (!input.allowNameConflict) {
                    const targetName = preparedPlan.document.name.toLocaleLowerCase('de');
                    const currentNames = (await this.vaults.listVaults()).map((vault) =>
                      vault.name.toLocaleLowerCase('de'),
                    );
                    assertAuthorized();
                    if (currentNames.includes(targetName)) {
                      throw VaultaError.from('CONFLICT', messages().errors.vault.nameExists);
                    }
                  }

                  const preparedVault = await this.vaults.prepareNewVaultWrite(
                    preparedPlan.document,
                  );
                  const sensitiveBuffers = [
                    preparedVault.contents,
                    preparedVault.profileWrite.contents,
                    preparedVault.vaultKey,
                  ];
                  try {
                    const stagedAttachments: VaultPackageStagedAttachment[] = [];
                    for (const attachment of preparedPlan.attachments) {
                      assertAuthorized();
                      preparedPlan.assertUsable();
                      const sourcePath = this.vaultPackageAttachmentStagingPath(
                        preparedStagingDirectory,
                        attachment.attachmentId,
                      );
                      const metadata = await this.attachments.encryptBufferToStaging({
                        targetVaultId: preparedPlan.document.id,
                        targetAttachmentId: attachment.attachmentId,
                        stagingPath: sourcePath,
                        stagingDirectory: preparedStagingDirectory.directory,
                        assertStagingDirectory: () =>
                          this.assertVaultPackageImportStagingDirectory(preparedStagingDirectory),
                        name: attachment.name,
                        mediaType: attachment.mediaType,
                        contents: attachment.contents,
                        targetVaultKey: preparedVault.vaultKey,
                        createdAt: attachment.createdAt,
                        assertAuthorized,
                      });
                      this.assertPackageAttachmentMetadata(attachment, metadata);
                      attachment.contents.fill(0);
                      stagedAttachments.push({
                        relativePath: `attachments/${preparedPlan.document.id}/${attachment.attachmentId}.vatt`,
                        sourcePath,
                        identity: await this.inspectVaultPackageAttachmentStagingFile(
                          preparedStagingDirectory,
                          sourcePath,
                        ),
                      });
                    }

                    assertAuthorized();
                    const preparedAudit = await this.audit.prepareRecord({
                      type: 'vault-package-imported',
                      vaultId: preparedPlan.document.id,
                    });
                    sensitiveBuffers.push(preparedAudit.contents);
                    try {
                      const changes: MultiFileChange[] = [
                        {
                          type: 'write',
                          relativePath: preparedVault.relativePath,
                          contents: preparedVault.contents,
                          expectedSha256: preparedVault.expectedSha256,
                        },
                        {
                          type: 'write',
                          relativePath: preparedVault.profileWrite.relativePath,
                          contents: preparedVault.profileWrite.contents,
                          expectedSha256: preparedVault.profileWrite.expectedSha256,
                        },
                        ...stagedAttachments.map((attachment) => ({
                          type: 'write-file' as const,
                          relativePath: attachment.relativePath,
                          sourcePath: attachment.sourcePath,
                          expectedSha256: null,
                        })),
                        {
                          type: 'write',
                          relativePath: preparedAudit.relativePath,
                          contents: preparedAudit.contents,
                          expectedSha256: preparedAudit.expectedSha256,
                        },
                      ];
                      await this.transactions.execute(changes, {
                        assertAuthorized: async () => {
                          assertAuthorized();
                          await this.assertVaultPackageImportStagingDirectory(
                            preparedStagingDirectory,
                          );
                          for (const attachment of stagedAttachments) {
                            await this.assertVaultPackageAttachmentStagingFileIdentity(
                              preparedStagingDirectory,
                              attachment.sourcePath,
                              attachment.identity,
                            );
                          }
                          assertAuthorized();
                        },
                      });
                      committed = true;
                    } finally {
                      preparedAudit.contents.fill(0);
                    }
                  } finally {
                    for (const buffer of sensitiveBuffers) buffer.fill(0);
                  }
                  return {
                    vaultId: preparedPlan.document.id,
                    vaultName: preparedPlan.document.name,
                    entryCount: preparedPlan.document.entries.length,
                    attachmentCount: preparedPlan.attachments.length,
                  };
                }),
              ),
          );
        });
        imported = result;
        await this.publishCommittedVaultPackageImport(epoch, preparedPlan.document);
        // A foreign package changes what the profile holds; Windows Hello ends, as a precaution.
        // The publish above pushed the state before; the ended enrolment needs one more push.
        if ((await this.invalidateWindowsHello()) && this.isAuthenticationCurrent(epoch))
          await this.emitState().catch(() => undefined);
      } catch (error) {
        importFailure = error;
        throw error;
      } finally {
        try {
          plan?.dispose();
        } catch (cleanupError) {
          if (committed || importFailure !== null) {
            this.reportNonFatalVaultPackageImportPostCommitIssue(
              messages().desktop.warnings.vaultPackageCleanup,
            );
          } else if (cleanupFailure === null) {
            cleanupFailure = cleanupError;
          }
        }
        if (stagingDirectory !== null) {
          try {
            await this.removeVaultPackageImportStagingDirectory(stagingDirectory);
          } catch (cleanupError) {
            if (committed || importFailure !== null) {
              // The committed vault is the authoritative result. Staging holds
              // only newly encrypted attachment bytes at this point; a hostile
              // path must not turn a completed import into a retryable failure.
              this.reportNonFatalVaultPackageImportPostCommitIssue(
                messages().desktop.warnings.vaultPackageCleanup,
              );
            } else {
              cleanupFailure = cleanupError;
            }
          }
        }
      }
      if (cleanupFailure !== null) {
        if (cleanupFailure instanceof Error) throw cleanupFailure;
        throw VaultaError.from('INTERNAL', messages().errors.vaultPackage.stagingCleanupFailed);
      }
      if (imported === null) {
        throw VaultaError.from('INTERNAL', messages().errors.vaultPackage.importIncomplete);
      }
      return imported;
    });
  }

  public async exportData(input: ExportInput): Promise<string | null> {
    const epoch = this.requireUnlocked();
    if (
      !input.warningAccepted ||
      !isPhraseOfAnyLanguage((m) => m.confirmations.exportCleartext, input.confirmation)
    )
      throw VaultaError.from('INVALID_INPUT', messages().errors.export.cleartextNotConfirmed);
    if (
      input.masterPassword === undefined ||
      !(await this.profile.verifyMasterPassword(input.masterPassword))
    ) {
      throw VaultaError.from('AUTH_FAILED', messages().errors.masterPassword.wrong);
    }
    this.assertAuthenticated(epoch);
    const documents = await Promise.all(input.vaultIds.map((id) => this.vaults.readVault(id)));
    this.assertAuthenticated(epoch);
    const prepared = this.exporter.prepare(input.format, documents, {
      includeAttachmentMetadata: input.includeAttachments,
    });
    const copy = messages().desktop.dialogs.cleartextExport;
    const result = await dialog.showSaveDialog(this.requireWindow(), {
      title: copy.title,
      defaultPath: `${copy.fileName}.${prepared.extension}`,
      filters: [{ name: prepared.extension.toUpperCase(), extensions: [prepared.extension] }],
    });
    this.assertAuthenticated(epoch);
    if (result.canceled || result.filePath.length === 0) return null;
    const attachmentFolder = input.includeAttachments
      ? this.cleartextAttachmentFolder(result.filePath)
      : null;
    let exportWritten = false;
    try {
      await writeExclusiveCleartextFile(
        result.filePath,
        async (handle) => {
          await handle.writeFile(prepared.content, { encoding: 'utf8' });
          this.assertAuthenticated(epoch);
        },
        { replaceExisting: true },
      );
      exportWritten = true;
      this.assertAuthenticated(epoch);
      if (attachmentFolder !== null) {
        await this.exportCleartextAttachments(documents, attachmentFolder, () =>
          this.assertAuthenticated(epoch),
        );
        this.assertAuthenticated(epoch);
      }
      await this.recordAfterSave({ type: 'export-completed' });
      this.assertAuthenticated(epoch);
      return result.filePath;
    } catch (error) {
      if (exportWritten) await rm(result.filePath, { force: true }).catch(() => undefined);
      if (attachmentFolder !== null)
        await rm(attachmentFolder, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  public async listAudit(input?: { offset?: number; limit?: number }): Promise<AuditEvent[]> {
    const epoch = this.requireUnlocked();
    const events = await this.audit.list(input);
    this.assertAuthenticated(epoch);
    return events;
  }

  public getSettings(): VaultaSettings {
    this.requireUnlocked();
    return structuredClone(this.settings);
  }

  public updateSettings(input: SettingsUpdateInput): Promise<VaultaSettings> {
    return this.settingsOperations.run(() => this.commitSettings(input));
  }

  private async commitSettings(input: SettingsUpdateInput): Promise<VaultaSettings> {
    const epoch = this.requireUnlocked();
    const previousSettings = structuredClone(this.settings);
    const authorizedBackupFolder = this.authorizedBackupFolder;
    const parsed = vaultaSettingsSchema.parse(input.settings);
    const currentBackupFolder =
      this.settings.backupFolder === null
        ? null
        : normalizeLocalBackupFolder(this.settings.backupFolder);
    const requestedBackupFolder =
      parsed.backupFolder === null ? null : normalizeLocalBackupFolder(parsed.backupFolder);
    const folderUnchanged =
      currentBackupFolder === requestedBackupFolder ||
      (currentBackupFolder !== null &&
        requestedBackupFolder !== null &&
        sameWindowsPath(currentBackupFolder, requestedBackupFolder));
    const folderAuthorized =
      requestedBackupFolder !== null &&
      authorizedBackupFolder !== null &&
      sameWindowsPath(authorizedBackupFolder, requestedBackupFolder);
    if (!folderUnchanged && requestedBackupFolder !== null && !folderAuthorized) {
      throw VaultaError.from('INVALID_INPUT', messages().errors.backup.folderNotChosen);
    }
    parsed.backupFolder = requestedBackupFolder;
    if (
      isSecurityWeakeningSettingsChange(this.settings, parsed) &&
      (input.masterPassword === undefined ||
        !(await this.profile.verifyMasterPassword(input.masterPassword)))
    ) {
      throw VaultaError.from('AUTH_FAILED', messages().errors.masterPassword.requiredToWeaken);
    }
    this.assertAuthenticated(epoch);
    let desktopPolicyStarted = false;
    try {
      if (this.desktopSettingsPolicy !== null) {
        desktopPolicyStarted = true;
        await this.desktopSettingsPolicy.apply(structuredClone(parsed));
      }
      this.assertAuthenticated(epoch);
      await this.profile.setProtectedMetadata(SETTINGS_NAMESPACE, protectedValue(parsed));
    } catch (error) {
      if (desktopPolicyStarted) await this.restoreDesktopSettingsPolicy(previousSettings);
      throw error;
    }
    this.authorizedBackupFolder = null;
    this.assertAuthenticated(epoch);
    this.settings = structuredClone(parsed);
    this.audit = this.createAuditService(this.settings);
    this.localJobs.invalidate('backup-health');
    this.autoLock.updateTimeout(this.settings.autoLockSeconds);
    this.requireWindow().setContentProtection(this.settings.contentProtection);
    this.configureAutomaticBackups();
    this.configureTrashRetention();
    await this.recordAfterSave({ type: 'settings-updated' });
    this.assertAuthenticated(epoch);
    await this.emitState();
    return this.getSettings();
  }

  private async restoreDesktopSettingsPolicy(previousSettings: VaultaSettings): Promise<void> {
    if (this.desktopSettingsPolicy === null) return;
    try {
      await this.desktopSettingsPolicy.apply(structuredClone(previousSettings));
    } catch {
      // The reporter never throws, so the original failed settings operation stays the result.
      this.backgroundWarnings.report('tray', messages().desktop.warnings.trayRestore);
    }
  }

  public async getFactorStatus(): Promise<FactorStatus> {
    if (!(await this.profile.hasProfile())) return structuredClone(EMPTY_FACTORS);
    const authenticated = this.authentication.isAuthenticated(this.profile.isUnlocked());
    const epoch = authenticated
      ? this.authentication.requireAuthenticated(this.profile.isUnlocked())
      : null;
    const status = await this.readFactorStatus(authenticated);
    if (epoch !== null) this.assertAuthenticated(epoch);
    return status;
  }

  /** The factor status, with Windows Hello on this PC while WINDOWS_HELLO_AVAILABLE is on. */
  private async readFactorStatus(authenticated: boolean): Promise<FactorStatus> {
    const status = await this.factors.getStatus(authenticated);
    if (!WINDOWS_HELLO_AVAILABLE) return status;
    try {
      return { ...status, windowsHello: await this.quickUnlock.status(authenticated) };
    } catch (error) {
      // The state must not fail for it; without the field, Windows Hello is simply not offered.
      reportDiagnostic('windows-hello.failed', error, { reason: 'status' });
      return status;
    }
  }

  public async beginTotp(input: TotpBeginInput) {
    const epoch = this.requireUnlocked();
    try {
      const result = await this.factors.beginTotpSetup(input.masterPassword);
      this.assertAuthenticated(epoch);
      return result;
    } catch (error) {
      if (!this.authentication.isAuthenticated(this.profile.isUnlocked()))
        this.factors.clearPending();
      throw error;
    }
  }

  public async completeTotp(input: TotpCompleteInput): Promise<void> {
    const epoch = this.requireUnlocked();
    await this.factorOperations.run(() =>
      this.factors.completeTotpSetup(input.setupId, input.code),
    );
    this.assertAuthenticated(epoch);
    await this.recordAfterSave({ type: 'factor-added' });
    await this.invalidateWindowsHello();
    this.assertAuthenticated(epoch);
    await this.emitState();
  }

  public async removeTotp(input: { masterPassword: string }): Promise<void> {
    const epoch = this.requireUnlocked();
    await this.factorOperations.run(() => this.factors.removeTotp(input.masterPassword));
    this.assertAuthenticated(epoch);
    await this.recordAfterSave({ type: 'factor-removed' });
    await this.invalidateWindowsHello();
    this.assertAuthenticated(epoch);
    await this.emitState();
  }

  public async beginSecurityKey(input: SecurityKeyBeginInput) {
    const epoch = this.requireUnlocked();
    try {
      const result = await this.factors.beginSecurityKeyRegistration(input);
      this.assertAuthenticated(epoch);
      return result;
    } catch (error) {
      if (!this.authentication.isAuthenticated(this.profile.isUnlocked()))
        this.factors.clearPending();
      throw error;
    }
  }

  public async completeSecurityKeyRegistration(input: SecurityKeyCompleteInput) {
    const epoch = this.requireUnlocked();
    const result = await this.factorOperations.run(() =>
      this.factors.completeSecurityKeyRegistration(input),
    );
    this.assertAuthenticated(epoch);
    await this.recordAfterSave({ type: 'factor-added' });
    await this.invalidateWindowsHello();
    this.assertAuthenticated(epoch);
    await this.emitState();
    return result;
  }

  public async removeSecurityKey(input: { id: string; masterPassword: string }): Promise<void> {
    const epoch = this.requireUnlocked();
    await this.factorOperations.run(() =>
      this.factors.removeSecurityKey(input.id, input.masterPassword),
    );
    this.assertAuthenticated(epoch);
    await this.recordAfterSave({ type: 'factor-removed' });
    await this.invalidateWindowsHello();
    this.assertAuthenticated(epoch);
    await this.emitState();
  }

  /** Enabling direct unlock for a registered PRF key: master password again, then two touches. */
  public async beginKeyUnlockEnrolment(input: {
    keyId: string;
    masterPassword: string;
  }): Promise<KeyUnlockEnrolmentStarted> {
    this.assertKeyUnlockAvailable();
    const epoch = this.requireUnlocked();
    try {
      const result = await this.factors.beginKeyUnlockEnrolment(input);
      this.assertAuthenticated(epoch);
      return result;
    } catch (error) {
      if (!this.authentication.isAuthenticated(this.profile.isUnlocked()))
        this.factors.clearPending();
      throw error;
    }
  }

  public async completeKeyUnlockEnrolment(input: CompleteKeyUnlockEnrolmentInput): Promise<void> {
    this.assertKeyUnlockAvailable();
    const epoch = this.requireUnlocked();
    await this.factorOperations.run(() => this.factors.completeKeyUnlockEnrolment(input));
    this.assertAuthenticated(epoch);
    await this.recordAfterSave({ type: 'key-unlock-enabled' });
    this.assertAuthenticated(epoch);
    await this.emitState();
  }

  /** Turning direct unlock off needs no master password: it only strengthens protection. */
  public async disableKeyUnlock(input: { keyId: string }): Promise<void> {
    this.assertKeyUnlockAvailable();
    const epoch = this.requireUnlocked();
    await this.factorOperations.run(() => this.factors.disableKeyUnlock(input.keyId));
    this.assertAuthenticated(epoch);
    await this.recordAfterSave({ type: 'key-unlock-disabled' });
    this.assertAuthenticated(epoch);
    await this.emitState();
  }

  public async rotateRecovery(input: { masterPassword: string }) {
    const epoch = this.requireUnlocked();
    try {
      const result = await this.profile.beginRecoveryRotation(input.masterPassword);
      this.assertAuthenticated(epoch);
      return result;
    } catch (error) {
      if (!this.authentication.isAuthenticated(this.profile.isUnlocked())) this.profile.lock();
      throw error;
    }
  }

  public async completeRecoveryRotation(input: {
    pendingId: string;
    confirmation: Record<string, string>;
  }): Promise<void> {
    const epoch = this.requireUnlocked();
    await this.profile.completeRecoveryRotation(input.pendingId, input.confirmation, {
      invalidateProtectedMetadataNamespaces: [RECOVERY_READINESS_NAMESPACE],
    });
    this.assertAuthenticated(epoch);
    this.recoveryReadiness.resetAfterRecoveryRotation();
    this.localJobs.invalidate('security-center');
    await this.recordAfterSave({ type: 'recovery-rotated' });
    this.assertAuthenticated(epoch);
    await this.emitState();
  }

  public async getRecoveryReadiness(): Promise<RecoveryReadinessStatusDto> {
    const epoch = this.requireUnlocked();
    return this.profile.withExclusiveWrite(async () => {
      const policy = await this.profile.getAccessPolicy();
      this.assertAuthenticated(epoch);
      const stored = await this.profile.getProtectedMetadata<ProtectedMetadataValue>(
        RECOVERY_READINESS_NAMESPACE,
      );
      this.assertAuthenticated(epoch);
      return this.recoveryReadiness.status(
        policy.recoveryEnabled,
        this.recoveryReadiness.parseRecord(stored),
      );
    });
  }

  public async testRecoveryReadiness(input: {
    recoveryKey: string;
  }): Promise<RecoveryReadinessStatusDto> {
    const epoch = this.requireUnlocked();
    return this.recoveryReadiness.runAttempt((attempt) =>
      this.profile.withExclusiveWrite(async () => {
        try {
          await this.profile.verifyRecoveryKey(input.recoveryKey, () =>
            this.assertAuthenticated(epoch),
          );
        } catch (error) {
          if (!(error instanceof VaultaError) || error.code !== 'AUTH_FAILED') throw error;
          attempt.authenticationFailed();
          const record = this.recoveryReadiness.createRecord(false);
          await this.commitProtectedMetadataWithAuditLocked(
            RECOVERY_READINESS_NAMESPACE,
            record,
            'recovery-readiness-failed',
            epoch,
          );
          this.localJobs.invalidate('security-center');
          throw VaultaError.from('AUTH_FAILED', messages().errors.recoveryKey.notConfirmed);
        }

        const record = this.recoveryReadiness.createRecord(true);
        await this.commitProtectedMetadataWithAuditLocked(
          RECOVERY_READINESS_NAMESPACE,
          record,
          'recovery-readiness-succeeded',
          epoch,
        );
        this.localJobs.invalidate('security-center');
        const policy = await this.profile.getAccessPolicy();
        this.assertAuthenticated(epoch);
        return this.recoveryReadiness.status(policy.recoveryEnabled, record);
      }),
    );
  }

  public async getBreachListStatus(): Promise<BreachListStatusDto> {
    const epoch = this.requireUnlocked();
    return this.profile.withExclusiveWrite(() => this.getBreachListStatusLocked(epoch));
  }

  public async importBreachList(input: BreachImportInput): Promise<BreachListStatusDto | null> {
    const epoch = this.requireUnlocked();
    const copy = messages().desktop.dialogs.breachList;
    const result = await dialog.showOpenDialog(this.requireWindow(), {
      title: copy.title,
      properties: ['openFile'],
      filters: [{ name: copy.filter, extensions: ['txt'] }],
    });
    this.assertAuthenticated(epoch);
    const sourcePath = result.filePaths[0];
    if (result.canceled || sourcePath === undefined) return null;

    this.localJobs.abort('breach-scan');
    this.localJobs.abort('breach-import');
    this.localJobs.abort('security-center');
    return this.breachOperations.run(async () => {
      this.assertAuthenticated(epoch);
      await this.localJobs.abortAndWait('breach-scan');
      await this.localJobs.abortAndWait('breach-import');
      await this.localJobs.abortAndWait('security-center');
      this.assertAuthenticated(epoch);
      const securityDirectory = await this.requireBreachSecurityDirectory();
      const stagingPath = path.resolve(securityDirectory, `.breach-import-${randomUUID()}.tmp`);
      const jobKey = 'breach-import';
      try {
        const build = await this.localJobs.run(
          {
            requestId: input.requestId,
            jobKey,
            revision: randomUUID(),
            onProgress: (progress) =>
              this.sendLocalJobProgress(input.requestId, 'breach-import', progress),
          },
          (context) =>
            this.offlineBreach.buildIndex({
              sourcePath,
              stagingPath,
              context: {
                signal: context.signal,
                assertAuthorized: () => {
                  context.assertActive();
                  this.assertAuthenticated(epoch);
                },
                onProgress: (progress) =>
                  context.reportProgress({
                    phase: progress.phase,
                    completed: progress.completed,
                    total: progress.total,
                  }),
                yieldControl: context.yieldToEventLoop,
              },
            }),
        );
        this.assertAuthenticated(epoch);
        const manifest = this.breachManifests.create(build, input);
        await this.commitBreachListImport(manifest, stagingPath, epoch);
        this.breachListKnownCorrupt = false;
        this.lastBreachReport = null;
        this.lastBreachReportRevision = null;
        this.localJobs.invalidate('breach-scan');
        this.localJobs.invalidate('security-center');
        return this.breachManifests.status(manifest);
      } finally {
        this.localJobs.invalidate(jobKey);
        await rm(stagingPath, { force: true }).catch(() => undefined);
      }
    });
  }

  public async scanBreachList(input: BreachScanInput): Promise<BreachScanReportDto> {
    return this.breachOperations.run(async () => {
      const epoch = this.requireUnlocked();
      const manifest = await this.profile.withExclusiveWrite(async () => {
        const current = await this.readBreachManifest(epoch);
        const status = await this.breachListStatusForManifest(current, epoch);
        if (current === null || status.state === 'not-configured') {
          throw VaultaError.from('NOT_FOUND', messages().errors.breach.notSetUp);
        }
        if (status.state === 'missing') {
          throw VaultaError.from('NOT_FOUND', messages().errors.breach.listMissing);
        }
        if (status.state === 'corrupt') {
          throw VaultaError.from('CORRUPT_DATA', messages().errors.breach.listDamaged);
        }
        return current;
      });
      const documents = await this.readAllVaults();
      this.assertAuthenticated(epoch);
      const revision = this.revisionTokens.create(documents, [manifest.indexSha256]);
      const jobKey = 'breach-scan';
      if (input.refresh === true) this.localJobs.invalidate(jobKey);
      const candidates = documents.flatMap((document) =>
        document.entries.flatMap((entry) => {
          if (entry.deletedAt !== null) return [];
          const password =
            entry.data.type === 'credential'
              ? entry.data.value.password
              : entry.data.type === 'wifi'
                ? entry.data.value.password
                : '';
          if (password.length === 0) return [];
          return [
            {
              reference: {
                vaultId: document.id,
                entryId: entry.id,
                updatedAt: entry.updatedAt,
              },
              password,
              deletedAt: entry.deletedAt,
            },
          ];
        }),
      );
      const entries = new Map(
        documents.flatMap((document) =>
          document.entries.map(
            (entry) =>
              [
                JSON.stringify([document.id, entry.id, entry.updatedAt]),
                { document, entry },
              ] as const,
          ),
        ),
      );

      try {
        const report = await this.localJobs.run(
          {
            requestId: input.requestId,
            jobKey,
            revision,
            onProgress: (progress) =>
              this.sendLocalJobProgress(input.requestId, 'breach-scan', progress),
          },
          async (context) => {
            const result = await this.offlineBreach.scan({
              indexPath: this.breachIndexPath(),
              expectedIndexSha256: manifest.indexSha256,
              candidates,
              context: {
                signal: context.signal,
                assertAuthorized: () => {
                  context.assertActive();
                  this.assertAuthenticated(epoch);
                },
                onProgress: (progress) =>
                  context.reportProgress({
                    phase: progress.phase,
                    completed: progress.completed,
                    total: progress.total,
                  }),
                yieldControl: context.yieldToEventLoop,
              },
            });
            this.assertAuthenticated(epoch);
            const currentDocuments = await this.readAllVaults();
            this.assertAuthenticated(epoch);
            if (this.revisionTokens.create(currentDocuments, [manifest.indexSha256]) !== revision) {
              throw VaultaError.from('CONFLICT', messages().errors.breach.vaultChanged);
            }
            const currentManifest = await this.readBreachManifest(epoch);
            if (currentManifest?.indexSha256 !== manifest.indexSha256) {
              throw VaultaError.from('CONFLICT', messages().errors.breach.listReplaced);
            }
            const generatedAt = new Date().toISOString();
            return {
              generatedAt,
              checkedEntries: candidates.length,
              checkedPasswords: result.checkedCandidates,
              findings: result.matches.map((reference) => {
                const matched = entries.get(
                  JSON.stringify([reference.vaultId, reference.entryId, reference.updatedAt]),
                );
                if (matched === undefined) {
                  throw VaultaError.from('CONFLICT', messages().errors.breach.findingStale);
                }
                return {
                  id: randomUUID(),
                  vaultId: reference.vaultId,
                  vaultName: matched.document.name,
                  entryId: reference.entryId,
                  entryTitle: matched.entry.title,
                  entryUpdatedAt: reference.updatedAt,
                  code: 'known-breached-password' as const,
                  severity: 'critical' as const,
                };
              }),
              networkUsed: false as const,
            };
          },
        );
        this.assertAuthenticated(epoch);
        this.breachListKnownCorrupt = false;
        this.lastBreachReport = structuredClone(report);
        this.lastBreachReportRevision = revision;
        this.localJobs.invalidate('security-center');
        return report;
      } catch (error) {
        if (
          error instanceof VaultaError &&
          ['CORRUPT_DATA', 'UNSUPPORTED_FORMAT', 'UNSAFE_PATH'].includes(error.code)
        ) {
          this.breachListKnownCorrupt = true;
          this.lastBreachReport = null;
          this.lastBreachReportRevision = null;
          this.localJobs.invalidate('security-center');
        }
        throw error;
      }
    });
  }

  public async removeBreachList(): Promise<BreachListStatusDto> {
    const epoch = this.requireUnlocked();
    this.localJobs.abort('breach-scan');
    this.localJobs.abort('breach-import');
    this.localJobs.abort('security-center');
    return this.breachOperations.run(async () => {
      this.assertAuthenticated(epoch);
      await this.localJobs.abortAndWait('breach-scan');
      await this.localJobs.abortAndWait('breach-import');
      await this.localJobs.abortAndWait('security-center');
      this.assertAuthenticated(epoch);
      await this.profile.withExclusiveWrite(() =>
        this.audit.withExclusiveWrite(async () => {
          const preparedProfile = await this.profile.prepareProtectedMetadataUpdates({
            [BREACH_LIST_NAMESPACE]: null,
          });
          const preparedAudit = await this.audit.prepareRecord({ type: 'breach-list-removed' });
          const sensitiveBuffers = [preparedProfile.contents, preparedAudit.contents];
          try {
            this.assertAuthenticated(epoch);
            await this.transactions.execute(
              [
                { type: 'delete', relativePath: BREACH_LIST_INDEX_RELATIVE_PATH },
                {
                  type: 'write',
                  relativePath: preparedProfile.relativePath,
                  contents: preparedProfile.contents,
                  expectedSha256: preparedProfile.expectedSha256,
                },
                {
                  type: 'write',
                  relativePath: preparedAudit.relativePath,
                  contents: preparedAudit.contents,
                  expectedSha256: preparedAudit.expectedSha256,
                },
              ],
              { assertAuthorized: () => this.assertAuthenticated(epoch) },
            );
          } finally {
            for (const buffer of sensitiveBuffers) buffer.fill(0);
          }
        }),
      );
      this.breachListKnownCorrupt = false;
      this.lastBreachReport = null;
      this.lastBreachReportRevision = null;
      this.localJobs.invalidate('breach-scan');
      this.localJobs.invalidate('security-center');
      return this.breachManifests.status(null);
    });
  }

  public listTemplates(): EntryTemplate[] {
    this.requireUnlocked();
    return this.templates.list();
  }

  public async saveTemplate(
    input: Parameters<VaultaApi['templates']['save']>[0],
  ): Promise<EntryTemplate> {
    this.requireUnlocked();
    const template = this.templates.save(input);
    await this.persistTemplates();
    return template;
  }

  public async deleteTemplate(id: string): Promise<void> {
    this.requireUnlocked();
    this.templates.delete(id);
    await this.persistTemplates();
  }

  public async generateReport(): Promise<LocalReport> {
    const epoch = this.requireUnlocked();
    const vaults = await this.readAllVaults();
    this.assertAuthenticated(epoch);
    const report = await this.reports.generateAsync(vaults, {
      assertAuthorized: () => this.assertAuthenticated(epoch),
    });
    this.assertAuthenticated(epoch);
    return report;
  }

  public async runProductivityBatch(input: BatchEntryInput): Promise<BatchEntryResult> {
    const epoch = this.requireUnlocked();
    if (
      input.action.type === 'purge' &&
      !(await this.profile.verifyMasterPassword(input.action.masterPassword))
    ) {
      throw VaultaError.from('AUTH_FAILED', messages().errors.masterPassword.wrong);
    }
    this.assertAuthenticated(epoch);
    if (input.action.type === 'copy-to-vault' || input.action.type === 'move-to-vault') {
      const transfer = await this.entryTransactions.transfer(
        {
          vaultId: input.vaultId,
          entryIds: input.entryIds,
          action: input.action,
        },
        () => this.assertAuthenticated(epoch),
      );
      this.assertAuthenticated(epoch);
      this.entryViews.clearCaches();
      await this.emitState();
      return {
        affected: transfer.affected,
        entryIds: transfer.targetEntryIds,
      };
    }
    const auditType =
      input.action.type === 'trash'
        ? ('entry-moved-to-trash' as const)
        : input.action.type === 'restore'
          ? ('entry-restored' as const)
          : input.action.type === 'purge'
            ? ('entry-purged' as const)
            : ('entry-updated' as const);
    const mutation =
      input.action.type === 'purge'
        ? await this.entryTransactions.purge(
            input.vaultId,
            (document) => this.productivity.applyBatch(document, input),
            () => this.assertAuthenticated(epoch),
            auditType,
          )
        : await this.mutateVaultWithAudit(
            input.vaultId,
            (document) => this.productivity.applyBatch(document, input),
            auditType,
            epoch,
            (result) => result.entryIds,
          );
    this.assertAuthenticated(epoch);
    this.entryViews.clearCaches();
    await this.emitState();
    return { affected: mutation.affected, entryIds: mutation.entryIds };
  }

  public async listSavedViews(vaultId: string): Promise<SavedView[]> {
    const epoch = this.requireUnlocked();
    const document = await this.vaults.readVault(vaultId);
    this.assertAuthenticated(epoch);
    return this.productivity.listSavedViews(vaultId, document);
  }

  public async saveSavedView(input: SavedViewSaveInput): Promise<SavedView> {
    return this.productivityOperations.run(async () => {
      const epoch = this.requireUnlocked();
      const document = await this.vaults.readVault(input.vaultId);
      this.assertAuthenticated(epoch);
      const previous = this.productivity.snapshot();
      const saved = this.productivity.saveSavedView(input);
      try {
        await this.persistSavedViews();
        this.assertAuthenticated(epoch);
        this.announceVaultChange(input.vaultId, 'views');
        return (
          this.productivity
            .listSavedViews(input.vaultId, document)
            .find((view) => view.id === saved.id) ??
          (() => {
            throw VaultaError.from('INTERNAL', messages().errors.savedViews.loadFailed);
          })()
        );
      } catch (error) {
        this.restoreProductivitySnapshot(epoch, previous);
        throw error;
      }
    });
  }

  public async reorderSavedViews(input: {
    vaultId: string;
    orderedIds: string[];
  }): Promise<SavedView[]> {
    return this.productivityOperations.run(async () => {
      const epoch = this.requireUnlocked();
      const document = await this.vaults.readVault(input.vaultId);
      this.assertAuthenticated(epoch);
      const previous = this.productivity.snapshot();
      try {
        this.productivity.reorderSavedViews(input.vaultId, input.orderedIds);
        await this.persistSavedViews();
        this.assertAuthenticated(epoch);
        this.announceVaultChange(input.vaultId, 'views');
        return this.productivity.listSavedViews(input.vaultId, document);
      } catch (error) {
        this.restoreProductivitySnapshot(epoch, previous);
        throw error;
      }
    });
  }

  public async deleteSavedView(input: { vaultId: string; id: string }): Promise<void> {
    return this.productivityOperations.run(async () => {
      const epoch = this.requireUnlocked();
      const previous = this.productivity.snapshot();
      try {
        this.productivity.deleteSavedView(input.vaultId, input.id);
        await this.persistSavedViews();
        this.assertAuthenticated(epoch);
        this.announceVaultChange(input.vaultId, 'views');
      } catch (error) {
        this.restoreProductivitySnapshot(epoch, previous);
        throw error;
      }
    });
  }

  public async listTags(vaultId: string): Promise<TagSummary[]> {
    const epoch = this.requireUnlocked();
    const document = await this.vaults.readVault(vaultId);
    this.assertAuthenticated(epoch);
    return this.productivity.listTags(document);
  }

  public async renameTag(input: { vaultId: string; tag: string; name: string }): Promise<number> {
    return this.mutateTags(input.vaultId, (document) =>
      this.productivity.renameTag(document, input.tag, input.name),
    );
  }

  public async mergeTags(input: {
    vaultId: string;
    sourceTags: string[];
    targetName: string;
  }): Promise<number> {
    return this.mutateTags(input.vaultId, (document) =>
      this.productivity.mergeTags(document, input.sourceTags, input.targetName),
    );
  }

  public async deleteTag(input: { vaultId: string; tag: string }): Promise<number> {
    return this.mutateTags(input.vaultId, (document) =>
      this.productivity.deleteTag(document, input.tag),
    );
  }

  public onWindowMinimized(): void {
    const state = this.authentication.getState();
    if (state === 'locked') return;
    if (this.pendingSetupSession !== null) {
      void this.lock();
      return;
    }
    if (this.settings.lockOnMinimize || (state === 'authenticating' && this.isImmediateLock())) {
      void this.lock();
      return;
    }
    if (state === 'authenticated') this.autoLock.lockWhenLeavingIfImmediate();
  }

  public onWindowBlur(): void {
    const state = this.authentication.getState();
    if (state === 'locked' || !this.isImmediateLock()) return;
    if (state === 'authenticating') void this.lock();
    else this.autoLock.lockWhenLeavingIfImmediate();
  }

  /**
   * While locked, only a code step that waits for TOTP can hold the master gate key. A locked
   * screen or standby ends it whatever the lock settings say; it costs one password entry. An
   * unlock or code check in flight sees the count change and discards its code step itself.
   */
  public onSystemLock(): void {
    this.systemLocks += 1;
    if (this.authentication.getState() === 'locked') this.factors.cancelAuthentication();
    else if (this.pendingSetupSession !== null || this.settings.lockOnSystemLock) void this.lock();
  }

  /**
   * Back in the Windows session (also after a remote session ended): the lock screen learns
   * whether Windows Hello can be used now. Nothing to say while it is off.
   */
  public onSystemUnlock(): void {
    if (!WINDOWS_HELLO_AVAILABLE || this.authentication.getState() !== 'locked') return;
    void this.emitState().catch(() => undefined);
  }

  public onSystemSuspend(): void {
    this.systemLocks += 1;
    if (this.authentication.getState() === 'locked') this.factors.cancelAuthentication();
    else if (this.pendingSetupSession !== null || this.settings.lockOnSuspend) void this.lock();
  }

  /**
   * A code step must not outlive a Windows session lock or standby, also when one lands while the
   * password or a code is still being checked and the lock settings keep the session open. The
   * caller's catch discards the step; LOCKED does not count as a failed unlock.
   */
  private assertNoSystemLockSince(
    systemLocks: number,
    text: ErrorText = messages().errors.session.systemLockedPassword,
  ): void {
    if (this.systemLocks === systemLocks) return;
    throw VaultaError.from('LOCKED', text);
  }

  private armPendingSetupTimeout(pendingId: string, epoch: number): void {
    if (this.pendingSetupTimer !== null) clearTimeout(this.pendingSetupTimer);
    this.pendingSetupTimer = setTimeout(() => {
      this.pendingSetupTimer = null;
      const pendingSetup = this.pendingSetupSession;
      if (
        pendingSetup === null ||
        pendingSetup.pendingId !== pendingId ||
        pendingSetup.epoch !== epoch ||
        !this.authentication.isAuthenticating(epoch)
      ) {
        return;
      }
      void this.lock().catch(() => undefined);
    }, PENDING_SETUP_TIMEOUT_MS);
    this.pendingSetupTimer.unref();
  }

  private clearPendingSetupSession(): void {
    if (this.pendingSetupTimer !== null) clearTimeout(this.pendingSetupTimer);
    this.pendingSetupTimer = null;
    this.pendingSetupSession = null;
  }

  private requireUnlocked(): number {
    return this.authentication.requireAuthenticated(this.profile.isUnlocked());
  }

  private assertAuthenticated(epoch: number): void {
    this.authentication.assertAuthenticated(epoch, this.profile.isUnlocked());
  }

  /**
   * A package transaction is already durable when this point is reached. A
   * concurrent lock must therefore suppress cache/UI publication, not turn the
   * completed import into a retryable failure.
   */
  private isAuthenticationCurrent(epoch: number): boolean {
    try {
      this.assertAuthenticated(epoch);
      return true;
    } catch {
      return false;
    }
  }

  /** Publishes only non-durable post-commit state and never changes the import result. */
  private async publishCommittedVaultPackageImport(
    epoch: number,
    document: VaultDocument,
  ): Promise<void> {
    try {
      if (!this.isAuthenticationCurrent(epoch)) return;
      this.vaults.installCommittedDocuments([document]);
      this.localJobs.invalidate();
      this.entryViews.clearCaches();
      await this.emitState();
    } catch {
      // A partially refreshed decrypted cache is less safe than a cold cache.
      // Lock also follows this branch if it races with the asynchronous state
      // emission, so cleanup must remain best-effort and non-publishing.
      try {
        this.vaults.clearCachedDocuments();
      } catch {
        // Do not let post-commit cache hygiene overwrite the durable result.
      }
      try {
        this.entryViews.clearCaches();
      } catch {
        // Do not let post-commit cache hygiene overwrite the durable result.
      }
      if (!this.isAuthenticationCurrent(epoch)) return;
      this.reportNonFatalVaultPackageImportPostCommitIssue(
        messages().desktop.warnings.vaultPackageView,
      );
    }
  }

  private reportNonFatalVaultPackageImportPostCommitIssue(message: string): void {
    // The reporter never throws, so a committed import cannot appear retryable.
    this.backgroundWarnings.report('vault-package', message);
  }

  private isImmediateLock(): boolean {
    return this.settings.autoLockSeconds === 0;
  }

  private requireWindow(): BrowserWindow {
    const window = this.getWindow();
    if (window === null || window.isDestroyed())
      throw VaultaError.from('INTERNAL', messages().errors.session.mainWindowUnavailable);
    return window;
  }

  private createAuditService(settings: VaultaSettings): AuditService {
    return new AuditService({
      rootDir: this.rootDir,
      profileService: this.profile,
      atomicWriter: this.atomicWriter,
      maxEvents: settings.auditMaxEvents,
      retentionDays: settings.auditRetentionDays,
    });
  }

  /**
   * ADR-0009: a backup folder inside the old data folder moves with it. Written straight through
   * the protected settings, without the folder dialog: the user chose this folder before, and
   * only its moved place changes. Nothing else is remapped.
   */
  private async followMovedDataFolder(epoch: number): Promise<void> {
    const backupFolder = this.settings.backupFolder;
    if (this.movedDataFolder === null || backupFolder === null) return;
    const moved = pathAfterMove(backupFolder, this.movedDataFolder, this.platform);
    if (moved === null) return;
    const next = vaultaSettingsSchema.parse({ ...this.settings, backupFolder: moved });
    await this.profile.setProtectedMetadata(SETTINGS_NAMESPACE, protectedValue(next));
    this.authentication.assertEpoch(epoch);
    this.settings = next;
    reportDiagnostic('startup.data-folder', undefined, { reason: 'backup-folder-remapped' });
  }

  private async loadUnlockedData(epoch: number): Promise<void> {
    if (!this.profile.isUnlocked())
      throw VaultaError.from('LOCKED', messages().errors.session.locked);
    await this.migrations.migrate(() => this.authentication.assertEpoch(epoch));
    this.authentication.assertEpoch(epoch);
    const rawSettings =
      await this.profile.getProtectedMetadata<ProtectedMetadataValue>(SETTINGS_NAMESPACE);
    this.authentication.assertEpoch(epoch);
    const parsed =
      rawSettings === null
        ? vaultaSettingsSchema.parse({
            ...cloneSettings(),
            // A profile without this namespace necessarily predates the
            // onboarding flow. Do not surprise an existing user with it.
            onboardingCompleted: true,
          })
        : vaultaSettingsSchema.safeParse(rawSettings);
    if ('success' in parsed && !parsed.success)
      throw VaultaError.from('CORRUPT_DATA', messages().errors.settings.damaged);
    this.settings = structuredClone('success' in parsed ? parsed.data : parsed);
    await this.followMovedDataFolder(epoch);
    const rawTemplates =
      await this.profile.getProtectedMetadata<ProtectedMetadataValue>(TEMPLATES_NAMESPACE);
    this.authentication.assertEpoch(epoch);
    this.templates = new TemplateService(parseTemplates(rawTemplates));
    const rawSavedViews =
      await this.profile.getProtectedMetadata<ProtectedMetadataValue>(SAVED_VIEWS_NAMESPACE);
    this.authentication.assertEpoch(epoch);
    this.productivity = new ProductivityService(parseSavedViews(rawSavedViews));
    const rawImportMappingProfiles =
      await this.profile.getProtectedMetadata<ProtectedMetadataValue>(
        IMPORT_MAPPING_PROFILES_NAMESPACE,
      );
    this.authentication.assertEpoch(epoch);
    if (rawImportMappingProfiles === null) this.importMappingProfiles.clear();
    else this.importMappingProfiles.restoreSnapshot(rawImportMappingProfiles);
    const summaries = await this.vaults.listVaults();
    this.authentication.assertEpoch(epoch);
    for (const vault of summaries) {
      if (vault.unavailable !== undefined) {
        reportDiagnostic('storage.damaged', undefined, { reason: `vault-${vault.unavailable}` });
      }
    }
    // Only an empty key registry gets a first vault; missing vault files are listed, not replaced.
    if (summaries.length === 0) {
      // The name the setup screen suggests; user data from here on, in the language of creation.
      const created = await this.vaults.createVault(messages().setup.defaultVaultName, '#14b8a6');
      this.authentication.assertEpoch(epoch);
      summaries.push(this.summaryForVault(created));
    }
    const storedActive =
      await this.profile.getProtectedMetadata<ProtectedMetadataValue>(ACTIVE_VAULT_NAMESPACE);
    this.authentication.assertEpoch(epoch);
    this.activeVaultId =
      typeof storedActive === 'string' &&
      summaries.some((vault) => vault.id === storedActive && vault.unavailable === undefined)
        ? storedActive
        : firstAvailableVaultId(summaries);
    if (this.activeVaultId !== null && storedActive !== this.activeVaultId) {
      await this.profile.setProtectedMetadata(ACTIVE_VAULT_NAMESPACE, this.activeVaultId);
      this.authentication.assertEpoch(epoch);
    }
    this.audit = this.createAuditService(this.settings);
    // A backup made without an unusable attachment restores without its file. Damaged bytes
    // cannot come out of an authenticated backup, so they still roll the restore back.
    let missingAttachments = 0;
    const finalized = await this.backups.finalizeInterruptedRestore(() => {
      missingAttachments = 0;
      return this.validateProtectedLiveState(
        () => this.authentication.assertEpoch(epoch),
        (_attachment, kind) => {
          if (kind !== 'missing') return false;
          missingAttachments += 1;
          return true;
        },
      );
    });
    this.authentication.assertEpoch(epoch);
    // ADR 0012: a restored backup ends every pairing, also those it brought back.
    if (finalized) this.forgetBrowserPairingsOnUnlock = true;
    if (finalized && missingAttachments > 0) {
      this.missingAttachmentsAfterRestore = missingAttachments;
    }
    this.requireWindow().setContentProtection(this.settings.contentProtection);
  }

  private async finishUnlock(epoch: number): Promise<void> {
    const method = this.factors.takeUnlockMethod() ?? 'password';
    await this.loadUnlockedData(epoch);
    this.pendingUnlockedAuditEvents.push(UNLOCKED_AUDIT_TYPES[method]);
    let auditFailure: unknown;
    try {
      auditFailure = await this.writePendingAuditEvents(() =>
        this.authentication.assertEpoch(epoch),
      );
      this.authentication.complete(this.profile.isUnlocked(), epoch);
    } catch (error) {
      // The unlock was abandoned. Waiting 'unlocked' records are written oldest first, so one
      // that still waits is this unlock's own.
      this.pendingUnlockedAuditEvents.pop();
      throw error;
    }
    this.startAuthenticatedServices();
    // Reported after startAuthenticatedServices, which starts the warnings of a new session.
    if (auditFailure !== null) this.reportAuditWriteFailure(auditFailure);
    this.resetUnlockFailures();
    await this.updateWindowsHelloAfterUnlock(epoch, method);
    await this.emitState();
  }

  /**
   * ADR 0011: an unlock that began with the master password extends Windows Hello by 7 days and
   * ends its pause; an enrolment that ended while locked leaves the header now. Bookkeeping: a
   * failure is logged and never fails the unlock.
   */
  private async updateWindowsHelloAfterUnlock(epoch: number, method: UnlockMethod): Promise<void> {
    if (!WINDOWS_HELLO_AVAILABLE) return;
    try {
      const removed = await this.factorOperations.run(() => this.quickUnlock.afterUnlock(method));
      this.assertAuthenticated(epoch);
      if (removed) await this.recordAfterSave({ type: 'windows-hello-disabled' });
    } catch (error) {
      reportDiagnostic('windows-hello.failed', error, { reason: 'after-unlock' });
    }
  }

  /**
   * Writes the audit events that wait in memory (lock, failed unlock, restore, unlock) in order.
   * They are bookkeeping: a write that fails (disk full, file locked) keeps the rest pending for
   * the next successful write or unlock instead of failing the unlock. Returns that failure.
   */
  private async writePendingAuditEvents(assertCurrent: () => void): Promise<unknown> {
    for (;;) {
      const type =
        this.pendingLockAuditEvents > 0
          ? 'locked'
          : this.pendingFailedAuditEvents > 0
            ? 'unlock-failed'
            : this.pendingRestoredAuditEvent
              ? 'backup-restored'
              : (this.pendingUnlockedAuditEvents[0] ?? null);
      if (type === null) return null;
      try {
        await this.audit.record({ type });
      } catch (error) {
        return error;
      }
      if (type === 'locked') this.pendingLockAuditEvents -= 1;
      else if (type === 'unlock-failed') this.pendingFailedAuditEvents -= 1;
      else if (type === 'backup-restored') this.pendingRestoredAuditEvent = false;
      else this.pendingUnlockedAuditEvents.shift();
      assertCurrent();
    }
  }

  /**
   * Records the event of a change that is already saved. A damaged log cannot be extended until
   * a restore replaces it; that is the one background warning, not a failure of the saved change.
   */
  private async recordAfterSave(input: AuditRecordInput): Promise<void> {
    try {
      await this.audit.record(input);
    } catch (error) {
      if (!(error instanceof VaultaError) || error.code !== 'CORRUPT_DATA') throw error;
      this.reportAuditWriteFailure(error);
    }
  }

  private reportAuditWriteFailure(error: unknown): void {
    const reason = toVaultaError(error);
    const reported = this.backgroundWarnings.report(
      'audit-write',
      {
        // A damaged file does not heal by retrying; only a restore brings it back.
        message:
          reason.code === 'CORRUPT_DATA'
            ? messages().desktop.warnings.auditDamaged
            : messages().desktop.warnings.auditWrite(reason.message),
        action: reason.action,
      },
      error,
    );
    if (reported && reason.code === 'CORRUPT_DATA') {
      reportDiagnostic('storage.damaged', error, { reason: 'audit' });
    }
  }

  /** After a successful write, audit events left over from the unlock get another chance. */
  private writePendingAuditEventsLater(): void {
    const pending =
      this.pendingLockAuditEvents > 0 ||
      this.pendingFailedAuditEvents > 0 ||
      this.pendingRestoredAuditEvent ||
      this.pendingUnlockedAuditEvents.length > 0;
    if (!pending || this.pendingAuditFlush !== null) return;
    const epoch = this.requireUnlocked();
    this.pendingAuditFlush = this.writePendingAuditEvents(() => this.assertAuthenticated(epoch))
      .then((failure) => {
        if (failure === null) this.backgroundWarnings.succeeded('audit-write');
        else if (this.isAuthenticationCurrent(epoch)) this.reportAuditWriteFailure(failure);
      })
      .catch(() => undefined)
      .finally(() => {
        this.pendingAuditFlush = null;
      });
  }

  /**
   * A multi-file change failed and so did its rollback. If the immediate second rollback
   * restored every file, the decrypted documents are read again from disk. Otherwise the
   * session ends: writes are refused and unlock finishes the rollback first.
   */
  private handleFailedRollback(recovered: boolean): void {
    if (recovered) this.vaults.clearCachedDocuments();
    else void this.lock();
  }

  private startAuthenticatedServices(): void {
    if (!this.authentication.isAuthenticated(this.profile.isUnlocked())) return;
    this.backgroundWarnings.resetSession();
    this.restoreRolledBack = false;
    this.reportMissingAttachmentsAfterRestore();
    this.autoLock.start(this.settings.autoLockSeconds);
    this.configureAutomaticBackups();
    this.configureTrashRetention();
    this.armDayChangeSignal();
    this.syncBrowserBridgeAfterUnlock();
  }

  /** A count only: the warning is pushed, so it never names an entry or a file. */
  private reportMissingAttachmentsAfterRestore(): void {
    const count = this.missingAttachmentsAfterRestore;
    if (count === 0) return;
    this.missingAttachmentsAfterRestore = 0;
    this.backgroundWarnings.report('restore-missing-attachments', {
      message: messages().desktop.warnings.missingAttachments(count),
      action: null,
    });
  }

  /**
   * The single listener behind every vault write (VaultService.publishCommitted).
   * Nothing is announced unless a session is authenticated: writes during
   * setup or unlock are followed by the application state, and a write that
   * finishes after a lock belongs to a session whose renderer state is gone.
   */
  private handleVaultCommit(commit: VaultCommit): void {
    if (!this.authentication.isAuthenticated(this.profile.isUnlocked())) return;
    this.announceVaultChange(commit.vaultId, commit.kind);
    // Entry and trash counts are part of the application state.
    if (commit.kind !== 'usage') this.scheduleStatePush();
    this.writePendingAuditEventsLater();
  }

  /** One state push for all content commits of the current turn of the event loop. */
  private scheduleStatePush(): void {
    if (this.scheduledStatePush !== null) return;
    this.scheduledStatePush = setImmediate(() => {
      this.scheduledStatePush = null;
      this.pushState(true);
    });
  }

  /** A failed push is tried once more after a short pause; a second failure is reported. */
  private pushState(retry: boolean): void {
    if (!this.authentication.isAuthenticated(this.profile.isUnlocked())) return;
    const epoch = this.requireUnlocked();
    void this.emitState().then(
      () => this.backgroundWarnings.succeeded('state-push'),
      (error: unknown) => {
        if (!this.isAuthenticationCurrent(epoch)) return;
        if (retry) {
          this.statePushRetry = setTimeout(() => {
            this.statePushRetry = null;
            this.pushState(false);
          }, STATE_PUSH_RETRY_MS);
          this.statePushRetry.unref();
          return;
        }
        this.backgroundWarnings.report('state-push', messages().desktop.warnings.statePush, error);
      },
    );
  }

  private cancelScheduledStatePush(): void {
    if (this.scheduledStatePush !== null) clearImmediate(this.scheduledStatePush);
    this.scheduledStatePush = null;
    if (this.statePushRetry !== null) clearTimeout(this.statePushRetry);
    this.statePushRetry = null;
  }

  /** The only place a vault-changed event is built: three keys, no vault content. */
  private announceVaultChange(vaultId: string, kind: VaultChangeKind): void {
    this.vaultRevision += 1;
    try {
      this.onVaultChanged({ vaultId, revision: this.vaultRevision, kind });
    } catch {
      // The write is durable; a closing window must not turn it into a failure.
    }
  }

  /**
   * Rotation, reminder and age findings fall due by UTC day, so on a new day
   * everything derived from a vault may differ although nothing was written.
   * The day is compared once a minute instead of timing the next midnight:
   * standby and a changed system clock cannot make that miss the change.
   */
  private armDayChangeSignal(): void {
    this.cancelDayChangeSignal();
    const epoch = this.requireUnlocked();
    let day = Math.floor(Date.now() / DAY_MS);
    this.dayChangeTimer = setInterval(() => {
      const today = Math.floor(Date.now() / DAY_MS);
      if (today === day) return;
      day = today;
      void this.signalDayChange(epoch).catch(() => undefined);
    }, DAY_CHANGE_CHECK_INTERVAL_MS);
    this.dayChangeTimer.unref();
  }

  private cancelDayChangeSignal(): void {
    if (this.dayChangeTimer !== null) clearInterval(this.dayChangeTimer);
    this.dayChangeTimer = null;
  }

  /** Counts are unchanged, so no application state follows these events. */
  private async signalDayChange(epoch: number): Promise<void> {
    this.assertAuthenticated(epoch);
    const vaults = await this.vaults.listVaults();
    this.assertAuthenticated(epoch);
    for (const vault of vaults) this.announceVaultChange(vault.id, 'content');
  }

  /** The block runs on a monotonic clock, so changing the system clock neither ends nor extends it. */
  private assertNotRateLimited(): void {
    const remaining = this.blockedUntil - performance.now();
    if (remaining > 0) {
      throw new VaultaError(
        'AUTH_RATE_LIMITED',
        messages().errors.session.rateLimited.message(Math.ceil(remaining / 1_000)),
      );
    }
  }

  private registerUnlockFailure(error: unknown): void {
    if (
      !(error instanceof VaultaError) ||
      !['AUTH_FAILED', 'AUTH_FACTOR_REQUIRED'].includes(error.code)
    )
      return;
    this.failedUnlocks += 1;
    this.pendingFailedAuditEvents += 1;
    if (this.failedUnlocks >= 5) {
      this.blockedUntil = performance.now() + Math.min(60, 2 ** (this.failedUnlocks - 5)) * 1_000;
    }
  }

  private resetUnlockFailures(): void {
    this.failedUnlocks = 0;
    this.blockedUntil = 0;
  }

  /**
   * Stamps lastUsedAt. This is bookkeeping: a stamp that cannot be written (disk full, file
   * locked) never fails the copy or reveal the user asked for. The entry then keeps its place
   * under 'Zuletzt verwendet', no usage event is sent, and the session warns once.
   */
  private async markEntryUsed(vaultId: string, entryId: string, epoch: number): Promise<void> {
    try {
      await this.vaults.mutateVault(
        vaultId,
        (document) => {
          const entry = requireEntry(document, entryId);
          entry.lastUsedAt = new Date().toISOString();
          return undefined;
        },
        'usage',
      );
      this.backgroundWarnings.succeeded('usage-write');
    } catch (error) {
      if (!this.isAuthenticationCurrent(epoch)) return;
      const reason = toVaultaError(error);
      this.backgroundWarnings.report(
        'usage-write',
        {
          message: messages().desktop.warnings.usageWrite(reason.message),
          action: reason.action,
        },
        error,
      );
    }
  }

  /**
   * Summarises an entry that this call has already saved durably. Its security
   * state comes from the report over the vault's current entries, so reuse
   * across entries is reflected and the report is warm for the list request
   * that follows a save. If another change committed in between, the state
   * describes that newer vault; the other fields are the entry as saved here.
   */
  private async summaryForSavedEntry(entry: VaultEntry, epoch: number): Promise<EntrySummary> {
    const options = { assertAuthorized: () => this.assertAuthenticated(epoch) };
    for (;;) {
      this.assertAuthenticated(epoch);
      try {
        const document = await this.vaults.readVault(entry.vaultId);
        this.assertAuthenticated(epoch);
        const summary = await this.entryViews.summaryAsync(entry, document.entries, options);
        this.assertAuthenticated(epoch);
        return summary;
      } catch (error) {
        const code = error instanceof VaultaError ? error.code : null;
        if (code === 'LOCKED') throw error;
        // A vault-wide change (merge, batch, trash sweep) invalidated the report
        // mid-scan. The save itself is durable and must not be reported as
        // failed, so the state is recomputed from the vault as it is now.
        if (code !== 'CANCELLED') break;
      }
    }
    // Reading or scanning the rest of the vault failed after the save was
    // committed. Rejecting now would keep the editor open, and a second submit
    // of a new entry would store it twice. The entry is rated on its own
    // instead; the list request that follows reports the failure.
    const summary = await this.entryViews.summaryAsync(entry, [entry], options);
    this.assertAuthenticated(epoch);
    return summary;
  }

  /**
   * One vault's report comes from the scan the entry list runs for the same
   * revision, so the two requests the workspace sends after unlock cost one scan.
   */
  private async securityReportForVault(vaultId: string, epoch: number): Promise<SecurityReport> {
    for (;;) {
      this.assertAuthenticated(epoch);
      const document = await this.vaults.readVault(vaultId);
      this.assertAuthenticated(epoch);
      try {
        const report = await this.entryViews.securityReportAsync(document.entries, {
          assertAuthorized: () => this.assertAuthenticated(epoch),
        });
        this.assertAuthenticated(epoch);
        return report;
      } catch (error) {
        // A vault-wide change (merge, batch, trash sweep) invalidated the shared
        // report mid-scan. The check itself did not fail, so it is repeated on
        // the vault as it is now.
        if (!(error instanceof VaultaError) || error.code !== 'CANCELLED') throw error;
      }
    }
  }

  private summaryForVault(document: VaultDocument): VaultSummary {
    return {
      id: document.id,
      name: document.name,
      color: document.color,
      entryCount: document.entries.filter((entry) => entry.deletedAt === null).length,
      deletedCount: document.entries.filter((entry) => entry.deletedAt !== null).length,
      updatedAt: document.updatedAt,
    };
  }

  private async readAllVaults(): Promise<VaultDocument[]> {
    const summaries = await this.listAvailableVaults();
    return Promise.all(summaries.map((summary) => this.vaults.readVault(summary.id)));
  }

  /** Vaults whose documents can be read; damaged or missing ones are left out. */
  private async listAvailableVaults(): Promise<VaultSummary[]> {
    return (await this.vaults.listVaults()).filter((vault) => vault.unavailable === undefined);
  }

  private toDuplicateCandidateSide(
    entry: VaultEntry,
    vaultName?: string,
  ): DuplicateCandidateSideDto {
    return {
      vaultId: entry.vaultId,
      entryId: entry.id,
      updatedAt: entry.updatedAt,
      title: entry.title,
      subtitle: entrySubtitle(entry),
      ...(vaultName === undefined ? {} : { vaultName }),
    };
  }

  private toDuplicateScanDto(
    result: DuplicateScanResult,
    entries: ReadonlyMap<string, VaultEntry>,
    vaultNames: ReadonlyMap<string, string>,
  ): DuplicateScanDto {
    return {
      candidates: result.candidates.map((candidate) => {
        const left = entries.get(`${candidate.left.vaultId}:${candidate.left.entryId}`);
        const right = entries.get(`${candidate.right.vaultId}:${candidate.right.entryId}`);
        if (left === undefined || right === undefined) {
          throw VaultaError.from('CONFLICT', messages().errors.duplicates.candidateStale);
        }
        return {
          left: this.toDuplicateCandidateSide(left, vaultNames.get(left.vaultId)),
          right: this.toDuplicateCandidateSide(right, vaultNames.get(right.vaultId)),
          type: candidate.type,
          confidence: candidate.confidence,
          reasons: [...candidate.reasons],
        };
      }),
      activeEntryCount: result.activeEntryCount,
      truncated: result.truncated,
    };
  }

  private toDuplicateMergeDescriptionDto(
    description: DuplicateMergeDescription,
    survivor: VaultEntry,
    duplicate: VaultEntry,
    survivorVaultName?: string,
    duplicateVaultName?: string,
  ): DuplicateMergeDescriptionDto {
    return {
      survivor: this.toDuplicateCandidateSide(survivor, survivorVaultName),
      duplicate: this.toDuplicateCandidateSide(duplicate, duplicateVaultName),
      type: description.type,
      scalarFields: description.scalarFields.map(({ field, secret }) => ({
        field,
        label: duplicateFieldLabel(field),
        secret,
        survivorPreview: duplicateScalarPreview(survivor, field, secret),
        duplicatePreview: duplicateScalarPreview(duplicate, field, secret),
      })),
      collectionFields: description.collectionFields.map(({ field, supportsUnion }) => ({
        field,
        label: duplicateFieldLabel(field),
        survivorCount: duplicateCollectionCount(survivor, field),
        duplicateCount: duplicateCollectionCount(duplicate, field),
        supportsUnion,
      })),
      potentialAttachmentDuplicates: description.potentialAttachmentDuplicates.length,
      duplicateDisposition: description.duplicateDisposition,
    };
  }

  private async collectAttachmentTechnicalChecks(
    document: VaultDocument,
    assertAuthorized: () => void,
    onProgress: (completed: number, total: number) => void = () => undefined,
  ): Promise<AttachmentTechnicalCheck[]> {
    assertAuthorized();
    const stored = await this.attachments.listStoredAttachmentReferences(assertAuthorized);
    const allExpected = new Set(
      document.entries.flatMap((entry) =>
        entry.attachments.map((attachment) => `${document.id}:${attachment.id}`),
      ),
    );
    const activeAttachments = document.entries
      .filter((entry) => entry.deletedAt === null)
      .flatMap((entry) =>
        entry.attachments.map((attachment) => ({
          entry,
          attachment,
        })),
      );
    const checks: AttachmentTechnicalCheck[] = [];
    onProgress(0, activeAttachments.length);
    for (let index = 0; index < activeAttachments.length; index += 1) {
      assertAuthorized();
      const { entry, attachment } = activeAttachments[index]!;
      const base = {
        vaultId: document.id,
        entryId: entry.id,
        attachmentId: attachment.id,
        entryUpdatedAt: entry.updatedAt,
      };
      try {
        const verifiedMetadata = await this.attachments.readAuthenticatedMetadata(
          document.id,
          attachment.id,
          assertAuthorized,
        );
        if (
          verifiedMetadata.size !== attachment.size ||
          verifiedMetadata.sha256.toLowerCase() !== attachment.sha256.toLowerCase()
        ) {
          checks.push({ ...base, status: 'metadata-mismatch', verifiedMetadata });
        }
      } catch (error) {
        if (error instanceof VaultaError && error.code === 'NOT_FOUND') {
          checks.push({ ...base, status: 'missing-file' });
        } else if (error instanceof VaultaError && error.code === 'CORRUPT_DATA') {
          checks.push({ ...base, status: 'corrupt-file' });
        } else {
          throw error;
        }
      }
      onProgress(index + 1, activeAttachments.length);
    }
    for (const reference of stored) {
      assertAuthorized();
      if (
        reference.vaultId === document.id &&
        !allExpected.has(`${reference.vaultId}:${reference.attachmentId}`)
      ) {
        checks.push({
          status: 'orphan-file',
          vaultId: document.id,
          attachmentId: reference.attachmentId,
          vaultUpdatedAt: document.updatedAt,
        });
      }
    }
    return checks;
  }

  private rememberDataQualityFindings(
    vaultId: string,
    findings: readonly DataQualityFinding[],
  ): void {
    for (const key of this.dataQualityFindings.keys()) {
      if (key.startsWith(`${vaultId}:`)) this.dataQualityFindings.delete(key);
    }
    for (const [token, pending] of this.pendingDataQualityFixes) {
      if (pending.vaultId === vaultId) this.pendingDataQualityFixes.delete(token);
    }
    for (const finding of findings) {
      this.dataQualityFindings.set(
        dataQualityFindingKey(vaultId, finding.id),
        structuredClone(finding),
      );
    }
  }

  private clearDataQualityState(): void {
    this.dataQualityFindings.clear();
    this.pendingDataQualityFixes.clear();
  }

  private async commitDataQualityFix(
    pending: PendingDataQualityFix,
    epoch: number,
  ): Promise<DataQualityFixResultDto> {
    try {
      return await this.vaults.withExclusiveVaults([pending.vaultId], async () =>
        this.profile.withExclusiveWrite(async () =>
          this.audit.withExclusiveWrite(async () => {
            this.assertAuthenticated(epoch);
            const document = await this.vaults.readVault(pending.vaultId);
            const allSavedViews = this.productivity.snapshot();
            const vaultSavedViews = allSavedViews.filter(
              (view) => view.vaultId === pending.vaultId,
            );
            const applied = this.dataQualityFixes.apply(
              { document, savedViews: vaultSavedViews },
              pending.plan,
              { assertAuthorized: () => this.assertAuthenticated(epoch) },
            );
            const previousEntries = new Map(
              document.entries.map((entry) => [entry.id, entry.updatedAt] as const),
            );
            const affectedEntryIds = applied.document.entries
              .filter((entry) => previousEntries.get(entry.id) !== entry.updatedAt)
              .map((entry) => entry.id);
            const previousViews = new Map(
              vaultSavedViews.map((view) => [view.id, view.updatedAt] as const),
            );
            const savedViewsChanged = applied.savedViews.filter(
              (view) => previousViews.get(view.id) !== view.updatedAt,
            ).length;
            const nextSavedViews =
              savedViewsChanged === 0
                ? allSavedViews
                : [
                    ...allSavedViews.filter((view) => view.vaultId !== pending.vaultId),
                    ...applied.savedViews,
                  ];
            const preparedDocument = await this.vaults.prepareDocumentWrite(applied.document);
            const preparedProfile =
              savedViewsChanged === 0
                ? null
                : await this.profile.prepareProtectedMetadataUpdates({
                    [SAVED_VIEWS_NAMESPACE]: protectedValue(nextSavedViews),
                  });
            const preparedAudit = await this.audit.prepareRecord({
              type: 'data-quality-fixed',
              vaultId: pending.vaultId,
              entryId: affectedEntryIds[0] ?? null,
            });
            const sensitiveBuffers = [
              preparedDocument.contents,
              preparedAudit.contents,
              ...(preparedProfile === null ? [] : [preparedProfile.contents]),
            ];
            try {
              const changes: MultiFileChange[] = [
                {
                  type: 'write',
                  relativePath: preparedDocument.relativePath,
                  contents: preparedDocument.contents,
                  expectedSha256: preparedDocument.expectedSha256,
                },
                ...(preparedProfile === null
                  ? []
                  : [
                      {
                        type: 'write' as const,
                        relativePath: preparedProfile.relativePath,
                        contents: preparedProfile.contents,
                        expectedSha256: preparedProfile.expectedSha256,
                      },
                    ]),
                {
                  type: 'write',
                  relativePath: preparedAudit.relativePath,
                  contents: preparedAudit.contents,
                  expectedSha256: preparedAudit.expectedSha256,
                },
              ];
              this.assertAuthenticated(epoch);
              await this.transactions.execute(changes, {
                assertAuthorized: () => this.assertAuthenticated(epoch),
              });
              this.vaults.installCommittedDocuments([applied.document]);
              if (savedViewsChanged > 0) {
                this.productivity = new ProductivityService(nextSavedViews);
                // The document's commit says only that entries may have changed.
                this.announceVaultChange(pending.vaultId, 'views');
              }
              return { affectedEntryIds, savedViewsChanged };
            } finally {
              for (const buffer of sensitiveBuffers) buffer.fill(0);
            }
          }),
        ),
      );
    } catch (error) {
      toDataQualityError(error);
    }
  }

  private async validateBackupLiveState(epoch: number): Promise<void> {
    await this.validateProtectedLiveState(() => this.assertAuthenticated(epoch));
  }

  private async validateProtectedLiveState(
    assertAuthorized: () => void,
    tolerate?: (attachment: ExpectedAttachment, kind: UnusableAttachmentKind) => boolean,
  ): Promise<void> {
    assertAuthorized();
    const documents = await this.vaults.validateStorageConsistency(assertAuthorized);
    assertAuthorized();
    await this.attachments.validateStorageConsistency(
      this.expectedAttachments(documents),
      assertAuthorized,
      tolerate,
    );
    assertAuthorized();
    await this.audit.inspectStoredDocumentFormatVersion();
    assertAuthorized();
  }

  /** Entry titles and file names only for the open vault: no message names another vault's entry. */
  private expectedAttachments(documents: readonly VaultDocument[]): ExpectedAttachment[] {
    return documents.flatMap((document) =>
      document.entries.flatMap((entry) =>
        entry.attachments.map((attachment) => {
          const open = document.id === this.activeVaultId;
          return {
            vaultId: document.id,
            attachmentId: attachment.id,
            entryTitle: open ? entry.title : null,
            fileName: open ? attachment.name : null,
            vaultName: document.name,
          };
        }),
      ),
    );
  }

  private async readSecurityCenterSnapshot(
    epoch: number,
    documents: readonly VaultDocument[],
  ): Promise<SecurityCenterSnapshot> {
    return this.profile.withExclusiveWrite(async () => {
      const header = await this.profile.readPublicHeader();
      this.assertAuthenticated(epoch);
      const factorStatus = await this.factors.getStatus(true);
      this.assertAuthenticated(epoch);
      const recoveryRecord = await this.profile.getProtectedMetadata<ProtectedMetadataValue>(
        RECOVERY_READINESS_NAMESPACE,
      );
      this.assertAuthenticated(epoch);
      const lastBackup =
        await this.profile.getProtectedMetadata<ProtectedMetadataValue>(LAST_BACKUP_NAMESPACE);
      this.assertAuthenticated(epoch);
      if (
        lastBackup !== null &&
        (typeof lastBackup !== 'string' || !Number.isFinite(Date.parse(lastBackup)))
      ) {
        throw VaultaError.from('CORRUPT_DATA', messages().errors.backup.lastRunDamaged);
      }
      const integrityValue = await this.profile.getProtectedMetadata<ProtectedMetadataValue>(
        INTEGRITY_STATUS_NAMESPACE,
      );
      this.assertAuthenticated(epoch);
      const breachManifest = await this.readBreachManifest(epoch);
      const breachList = await this.breachListStatusForManifest(breachManifest, epoch);
      this.assertAuthenticated(epoch);
      const parameters = header.access.kdf.parameters;
      const kdfCurrent =
        parameters.algorithm === 'argon2id' &&
        parameters.hashLength === 32 &&
        Number.isSafeInteger(parameters.memorySizeKiB) &&
        parameters.memorySizeKiB >= PRODUCT_ARGON2_MEMORY_KIB &&
        Number.isSafeInteger(parameters.iterations) &&
        parameters.iterations >= 1 &&
        Number.isSafeInteger(parameters.parallelism) &&
        parameters.parallelism >= 1;
      return {
        headerUpdatedAt: header.updatedAt,
        factorStatus,
        automaticBackups: this.settings.automaticBackups,
        recovery: this.recoveryReadiness.status(
          factorStatus.recoveryEnabled,
          this.recoveryReadiness.parseRecord(recoveryRecord),
        ),
        lastAutomaticBackupAt: lastBackup,
        integrity: this.securityCenter.parseIntegrityStatus(integrityValue),
        breachList,
        breachReport: this.currentBreachReport(documents, breachManifest, breachList),
        kdfCurrent,
      };
    });
  }

  private securityCenterRevision(
    documents: readonly VaultDocument[],
    savedViews: readonly SavedViewRecord[],
    snapshot: SecurityCenterSnapshot,
  ): string {
    return this.revisionTokens.create(documents, [
      `profile:${snapshot.headerUpdatedAt}`,
      `automatic-backups:${String(snapshot.automaticBackups)}`,
      `recovery:${snapshot.recovery.state}:${snapshot.recovery.lastTestedAt ?? 'none'}`,
      `integrity:${snapshot.integrity?.checkedAt ?? 'none'}:${String(
        snapshot.integrity?.findingCount ?? 0,
      )}`,
      `breach:${snapshot.breachList.state}:${snapshot.breachList.corpusSha256 ?? 'none'}`,
      `breach-report:${snapshot.breachReport?.generatedAt ?? 'none'}:${String(
        snapshot.breachReport?.findings.length ?? 0,
      )}`,
      ...savedViews.map((view) => `view:${view.id}:${view.updatedAt}`),
    ]);
  }

  private async createIntegrityRevisionSnapshot(
    savedViews: readonly SavedViewRecord[],
    epoch: number,
  ): Promise<IntegrityRevisionSnapshot> {
    const assertAuthorized = (): void => this.assertAuthenticated(epoch);
    const vaultInventory = await this.vaults.inspectStoredVaultInventory(assertAuthorized);
    const attachmentInventory =
      await this.attachments.inspectStoredAttachmentInventory(assertAuthorized);
    const dataState: string[] = [
      `vault-invalid:${String(vaultInventory.invalidEntryCount)}`,
      `attachment-invalid:${String(attachmentInventory.invalidEntryCount)}`,
      ...savedViews.map((view) => `view:${view.id}:${view.vaultId}:${view.updatedAt}`),
    ];
    const protectedState: string[] = [];
    const appendFileState = async (
      target: string[],
      label: string,
      filePath: string,
    ): Promise<void> => {
      assertAuthorized();
      const info = await lstat(filePath).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
      assertAuthorized();
      if (info === null) {
        target.push(`${label}:missing`);
        return;
      }
      target.push(
        `${label}:${info.isSymbolicLink() ? 'symlink' : info.isFile() ? 'file' : 'other'}:${String(
          info.size,
        )}:${String(info.mtimeMs)}:${String(info.ctimeMs)}`,
      );
    };

    await appendFileState(protectedState, 'profile', path.resolve(this.rootDir, 'profile.json'));
    await appendFileState(protectedState, 'audit', path.resolve(this.rootDir, 'audit.vaulta'));
    for (const vaultId of vaultInventory.vaultIds) {
      await appendFileState(
        dataState,
        `vault:${vaultId}`,
        path.resolve(this.rootDir, 'vaults', `${vaultId}.vaulta`),
      );
    }
    for (const reference of attachmentInventory.references) {
      await appendFileState(
        dataState,
        `attachment:${reference.vaultId}:${reference.attachmentId}`,
        this.attachments.getEncryptedPath(reference.vaultId, reference.attachmentId),
      );
    }
    assertAuthorized();
    return {
      revision: this.revisionTokens.create([], [...protectedState, ...dataState]),
      dataRevision: this.revisionTokens.create([], dataState),
      vaultIds: vaultInventory.vaultIds,
    };
  }

  /**
   * A final integrity result is only publishable if no entry or attachment writer can change the
   * inspected data between the last revision check and the atomic profile/audit commit. Profile
   * serialization additionally blocks vault creation and deletion while this short critical
   * section is held.
   */
  private async withIntegrityCommitLocks<T>(
    vaultIds: readonly string[],
    operation: () => Promise<T>,
  ): Promise<T> {
    if (vaultIds.length === 0) return operation();
    return this.vaults.withExclusiveVaults(vaultIds, operation);
  }

  private assertIntegrityRevisionUnchanged(expected: string, current: string): void {
    if (current !== expected) {
      throw VaultaError.from('CONFLICT', messages().errors.integrity.dataChanged);
    }
  }

  private prunePendingIntegrityReports(): void {
    const now = Date.now();
    for (const [reportId, pending] of this.pendingIntegrityReports) {
      if (pending.expiresAt <= now) this.pendingIntegrityReports.delete(reportId);
    }
  }

  private async commitProtectedMetadataWithAudit(
    namespace: string,
    value: unknown,
    auditType: AuditEventType,
    epoch: number,
    assertAuthorized: () => void = () => this.assertAuthenticated(epoch),
  ): Promise<void> {
    await this.profile.withExclusiveWrite(() =>
      this.commitProtectedMetadataWithAuditLocked(
        namespace,
        value,
        auditType,
        epoch,
        assertAuthorized,
      ),
    );
  }

  /** Caller must hold the profile writer across any decision that produced `value`. */
  private async commitProtectedMetadataWithAuditLocked(
    namespace: string,
    value: unknown,
    auditType: AuditEventType,
    epoch: number,
    assertAuthorized: () => void = () => this.assertAuthenticated(epoch),
  ): Promise<void> {
    await this.audit.withExclusiveWrite(() =>
      this.commitProtectedMetadataWithAuditFullyLocked(
        namespace,
        value,
        auditType,
        epoch,
        assertAuthorized,
      ),
    );
  }

  /** Caller must hold both the profile and audit writers. */
  private async commitProtectedMetadataWithAuditFullyLocked(
    namespace: string,
    value: unknown,
    auditType: AuditEventType,
    epoch: number,
    assertAuthorized: () => void = () => this.assertAuthenticated(epoch),
  ): Promise<void> {
    assertAuthorized();
    const preparedProfile = await this.profile.prepareProtectedMetadataUpdates({
      [namespace]: protectedValue(value),
    });
    const preparedAudit = await this.audit.prepareRecord({ type: auditType });
    const sensitiveBuffers = [preparedProfile.contents, preparedAudit.contents];
    try {
      assertAuthorized();
      await this.transactions.execute(
        [
          {
            type: 'write',
            relativePath: preparedProfile.relativePath,
            contents: preparedProfile.contents,
            expectedSha256: preparedProfile.expectedSha256,
          },
          {
            type: 'write',
            relativePath: preparedAudit.relativePath,
            contents: preparedAudit.contents,
            expectedSha256: preparedAudit.expectedSha256,
          },
        ],
        { assertAuthorized },
      );
      assertAuthorized();
    } finally {
      for (const buffer of sensitiveBuffers) buffer.fill(0);
    }
  }

  private async readBreachManifest(epoch: number): Promise<BreachListManifest | null> {
    const stored =
      await this.profile.getProtectedMetadata<ProtectedMetadataValue>(BREACH_LIST_NAMESPACE);
    this.assertAuthenticated(epoch);
    return this.breachManifests.parse(stored);
  }

  private async getBreachListStatusLocked(epoch: number): Promise<BreachListStatusDto> {
    const manifest = await this.readBreachManifest(epoch);
    return this.breachListStatusForManifest(manifest, epoch);
  }

  private async breachListStatusForManifest(
    manifest: BreachListManifest | null,
    epoch: number,
  ): Promise<BreachListStatusDto> {
    if (manifest === null) return this.breachManifests.status(null);
    if (this.breachListKnownCorrupt) return this.breachManifests.status(manifest, 'corrupt');
    const stored = await lstat(this.breachIndexPath()).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    this.assertAuthenticated(epoch);
    if (stored === null) return this.breachManifests.status(manifest, 'missing');
    if (stored.isSymbolicLink() || !stored.isFile() || stored.size !== manifest.indexBytes) {
      return this.breachManifests.status(manifest, 'corrupt');
    }
    return this.breachManifests.status(manifest);
  }

  private currentBreachReport(
    documents: readonly VaultDocument[],
    manifest: BreachListManifest | null,
    status: BreachListStatusDto,
  ): BreachScanReportDto | null {
    if (
      manifest === null ||
      status.state !== 'ready' ||
      this.lastBreachReport === null ||
      this.lastBreachReportRevision === null ||
      this.revisionTokens.create(documents, [manifest.indexSha256]) !==
        this.lastBreachReportRevision
    ) {
      this.lastBreachReport = null;
      this.lastBreachReportRevision = null;
      return null;
    }
    return structuredClone(this.lastBreachReport);
  }

  private async commitBreachListImport(
    manifest: BreachListManifest,
    stagingPath: string,
    epoch: number,
  ): Promise<void> {
    await this.profile.withExclusiveWrite(() =>
      this.audit.withExclusiveWrite(async () => {
        this.assertAuthenticated(epoch);
        const preparedProfile = await this.profile.prepareProtectedMetadataUpdates({
          [BREACH_LIST_NAMESPACE]: protectedValue(manifest),
        });
        const preparedAudit = await this.audit.prepareRecord({ type: 'breach-list-imported' });
        const sensitiveBuffers = [preparedProfile.contents, preparedAudit.contents];
        try {
          await this.transactions.execute(
            [
              {
                type: 'write-file',
                relativePath: BREACH_LIST_INDEX_RELATIVE_PATH,
                sourcePath: stagingPath,
              },
              {
                type: 'write',
                relativePath: preparedProfile.relativePath,
                contents: preparedProfile.contents,
                expectedSha256: preparedProfile.expectedSha256,
              },
              {
                type: 'write',
                relativePath: preparedAudit.relativePath,
                contents: preparedAudit.contents,
                expectedSha256: preparedAudit.expectedSha256,
              },
            ],
            { assertAuthorized: () => this.assertAuthenticated(epoch) },
          );
          this.assertAuthenticated(epoch);
        } finally {
          for (const buffer of sensitiveBuffers) buffer.fill(0);
        }
      }),
    );
  }

  private breachIndexPath(): string {
    return path.resolve(this.rootDir, ...BREACH_LIST_INDEX_RELATIVE_PATH.split('/'));
  }

  private async cleanupBreachImportStaging(): Promise<void> {
    const directory = await this.inspectBreachSecurityDirectory(false);
    if (directory === null) return;
    const entries = await readdir(directory, { withFileTypes: true }).catch(
      (error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return [];
        throw error;
      },
    );
    for (const entry of entries) {
      if (!BREACH_IMPORT_STAGING_FILE.test(entry.name)) continue;
      if (entry.isSymbolicLink() || !entry.isFile()) {
        throw VaultaError.from('UNSAFE_PATH', messages().errors.staging.unsafeItem);
      }
      await rm(path.resolve(directory, entry.name), { force: true });
    }
  }

  /** Removes only encrypted, controller-owned package staging left by an interrupted import. */
  private async cleanupVaultPackageImportStaging(): Promise<void> {
    const requestedSecurityDirectory = await this.inspectBreachSecurityDirectory(false);
    if (requestedSecurityDirectory === null) return;
    const securityIdentity = await this.inspectDirectVaultPackageDirectory(
      requestedSecurityDirectory,
      messages().errors.staging.unsafe,
    );
    if (securityIdentity === null) return;
    const securityDirectory = securityIdentity.canonicalPath;
    let stagingRoot = path.resolve(securityDirectory, VAULT_PACKAGE_IMPORT_STAGING_DIRECTORY);
    const stagingRootIdentity = await this.inspectDirectVaultPackageDirectory(
      stagingRoot,
      messages().errors.vaultPackage.stagingUnsafe,
    );
    if (stagingRootIdentity === null) return;
    stagingRoot = stagingRootIdentity.canonicalPath;
    await this.assertVaultPackageImportStagingRoot(
      securityDirectory,
      securityIdentity,
      stagingRoot,
      stagingRootIdentity,
    );
    const entries = await readdir(stagingRoot, { withFileTypes: true });
    for (const entry of entries) {
      await this.assertVaultPackageImportStagingRoot(
        securityDirectory,
        securityIdentity,
        stagingRoot,
        stagingRootIdentity,
      );
      if (!VAULT_PACKAGE_IMPORT_STAGING_ENTRY.test(entry.name)) {
        throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.stagingUnsafeItem);
      }
      const directory = path.resolve(stagingRoot, entry.name);
      const directoryIdentity = await this.inspectDirectVaultPackageDirectory(
        directory,
        messages().errors.vaultPackage.targetUnsafe,
      );
      if (directoryIdentity === null) continue;
      await this.removeVaultPackageImportStagingDirectory({
        securityDirectory,
        securityIdentity,
        stagingRoot,
        stagingRootIdentity,
        directory,
        directoryIdentity,
      });
    }
    await this.removeEmptyVaultPackageImportStagingRoot(
      securityDirectory,
      securityIdentity,
      stagingRoot,
      stagingRootIdentity,
    );
  }

  private async createVaultPackageImportStagingDirectory(): Promise<VaultPackageImportStagingDirectory> {
    const requestedSecurityDirectory = await this.requireBreachSecurityDirectory();
    const securityIdentity = await this.requireDirectVaultPackageDirectory(
      requestedSecurityDirectory,
      messages().errors.staging.unsafe,
    );
    const securityDirectory = securityIdentity.canonicalPath;
    let stagingRoot = path.resolve(securityDirectory, VAULT_PACKAGE_IMPORT_STAGING_DIRECTORY);
    let stagingRootIdentity = await this.inspectDirectVaultPackageDirectory(
      stagingRoot,
      messages().errors.vaultPackage.stagingUnsafe,
    );
    if (stagingRootIdentity === null) {
      await this.assertVaultPackageImportStagingSecurityDirectory(
        securityDirectory,
        securityIdentity,
      );
      await mkdir(stagingRoot, { recursive: false, mode: 0o700 });
      stagingRootIdentity = await this.requireDirectVaultPackageDirectory(
        stagingRoot,
        messages().errors.vaultPackage.stagingUnsafe,
      );
    }
    stagingRoot = stagingRootIdentity.canonicalPath;
    await this.assertVaultPackageImportStagingRoot(
      securityDirectory,
      securityIdentity,
      stagingRoot,
      stagingRootIdentity,
    );
    let directory = path.resolve(stagingRoot, randomUUID());
    if (path.dirname(directory) !== stagingRoot) {
      throw VaultaError.from('INTERNAL', messages().errors.vaultPackage.targetUndetermined);
    }
    let staging: VaultPackageImportStagingDirectory | null = null;
    try {
      await mkdir(directory, { recursive: false, mode: 0o700 });
      const directoryIdentity = await this.requireDirectVaultPackageDirectory(
        directory,
        messages().errors.vaultPackage.targetUnsafe,
      );
      directory = directoryIdentity.canonicalPath;
      staging = {
        securityDirectory,
        securityIdentity,
        stagingRoot,
        stagingRootIdentity,
        directory,
        directoryIdentity,
      };
      await this.assertVaultPackageImportStagingDirectory(staging);
      return staging;
    } catch (error) {
      if (staging !== null) {
        await this.removeVaultPackageImportStagingDirectory(staging).catch(() => undefined);
      }
      throw error;
    }
  }

  private async removeVaultPackageImportStagingDirectory(
    staging: VaultPackageImportStagingDirectory,
  ): Promise<void> {
    await this.assertVaultPackageImportStagingDirectory(staging);
    const entries = await readdir(staging.directory, { withFileTypes: true });
    for (const entry of entries) {
      if (!/^[0-9a-f-]{36}\.vatt$/iu.test(entry.name)) {
        throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.targetUnsafeItem);
      }
      await this.removeVaultPackageAttachmentStagingFile(
        staging,
        path.resolve(staging.directory, entry.name),
      );
    }
    await this.assertVaultPackageImportStagingDirectory(staging);
    const remaining = await readdir(staging.directory);
    if (remaining.length > 0) {
      throw VaultaError.from(
        'UNSAFE_PATH',
        messages().errors.vaultPackage.targetChangedDuringCleanup,
      );
    }
    await rmdir(staging.directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return;
      throw error;
    });
  }

  private vaultPackageAttachmentStagingPath(
    staging: VaultPackageImportStagingDirectory,
    attachmentId: string,
  ): string {
    if (!VAULT_PACKAGE_IMPORT_STAGING_ENTRY.test(attachmentId)) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.attachmentIdInvalid);
    }
    const sourcePath = path.resolve(staging.directory, `${attachmentId}.vatt`);
    if (path.dirname(sourcePath) !== staging.directory) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.attachmentPathInvalid);
    }
    return sourcePath;
  }

  private async assertVaultPackageImportStagingSecurityDirectory(
    securityDirectory: string,
    securityIdentity: DirectoryIdentity,
  ): Promise<void> {
    const current = await this.requireDirectVaultPackageDirectory(
      securityDirectory,
      messages().errors.staging.changed,
    );
    if (!sameDirectoryIdentity(current, securityIdentity)) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.staging.changed);
    }
  }

  private async assertVaultPackageImportStagingRoot(
    securityDirectory: string,
    securityIdentity: DirectoryIdentity,
    stagingRoot: string,
    stagingRootIdentity: DirectoryIdentity,
  ): Promise<void> {
    if (
      path.dirname(stagingRoot) !== securityDirectory ||
      path.basename(stagingRoot) !== VAULT_PACKAGE_IMPORT_STAGING_DIRECTORY
    ) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.stagingInvalid);
    }
    await this.assertVaultPackageImportStagingSecurityDirectory(
      securityDirectory,
      securityIdentity,
    );
    const current = await this.requireDirectVaultPackageDirectory(
      stagingRoot,
      messages().errors.vaultPackage.stagingChanged,
    );
    if (!sameDirectoryIdentity(current, stagingRootIdentity)) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.stagingChanged);
    }
    await this.assertVaultPackageImportStagingSecurityDirectory(
      securityDirectory,
      securityIdentity,
    );
  }

  private async assertVaultPackageImportStagingDirectory(
    staging: VaultPackageImportStagingDirectory,
  ): Promise<void> {
    if (
      path.dirname(staging.directory) !== staging.stagingRoot ||
      !VAULT_PACKAGE_IMPORT_STAGING_ENTRY.test(path.basename(staging.directory))
    ) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.targetInvalid);
    }
    await this.assertVaultPackageImportStagingRoot(
      staging.securityDirectory,
      staging.securityIdentity,
      staging.stagingRoot,
      staging.stagingRootIdentity,
    );
    const current = await this.requireDirectVaultPackageDirectory(
      staging.directory,
      messages().errors.vaultPackage.targetChanged,
    );
    if (!sameDirectoryIdentity(current, staging.directoryIdentity)) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.targetChanged);
    }
    await this.assertVaultPackageImportStagingRoot(
      staging.securityDirectory,
      staging.securityIdentity,
      staging.stagingRoot,
      staging.stagingRootIdentity,
    );
  }

  private async inspectVaultPackageAttachmentStagingFile(
    staging: VaultPackageImportStagingDirectory,
    sourcePath: string,
  ): Promise<PackageFileIdentity> {
    await this.assertVaultPackageImportStagingDirectory(staging);
    const resolved = path.resolve(sourcePath);
    if (
      path.dirname(resolved) !== staging.directory ||
      !/^[0-9a-f-]{36}\.vatt$/iu.test(path.basename(resolved))
    ) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.attachmentPathInvalid);
    }
    const initial = await lstat(resolved).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.encryptedNotCreated);
      }
      throw error;
    });
    if (initial.isSymbolicLink() || !initial.isFile()) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.encryptedUnsafe);
    }
    const canonical = await realpath(resolved).catch((error) => {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.encryptedUnsafe, {
        cause: error,
      });
    });
    const canonicalInfo = await lstat(canonical).catch((error) => {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.encryptedUnsafe, {
        cause: error,
      });
    });
    const current = await lstat(resolved);
    if (
      current.isSymbolicLink() ||
      !current.isFile() ||
      canonicalInfo.isSymbolicLink() ||
      !canonicalInfo.isFile() ||
      !samePackageFileIdentity(initial, current) ||
      !samePackageFileIdentity(initial, canonicalInfo)
    ) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.encryptedReplaced);
    }
    await this.assertVaultPackageImportStagingDirectory(staging);
    return {
      dev: current.dev,
      ino: current.ino,
      size: current.size,
      mtimeMs: current.mtimeMs,
      ctimeMs: current.ctimeMs,
    };
  }

  private async assertVaultPackageAttachmentStagingFileIdentity(
    staging: VaultPackageImportStagingDirectory,
    sourcePath: string,
    expected: PackageFileIdentity,
  ): Promise<void> {
    const current = await this.inspectVaultPackageAttachmentStagingFile(staging, sourcePath);
    if (!samePackageFileIdentity(current, expected)) {
      throw VaultaError.from(
        'CONFLICT',
        messages().errors.vaultPackage.encryptedReplacedBeforeImport,
      );
    }
  }

  private async removeVaultPackageAttachmentStagingFile(
    staging: VaultPackageImportStagingDirectory,
    sourcePath: string,
  ): Promise<void> {
    const expected = await this.inspectVaultPackageAttachmentStagingFile(staging, sourcePath);
    const handle = await open(sourcePath, constants.O_RDONLY | constants.O_NOFOLLOW).catch(
      (error) => {
        throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.encryptedUnsafe, {
          cause: error,
        });
      },
    );
    try {
      const opened = await handle.stat();
      const current = await this.inspectVaultPackageAttachmentStagingFile(staging, sourcePath);
      if (
        !samePackageFileIdentity(opened, expected) ||
        !samePackageFileIdentity(current, expected)
      ) {
        throw VaultaError.from(
          'UNSAFE_PATH',
          messages().errors.vaultPackage.encryptedReplacedDuringCleanup,
        );
      }
    } finally {
      await handle.close().catch(() => undefined);
    }
    await this.assertVaultPackageAttachmentStagingFileIdentity(staging, sourcePath, expected);
    await rm(sourcePath, { force: false }).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return;
      throw error;
    });
  }

  private async removeEmptyVaultPackageImportStagingRoot(
    securityDirectory: string,
    securityIdentity: DirectoryIdentity,
    stagingRoot: string,
    stagingRootIdentity: DirectoryIdentity,
  ): Promise<void> {
    await this.assertVaultPackageImportStagingRoot(
      securityDirectory,
      securityIdentity,
      stagingRoot,
      stagingRootIdentity,
    );
    const entries = await readdir(stagingRoot);
    if (entries.length > 0) return;
    await rmdir(stagingRoot).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return;
      if (error.code === 'ENOTEMPTY') {
        throw VaultaError.from(
          'UNSAFE_PATH',
          messages().errors.vaultPackage.stagingChangedDuringCleanup,
        );
      }
      throw error;
    });
  }

  private async inspectDirectVaultPackageDirectory(
    directory: string,
    text: ErrorText,
  ): Promise<DirectoryIdentity | null> {
    const resolved = path.resolve(directory);
    const initial = await lstat(resolved).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (initial === null) return null;
    if (initial.isSymbolicLink() || !initial.isDirectory()) {
      throw VaultaError.from('UNSAFE_PATH', text);
    }
    const canonical = await realpath(resolved).catch((error) => {
      throw VaultaError.from('UNSAFE_PATH', text, { cause: error });
    });
    const canonicalInfo = await lstat(canonical).catch((error) => {
      throw VaultaError.from('UNSAFE_PATH', text, { cause: error });
    });
    const current = await lstat(resolved).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (
      current === null ||
      current.isSymbolicLink() ||
      !current.isDirectory() ||
      canonicalInfo.isSymbolicLink() ||
      !canonicalInfo.isDirectory() ||
      !sameDirectoryIdentity(initial, current) ||
      !sameDirectoryIdentity(initial, canonicalInfo)
    ) {
      throw VaultaError.from('UNSAFE_PATH', text);
    }
    return { dev: current.dev, ino: current.ino, canonicalPath: canonical };
  }

  private async requireDirectVaultPackageDirectory(
    directory: string,
    text: ErrorText,
  ): Promise<DirectoryIdentity> {
    const identity = await this.inspectDirectVaultPackageDirectory(directory, text);
    if (identity === null) throw VaultaError.from('UNSAFE_PATH', text);
    return identity;
  }

  private prunePendingVaultPackageImports(): void {
    const now = Date.now();
    for (const [token, pending] of this.pendingVaultPackageImports) {
      if (pending.expiresAt <= now) this.pendingVaultPackageImports.delete(token);
    }
  }

  private takePendingVaultPackageImport(token: string, epoch: number): PendingVaultPackageImport {
    this.prunePendingVaultPackageImports();
    const pending = this.pendingVaultPackageImports.get(token);
    this.pendingVaultPackageImports.delete(token);
    if (pending === undefined || pending.epoch !== epoch) {
      throw VaultaError.from('CONFLICT', messages().errors.vaultPackage.previewExpired);
    }
    return pending;
  }

  private async readVaultPackageIdentity(packagePath: string): Promise<PackageFileIdentity> {
    const info = await lstat(packagePath).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') {
        throw VaultaError.from('NOT_FOUND', messages().errors.vaultPackage.notFound);
      }
      throw error;
    });
    if (info.isSymbolicLink() || !info.isFile()) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.vaultPackage.notRegularFile);
    }
    return {
      dev: info.dev,
      ino: info.ino,
      size: info.size,
      mtimeMs: info.mtimeMs,
      ctimeMs: info.ctimeMs,
    };
  }

  private async assertVaultPackageIdentityUnchanged(
    packagePath: string,
    expected: PackageFileIdentity,
  ): Promise<void> {
    const current = await this.readVaultPackageIdentity(packagePath);
    if (
      current.dev !== expected.dev ||
      current.ino !== expected.ino ||
      current.size !== expected.size ||
      current.mtimeMs !== expected.mtimeMs ||
      current.ctimeMs !== expected.ctimeMs
    ) {
      throw VaultaError.from('CONFLICT', messages().errors.vaultPackage.changedSincePreview);
    }
  }

  private assertPackageAttachmentMetadata(
    expected: {
      readonly attachmentId: string;
      readonly name: string;
      readonly mediaType: string;
      readonly size: number;
      readonly sha256: string;
      readonly createdAt: string;
      readonly previewable: boolean;
    },
    actual: AttachmentMetadata,
  ): void {
    if (
      actual.id !== expected.attachmentId ||
      actual.name !== expected.name ||
      actual.mediaType !== expected.mediaType ||
      actual.size !== expected.size ||
      actual.sha256 !== expected.sha256 ||
      actual.createdAt !== expected.createdAt ||
      actual.previewable !== expected.previewable
    ) {
      throw VaultaError.from(
        'CORRUPT_DATA',
        messages().errors.vaultPackage.attachmentEncryptFailed,
      );
    }
  }

  private async requireBreachSecurityDirectory(): Promise<string> {
    const directory = await this.inspectBreachSecurityDirectory(true);
    if (directory === null) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.staging.unavailable);
    }
    return directory;
  }

  private async inspectBreachSecurityDirectory(create: boolean): Promise<string | null> {
    const directory = path.resolve(this.rootDir, 'security');
    let info = await lstat(directory).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT') return null;
      throw error;
    });
    if (info === null && create) {
      await mkdir(directory, { recursive: true, mode: 0o700 });
      info = await lstat(directory).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null;
        throw error;
      });
    }
    if (info === null) return null;
    if (info.isSymbolicLink() || !info.isDirectory()) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.staging.notDirectory);
    }
    return directory;
  }

  private async persistTemplates(): Promise<void> {
    await this.profile.setProtectedMetadata(
      TEMPLATES_NAMESPACE,
      protectedValue(this.templates.snapshot()),
    );
  }

  private async persistSavedViews(): Promise<void> {
    await this.profile.setProtectedMetadata(
      SAVED_VIEWS_NAMESPACE,
      protectedValue(this.productivity.snapshot()),
    );
  }

  private restoreProductivitySnapshot(epoch: number, snapshot: SavedViewRecord[]): void {
    try {
      this.assertAuthenticated(epoch);
      this.productivity = new ProductivityService(snapshot);
    } catch {
      // Lock/dispose already installed the authoritative empty state; never revive it.
    }
  }

  private async mutateVaultWithAudit<T>(
    vaultId: string,
    mutation: (document: VaultDocument) => T | Promise<T>,
    auditType: AuditEventType,
    epoch: number,
    entryIdsOf: (result: T) => readonly string[],
  ): Promise<T> {
    return this.vaults.withExclusiveVaults([vaultId], async () =>
      this.audit.withExclusiveWrite(async () => {
        this.assertAuthenticated(epoch);
        const document = await this.vaults.readVault(vaultId);
        const result = await mutation(document);
        const entryIds = [...entryIdsOf(result)];
        if (entryIds.length === 0) return result;
        document.updatedAt = new Date().toISOString();
        const preparedDocument = await this.vaults.prepareDocumentWrite(document);
        const preparedAudit = await this.audit.prepareRecords(
          entryIds.map((entryId) => ({ type: auditType, vaultId, entryId })),
        );
        const sensitiveBuffers = [preparedDocument.contents, preparedAudit.contents];
        try {
          this.assertAuthenticated(epoch);
          const changes: MultiFileChange[] = [
            {
              type: 'write',
              relativePath: preparedDocument.relativePath,
              contents: preparedDocument.contents,
              expectedSha256: preparedDocument.expectedSha256,
            },
            {
              type: 'write',
              relativePath: preparedAudit.relativePath,
              contents: preparedAudit.contents,
              expectedSha256: preparedAudit.expectedSha256,
            },
          ];
          await this.transactions.execute(changes, {
            assertAuthorized: () => this.assertAuthenticated(epoch),
          });
          this.vaults.installCommittedDocuments([document]);
          return result;
        } finally {
          for (const buffer of sensitiveBuffers) buffer.fill(0);
        }
      }),
    );
  }

  private async mutateTags(
    vaultId: string,
    mutation: (document: VaultDocument) => string[],
  ): Promise<number> {
    const epoch = this.requireUnlocked();
    const affected = await this.mutateVaultWithAudit(
      vaultId,
      mutation,
      'entry-updated',
      epoch,
      (entryIds) => entryIds,
    );
    return affected.length;
  }

  private async exportCleartextAttachments(
    documents: readonly VaultDocument[],
    folder: string,
    assertAuthorized: () => void,
  ): Promise<void> {
    for (const document of documents) {
      for (const entry of document.entries.filter((candidate) => candidate.deletedAt === null)) {
        for (const attachment of entry.attachments) {
          assertAuthorized();
          const target = path.join(
            folder,
            safeFileName(document.name, document.id),
            safeFileName(entry.title, entry.id),
            `${attachment.id.slice(0, 8)}-${safeFileName(attachment.name, messages().exports.attachmentFallbackName)}`,
          );
          await this.attachments.decryptToFile(
            document.id,
            attachment.id,
            target,
            assertAuthorized,
          );
          assertAuthorized();
        }
      }
    }
  }

  private cleartextAttachmentFolder(exportPath: string): string {
    const folder = messages().exports.attachmentFolder;
    return `${exportPath.slice(0, -path.extname(exportPath).length)}-${folder}-${randomUUID().slice(0, 8)}`;
  }

  private configureTrashRetention(): void {
    this.trashRetention.stop();
    if (!this.authentication.isAuthenticated(this.profile.isUnlocked())) return;
    const epoch = this.requireUnlocked();
    this.trashRetention.start(this.settings.trashRetentionDays, async (context) => {
      await this.sweepExpiredTrash(context, epoch);
      this.backgroundWarnings.succeeded('trash-sweep');
    });
  }

  private async sweepExpiredTrash(
    context: TrashRetentionSweepContext,
    epoch: number,
  ): Promise<void> {
    context.assertActive();
    this.assertAuthenticated(epoch);
    const vaultIds = (await this.listAvailableVaults()).map((vault) => vault.id);
    context.assertActive();
    this.assertAuthenticated(epoch);
    if (vaultIds.length === 0) return;
    await this.vaults.withExclusiveVaults(vaultIds, async () =>
      this.audit.withExclusiveWrite(async () => {
        const assertAuthorized = () => {
          context.assertActive();
          this.assertAuthenticated(epoch);
        };
        assertAuthorized();
        const documents = await Promise.all(
          vaultIds.map((vaultId) => this.vaults.readVault(vaultId)),
        );
        const timestamp = new Date().toISOString();
        const purged: Array<{
          vaultId: string;
          entryId: string;
          attachmentIds: string[];
        }> = [];
        const changedDocuments: VaultDocument[] = [];
        for (const document of documents) {
          assertAuthorized();
          const expired = document.entries.filter(
            (entry) => entry.deletedAt !== null && entry.deletedAt <= context.cutoff,
          );
          if (expired.length === 0) continue;
          const expiredIds = new Set(expired.map((entry) => entry.id));
          document.entries = document.entries.filter((entry) => !expiredIds.has(entry.id));
          document.updatedAt = timestamp;
          changedDocuments.push(document);
          purged.push(
            ...expired.map((entry) => ({
              vaultId: document.id,
              entryId: entry.id,
              attachmentIds: entry.attachments.map((attachment) => attachment.id),
            })),
          );
        }
        if (purged.length === 0) return;
        const preparedDocuments = await Promise.all(
          changedDocuments.map((document) => this.vaults.prepareDocumentWrite(document)),
        );
        const preparedAudit = await this.audit.prepareRecords(
          purged.map(({ vaultId, entryId }) => ({
            type: 'trash-auto-purged',
            vaultId,
            entryId,
          })),
        );
        const sensitiveBuffers = [
          ...preparedDocuments.map((prepared) => prepared.contents),
          preparedAudit.contents,
        ];
        try {
          const changes: MultiFileChange[] = [
            ...preparedDocuments.map((prepared) => ({
              type: 'write' as const,
              relativePath: prepared.relativePath,
              contents: prepared.contents,
              expectedSha256: prepared.expectedSha256,
            })),
            ...purged.flatMap(({ vaultId, attachmentIds }) =>
              attachmentIds.map((attachmentId): MultiFileChange => ({
                type: 'delete',
                relativePath: path.posix.join('attachments', vaultId, `${attachmentId}.vatt`),
              })),
            ),
            {
              type: 'write',
              relativePath: preparedAudit.relativePath,
              contents: preparedAudit.contents,
              expectedSha256: preparedAudit.expectedSha256,
            },
          ];
          assertAuthorized();
          await this.transactions.execute(changes, { assertAuthorized });
          assertAuthorized();
          this.vaults.installCommittedDocuments(changedDocuments);
          this.localJobs.invalidate();
          this.clearDataQualityState();
          this.entryViews.clearCaches();
        } finally {
          for (const buffer of sensitiveBuffers) buffer.fill(0);
        }
      }),
    );
    context.assertActive();
    this.assertAuthenticated(epoch);
    await this.emitState();
  }

  private configureAutomaticBackups(): void {
    if (this.backupTimer !== null) clearInterval(this.backupTimer);
    this.backupTimer = null;
    if (
      !this.authentication.isAuthenticated(this.profile.isUnlocked()) ||
      !this.settings.automaticBackups ||
      this.settings.backupFolder === null
    )
      return;
    const epoch = this.requireUnlocked();
    this.backupTimer = setInterval(() => {
      void this.createAutomaticBackup().catch((error: unknown) =>
        this.handleAutomaticBackupFailure(error, epoch),
      );
    }, AUTOMATIC_BACKUP_CHECK_MS);
    void this.createAutomaticBackup().catch((error: unknown) =>
      this.handleAutomaticBackupFailure(error, epoch),
    );
  }

  private async createAutomaticBackup(): Promise<BackupInfo | null> {
    return this.backupOperations.run(() => this.createAutomaticBackupLocked());
  }

  private async createAutomaticBackupLocked(): Promise<BackupInfo | null> {
    if (
      this.automaticBackupRunning ||
      !this.authentication.isAuthenticated(this.profile.isUnlocked()) ||
      !this.settings.automaticBackups ||
      this.settings.backupFolder === null
    ) {
      return null;
    }
    const epoch = this.requireUnlocked();
    const last =
      await this.profile.getProtectedMetadata<ProtectedMetadataValue>(LAST_BACKUP_NAMESPACE);
    this.assertAuthenticated(epoch);
    // A last backup in the future (clock set back) counts as due instead of postponing every backup.
    const sinceLast = typeof last === 'string' ? Date.now() - Date.parse(last) : Number.NaN;
    if (sinceLast >= 0 && sinceLast < AUTOMATIC_BACKUP_INTERVAL_MS) return null;
    this.automaticBackupRunning = true;
    try {
      const backup = await this.backups.createBackup({
        destination: this.settings.backupFolder,
        automatic: true,
        rotation: this.settings.backupRotation,
        assertAuthorized: () => this.assertAuthenticated(epoch),
        validateLiveState: () => this.validateBackupLiveState(epoch),
      });
      this.assertAuthenticated(epoch);
      await this.profile.setProtectedMetadata(LAST_BACKUP_NAMESPACE, backup.createdAt);
      this.assertAuthenticated(epoch);
      await this.backupHealth.recordSuccessfulBackup(backup.createdAt);
      this.assertAuthenticated(epoch);
      this.localJobs.invalidate('backup-health');
      await this.audit.record({ type: 'backup-created' });
      this.backgroundWarnings.succeeded('automatic-backup');
      return backup;
    } finally {
      this.automaticBackupRunning = false;
    }
  }

  private async handleAutomaticBackupFailure(error: unknown, epoch: number): Promise<void> {
    // A backup that a lock ended, or one of an earlier session, is not this session's failure.
    if (!this.isAuthenticationCurrent(epoch)) return;
    // Damaged data no longer stops the unlock, so this may be the first place it is noticed.
    // The warning is pushed: it never names the entry or the file.
    this.backgroundWarnings.report(
      'automatic-backup',
      error instanceof UnusableAttachmentError
        ? messages().desktop.warnings.automaticBackup.unusableAttachment
        : error instanceof VaultaError && error.code === 'CORRUPT_DATA'
          ? messages().desktop.warnings.automaticBackup.damaged
          : messages().desktop.warnings.automaticBackup.failed,
      error,
    );
    try {
      await this.rememberBackupFailure(error, epoch);
    } catch {
      // Locking wins over best-effort background status persistence.
    }
  }

  private async rememberBackupFailure(error: unknown, epoch: number): Promise<void> {
    try {
      this.assertAuthenticated(epoch);
      await this.backupHealth.recordBackupFailure(error);
      this.assertAuthenticated(epoch);
      this.localJobs.invalidate('backup-health');
    } catch (recordError) {
      if (!this.authentication.isAuthenticated(this.profile.isUnlocked())) return;
      this.backgroundWarnings.report(
        'automatic-backup',
        messages().desktop.warnings.automaticBackup.statusNotSaved,
        recordError,
      );
    }
  }

  private backupHealthRevision(): string {
    return createHash('sha256')
      .update(
        JSON.stringify({
          backupFolder: this.settings.backupFolder,
          automaticBackups: this.settings.automaticBackups,
          rotation: this.settings.backupRotation,
        }),
      )
      .digest('hex');
  }

  private sendLocalJobProgress(
    requestId: string,
    job: LocalJobKind,
    progress: LocalJobProgress,
  ): void {
    this.getWindow()?.webContents.send(IPC_CHANNELS.eventLocalJobProgress, {
      requestId,
      job,
      ...progress,
    });
  }

  private async emitState(): Promise<AppState> {
    // The snapshot taken now covers every commit a scheduled push was waiting
    // for; a commit that lands while it is taken schedules a new push.
    const replacesScheduledPush = this.scheduledStatePush !== null || this.statePushRetry !== null;
    this.cancelScheduledStatePush();
    let state: AppState;
    try {
      state = await this.getState();
    } catch (error) {
      // The replaced push is still owed to the session, if there is one.
      if (replacesScheduledPush && this.authentication.isAuthenticated(this.profile.isUnlocked()))
        this.scheduleStatePush();
      throw error;
    }
    this.onStateChanged(state);
    return state;
  }
}
