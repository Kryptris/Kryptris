import { VaultaError, type ErrorText } from '../../shared/errors';
import { messages, type FormatName } from '../../shared/i18n';

export interface ForwardMigrationStep<T> {
  readonly fromVersion: number;
  readonly toVersion: number;
  readonly migrate: (value: T) => Promise<T> | T;
}

export interface ForwardMigrationResult<T> {
  readonly value: T;
  readonly sourceVersion: number;
  readonly targetVersion: number;
  readonly migrated: boolean;
  readonly appliedVersions: readonly number[];
}

export interface ForwardMigrationDispatcherOptions<T> {
  readonly formatName: FormatName;
  readonly currentVersion: number;
  readonly readVersion: (value: T) => number;
  readonly validateCurrent: (value: T) => Promise<void> | void;
  readonly steps?: readonly ForwardMigrationStep<T>[];
}

/**
 * Builds and executes a contiguous, forward-only migration chain in memory.
 * Persistent writes and their mandatory pre-migration snapshot are deliberately
 * owned by {@link PersistentMigrationService}.
 */
export class ForwardMigrationDispatcher<T> {
  private readonly formatName: FormatName;
  private readonly currentVersion: number;
  private readonly readVersion: (value: T) => number;
  private readonly validateCurrent: (value: T) => Promise<void> | void;
  private readonly steps = new Map<number, ForwardMigrationStep<T>>();

  public constructor(options: ForwardMigrationDispatcherOptions<T>) {
    this.formatName = options.formatName;
    this.currentVersion = requireVersion(
      options.currentVersion,
      () => messages().errors.migration.currentVersionInvalid,
    );
    this.readVersion = options.readVersion;
    this.validateCurrent = options.validateCurrent;

    for (const step of options.steps ?? []) {
      const fromVersion = requireVersion(
        step.fromVersion,
        () => messages().errors.migration.sourceVersionInvalid,
      );
      const toVersion = requireVersion(
        step.toVersion,
        () => messages().errors.migration.targetVersionInvalid,
      );
      if (toVersion !== fromVersion + 1) {
        throw new VaultaError(
          'INTERNAL',
          messages().errors.migration.stepNotSingle.message(this.formatName),
        );
      }
      if (toVersion > this.currentVersion || this.steps.has(fromVersion)) {
        throw new VaultaError(
          'INTERNAL',
          messages().errors.migration.chainContradictory.message(this.formatName),
        );
      }
      this.steps.set(fromVersion, step);
    }
  }

  public plan(sourceVersion: number): readonly ForwardMigrationStep<T>[] {
    let version = requireVersion(sourceVersion, () => this.formatVersionInvalid());
    if (version > this.currentVersion) {
      const text = messages().errors.formatVersion.newer;
      throw new VaultaError(
        'UNSUPPORTED_FORMAT',
        text.message(this.formatName, version, this.currentVersion),
        text.action,
      );
    }

    const plan: ForwardMigrationStep<T>[] = [];
    while (version < this.currentVersion) {
      const step = this.steps.get(version);
      if (step === undefined) {
        const text = messages().errors.formatVersion.noMigrationPath;
        throw new VaultaError(
          'UNSUPPORTED_FORMAT',
          text.message(this.formatName, version),
          text.action,
        );
      }
      plan.push(step);
      version = step.toVersion;
    }
    return plan;
  }

  public async migrate(value: T): Promise<ForwardMigrationResult<T>> {
    const sourceVersion = requireVersion(this.readVersion(value), () =>
      this.formatVersionInvalid(),
    );
    const plan = this.plan(sourceVersion);
    let migrated = value;
    const appliedVersions: number[] = [];

    for (const step of plan) {
      migrated = await step.migrate(migrated);
      const actualVersion = requireVersion(this.readVersion(migrated), () =>
        this.formatVersionInvalid(),
      );
      if (actualVersion !== step.toVersion) {
        throw new VaultaError(
          'INTERNAL',
          messages().errors.migration.stepWrongVersion.message(
            this.formatName,
            step.fromVersion,
            step.toVersion,
            actualVersion,
          ),
        );
      }
      appliedVersions.push(step.toVersion);
    }

    await this.validateCurrent(migrated);
    return {
      value: migrated,
      sourceVersion,
      targetVersion: this.currentVersion,
      migrated: plan.length > 0,
      appliedVersions,
    };
  }

  private formatVersionInvalid(): ErrorText {
    return { message: messages().errors.migration.formatVersionInvalid.message(this.formatName) };
  }
}

/** The text is read only when the version is refused, in the language of that moment. */
function requireVersion(value: number, invalid: () => ErrorText): number {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw VaultaError.from('CORRUPT_DATA', invalid());
  }
  return value;
}
