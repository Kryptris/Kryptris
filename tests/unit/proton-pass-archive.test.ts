import { describe, expect, it } from 'vitest';

import type { VaultaError } from '../../src/shared/errors';
import { ImportService } from '../../src/main/services/import-service';
import {
  isZipImportSource,
  readProtonPassArchive,
  zipImportFormat,
} from '../../src/main/services/proton-pass-archive';
import { PROTON_ITEMS, protonExport } from './proton-pass-fixtures';
import { buildRawZip, buildYazlZip } from './zip-fixtures';

const EXPORT = protonExport([PROTON_ITEMS.login, PROTON_ITEMS.note]);

describe('Proton-Pass-ZIP-Export', () => {
  it('liest data.json aus dem Ordner „Proton Pass“ und importiert sie wie den JSON-Export', async () => {
    const zip = await buildYazlZip([
      { name: 'Proton Pass/data.json', content: Buffer.from(EXPORT, 'utf8'), stream: true },
      { name: 'Proton Pass/files/anhang.bin', content: Buffer.from([0, 1, 2]), compress: false },
    ]);

    expect(isZipImportSource(zip, 'export.bin')).toBe(true);
    const content = await readProtonPassArchive(zip);
    expect(content).toBe(EXPORT);

    const service = new ImportService();
    const fromZip = await service.preview({
      format: zipImportFormat(undefined),
      content,
      sourceName: 'Proton Pass_export.zip',
    });
    const fromJson = await service.preview({
      format: 'protonpass-json',
      content: EXPORT,
      sourceName: 'data.json',
    });
    expect(fromZip.candidates).toEqual(fromJson.candidates);
    expect(fromZip.errors).toEqual([]);
  });

  it('findet data.json unabhängig von der Schreibweise', async () => {
    const zip = buildRawZip([
      { name: 'Proton Pass/', content: Buffer.alloc(0) },
      { name: 'Proton Pass/DATA.JSON', content: Buffer.from(EXPORT, 'utf8'), method: 8 },
    ]);
    await expect(readProtonPassArchive(zip)).resolves.toBe(EXPORT);
  });

  it('erklärt einen PGP-verschlüsselten Export, statt ihn zu raten', async () => {
    const zip = await buildYazlZip([
      { name: 'Proton Pass/data.pgp', content: Buffer.from('-----BEGIN PGP MESSAGE-----') },
    ]);
    const error = await readProtonPassArchive(zip).then(
      () => null,
      (reason: unknown) => reason as VaultaError,
    );
    expect(error).toMatchObject({
      code: 'UNSUPPORTED_FORMAT',
      message:
        'Dieser Proton-Pass-Export ist mit PGP verschlüsselt (data.pgp) und kann nicht direkt gelesen werden.',
    });
    expect(error?.action).toContain('unverschlüsselte ZIP-Datei oder als CSV-Datei');
    expect(error?.action).toContain('entschlüssle data.pgp');
  });

  it('verweigert ein Archiv ohne oder mit mehreren data.json', async () => {
    const missing = await buildYazlZip([
      { name: 'Proton Pass/andere.json', content: Buffer.from(EXPORT) },
    ]);
    await expect(readProtonPassArchive(missing)).rejects.toMatchObject({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Die ZIP-Datei enthält keinen Proton-Pass-Export (data.json fehlt).',
    });

    const twice = await buildYazlZip([
      { name: 'Proton Pass/data.json', content: Buffer.from(EXPORT) },
      { name: 'Kopie/data.json', content: Buffer.from(EXPORT) },
    ]);
    await expect(readProtonPassArchive(twice)).rejects.toMatchObject({
      code: 'UNSUPPORTED_FORMAT',
      message:
        'Die ZIP-Datei enthält mehr als eine Datei „data.json“ und ist kein eindeutiger Proton-Pass-Export.',
    });
  });

  it('nennt unter einem anderen Format die Proton-Pass-Auswahl', () => {
    expect(zipImportFormat('protonpass-json')).toBe('protonpass-json');
    let error: VaultaError | null = null;
    try {
      zipImportFormat('chrome-csv');
    } catch (reason) {
      error = reason as VaultaError;
    }
    expect(error).toMatchObject({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Kryptris liest ZIP-Dateien nur als Proton-Pass-Export.',
    });
    expect(error?.action).toContain('„Proton Pass · ZIP- oder JSON-Export“');
    expect(() => zipImportFormat('protonpass-csv')).toThrow(
      'Die ZIP-Datei von Proton Pass ist kein CSV-Export.',
    );
    expect(isZipImportSource(Buffer.from('name,url\n'), 'Export.ZIP')).toBe(true);
    expect(isZipImportSource(Buffer.from('name,url\n'), 'export.csv')).toBe(false);
  });
});
