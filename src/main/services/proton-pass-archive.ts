import { VaultaError } from '../../shared/errors';
import type { ImportFormat } from '../../shared/models';
import { decodeImportText, MAX_IMPORT_SOURCE_BYTES } from './safe-import-source-reader';
import { looksLikeZipArchive, ZipArchive, zipEntryBaseName } from './zip-reader';

const PROTON_ARCHIVE_FORMAT = 'protonpass-json';
const DATA_FILE = 'data.json';
const ENCRYPTED_DATA_FILE = 'data.pgp';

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
  return new VaultaError(
    'FILE_TOO_LARGE',
    'Die ZIP-Datei ist größer als 50 MB. Meist enthält sie Dateianhänge, die Kryptris nicht importiert.',
    'Exportiere in Proton Pass erneut ohne Dateianhänge oder als CSV-Datei.',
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
    throw new VaultaError(
      'UNSUPPORTED_FORMAT',
      'Die ZIP-Datei von Proton Pass ist kein CSV-Export.',
      'Wähle als Quelle „Proton Pass · ZIP- oder JSON-Export“ oder die CSV-Datei, die Proton Pass exportiert hat.',
    );
  }
  throw new VaultaError(
    'UNSUPPORTED_FORMAT',
    'Kryptris liest ZIP-Dateien nur als Proton-Pass-Export.',
    'Wähle als Quelle „Proton Pass · ZIP- oder JSON-Export“ oder die Datei, die dein bisheriger Passwortmanager als CSV oder JSON exportiert hat.',
  );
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
    throw new VaultaError(
      'UNSUPPORTED_FORMAT',
      'Die ZIP-Datei enthält mehr als eine Datei „data.json“ und ist kein eindeutiger Proton-Pass-Export.',
      'Exportiere deine Daten in Proton Pass erneut als unverschlüsselte ZIP-Datei oder als CSV-Datei.',
    );
  }
  const [dataFile] = dataFiles;
  if (dataFile === undefined) {
    if (named(ENCRYPTED_DATA_FILE).length > 0) {
      throw new VaultaError(
        'UNSUPPORTED_FORMAT',
        'Dieser Proton-Pass-Export ist mit PGP verschlüsselt (data.pgp) und kann nicht direkt gelesen werden.',
        'Exportiere in Proton Pass erneut als unverschlüsselte ZIP-Datei oder als CSV-Datei. Oder entschlüssle data.pgp, wie es die Hilfe von Proton beschreibt, und importiere die entschlüsselte JSON-Datei.',
      );
    }
    throw new VaultaError(
      'UNSUPPORTED_FORMAT',
      'Die ZIP-Datei enthält keinen Proton-Pass-Export (data.json fehlt).',
      'Wähle die ZIP-Datei, die Proton Pass unverschlüsselt exportiert hat, oder dessen CSV-Export.',
    );
  }
  const data = await archive.read(dataFile);
  try {
    return decodeImportText(data);
  } finally {
    data.fill(0);
  }
}
