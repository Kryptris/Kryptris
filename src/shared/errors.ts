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

/** What the user can do about a vault whose file is damaged or missing (main and renderer). */
export const UNAVAILABLE_VAULT_ACTION =
  'Stelle den Tresor aus einem geprüften Backup wieder her oder öffne die Integritätsprüfung unter „Sicherheit“.';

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
  public constructor(
    public readonly code: VaultaErrorCode,
    message: string,
    public readonly action: string | null = null,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'VaultaError';
  }

  public serialize(): SerializedVaultaError {
    return { code: this.code, message: this.message, action: this.action };
  }
}

const FILE_IN_USE: readonly [string, string] = [
  'Eine Datei von Kryptris wird gerade von einem anderen Programm verwendet oder ist gesperrt (z. B. Virenscanner, OneDrive).',
  'Warte einen Moment und versuche es erneut.',
];
const DISK_FULL: readonly [string, string] = [
  'Auf dem Datenträger ist kein Speicherplatz mehr frei.',
  'Gib Speicherplatz frei und versuche es erneut.',
];

/** Node file-system error codes the user can act on; messages never name a path. */
const FILE_SYSTEM_ERRORS = new Map<string, readonly [message: string, action: string]>([
  ['ENOSPC', DISK_FULL],
  ['EDQUOT', DISK_FULL],
  ['EBUSY', FILE_IN_USE],
  ['EPERM', FILE_IN_USE],
  ['EACCES', FILE_IN_USE],
  ['EROFS', ['Der Speicherort ist schreibgeschützt.', 'Wähle einen beschreibbaren Ordner.']],
  ['ENAMETOOLONG', ['Der Dateipfad ist zu lang.', 'Wähle einen kürzeren Ordnerpfad.']],
]);

function fileSystemError(error: unknown): readonly [string, string] | null {
  let current = error;
  for (let depth = 0; depth < 8 && typeof current === 'object' && current !== null; depth += 1) {
    const code = (current as { code?: unknown }).code;
    const known = typeof code === 'string' ? FILE_SYSTEM_ERRORS.get(code) : undefined;
    if (known !== undefined) return known;
    current = (current as { cause?: unknown }).cause;
  }
  return null;
}

export function toVaultaError(error: unknown): VaultaError {
  if (error instanceof VaultaError) return error;
  const [message, action] = fileSystemError(error) ?? [
    'Kryptris konnte die Aktion nicht abschließen.',
    'Versuche es erneut. Falls der Fehler bleibt, starte Kryptris neu.',
  ];
  return new VaultaError('INTERNAL', message, action, { cause: error });
}
