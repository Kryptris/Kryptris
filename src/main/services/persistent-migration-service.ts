import { createHash, randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import {
  lstat,
  mkdir,
  open,
  readFile,
  readdir,
  rename,
  rm,
  type FileHandle,
} from 'node:fs/promises';
import path from 'node:path';

import { VaultaError, type ErrorText } from '../../shared/errors';
import { messages, type FormatName } from '../../shared/i18n';
import {
  ForwardMigrationDispatcher,
  type ForwardMigrationStep,
} from '../migrations/forward-migration-dispatcher';
import { AtomicFileWriter } from '../storage/atomic-file';
import { ENCRYPTED_CONTAINER_VERSION } from '../storage/encrypted-container';
import { resolveInside } from '../storage/path-safety';
import { ATTACHMENT_FORMAT_VERSION } from './attachment-service';
import { AUDIT_DOCUMENT_FORMAT_VERSION } from './audit-service';
import {
  BackupService,
  type BackupRestoreResult,
  type MigrationSnapshotSourceExpectation,
} from './backup-service';
import {
  PROFILE_FORMAT_VERSION,
  type BackupCredential,
  type ProfileService,
  parseStoredProfileHeader,
} from './profile-service';
import {
  LEGACY_VAULT_DOCUMENT_FORMAT_VERSION,
  VAULT_DOCUMENT_FORMAT_VERSION,
  type VaultService,
} from './vault-service';

const MIGRATION_BACKUP_DIRECTORY = 'migration-backups';
const MIGRATION_SNAPSHOT_EXTENSION = '.vaulta-backup';
const MIGRATION_TRANSACTION_DIRECTORY = '.vaulta-migration-transaction';
const MIGRATION_TRANSACTION_FORMAT = 'vaulta-migration-transaction';
const MIGRATION_TRANSACTION_VERSION = 1;
const MIGRATION_JOURNAL_FILE = 'journal.json';
const MIGRATION_TERMINAL_FILE = 'terminal.json';
const ATTACHMENT_MAGIC = Buffer.from('VLTATT01', 'ascii');
const ATTACHMENT_HEADER_LIMIT = 64 * 1024;
const COPY_CHUNK_BYTES = 1024 * 1024;

export const PERSISTENT_FORMAT_BASELINE = Object.freeze({
  profileHeader: PROFILE_FORMAT_VERSION,
  encryptedContainer: ENCRYPTED_CONTAINER_VERSION,
  vaultDocument: VAULT_DOCUMENT_FORMAT_VERSION,
  auditDocument: AUDIT_DOCUMENT_FORMAT_VERSION,
  attachment: ATTACHMENT_FORMAT_VERSION,
});

export interface PersistentMigrationPayload {
  readonly relativePath: string;
  readonly version: number;
  readonly bytes: Buffer;
  readonly assertAuthorized?: () => void;
}

export interface PersistentFormatAdapter {
  readonly id: string;
  readonly formatName: FormatName;
  readonly currentVersion: number;
  readonly matches: (relativePath: string) => boolean;
  readonly readVersion: (filePath: string) => Promise<number>;
  readonly readVersionFromBytes: (bytes: Buffer, relativePath: string) => Promise<number> | number;
  readonly validateAtRest: (filePath: string) => Promise<void>;
  readonly validateCurrent: (bytes: Buffer, relativePath: string) => Promise<void> | void;
  readonly migrations?: readonly ForwardMigrationStep<PersistentMigrationPayload>[];
}

export interface PersistentMigrationServiceOptions {
  readonly rootDir: string;
  readonly profileService: ProfileService;
  readonly backupService?: BackupService;
  readonly atomicWriter?: AtomicFileWriter;
  readonly now?: () => Date;
  readonly additionalAdapters?: readonly PersistentFormatAdapter[];
  readonly embeddedInspectors?: readonly EmbeddedFormatInspector[];
}

export interface EmbeddedFormatInspector {
  readonly id: string;
  readonly formatName: FormatName;
  readonly currentVersion: number;
  readonly matches: (relativePath: string) => boolean;
  readonly readVersion: (
    filePath: string,
    relativePath: string,
    assertAuthorized: () => void,
  ) => Promise<number>;
  readonly readVersionFromBytes?: (
    bytes: Buffer,
    relativePath: string,
    assertAuthorized: () => void,
  ) => Promise<number> | number;
  readonly validateCurrent?: (
    bytes: Buffer,
    relativePath: string,
    assertAuthorized: () => void,
  ) => Promise<void> | void;
  readonly migrations?: readonly ForwardMigrationStep<PersistentMigrationPayload>[];
}

export interface MigrationInspection {
  readonly inspectedFiles: number;
  readonly pendingFiles: number;
}

export interface MigrationRunResult extends MigrationInspection {
  readonly migratedFiles: number;
  readonly backupPath: string | null;
}

interface DiscoveredArtifact {
  readonly filePath: string;
  readonly relativePath: string;
  readonly adapter: PersistentFormatAdapter;
  readonly sourceVersion: number;
  readonly plan: readonly ForwardMigrationStep<PersistentMigrationPayload>[];
}

interface DiscoveredEmbeddedArtifact {
  readonly inspector: EmbeddedFormatInspector;
  readonly sourceVersion: number;
  readonly plan: readonly ForwardMigrationStep<PersistentMigrationPayload>[];
}

interface PreparedArtifact extends DiscoveredArtifact {
  readonly embedded: readonly DiscoveredEmbeddedArtifact[];
  readonly bytes: Buffer;
  readonly rollbackBytes: Buffer;
  readonly source: MigrationSnapshotSourceExpectation;
}

interface MigrationTransactionEntry {
  readonly relativePath: string;
  readonly rollbackFile: string;
  readonly sourceSize: number;
  readonly sourceSha256: string;
  readonly targetSize: number;
  readonly targetSha256: string;
}

interface MigrationTransactionJournal {
  readonly format: typeof MIGRATION_TRANSACTION_FORMAT;
  readonly version: typeof MIGRATION_TRANSACTION_VERSION;
  readonly transactionId: string;
  readonly snapshotPath: string;
  readonly files: readonly MigrationTransactionEntry[];
}

interface MigrationTerminalMarker {
  readonly format: 'vaulta-migration-terminal';
  readonly version: 1;
  readonly transactionId: string;
  readonly journalSha256: string;
  readonly outcome: 'committed' | 'rolled-back';
}

interface ActiveMigrationTransaction {
  readonly rootPath: string;
  readonly journal: MigrationTransactionJournal;
  readonly journalBytes: Buffer;
}

/**
 * Central migration boundary for every live persistent Vaulta format.
 *
 * Outer file formats remain at their explicit baselines while embedded formats may
 * advance independently. Unknown future versions are rejected, and every writer
 * migration passes through the same snapshot-first, byte-rollback commit path.
 */
export class PersistentMigrationService {
  private readonly rootDir: string;
  private readonly profileService: ProfileService;
  private readonly backups: BackupService;
  private readonly atomicWriter: AtomicFileWriter;
  private readonly now: () => Date;
  private readonly adapters: readonly PersistentFormatAdapter[];
  private readonly embeddedInspectors: readonly EmbeddedFormatInspector[];

  public constructor(options: PersistentMigrationServiceOptions) {
    this.rootDir = path.resolve(options.rootDir);
    this.profileService = options.profileService;
    this.atomicWriter = options.atomicWriter ?? new AtomicFileWriter();
    this.backups =
      options.backupService ??
      new BackupService({
        rootDir: this.rootDir,
        profileService: this.profileService,
        atomicWriter: this.atomicWriter,
      });
    this.now = options.now ?? (() => new Date());
    this.adapters = [...defaultAdapters(), ...(options.additionalAdapters ?? [])];
    this.embeddedInspectors = [...(options.embeddedInspectors ?? [])];
    this.assertAdapterRegistry();
  }

  public async inspect(): Promise<MigrationInspection> {
    await this.recoverInterruptedWrites();
    const artifacts = await this.inspectArtifacts();
    return {
      inspectedFiles: artifacts.length,
      pendingFiles: artifacts.filter((artifact) => artifact.plan.length > 0).length,
    };
  }

  public async migrate(
    assertAuthorized: () => void = () => undefined,
  ): Promise<MigrationRunResult> {
    await this.recoverInterruptedWrites();
    const artifacts = await this.inspectArtifacts();
    assertAuthorized();
    const embeddedArtifacts = await this.inspectEmbeddedArtifacts(artifacts, assertAuthorized);
    assertAuthorized();
    const pending = artifacts.filter(
      (artifact) =>
        artifact.plan.length > 0 ||
        (embeddedArtifacts.get(artifact.relativePath) ?? []).some(
          (embedded) => embedded.plan.length > 0,
        ),
    );
    if (pending.length === 0) {
      return {
        inspectedFiles: artifacts.length,
        pendingFiles: 0,
        migratedFiles: 0,
        backupPath: null,
      };
    }

    const prepared = await Promise.all(
      pending.map((artifact) =>
        this.prepare(
          artifact,
          embeddedArtifacts.get(artifact.relativePath) ?? [],
          assertAuthorized,
        ),
      ),
    );
    assertAuthorized();
    const backupPath = await this.createSnapshot(artifacts, prepared, assertAuthorized);
    assertAuthorized();
    const transaction = await this.beginMigrationTransaction(
      prepared,
      backupPath,
      assertAuthorized,
    );
    let migratedFiles = 0;
    for (const artifact of prepared) {
      assertAuthorized();
      await this.atomicWriter.writeFile(
        artifact.filePath,
        artifact.bytes,
        async (temporaryPath) => {
          assertAuthorized();
          const temporary = await readFile(temporaryPath);
          await artifact.adapter.validateCurrent(temporary, artifact.relativePath);
          for (const embedded of artifact.embedded) {
            if (embedded.inspector.validateCurrent === undefined) continue;
            await embedded.inspector.validateCurrent(
              temporary,
              artifact.relativePath,
              assertAuthorized,
            );
          }
          assertAuthorized();
        },
        async () => {
          assertAuthorized();
          await this.assertArtifactUnchanged(artifact);
          assertAuthorized();
        },
      );
      assertAuthorized();
      migratedFiles += 1;
    }
    await this.assertTransactionStateInstalled(transaction, 'committed');
    await this.writeTerminalMarker(transaction, 'committed');
    await this.cleanupTerminalTransaction(transaction.rootPath);

    return {
      inspectedFiles: artifacts.length,
      pendingFiles: pending.length,
      migratedFiles,
      backupPath,
    };
  }

  public async recoverInterruptedWrites(): Promise<void> {
    await this.atomicWriter.recoverInterruptedWrites(this.rootDir);
    await this.recoverMigrationTransaction();
  }

  public async verifySnapshot(
    snapshotPath: string,
    assertAuthorized: () => void = () => undefined,
  ): Promise<void> {
    assertAuthorized();
    const resolvedSnapshot = await this.assertSnapshotPath(snapshotPath);
    await this.backups.inspectBackupWithActiveProfile(resolvedSnapshot);
    assertAuthorized();
  }

  public async restoreSnapshot(
    snapshotPath: string,
    credential: BackupCredential,
  ): Promise<BackupRestoreResult> {
    const resolvedSnapshot = await this.assertSnapshotPath(snapshotPath);
    return this.backups.restoreBackup({
      backupPath: resolvedSnapshot,
      credential,
      targetRoot: this.rootDir,
      replaceExisting: true,
    });
  }

  private async inspectArtifacts(): Promise<DiscoveredArtifact[]> {
    const relativePaths = await this.discoverRelativePaths();
    const artifacts: DiscoveredArtifact[] = [];
    for (const relativePath of relativePaths) {
      const matches = this.adapters.filter((adapter) => adapter.matches(relativePath));
      if (matches.length === 0) continue;
      if (matches.length > 1) {
        throw new VaultaError(
          'INTERNAL',
          messages().errors.migration.multipleAdapters.message(relativePath),
        );
      }
      const adapter = matches[0];
      if (adapter === undefined) continue;
      const filePath = resolveInside(this.rootDir, ...relativePath.split('/'));
      let sourceVersion: number;
      let plan: DiscoveredArtifact['plan'];
      try {
        sourceVersion = await adapter.readVersion(filePath);
        plan = dispatcherFor(adapter).plan(sourceVersion);
        if (plan.length === 0) await adapter.validateAtRest(filePath);
      } catch (error) {
        if (isLeftToItsReader(error, relativePath)) continue;
        throw error;
      }
      artifacts.push({ filePath, relativePath, adapter, sourceVersion, plan });
    }
    return artifacts.sort((left, right) => left.relativePath.localeCompare(right.relativePath));
  }

  private async prepare(
    artifact: DiscoveredArtifact,
    embedded: readonly DiscoveredEmbeddedArtifact[],
    assertAuthorized: () => void,
  ): Promise<PreparedArtifact> {
    assertAuthorized();
    const source = await readFile(artifact.filePath);
    if (
      (await artifact.adapter.readVersionFromBytes(source, artifact.relativePath)) !==
      artifact.sourceVersion
    ) {
      throw VaultaError.from('CONFLICT', messages().errors.migration.dataChangedDuringPreparation);
    }
    let bytes: Buffer = source;
    if (artifact.plan.length > 0) {
      const result = await dispatcherFor(artifact.adapter).migrate({
        relativePath: artifact.relativePath,
        version: artifact.sourceVersion,
        bytes,
        assertAuthorized,
      });
      if (!result.migrated) {
        throw VaultaError.from('INTERNAL', messages().errors.migration.noChange);
      }
      bytes = result.value.bytes;
    }
    for (const embeddedArtifact of embedded) {
      if (embeddedArtifact.plan.length === 0) continue;
      const readVersionFromBytes = embeddedArtifact.inspector.readVersionFromBytes;
      if (readVersionFromBytes === undefined) {
        throw VaultaError.from('INTERNAL', messages().errors.migration.embeddedAdapterIncomplete);
      }
      assertAuthorized();
      if (
        (await readVersionFromBytes(bytes, artifact.relativePath, assertAuthorized)) !==
        embeddedArtifact.sourceVersion
      ) {
        throw VaultaError.from('CONFLICT', messages().errors.migration.embeddedDataChanged);
      }
      const result = await embeddedDispatcherFor(embeddedArtifact.inspector).migrate({
        relativePath: artifact.relativePath,
        version: embeddedArtifact.sourceVersion,
        bytes,
        assertAuthorized,
      });
      if (!result.migrated) {
        throw VaultaError.from('INTERNAL', messages().errors.migration.embeddedNoChange);
      }
      bytes = result.value.bytes;
    }
    return {
      ...artifact,
      embedded,
      bytes,
      rollbackBytes: source,
      source: { size: source.length, sha256: createHash('sha256').update(source).digest('hex') },
    };
  }

  private async createSnapshot(
    artifacts: readonly DiscoveredArtifact[],
    prepared: readonly PreparedArtifact[],
    assertAuthorized: () => void,
  ): Promise<string> {
    assertAuthorized();
    if (!this.profileService.isUnlocked()) {
      throw VaultaError.from('LOCKED', messages().errors.migration.needsUnlockedProfile);
    }
    const snapshotId = `${this.now().toISOString().replace(/[-:.]/gu, '')}-${randomUUID()}`;
    const snapshotPath = resolveInside(
      this.rootDir,
      MIGRATION_BACKUP_DIRECTORY,
      `${snapshotId}${MIGRATION_SNAPSHOT_EXTENSION}`,
    );
    const expectedSources = Object.fromEntries(
      prepared.map((artifact) => [artifact.relativePath, artifact.source]),
    );

    try {
      assertAuthorized();
      await this.backups.createMigrationSnapshot({
        destination: snapshotPath,
        sourcePaths: artifacts.map((artifact) => artifact.relativePath),
        expectedSources,
        assertAuthorized,
      });
      assertAuthorized();
      await this.verifySnapshot(snapshotPath, assertAuthorized);
      assertAuthorized();
      return snapshotPath;
    } catch (error) {
      await rm(snapshotPath, { recursive: true, force: true }).catch(() => undefined);
      throw error;
    }
  }

  private async beginMigrationTransaction(
    prepared: readonly PreparedArtifact[],
    snapshotPath: string,
    assertAuthorized: () => void,
  ): Promise<ActiveMigrationTransaction> {
    const rootPath = resolveInside(this.rootDir, MIGRATION_TRANSACTION_DIRECTORY);
    await mkdir(rootPath, { mode: 0o700 }).catch((error) => {
      if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
        throw VaultaError.from('CONFLICT', messages().errors.migration.incompleteExists);
      }
      throw error;
    });

    let journalInstalled = false;
    try {
      const files: MigrationTransactionEntry[] = [];
      for (const [index, artifact] of prepared.entries()) {
        assertAuthorized();
        await this.assertArtifactUnchanged(artifact);
        const rollbackFile = `rollback-${String(index).padStart(6, '0')}.bin`;
        const rollbackPath = resolveInside(rootPath, rollbackFile);
        await this.writeDurableExclusive(rollbackPath, artifact.rollbackBytes);
        const rollbackHash = await hashRegularFile(rollbackPath, assertAuthorized);
        if (
          rollbackHash.size !== artifact.source.size ||
          rollbackHash.sha256 !== artifact.source.sha256
        ) {
          throw VaultaError.from('CORRUPT_DATA', messages().errors.migration.rollbackNotExact);
        }
        files.push({
          relativePath: artifact.relativePath,
          rollbackFile,
          sourceSize: artifact.source.size,
          sourceSha256: artifact.source.sha256,
          targetSize: artifact.bytes.length,
          targetSha256: createHash('sha256').update(artifact.bytes).digest('hex'),
        });
      }

      for (const artifact of prepared) {
        assertAuthorized();
        await this.assertArtifactUnchanged(artifact);
      }

      const journal: MigrationTransactionJournal = {
        format: MIGRATION_TRANSACTION_FORMAT,
        version: MIGRATION_TRANSACTION_VERSION,
        transactionId: randomUUID(),
        snapshotPath: this.relativePathInsideRoot(snapshotPath),
        files,
      };
      const journalBytes = Buffer.from(JSON.stringify(journal), 'utf8');
      const temporaryJournal = resolveInside(rootPath, `.journal-${randomUUID()}.tmp`);
      await this.writeDurableExclusive(temporaryJournal, journalBytes);
      await rename(temporaryJournal, resolveInside(rootPath, MIGRATION_JOURNAL_FILE));
      journalInstalled = true;
      await this.syncDirectory(rootPath);
      await this.syncDirectory(this.rootDir);
      assertAuthorized();
      return { rootPath, journal, journalBytes };
    } catch (error) {
      if (!journalInstalled) {
        await rm(rootPath, { recursive: true, force: true }).catch(() => undefined);
        await this.syncDirectory(this.rootDir).catch(() => undefined);
      }
      throw error;
    }
  }

  private async recoverMigrationTransaction(): Promise<void> {
    const rootPath = resolveInside(this.rootDir, MIGRATION_TRANSACTION_DIRECTORY);
    const transactionInfo = await lstat(rootPath).catch((error) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    });
    if (transactionInfo === null) return;
    if (transactionInfo.isSymbolicLink() || !transactionInfo.isDirectory()) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.migration.transactionDirectoryUnsafe);
    }

    const journalBytes = await this.readOptionalRegularFile(
      resolveInside(rootPath, MIGRATION_JOURNAL_FILE),
      messages().errors.migration.journalNotFile,
    );
    const terminalBytes = await this.readOptionalRegularFile(
      resolveInside(rootPath, MIGRATION_TERMINAL_FILE),
      messages().errors.migration.terminalNotFile,
    );

    if (journalBytes === null) {
      if (terminalBytes !== null) this.parseTerminalMarker(terminalBytes);
      await this.cleanupTerminalTransaction(rootPath);
      return;
    }

    const journal = this.parseMigrationJournal(journalBytes);
    const transaction = { rootPath, journal, journalBytes };
    if (terminalBytes !== null) {
      const terminal = this.parseTerminalMarker(terminalBytes);
      this.assertTerminalMatchesJournal(terminal, transaction);
      await this.assertTransactionStateInstalled(transaction, terminal.outcome);
      await this.cleanupTerminalTransaction(rootPath);
      return;
    }

    await this.rollbackMigrationTransaction(transaction);
  }

  private async rollbackMigrationTransaction(
    transaction: ActiveMigrationTransaction,
  ): Promise<void> {
    for (const entry of transaction.journal.files) {
      const rollbackPath = resolveInside(transaction.rootPath, entry.rollbackFile);
      const rollbackHash = await hashRegularFile(rollbackPath);
      if (rollbackHash.size !== entry.sourceSize || rollbackHash.sha256 !== entry.sourceSha256) {
        throw new VaultaError(
          'CORRUPT_DATA',
          messages().errors.migration.rollbackChanged.message(entry.relativePath),
        );
      }
    }

    for (const entry of transaction.journal.files) {
      const rollbackPath = resolveInside(transaction.rootPath, entry.rollbackFile);
      const rollbackBytes = await readFile(rollbackPath);
      if (
        rollbackBytes.length !== entry.sourceSize ||
        createHash('sha256').update(rollbackBytes).digest('hex') !== entry.sourceSha256
      ) {
        throw new VaultaError(
          'CORRUPT_DATA',
          messages().errors.migration.rollbackChangedDuringRecovery.message(entry.relativePath),
        );
      }
      const targetPath = this.resolveManagedTransactionPath(entry.relativePath);
      await this.atomicWriter.writeFile(targetPath, rollbackBytes, async (temporaryPath) => {
        const restored = await hashRegularFile(temporaryPath);
        if (restored.size !== entry.sourceSize || restored.sha256 !== entry.sourceSha256) {
          throw new VaultaError(
            'CORRUPT_DATA',
            messages().errors.migration.recoveryNotExact.message(entry.relativePath),
          );
        }
      });
    }

    for (const entry of transaction.journal.files) {
      const restored = await hashRegularFile(
        this.resolveManagedTransactionPath(entry.relativePath),
      );
      if (restored.size !== entry.sourceSize || restored.sha256 !== entry.sourceSha256) {
        throw new VaultaError(
          'CORRUPT_DATA',
          messages().errors.migration.recoveryNotConfirmed.message(entry.relativePath),
        );
      }
    }

    await this.writeTerminalMarker(transaction, 'rolled-back');
    await this.cleanupTerminalTransaction(transaction.rootPath);
  }

  private async assertTransactionStateInstalled(
    transaction: ActiveMigrationTransaction,
    outcome: MigrationTerminalMarker['outcome'],
  ): Promise<void> {
    for (const entry of transaction.journal.files) {
      const expectedSize = outcome === 'committed' ? entry.targetSize : entry.sourceSize;
      const expectedHash = outcome === 'committed' ? entry.targetSha256 : entry.sourceSha256;
      const installed = await hashRegularFile(
        this.resolveManagedTransactionPath(entry.relativePath),
      );
      if (installed.size !== expectedSize || installed.sha256 !== expectedHash) {
        throw new VaultaError(
          'CORRUPT_DATA',
          messages().errors.migration.outcomeIncomplete.message(outcome, entry.relativePath),
        );
      }
    }
  }

  private async writeTerminalMarker(
    transaction: ActiveMigrationTransaction,
    outcome: MigrationTerminalMarker['outcome'],
  ): Promise<void> {
    const marker: MigrationTerminalMarker = {
      format: 'vaulta-migration-terminal',
      version: 1,
      transactionId: transaction.journal.transactionId,
      journalSha256: createHash('sha256').update(transaction.journalBytes).digest('hex'),
      outcome,
    };
    const temporaryMarker = resolveInside(transaction.rootPath, `.terminal-${randomUUID()}.tmp`);
    await this.writeDurableExclusive(temporaryMarker, Buffer.from(JSON.stringify(marker), 'utf8'));
    await rename(temporaryMarker, resolveInside(transaction.rootPath, MIGRATION_TERMINAL_FILE));
    await this.syncDirectory(transaction.rootPath);
    await this.syncDirectory(this.rootDir);
  }

  private async cleanupTerminalTransaction(rootPath: string): Promise<void> {
    const entries = await readdir(rootPath, { withFileTypes: true }).catch((error) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw error;
    });
    for (const entry of entries) {
      if (entry.name === MIGRATION_TERMINAL_FILE) continue;
      await rm(resolveInside(rootPath, entry.name), { recursive: true, force: true });
    }
    await this.syncDirectory(rootPath);
    await rm(resolveInside(rootPath, MIGRATION_TERMINAL_FILE), { force: true });
    await this.syncDirectory(rootPath);
    await rm(rootPath, { recursive: true, force: true });
    await this.syncDirectory(this.rootDir);
  }

  private parseMigrationJournal(bytes: Buffer): MigrationTransactionJournal {
    const value = this.parseTransactionRecord(bytes, messages().errors.migration.journalDamaged);
    if (
      value.format !== MIGRATION_TRANSACTION_FORMAT ||
      value.version !== MIGRATION_TRANSACTION_VERSION ||
      typeof value.transactionId !== 'string' ||
      !isUuid(value.transactionId) ||
      typeof value.snapshotPath !== 'string' ||
      !/^migration-backups\/[A-Za-z0-9_.-]+\.vaulta-backup$/u.test(value.snapshotPath) ||
      !Array.isArray(value.files) ||
      value.files.length === 0
    ) {
      throw VaultaError.from('CORRUPT_DATA', messages().errors.migration.journalInvalid);
    }

    const relativePaths = new Set<string>();
    const rollbackFiles = new Set<string>();
    const files = value.files.map((candidate) => {
      if (
        !isRecord(candidate) ||
        typeof candidate.relativePath !== 'string' ||
        typeof candidate.rollbackFile !== 'string' ||
        !/^rollback-[0-9]{6}\.bin$/u.test(candidate.rollbackFile) ||
        !isSafeFileSize(candidate.sourceSize) ||
        !isSha256(candidate.sourceSha256) ||
        !isSafeFileSize(candidate.targetSize) ||
        !isSha256(candidate.targetSha256)
      ) {
        throw VaultaError.from('CORRUPT_DATA', messages().errors.migration.journalEntryInvalid);
      }
      this.resolveManagedTransactionPath(candidate.relativePath);
      if (relativePaths.has(candidate.relativePath) || rollbackFiles.has(candidate.rollbackFile)) {
        throw VaultaError.from('CORRUPT_DATA', messages().errors.migration.journalDuplicates);
      }
      relativePaths.add(candidate.relativePath);
      rollbackFiles.add(candidate.rollbackFile);
      return {
        relativePath: candidate.relativePath,
        rollbackFile: candidate.rollbackFile,
        sourceSize: candidate.sourceSize,
        sourceSha256: candidate.sourceSha256,
        targetSize: candidate.targetSize,
        targetSha256: candidate.targetSha256,
      };
    });

    return {
      format: MIGRATION_TRANSACTION_FORMAT,
      version: MIGRATION_TRANSACTION_VERSION,
      transactionId: value.transactionId,
      snapshotPath: value.snapshotPath,
      files,
    };
  }

  private parseTerminalMarker(bytes: Buffer): MigrationTerminalMarker {
    const value = this.parseTransactionRecord(bytes, messages().errors.migration.terminalDamaged);
    if (
      value.format !== 'vaulta-migration-terminal' ||
      value.version !== 1 ||
      typeof value.transactionId !== 'string' ||
      !isUuid(value.transactionId) ||
      typeof value.journalSha256 !== 'string' ||
      !isSha256(value.journalSha256) ||
      (value.outcome !== 'committed' && value.outcome !== 'rolled-back')
    ) {
      throw VaultaError.from('CORRUPT_DATA', messages().errors.migration.terminalInvalid);
    }
    return {
      format: 'vaulta-migration-terminal',
      version: 1,
      transactionId: value.transactionId,
      journalSha256: value.journalSha256,
      outcome: value.outcome,
    };
  }

  private parseTransactionRecord(bytes: Buffer, damaged: ErrorText): Record<string, unknown> {
    try {
      const value = JSON.parse(bytes.toString('utf8')) as unknown;
      if (!isRecord(value)) throw new Error('not a record');
      return value;
    } catch (error) {
      throw VaultaError.from('CORRUPT_DATA', damaged, { cause: error });
    }
  }

  private assertTerminalMatchesJournal(
    terminal: MigrationTerminalMarker,
    transaction: ActiveMigrationTransaction,
  ): void {
    const expectedHash = createHash('sha256').update(transaction.journalBytes).digest('hex');
    if (
      terminal.transactionId !== transaction.journal.transactionId ||
      terminal.journalSha256 !== expectedHash
    ) {
      throw VaultaError.from('CORRUPT_DATA', messages().errors.migration.terminalMismatch);
    }
  }

  private resolveManagedTransactionPath(relativePath: string): string {
    if (
      relativePath.length === 0 ||
      relativePath.includes('\\') ||
      relativePath.includes('\0') ||
      relativePath.startsWith('/') ||
      relativePath.endsWith('/') ||
      path.posix.normalize(relativePath) !== relativePath ||
      !(
        relativePath === 'profile.json' ||
        relativePath === 'audit.vaulta' ||
        relativePath.startsWith('vaults/') ||
        relativePath.startsWith('attachments/')
      )
    ) {
      throw VaultaError.from('CORRUPT_DATA', messages().errors.migration.journalUnsafePath);
    }
    return resolveInside(this.rootDir, ...relativePath.split('/'));
  }

  private relativePathInsideRoot(filePath: string): string {
    const relativePath = path.relative(this.rootDir, path.resolve(filePath));
    if (
      relativePath.length === 0 ||
      relativePath === '..' ||
      relativePath.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativePath)
    ) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.migration.pathOutside);
    }
    return relativePath.split(path.sep).join('/');
  }

  private async readOptionalRegularFile(
    filePath: string,
    notRegular: ErrorText,
  ): Promise<Buffer | null> {
    const info = await lstat(filePath).catch((error) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    });
    if (info === null) return null;
    if (info.isSymbolicLink() || !info.isFile()) {
      throw VaultaError.from('UNSAFE_PATH', notRegular);
    }
    return readFile(filePath);
  }

  private async writeDurableExclusive(filePath: string, bytes: Buffer): Promise<void> {
    let handle: FileHandle | null = null;
    let complete = false;
    try {
      handle = await open(
        filePath,
        constants.O_CREAT | constants.O_EXCL | constants.O_WRONLY,
        0o600,
      );
      await handle.writeFile(bytes);
      await handle.sync();
      await handle.close();
      handle = null;
      complete = true;
    } finally {
      await handle?.close().catch(() => undefined);
      if (!complete) await rm(filePath, { force: true }).catch(() => undefined);
    }
  }

  private async syncDirectory(directory: string): Promise<void> {
    let handle: FileHandle | null = null;
    try {
      handle = await open(directory, constants.O_RDONLY);
      await handle.sync();
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      const expected =
        process.platform === 'win32' ? ['EINVAL', 'EPERM', 'EACCES'] : ['EINVAL', 'EPERM'];
      if (code === undefined || !expected.includes(code)) throw error;
    } finally {
      await handle?.close().catch(() => undefined);
    }
  }

  private async inspectEmbeddedArtifacts(
    artifacts: readonly DiscoveredArtifact[],
    assertAuthorized: () => void,
  ): Promise<Map<string, readonly DiscoveredEmbeddedArtifact[]>> {
    const discovered = new Map<string, readonly DiscoveredEmbeddedArtifact[]>();
    for (const artifact of artifacts) {
      const matches = this.embeddedInspectors.filter((inspector) =>
        inspector.matches(artifact.relativePath),
      );
      if (matches.length > 1) {
        throw new VaultaError(
          'INTERNAL',
          messages().errors.migration.multipleEmbeddedAdapters.message(artifact.relativePath),
        );
      }
      const entries: DiscoveredEmbeddedArtifact[] = [];
      for (const inspector of matches) {
        assertAuthorized();
        let sourceVersion: number;
        try {
          sourceVersion = await inspector.readVersion(
            artifact.filePath,
            artifact.relativePath,
            assertAuthorized,
          );
        } catch (error) {
          if (isLeftToItsReader(error, artifact.relativePath)) continue;
          throw error;
        }
        const plan = embeddedDispatcherFor(inspector).plan(sourceVersion);
        entries.push({ inspector, sourceVersion, plan });
        assertAuthorized();
      }
      if (entries.length > 0) discovered.set(artifact.relativePath, entries);
    }
    return discovered;
  }

  private async assertArtifactUnchanged(artifact: PreparedArtifact): Promise<void> {
    const actual = await hashRegularFile(artifact.filePath);
    if (actual.size !== artifact.source.size || actual.sha256 !== artifact.source.sha256) {
      throw new VaultaError(
        'CONFLICT',
        messages().errors.migration.sourceChanged.message(artifact.relativePath),
      );
    }
  }

  private async assertSnapshotPath(snapshotPath: string): Promise<string> {
    const resolvedSnapshot = path.resolve(snapshotPath);
    const snapshotsRoot = resolveInside(this.rootDir, MIGRATION_BACKUP_DIRECTORY);
    const relativeSnapshot = path.relative(snapshotsRoot, resolvedSnapshot);
    if (
      relativeSnapshot.length === 0 ||
      relativeSnapshot === '..' ||
      relativeSnapshot.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeSnapshot) ||
      relativeSnapshot.includes(path.sep) ||
      !relativeSnapshot.endsWith(MIGRATION_SNAPSHOT_EXTENSION)
    ) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.migration.snapshotOutside);
    }
    const info = await lstat(resolvedSnapshot).catch((error) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        throw VaultaError.from('NOT_FOUND', messages().errors.migration.snapshotNotFound);
      }
      throw error;
    });
    if (info.isSymbolicLink() || !info.isFile()) {
      throw VaultaError.from('UNSAFE_PATH', messages().errors.migration.snapshotNotFile);
    }
    return resolvedSnapshot;
  }

  private async discoverRelativePaths(): Promise<string[]> {
    const results = new Set<string>();
    await this.addExactFile('profile.json', results);
    await this.addExactFile('audit.vaulta', results);
    await this.walkManagedDirectory('vaults', results);
    await this.walkManagedDirectory('attachments', results);
    return [...results].sort((left, right) => left.localeCompare(right));
  }

  private async addExactFile(relativePath: string, results: Set<string>): Promise<void> {
    const filePath = resolveInside(this.rootDir, ...relativePath.split('/'));
    const info = await lstat(filePath).catch((error) => {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    });
    if (info === null) return;
    if (info.isSymbolicLink() || !info.isFile()) {
      throw new VaultaError(
        'UNSAFE_PATH',
        messages().errors.migration.notRegularFile.message(relativePath),
      );
    }
    results.add(relativePath);
  }

  private async walkManagedDirectory(
    relativeDirectory: string,
    results: Set<string>,
  ): Promise<void> {
    const root = resolveInside(this.rootDir, relativeDirectory);
    const walk = async (directory: string, relative: string): Promise<void> => {
      const entries = await readdir(directory, { withFileTypes: true }).catch((error) => {
        if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw error;
      });
      for (const entry of entries) {
        const entryRelative = `${relative}/${entry.name}`.replace(/^\//u, '');
        if (entry.isSymbolicLink()) {
          throw new VaultaError(
            'UNSAFE_PATH',
            messages().errors.migration.symbolicLink.message(entryRelative),
          );
        }
        const entryPath = resolveInside(
          root,
          ...entryRelative.slice(relativeDirectory.length + 1).split('/'),
        );
        if (entry.isDirectory()) await walk(entryPath, entryRelative);
        else if (entry.isFile()) results.add(entryRelative);
      }
    };
    await walk(root, relativeDirectory);
  }

  private assertAdapterRegistry(): void {
    const identifiers = new Set<string>();
    for (const adapter of this.adapters) {
      if (adapter.id.length === 0 || identifiers.has(adapter.id)) {
        throw VaultaError.from('INTERNAL', messages().errors.migration.adapterIdsNotUnique);
      }
      identifiers.add(adapter.id);
      dispatcherFor(adapter);
    }
    for (const inspector of this.embeddedInspectors) {
      if (inspector.id.length === 0 || identifiers.has(inspector.id)) {
        throw VaultaError.from('INTERNAL', messages().errors.migration.adapterIdsNotUnique);
      }
      identifiers.add(inspector.id);
      if (
        (inspector.migrations?.length ?? 0) > 0 &&
        (inspector.readVersionFromBytes === undefined || inspector.validateCurrent === undefined)
      ) {
        throw VaultaError.from(
          'INTERNAL',
          messages().errors.migration.embeddedAdapterChecksMissing,
        );
      }
      embeddedDispatcherFor(inspector);
    }
  }
}

/**
 * A damaged vault, audit or attachment file (or a vault file without a key) is neither migrated
 * nor written: it stays as it is for its own reader, which reports it with an action, so the
 * other files stay usable. A damaged profile still stops the inspection.
 */
function isLeftToItsReader(error: unknown, relativePath: string): boolean {
  return (
    relativePath !== 'profile.json' &&
    error instanceof VaultaError &&
    (error.code === 'CORRUPT_DATA' || error.code === 'NOT_FOUND')
  );
}

function dispatcherFor(
  adapter: PersistentFormatAdapter,
): ForwardMigrationDispatcher<PersistentMigrationPayload> {
  return new ForwardMigrationDispatcher({
    formatName: adapter.formatName,
    currentVersion: adapter.currentVersion,
    readVersion: (value) => value.version,
    validateCurrent: (value) => adapter.validateCurrent(value.bytes, value.relativePath),
    ...(adapter.migrations === undefined ? {} : { steps: adapter.migrations }),
  });
}

function embeddedDispatcherFor(
  inspector: EmbeddedFormatInspector,
): ForwardMigrationDispatcher<PersistentMigrationPayload> {
  return new ForwardMigrationDispatcher({
    formatName: inspector.formatName,
    currentVersion: inspector.currentVersion,
    readVersion: (value) => value.version,
    validateCurrent: async (value) => {
      if (inspector.validateCurrent === undefined) return;
      await inspector.validateCurrent(
        value.bytes,
        value.relativePath,
        value.assertAuthorized ?? (() => undefined),
      );
    },
    ...(inspector.migrations === undefined ? {} : { steps: inspector.migrations }),
  });
}

export function createVaultDocumentEmbeddedMigrationAdapter(
  vaultService: VaultService,
): EmbeddedFormatInspector {
  return {
    id: 'vault-document',
    formatName: 'vaultContent',
    currentVersion: VAULT_DOCUMENT_FORMAT_VERSION,
    matches: (relativePath) => /^vaults\/[A-Za-z0-9_-]+\.vaulta$/u.test(relativePath),
    readVersion: async (filePath, relativePath, assertAuthorized) => {
      assertAuthorized();
      const version = await vaultService.inspectDocumentMigrationVersion(
        vaultIdFromRelativePath(relativePath),
        await readFile(filePath),
        assertAuthorized,
      );
      assertAuthorized();
      return version;
    },
    readVersionFromBytes: (bytes, relativePath, assertAuthorized) =>
      vaultService.inspectDocumentMigrationVersion(
        vaultIdFromRelativePath(relativePath),
        bytes,
        assertAuthorized,
      ),
    validateCurrent: (bytes, relativePath, assertAuthorized) =>
      vaultService.validateCurrentDocumentBytes(
        vaultIdFromRelativePath(relativePath),
        bytes,
        assertAuthorized,
      ),
    migrations: [
      {
        fromVersion: LEGACY_VAULT_DOCUMENT_FORMAT_VERSION,
        toVersion: VAULT_DOCUMENT_FORMAT_VERSION,
        migrate: async (value) => ({
          ...value,
          version: VAULT_DOCUMENT_FORMAT_VERSION,
          bytes: await vaultService.migrateDocumentBytesV1ToV2(
            vaultIdFromRelativePath(value.relativePath),
            value.bytes,
            value.assertAuthorized ?? (() => undefined),
          ),
        }),
      },
    ],
  };
}

function vaultIdFromRelativePath(relativePath: string): string {
  const match = /^vaults\/([A-Za-z0-9_-]+)\.vaulta$/u.exec(relativePath);
  if (match?.[1] === undefined) {
    throw VaultaError.from('INTERNAL', messages().errors.migration.vaultPathInvalid);
  }
  return match[1];
}

function defaultAdapters(): readonly PersistentFormatAdapter[] {
  return [profileAdapter(), encryptedContainerAdapter(), attachmentAdapter()];
}

function profileAdapter(): PersistentFormatAdapter {
  const readVersionFromBytes = (bytes: Buffer): number => {
    const value = parseJsonRecord(bytes, messages().errors.profile.damaged);
    if (value.format !== 'vaulta-profile') {
      throw VaultaError.from('CORRUPT_DATA', messages().errors.migration.profileFormatInvalid);
    }
    return readFormatVersion(
      value.version,
      () => messages().errors.migration.profileVersionInvalid,
    );
  };
  return {
    id: 'profile-header',
    formatName: 'profile',
    currentVersion: PROFILE_FORMAT_VERSION,
    matches: (relativePath) => relativePath === 'profile.json',
    readVersion: async (filePath) => readVersionFromBytes(await readFile(filePath)),
    readVersionFromBytes,
    validateAtRest: async (filePath) => {
      parseStoredProfileHeader(
        parseJsonRecord(await readFile(filePath), messages().errors.profile.damaged),
      );
    },
    validateCurrent: (bytes) => {
      parseStoredProfileHeader(parseJsonRecord(bytes, messages().errors.profile.damaged));
    },
  };
}

function encryptedContainerAdapter(): PersistentFormatAdapter {
  const readVersionFromBytes = (bytes: Buffer): number => {
    const value = parseJsonRecord(bytes, messages().errors.container.damaged);
    if (!isRecord(value.header) || value.header.magic !== 'VAULTA-CONTAINER') {
      throw VaultaError.from('CORRUPT_DATA', messages().errors.migration.containerFormatInvalid);
    }
    return readFormatVersion(
      value.header.version,
      () => messages().errors.migration.containerVersionInvalid,
    );
  };
  return {
    id: 'encrypted-container',
    formatName: 'container',
    currentVersion: ENCRYPTED_CONTAINER_VERSION,
    matches: (relativePath) =>
      relativePath === 'audit.vaulta' || /^vaults\/[A-Za-z0-9_-]+\.vaulta$/u.test(relativePath),
    readVersion: async (filePath) => readVersionFromBytes(await readFile(filePath)),
    readVersionFromBytes,
    validateAtRest: async (filePath) => {
      validateEncryptedContainer(await readFile(filePath));
    },
    validateCurrent: (bytes) => {
      validateEncryptedContainer(bytes);
    },
  };
}

function attachmentAdapter(): PersistentFormatAdapter {
  const readVersionFromBytes = (bytes: Buffer): number =>
    readFormatVersion(
      parseAttachmentHeader(bytes).version,
      () => messages().errors.migration.attachmentVersionInvalid,
    );
  return {
    id: 'attachment',
    formatName: 'attachment',
    currentVersion: ATTACHMENT_FORMAT_VERSION,
    matches: (relativePath) =>
      /^attachments\/[A-Za-z0-9_-]+\/[A-Za-z0-9_-]+\.vatt$/u.test(relativePath),
    readVersion: readAttachmentVersion,
    readVersionFromBytes,
    validateAtRest: async (filePath) => {
      validateAttachmentHeader(await readAttachmentHeader(filePath));
    },
    validateCurrent: (bytes) => {
      validateAttachmentHeader(parseAttachmentHeader(bytes));
    },
  };
}

async function readAttachmentVersion(filePath: string): Promise<number> {
  const header = await readAttachmentHeader(filePath);
  return readFormatVersion(
    header.version,
    () => messages().errors.migration.attachmentVersionInvalid,
  );
}

async function readAttachmentHeader(filePath: string): Promise<Record<string, unknown>> {
  const handle = await open(filePath, constants.O_RDONLY);
  try {
    const prefix = await readExact(handle, 12, 0);
    if (!prefix.subarray(0, ATTACHMENT_MAGIC.length).equals(ATTACHMENT_MAGIC)) {
      throw VaultaError.from('CORRUPT_DATA', messages().errors.attachments.formatInvalid);
    }
    const headerLength = prefix.readUInt32BE(ATTACHMENT_MAGIC.length);
    if (headerLength <= 0 || headerLength > ATTACHMENT_HEADER_LIMIT) {
      throw VaultaError.from('CORRUPT_DATA', messages().errors.attachments.headerInvalid);
    }
    const headerBytes = await readExact(handle, headerLength, 12);
    return parseJsonRecord(headerBytes, messages().errors.attachments.headerInvalid);
  } finally {
    await handle.close();
  }
}

function validateEncryptedContainer(bytes: Buffer): void {
  const value = parseJsonRecord(bytes, messages().errors.container.damaged);
  if (
    !isRecord(value.header) ||
    value.header.magic !== 'VAULTA-CONTAINER' ||
    value.header.version !== ENCRYPTED_CONTAINER_VERSION ||
    typeof value.header.kind !== 'string' ||
    value.header.kind.length === 0 ||
    value.header.cipher !== 'AES-256-GCM' ||
    typeof value.header.contextHash !== 'string' ||
    !isEnvelope(value.payload)
  ) {
    throw VaultaError.from('CORRUPT_DATA', messages().errors.container.damaged);
  }
}

function validateAttachmentHeader(header: Record<string, unknown>): void {
  if (
    header.version !== ATTACHMENT_FORMAT_VERSION ||
    header.format !== 'vaulta-attachment' ||
    header.cipher !== 'AES-256-GCM-CHUNKED' ||
    typeof header.chunkSize !== 'number' ||
    !Number.isSafeInteger(header.chunkSize) ||
    header.chunkSize < 4096 ||
    header.chunkSize > 16 * 1024 * 1024 ||
    typeof header.noncePrefix !== 'string' ||
    Buffer.from(header.noncePrefix, 'base64').length !== 8 ||
    !isEnvelope(header.wrappedFileKey)
  ) {
    throw VaultaError.from('CORRUPT_DATA', messages().errors.attachments.headerInvalid);
  }
}

function parseAttachmentHeader(bytes: Buffer): Record<string, unknown> {
  if (bytes.length < 12 || !bytes.subarray(0, 8).equals(ATTACHMENT_MAGIC)) {
    throw VaultaError.from('CORRUPT_DATA', messages().errors.attachments.formatInvalid);
  }
  const headerLength = bytes.readUInt32BE(8);
  if (
    headerLength <= 0 ||
    headerLength > ATTACHMENT_HEADER_LIMIT ||
    bytes.length < 12 + headerLength
  ) {
    throw VaultaError.from('CORRUPT_DATA', messages().errors.attachments.headerInvalid);
  }
  return parseJsonRecord(
    bytes.subarray(12, 12 + headerLength),
    messages().errors.attachments.headerInvalid,
  );
}

function parseJsonRecord(bytes: Buffer, damaged: ErrorText): Record<string, unknown> {
  try {
    const value = JSON.parse(bytes.toString('utf8')) as unknown;
    if (!isRecord(value)) throw new Error('not a record');
    return value;
  } catch (error) {
    throw VaultaError.from('CORRUPT_DATA', damaged, { cause: error });
  }
}

/** The text is read only when the version is refused, in the language of that moment. */
function readFormatVersion(value: unknown, invalid: () => ErrorText): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw VaultaError.from('CORRUPT_DATA', invalid());
  }
  return value;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value);
}

function isSha256(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/u.test(value);
}

function isSafeFileSize(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isEnvelope(value: unknown): boolean {
  return (
    isRecord(value) &&
    value.algorithm === 'AES-256-GCM' &&
    typeof value.nonce === 'string' &&
    typeof value.ciphertext === 'string' &&
    typeof value.tag === 'string'
  );
}

async function hashRegularFile(
  filePath: string,
  assertAuthorized: () => void = () => undefined,
): Promise<{ size: number; sha256: string }> {
  assertAuthorized();
  const info = await lstat(filePath);
  if (info.isSymbolicLink() || !info.isFile()) {
    throw VaultaError.from('UNSAFE_PATH', messages().errors.migration.snapshotFileNotRegular);
  }
  const handle = await open(filePath, constants.O_RDONLY);
  const hash = createHash('sha256');
  let position = 0;
  try {
    while (true) {
      assertAuthorized();
      const buffer = Buffer.allocUnsafe(COPY_CHUNK_BYTES);
      const result = await handle.read(buffer, 0, buffer.length, position);
      if (result.bytesRead === 0) break;
      hash.update(buffer.subarray(0, result.bytesRead));
      position += result.bytesRead;
    }
  } finally {
    await handle.close();
  }
  if (position !== info.size) {
    throw VaultaError.from('CONFLICT', messages().errors.migration.snapshotFileChanged);
  }
  return { size: position, sha256: hash.digest('hex') };
}

async function readExact(handle: FileHandle, length: number, position: number): Promise<Buffer> {
  const buffer = Buffer.allocUnsafe(length);
  let read = 0;
  while (read < length) {
    const result = await handle.read(buffer, read, length - read, position + read);
    if (result.bytesRead === 0) {
      throw VaultaError.from('CORRUPT_DATA', messages().errors.migration.fileIncomplete);
    }
    read += result.bytesRead;
  }
  return buffer;
}
