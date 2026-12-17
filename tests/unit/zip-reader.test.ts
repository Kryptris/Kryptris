import { deflateRawSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { MAX_IMPORT_SOURCE_BYTES } from '../../src/main/services/safe-import-source-reader';
import {
  looksLikeZipArchive,
  ZipArchive,
  zipEntryBaseName,
} from '../../src/main/services/zip-reader';
import { buildRawZip, buildYazlZip } from './zip-fixtures';

const LIMITS = { maxEntryBytes: MAX_IMPORT_SOURCE_BYTES };
const JSON_CONTENT = Buffer.from('{"version":"1.0.0","vaults":{}}', 'utf8');

async function readAll(archive: ZipArchive): Promise<Record<string, string>> {
  const result: Record<string, string> = {};
  for (const entry of archive.entries) {
    if (!entry.directory) result[entry.name] = (await archive.read(entry)).toString('utf8');
  }
  return result;
}

describe('ZipArchive', () => {
  it('liest gespeicherte und komprimierte Einträge eines mit yazl gebauten Archivs', async () => {
    const zip = await buildYazlZip([
      { name: 'Proton Pass/data.json', content: JSON_CONTENT, compress: true },
      { name: 'Proton Pass/liesmich.txt', content: Buffer.from('ä'.repeat(300)), compress: false },
    ]);

    expect(looksLikeZipArchive(zip)).toBe(true);
    const archive = ZipArchive.open(zip, LIMITS);
    expect(archive.entries.map((entry) => [entry.name, entry.method])).toEqual([
      ['Proton Pass/data.json', 8],
      ['Proton Pass/liesmich.txt', 0],
    ]);
    expect(archive.entries.map(zipEntryBaseName)).toEqual(['data.json', 'liesmich.txt']);
    await expect(readAll(archive)).resolves.toEqual({
      'Proton Pass/data.json': JSON_CONTENT.toString('utf8'),
      'Proton Pass/liesmich.txt': 'ä'.repeat(300),
    });
  });

  it('liest Einträge mit Datendeskriptor, wie ein Browser-Export sie schreibt', async () => {
    const zip = await buildYazlZip([
      { name: 'Proton Pass/data.json', content: JSON_CONTENT, stream: true, compress: true },
      { name: 'Proton Pass/roh.json', content: JSON_CONTENT, stream: true, compress: false },
    ]);
    const archive = ZipArchive.open(zip, LIMITS);
    expect(archive.entries.every((entry) => (entry.flags & 0x0008) !== 0)).toBe(true);
    await expect(readAll(archive)).resolves.toEqual({
      'Proton Pass/data.json': JSON_CONTENT.toString('utf8'),
      'Proton Pass/roh.json': JSON_CONTENT.toString('utf8'),
    });

    const handWritten = buildRawZip([
      { name: 'data.json', content: JSON_CONTENT, method: 8, descriptor: {} },
    ]);
    const handArchive = ZipArchive.open(handWritten, LIMITS);
    await expect(readAll(handArchive)).resolves.toEqual({
      'data.json': JSON_CONTENT.toString('utf8'),
    });
  });

  it('liest ein Archiv mit Kommentar und Ordnereinträgen', async () => {
    const zip = buildRawZip(
      [
        { name: 'Proton Pass/', content: Buffer.alloc(0) },
        { name: 'Proton Pass/data.json', content: JSON_CONTENT },
      ],
      { comment: Buffer.from('PK\u0005\u0006 kein Ende', 'latin1') },
    );
    const archive = ZipArchive.open(zip, LIMITS);
    expect(archive.entries.map((entry) => entry.directory)).toEqual([true, false]);
    await expect(readAll(archive)).resolves.toEqual({
      'Proton Pass/data.json': JSON_CONTENT.toString('utf8'),
    });
  });

  it('erkennt ZIP-Inhalte am Anfang der Datei', () => {
    expect(looksLikeZipArchive(Buffer.from('PK\u0003\u0004rest', 'latin1'))).toBe(true);
    expect(looksLikeZipArchive(Buffer.from('PK\u0005\u0006rest', 'latin1'))).toBe(true);
    expect(looksLikeZipArchive(Buffer.from('name,url\n', 'utf8'))).toBe(false);
    expect(looksLikeZipArchive(Buffer.from('PK', 'latin1'))).toBe(false);
  });

  it('verweigert eine falsche Prüfsumme', async () => {
    const zip = buildRawZip([{ name: 'data.json', content: JSON_CONTENT, crc: 0x12345678 }]);
    const archive = ZipArchive.open(zip, LIMITS);
    await expect(archive.read(archive.entries[0]!)).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Eine Datei in der ZIP-Datei ist beschädigt (Prüfsumme oder Größe stimmt nicht).',
    });
  });

  it('verweigert widersprüchliche Größenangaben', async () => {
    const storedLie = buildRawZip([
      { name: 'data.json', content: JSON_CONTENT, uncompressedSize: JSON_CONTENT.length + 1 },
    ]);
    expect(() => ZipArchive.open(storedLie, LIMITS)).toThrow(
      expect.objectContaining({ code: 'CORRUPT_DATA' }),
    );

    const deflatedLie = buildRawZip([
      { name: 'data.json', content: JSON_CONTENT, method: 8, uncompressedSize: 5 },
    ]);
    const deflated = ZipArchive.open(deflatedLie, LIMITS);
    await expect(deflated.read(deflated.entries[0]!)).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Eine Datei in der ZIP-Datei ist größer als angegeben.',
    });

    const deflatedShort = buildRawZip([
      {
        name: 'data.json',
        content: JSON_CONTENT,
        method: 8,
        uncompressedSize: JSON_CONTENT.length + 10,
      },
    ]);
    const short = ZipArchive.open(deflatedShort, LIMITS);
    await expect(short.read(short.entries[0]!)).rejects.toMatchObject({ code: 'CORRUPT_DATA' });

    const localLie = buildRawZip([
      { name: 'data.json', content: JSON_CONTENT, local: { uncompressedSize: 1 } },
    ]);
    const local = ZipArchive.open(localLie, LIMITS);
    await expect(local.read(local.entries[0]!)).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Die Größenangaben in der ZIP-Datei widersprechen sich.',
    });

    const descriptorLie = buildRawZip([
      {
        name: 'data.json',
        content: JSON_CONTENT,
        method: 8,
        descriptor: { uncompressedSize: JSON_CONTENT.length + 1 },
      },
    ]);
    const descriptor = ZipArchive.open(descriptorLie, LIMITS);
    await expect(descriptor.read(descriptor.entries[0]!)).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Die Größenangaben in der ZIP-Datei widersprechen sich.',
    });

    const methodLie = buildRawZip([
      { name: 'data.json', content: JSON_CONTENT, method: 8, local: { method: 0 } },
    ]);
    const method = ZipArchive.open(methodLie, LIMITS);
    await expect(method.read(method.entries[0]!)).rejects.toMatchObject({ code: 'CORRUPT_DATA' });
  });

  it('verweigert eine Datei, deren angegebene Größe über der Importgrenze liegt', () => {
    const zip = buildRawZip([
      {
        name: 'data.json',
        content: Buffer.alloc(0),
        method: 8,
        payload: deflateRawSync(Buffer.alloc(0)),
        crc: 0,
        uncompressedSize: MAX_IMPORT_SOURCE_BYTES + 1,
      },
    ]);
    expect(() => ZipArchive.open(zip, LIMITS)).toThrow(
      expect.objectContaining({
        code: 'FILE_TOO_LARGE',
        message: 'Eine Datei in der ZIP-Datei ist zu groß.',
      }),
    );
  });

  it('begrenzt eine Zip-Bombe am tatsächlich entpackten Inhalt, nicht an der Angabe', async () => {
    const bomb = Buffer.alloc(MAX_IMPORT_SOURCE_BYTES + 1024 * 1024);
    const payload = deflateRawSync(bomb, { level: 9 });
    expect(payload.length).toBeLessThan(1024 * 1024);
    const zip = buildRawZip([
      {
        name: 'Proton Pass/data.json',
        content: Buffer.alloc(1024),
        method: 8,
        payload,
        uncompressedSize: 1024,
      },
    ]);
    const archive = ZipArchive.open(zip, LIMITS);
    await expect(archive.read(archive.entries[0]!)).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Eine Datei in der ZIP-Datei ist größer als angegeben.',
    });
  });

  it('verweigert ZIP64, Verschlüsselung, mehrteilige Archive und fremde Verfahren', async () => {
    const zip64 = await buildYazlZip([{ name: 'data.json', content: JSON_CONTENT }], {
      forceZip64Format: true,
    });
    expect(() => ZipArchive.open(zip64, LIMITS)).toThrow(
      expect.objectContaining({
        code: 'UNSUPPORTED_FORMAT',
        message: 'ZIP64-Archive werden nicht unterstützt.',
      }),
    );
    const zip64Extra = Buffer.alloc(12);
    zip64Extra.writeUInt16LE(0x0001, 0);
    zip64Extra.writeUInt16LE(8, 2);
    const cases: Array<[Buffer, string]> = [
      [
        buildRawZip([{ name: 'data.json', content: JSON_CONTENT, centralExtra: zip64Extra }]),
        'ZIP64-Archive werden nicht unterstützt.',
      ],
      [
        buildRawZip([{ name: 'data.json', content: JSON_CONTENT }], { zip64Locator: true }),
        'ZIP64-Archive werden nicht unterstützt.',
      ],
      [
        buildRawZip([{ name: 'data.json', content: JSON_CONTENT, flags: 0x0801 }]),
        'Verschlüsselte ZIP-Dateien werden nicht unterstützt.',
      ],
      [
        buildRawZip([{ name: 'data.json', content: JSON_CONTENT }], { disk: 1 }),
        'Mehrteilige ZIP-Archive werden nicht unterstützt.',
      ],
      [
        buildRawZip([{ name: 'data.json', content: JSON_CONTENT, startDisk: 1 }]),
        'Mehrteilige ZIP-Archive werden nicht unterstützt.',
      ],
      [
        buildRawZip([{ name: 'data.json', content: JSON_CONTENT, method: 12 }]),
        'Die ZIP-Datei verwendet ein nicht unterstütztes Komprimierungsverfahren.',
      ],
    ];
    for (const [zip, message] of cases) {
      expect(() => ZipArchive.open(zip, LIMITS)).toThrow(
        expect.objectContaining({ code: 'UNSUPPORTED_FORMAT', message }),
      );
    }

    const localEncrypted = buildRawZip([
      { name: 'data.json', content: JSON_CONTENT, local: {}, flags: 0x0800 },
    ]);
    localEncrypted.writeUInt16LE(0x0801, 6);
    const archive = ZipArchive.open(localEncrypted, LIMITS);
    await expect(archive.read(archive.entries[0]!)).rejects.toMatchObject({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Verschlüsselte ZIP-Dateien werden nicht unterstützt.',
    });
  });

  it('verweigert ein abgeschnittenes oder fehlendes Verzeichnisende', () => {
    const zip = buildRawZip([{ name: 'data.json', content: JSON_CONTENT }]);
    for (const broken of [
      zip.subarray(0, zip.length - 1),
      zip.subarray(0, zip.length - 10),
      zip.subarray(0, 21),
      Buffer.from('PK\u0003\u0004', 'latin1'),
    ]) {
      expect(() => ZipArchive.open(Buffer.from(broken), LIMITS)).toThrow(
        expect.objectContaining({ code: 'CORRUPT_DATA' }),
      );
    }
    const wrongOffset = Buffer.from(zip);
    wrongOffset.writeUInt32LE(wrongOffset.readUInt32LE(wrongOffset.length - 6) + 1, zip.length - 6);
    expect(() => ZipArchive.open(wrongOffset, LIMITS)).toThrow(
      expect.objectContaining({ code: 'CORRUPT_DATA' }),
    );
  });

  it('verweigert Namen, die aus einem Ordner hinausführen oder einen Pfad vortäuschen', () => {
    for (const name of [
      '../data.json',
      'Proton Pass/../../data.json',
      '/etc/data.json',
      'C:/data.json',
      'Proton Pass\\..\\data.json',
      'Proton Pass/data.json\u0000.txt',
    ]) {
      const zip = buildRawZip([{ name, content: JSON_CONTENT }]);
      expect(() => ZipArchive.open(zip, LIMITS), name).toThrow(
        expect.objectContaining({
          code: 'UNSAFE_PATH',
          message: 'Die ZIP-Datei enthält einen unzulässigen Dateinamen.',
        }),
      );
    }
  });

  it('verweigert Archive mit zu vielen Einträgen', () => {
    const entries = Array.from({ length: 4 }, (_, index) => ({
      name: `datei-${String(index)}.txt`,
      content: Buffer.from('x'),
    }));
    expect(() => ZipArchive.open(buildRawZip(entries), { ...LIMITS, maxEntries: 3 })).toThrow(
      expect.objectContaining({
        code: 'FILE_TOO_LARGE',
        message: 'Die ZIP-Datei enthält zu viele Dateien.',
      }),
    );
    expect(
      ZipArchive.open(buildRawZip(entries), { ...LIMITS, maxEntries: 4 }).entries,
    ).toHaveLength(4);
  });
});
