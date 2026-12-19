import { messages, type Messages } from './i18n';

export type VaultaErrorCode =
  | 'AUTH_FAILED'
  | 'AUTH_FACTOR_REQUIRED'
  | 'AUTH_RATE_LIMITED'
  | 'CORRUPT_DATA'
  | 'INVALID_INPUT'
  | 'LOCKED'
  | 'NOT_FOUND'
  | 'CANCELLED'
  | 'CONFLICT'
  | 'FILE_TOO_LARGE'
  | 'UNSUPPORTED_FORMAT'
  | 'UNSAFE_PATH'
  /** A stage-7 feature whose switch is off in this build (src/shared/features.generated.ts). */
  | 'FEATURE_DISABLED'
  | 'INTERNAL';

/**
 * An error text of the catalogues (ADR 0013): what went wrong and, where the user can do
 * something, what to do. Read it with messages() when the error is thrown, never earlier.
 */
export interface ErrorText {
  readonly message: string;
  readonly action?: string;
}

/**
 * What main tells apart by the error itself, never by its text, which follows the language:
 * 'unavailable-vault' is a vault read that failed because the file is missing or damaged.
 */
export type VaultaErrorReason = 'unavailable-vault';

export interface VaultaErrorOptions extends ErrorOptions {
  readonly reason?: VaultaErrorReason;
}

export interface SerializedVaultaError {
  code: VaultaErrorCode;
  message: string;
  action: string | null;
}

/**
 * What the preload rejects with when main answers !ok. A plain object, not an Error: contextBridge
 * copies only the message of an Error into the page and drops code and action.
 */
export interface IpcErrorObject extends SerializedVaultaError {
  name: 'KryptrisError';
}

export class VaultaError extends Error {
  /** Stays in main: serialize() sends code, message and action only. */
  public readonly reason: VaultaErrorReason | null;

  public constructor(
    public readonly code: VaultaErrorCode,
    message: string,
    public readonly action: string | null = null,
    options?: VaultaErrorOptions,
  ) {
    super(message, options);
    this.name = 'VaultaError';
    this.reason = options?.reason ?? null;
  }

  /**
   * The error of a catalogue entry, in the language of the moment it is thrown:
   * `throw VaultaError.from('NOT_FOUND', messages().errors.…, { cause })`.
   */
  public static from(
    code: VaultaErrorCode,
    text: ErrorText,
    options?: VaultaErrorOptions,
  ): VaultaError {
    return new VaultaError(code, text.message, text.action ?? null, options);
  }

  public serialize(): SerializedVaultaError {
    return { code: this.code, message: this.message, action: this.action };
  }
}

/** Node file-system error codes the user can act on, by their catalogue entry; never a path. */
const FILE_SYSTEM_ERRORS = new Map<string, keyof Messages['errors']['fileSystem']>([
  ['ENOSPC', 'diskFull'],
  ['EDQUOT', 'diskFull'],
  ['EBUSY', 'inUse'],
  ['EPERM', 'inUse'],
  ['EACCES', 'inUse'],
  ['EROFS', 'readOnly'],
  ['ENAMETOOLONG', 'pathTooLong'],
]);

function fileSystemError(error: unknown): ErrorText | null {
  let current = error;
  for (let depth = 0; depth < 8 && typeof current === 'object' && current !== null; depth += 1) {
    const code = (current as { code?: unknown }).code;
    const known = typeof code === 'string' ? FILE_SYSTEM_ERRORS.get(code) : undefined;
    if (known !== undefined) return messages().errors.fileSystem[known];
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

export function toVaultaError(error: unknown): VaultaError {
  if (error instanceof VaultaError) return error;
  return VaultaError.from('INTERNAL', fileSystemError(error) ?? messages().errors.internal, {
    cause: error,
  });
}
