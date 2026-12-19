import { VaultaError } from '../../shared/errors';
import { messages, type FormatName } from '../../shared/i18n';

export function requireCurrentFormatVersion(
  value: unknown,
  currentVersion: number,
  format: FormatName,
): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new VaultaError('CORRUPT_DATA', messages().errors.formatVersion.invalid.message(format));
  }
  if (value > currentVersion) {
    const text = messages().errors.formatVersion.newer;
    throw new VaultaError(
      'UNSUPPORTED_FORMAT',
      text.message(format, value, currentVersion),
      text.action,
    );
  }
  if (value < currentVersion) {
    const text = messages().errors.formatVersion.noMigrationPath;
    throw new VaultaError('UNSUPPORTED_FORMAT', text.message(format, value), text.action);
  }
  return value;
}
