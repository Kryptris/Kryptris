import { VaultaError } from '../../shared/errors';
import { messages } from '../../shared/i18n';
import type { ImportFormat } from '../../shared/models';
import { decodeImportText, MAX_IMPORT_SOURCE_BYTES } from './safe-import-source-reader';
import { looksLikeZipArchive, ZipArchive, zipEntryBaseName } from './zip-reader';

const PROTON_ARCHIVE_FORMAT = 'protonpass-json';
const DATA_FILE = 'data.json';
const ENCRYPTED_DATA_FILE = 'data.pgp';
const BYTES_PER_MEGABYTE = 1024 * 1024;

/** A ZIP file is recognised by its content; the name only helps with a damaged archive. */
export function isZipImportSource(content: Buffer, sourceName: string): boolean {
  return looksLikeZipArchive(content) || /\.zip$/iu.test(sourceName);
}

/**
 * A Proton Pass ZIP export with file attachments can exceed the import limit although its
 * data.json is small; the user learns how to export it without them.
 */
export function explainTooLargeZipImport(error: unknown, sourceName: string): unknown {
  if (!(error instanceof VaultaError) || error.code !== 'FILE_TOO_LARGE') return error;
  if (!/\.zip$/iu.test(sourceName)) return error;
  const text = messages().errors.protonArchive.tooLarge;
  return new VaultaError(
    'FILE_TOO_LARGE',
    text.message(MAX_IMPORT_SOURCE_BYTES / BYTES_PER_MEGABYTE),
    text.action,
    { cause: error },
  );
}

/**
 * Proton Pass is the only export Kryptris reads from a ZIP file. With no format chosen the archive
 * is read as one; under any other format the user learns which choice reads it.
 */
export function zipImportFormat(requested: ImportFormat | undefined): typeof PROTON_ARCHIVE_FORMAT {
  if (requested === undefined || requested === PROTON_ARCHIVE_FORMAT) return PROTON_ARCHIVE_FORMAT;
  if (requested === 'protonpass-csv') {
    throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.protonArchive.notCsv);
  }
  throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.protonArchive.onlyProton);
}

/**
 * Returns the text of `data.json` from an unencrypted Proton Pass export (folder "Proton Pass").
 * Only that entry is inflated, in memory and within the import limit; nothing is written to disk.
 */
export async function readProtonPassArchive(content: Buffer): Promise<string> {
  const archive = ZipArchive.open(content, { maxEntryBytes: MAX_IMPORT_SOURCE_BYTES });
  const files = archive.entries.filter((entry) => !entry.directory);
  const named = (name: string) =>
    files.filter((entry) => zipEntryBaseName(entry).toLowerCase() === name);
  const dataFiles = named(DATA_FILE);
  if (dataFiles.length > 1) {
    throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.protonArchive.ambiguous);
  }
  const [dataFile] = dataFiles;
  if (dataFile === undefined) {
    if (named(ENCRYPTED_DATA_FILE).length > 0) {
      throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.protonArchive.encrypted);
    }
    throw VaultaError.from('UNSUPPORTED_FORMAT', messages().errors.protonArchive.noData);
  }
  const data = await archive.read(dataFile);
  try {
    return decodeImportText(data);
  } finally {
    data.fill(0);
  }
}
