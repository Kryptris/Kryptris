import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { BreachListManifestService } from '../../src/main/services/breach-list-manifest-service';
import { ExportService } from '../../src/main/services/export-service';
import { ImportMappingProfileService } from '../../src/main/services/import-mapping-profile-service';
import { ImportService } from '../../src/main/services/import-service';
import { OfflineBreachService } from '../../src/main/services/offline-breach-service';
import {
  explainTooLargeZipImport,
  readProtonPassArchive,
  zipImportFormat,
} from '../../src/main/services/proton-pass-archive';
import { SafeImportSourceReader } from '../../src/main/services/safe-import-source-reader';
import { ZipArchive } from '../../src/main/services/zip-reader';
import { VaultaError } from '../../src/shared/errors';
import { setLanguage, type Language } from '../../src/shared/i18n';
import { PROTON_ITEMS, protonExport } from './proton-pass-fixtures';
import { buildRawZip } from './zip-fixtures';

const roots: string[] = [];

afterEach(async () => {
  setLanguage('de');
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

/** The text of what `action` throws or rejects with, in the given language. */
async function errorIn(
  language: Language,
  action: () => unknown,
): Promise<{ code: string; message: string; action: string | null }> {
  setLanguage(language);
  try {
    await action();
  } catch (error) {
    if (error instanceof VaultaError) {
      return { code: error.code, message: error.message, action: error.action };
    }
    throw error;
  }
  throw new Error('Kein Fehler geworfen.');
}

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-import-errors-'));
  roots.push(root);
  return root;
}

function csv(...lines: readonly string[]): string {
  return lines.join('\n');
}

describe('Fehler zu Import, Export und Datenleckabgleich in der Sprache beim Werfen', () => {
  it('nennt Fehler der Importdatei', async () => {
    const service = new ImportService();
    const json = () =>
      service.preview({ format: 'generic-json', content: '{', sourceName: 'export.json' });
    expect(await errorIn('de', json)).toEqual({
      code: 'CORRUPT_DATA',
      message: 'Die JSON-Importdatei ist ungültig.',
      action:
        'Wähle das Format, in dem die Datei exportiert wurde (z. B. CSV), und versuche es erneut.',
    });
    expect(await errorIn('en', json)).toEqual({
      code: 'CORRUPT_DATA',
      message: 'The JSON import file is invalid.',
      action: 'Choose the format the file was exported in (for example CSV) and try again.',
    });

    const bitwarden = () =>
      service.preview({ format: 'bitwarden-json', content: '{}', sourceName: 'bw.json' });
    expect((await errorIn('de', bitwarden)).message).toBe(
      'Die Datei ist kein unterstützter Bitwarden-Export.',
    );
    expect((await errorIn('en', bitwarden)).message).toBe(
      'The file is not a supported Bitwarden export.',
    );

    const large = () =>
      service.preview({
        format: 'generic-csv',
        content: 'x'.repeat(50 * 1024 * 1024 + 1),
        sourceName: 'gross.csv',
      });
    expect((await errorIn('de', large)).message).toBe('Die Importdatei ist größer als 50 MB.');
    expect((await errorIn('en', large)).message).toBe('The import file is larger than 50 MB.');
  });

  it('schreibt Hinweise, Zeilenfehler und erzeugte Feldnamen in der Sprache des Imports', async () => {
    const preview = async (language: Language) => {
      setLanguage(language);
      const service = new ImportService();
      const result = await service.preview({
        format: 'generic-csv',
        sourceName: '',
        content: csv(
          'title,username,password,url',
          ',nutzer,,',
          `Zu lang,${'u'.repeat(2_001)},geheim,https://example.invalid`,
        ),
      });
      return {
        sourceName: result.sourceName,
        title: result.candidates[0]?.title,
        warnings: result.candidates[0]?.warnings,
        errors: result.errors,
      };
    };

    expect(await preview('de')).toEqual({
      sourceName: 'Importdatei',
      title: 'Importierter Eintrag 1',
      warnings: [
        'Titel fehlte und wurde ersetzt.',
        'Passwort fehlt.',
        'Webseite oder App-Bezeichnung fehlt.',
      ],
      errors: [
        {
          row: 2,
          message:
            'Der Benutzername ist länger als 2.000 Zeichen. Der Datensatz wurde nicht importiert.',
        },
      ],
    });
    expect(await preview('en')).toEqual({
      sourceName: 'Import file',
      title: 'Imported entry 1',
      warnings: [
        'The title was missing and has been replaced.',
        'Password is missing.',
        'Website or app name is missing.',
      ],
      errors: [
        {
          row: 2,
          message: 'The username is longer than 2,000 characters. The record was not imported.',
        },
      ],
    });
  });

  it('formuliert eine neu zugeordnete Vorschau vollständig in der Sprache beim Zuordnen', async () => {
    setLanguage('de');
    const service = new ImportService();
    // The unterminated quote is a parser notice for a row that is not imported (an error),
    // the extra column one for a row that is still imported (a warning).
    const unterminated = await service.preview({
      format: 'generic-csv',
      sourceName: '',
      content: csv('title,username,password,url', 'Mail,nutzer,geheim,"https://a', 'x,y'),
    });
    const extraColumn = await service.preview({
      format: 'generic-csv',
      sourceName: '',
      content: csv('title,username,password,url', 'Mail,nutzer,geheim,https://a.example,mehr'),
    });
    const texts = (result: typeof unterminated) => ({
      sourceName: result.sourceName,
      errors: result.errors,
      warnings: result.candidates.map((candidate) => candidate.warnings),
    });
    const remap = async (preview: typeof unterminated) => {
      if (preview.mapping === null) throw new Error('Keine Zuordnung erkannt.');
      return texts(await service.remap(preview.token, preview.mapping));
    };
    const remapped = async () => [await remap(unterminated), await remap(extraColumn)];

    const german = [
      {
        sourceName: 'Importdatei',
        errors: [{ row: 2, message: 'Eine CSV-Zeile konnte nicht eindeutig gelesen werden.' }],
        warnings: [[]],
      },
      {
        sourceName: 'Importdatei',
        errors: [],
        warnings: [['Eine CSV-Zeile konnte nicht eindeutig gelesen werden.']],
      },
    ];
    expect([texts(unterminated), texts(extraColumn)]).toEqual(german);

    setLanguage('en');
    expect(await remapped()).toEqual([
      {
        sourceName: 'Import file',
        errors: [{ row: 2, message: 'A CSV row could not be read unambiguously.' }],
        warnings: [[]],
      },
      {
        sourceName: 'Import file',
        errors: [],
        warnings: [['A CSV row could not be read unambiguously.']],
      },
    ]);

    setLanguage('de');
    expect(await remapped()).toEqual(german);
  });

  it('legt Feldnamen eines Proton-Pass-Imports in der Sprache des Imports an', async () => {
    const labels = async (language: Language) => {
      setLanguage(language);
      const service = new ImportService();
      const result = await service.preview({
        format: 'protonpass-json',
        sourceName: 'data.json',
        content: protonExport([PROTON_ITEMS.login, PROTON_ITEMS.identity]),
      });
      const [login, identity] = service.materialize(result.token, [0, 1]);
      return {
        login: login?.entry.customFields.map((field) => field.label),
        identity: identity?.entry.customFields.map((field) => field.label),
        address:
          identity?.entry.data.type === 'identity'
            ? identity.entry.data.value.addresses.map((address) => address.label)
            : [],
      };
    };

    expect(await labels('de')).toEqual({
      login: ['E-Mail', 'Mandant', 'Support-PIN'],
      identity: [
        'Vollständiger Name',
        'Geschlecht',
        'Führerscheinnummer',
        'Webseite',
        'Firma',
        'Spitzname',
      ],
      address: ['Adresse'],
    });
    // The user's own field names from Proton Pass ("Mandant", "Spitzname") stay as they are.
    expect(await labels('en')).toEqual({
      login: ['Email', 'Mandant', 'Support-PIN'],
      identity: [
        'Full name',
        'Gender',
        'Driving licence number',
        'Website',
        'Company',
        'Spitzname',
      ],
      address: ['Address'],
    });
  });

  it('nennt Fehler der Importquelle, des ZIP-Archivs und des Proton-Pass-Exports', async () => {
    const root = await tempRoot();
    const reader = new SafeImportSourceReader();
    const missing = () => reader.readUtf8(path.join(root, 'fehlt.csv'));
    expect((await errorIn('de', missing)).message).toBe('Die Importquelle wurde nicht gefunden.');
    expect((await errorIn('en', missing)).message).toBe('The import source was not found.');

    const binary = path.join(root, 'binaer.csv');
    await writeFile(binary, Buffer.from([0x61, 0x00, 0x62]));
    expect(await errorIn('en', () => reader.readUtf8(binary))).toEqual({
      code: 'UNSUPPORTED_FORMAT',
      message: 'The file is not a text file.',
      action: 'Choose the CSV or JSON file that your previous password manager exported.',
    });

    const damaged = () => ZipArchive.open(Buffer.from('kein Archiv'), { maxEntryBytes: 1_024 });
    expect((await errorIn('de', damaged)).message).toBe(
      'Die ZIP-Datei ist beschädigt oder unvollständig.',
    );
    expect((await errorIn('en', damaged)).message).toBe('The ZIP file is damaged or incomplete.');

    const wrongFormat = () => zipImportFormat('chrome-csv');
    expect(await errorIn('de', wrongFormat)).toEqual({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Kryptris liest ZIP-Dateien nur als Proton-Pass-Export.',
      action:
        'Wähle als Quelle „Proton Pass · ZIP- oder JSON-Export“ oder die Datei, die dein bisheriger Passwortmanager als CSV oder JSON exportiert hat.',
    });
    expect(await errorIn('en', wrongFormat)).toEqual({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Kryptris reads ZIP files only as Proton Pass exports.',
      action:
        'Choose “Proton Pass · ZIP or JSON export” as the source, or the file that your previous password manager exported as CSV or JSON.',
    });

    const empty = buildRawZip([{ name: 'Proton Pass/liesmich.txt', content: Buffer.from('x') }]);
    expect((await errorIn('en', () => readProtonPassArchive(empty))).message).toBe(
      'The ZIP file does not contain a Proton Pass export (data.json is missing).',
    );

    const tooLarge = new VaultaError('FILE_TOO_LARGE', 'zu groß');
    setLanguage('de');
    expect(explainTooLargeZipImport(tooLarge, 'export.zip')).toMatchObject({
      message:
        'Die ZIP-Datei ist größer als 50 MB. Meist enthält sie Dateianhänge, die Kryptris nicht importiert.',
      action: 'Exportiere in Proton Pass erneut ohne Dateianhänge oder als CSV-Datei.',
    });
    setLanguage('en');
    expect(explainTooLargeZipImport(tooLarge, 'export.zip')).toMatchObject({
      message:
        'The ZIP file is larger than 50 MB. It usually contains file attachments, which Kryptris does not import.',
      action: 'Export from Proton Pass again without file attachments, or as a CSV file.',
    });
  });

  it('nennt Fehler gespeicherter Importprofile mit der Grenze aus dem Dienst', async () => {
    let next = 0;
    const profiles = new ImportMappingProfileService({
      createId: () => `00000000-0000-4000-8000-${String(next++).padStart(12, '0')}`,
    });
    const mapping = {
      title: 'title',
      username: '',
      password: '',
      url: '',
      note: '',
      folder: '',
      tags: '',
    };
    for (let index = 0; index < 100; index += 1) {
      profiles.save({ name: `Profil ${String(index)}`, mapping });
    }
    const full = () => profiles.save({ name: 'Eins zu viel', mapping });
    expect((await errorIn('de', full)).message).toBe(
      'Es können höchstens 100 Importprofile gespeichert werden.',
    );
    expect((await errorIn('en', full)).message).toBe('At most 100 import profiles can be saved.');

    const unnamed = () => new ImportMappingProfileService().save({ name: ' ', mapping });
    expect((await errorIn('en', unnamed)).message).toBe(
      'The name of the import profile is invalid.',
    );
  });

  it('schreibt die Warnung des JSON-Exports in der Sprache beim Export', () => {
    const service = new ExportService();
    const warning = (language: Language) => {
      setLanguage(language);
      return (JSON.parse(service.prepare('json', []).content) as { warning: string }).warning;
    };

    expect(warning('de')).toBe('Diese Datei enthält unverschlüsselte Geheimnisse.');
    expect(warning('en')).toBe('This file contains unencrypted secrets.');
  });

  it('nennt Fehler der lokalen Datenleckliste', async () => {
    const manifest = () => new BreachListManifestService().parse({ format: 'fremd' });
    expect((await errorIn('de', manifest)).message).toBe(
      'Die geschützten Metadaten der lokalen Datenleckliste sind beschädigt.',
    );
    expect((await errorIn('en', manifest)).message).toBe(
      'The protected details of the local breach list are damaged.',
    );

    const limit = () => new OfflineBreachService({ maxRecords: 0 });
    expect((await errorIn('de', limit)).message).toBe(
      'Das Datensatzlimit der Offline-Hashliste ist ungültig.',
    );
    expect((await errorIn('en', limit)).message).toBe(
      'The record limit of the offline hash list is invalid.',
    );

    const relative = () =>
      new OfflineBreachService().buildIndex({
        sourcePath: 'liste.txt',
        stagingPath: 'index.kbi',
      });
    expect(await errorIn('en', relative)).toMatchObject({
      code: 'UNSAFE_PATH',
      message: 'The local file needs an absolute path from the main process.',
    });

    const root = await tempRoot();
    const missing = () =>
      new OfflineBreachService().buildIndex({
        sourcePath: path.join(root, 'fehlt.txt'),
        stagingPath: path.join(root, 'index.kbi'),
      });
    expect((await errorIn('de', missing)).message).toBe(
      'Die ausgewählte Offline-Hashliste wurde nicht gefunden.',
    );
    expect((await errorIn('en', missing)).message).toBe(
      'The selected offline hash list was not found.',
    );
  });
});
