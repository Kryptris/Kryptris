import path from 'node:path';

import { VaultaError } from '../../shared/errors';
import { messages, type IdentifierLabel } from '../../shared/i18n';

const SAFE_IDENTIFIER = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/;

export function assertSafeIdentifier(value: string, label: IdentifierLabel = 'id'): void {
  if (!SAFE_IDENTIFIER.test(value)) {
    throw new VaultaError('UNSAFE_PATH', messages().errors.paths.unsafeIdentifier.message(label));
  }
}

export function resolveInside(root: string, ...segments: string[]): string {
  const resolvedRoot = path.resolve(root);
  const resolvedPath = path.resolve(resolvedRoot, ...segments);
  const relative = path.relative(resolvedRoot, resolvedPath);

  if (relative === '..' || relative.startsWith(`..${path.sep}`) || path.isAbsolute(relative)) {
    throw VaultaError.from('UNSAFE_PATH', messages().errors.paths.outsideDataFolder);
  }
  return resolvedPath;
}

export function normalizeBackupPath(value: string): string {
  if (value.length === 0 || value.includes('\\') || value.startsWith('/')) {
    throw VaultaError.from('CORRUPT_DATA', messages().errors.paths.unsafeBackupPath);
  }

  const normalized = path.posix.normalize(value);
  if (normalized === '..' || normalized.startsWith('../') || normalized !== value) {
    throw VaultaError.from('CORRUPT_DATA', messages().errors.paths.unsafeBackupPath);
  }
  return normalized;
}
