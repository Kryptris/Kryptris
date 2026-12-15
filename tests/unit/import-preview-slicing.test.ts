import { createHash } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ImportMapping, VaultEntry } from '../../src/shared/models';
import { DuplicateService } from '../../src/main/services/duplicate-service';
import { ImportService } from '../../src/main/services/import-service';
import { credentialEntry } from './service-fixtures';

const HEADER = 'name,url,username,password,note,folder,tags';
const MAPPING: ImportMapping = {
  title: 'name',
  username: 'username',
  password: 'password',
  url: 'url',
  note: 'note',
  folder: 'folder',
  tags: 'tags',
};

/**
 * Rows share a few e-mail addresses, reused passwords and hosts, so the duplicate matcher sees
 * large feature buckets. Some rows lack fields (warnings), some repeat earlier rows exactly.
 */
function importRows(count: number): string {
  const rows = [HEADER];
  for (let index = 0; index < count; index += 1) {
    const repeated = index % 97 === 13 ? index - 13 : index;
    const username = repeated % 31 === 0 ? '' : `person${String(repeated % 12)}@example.de`;
    const password = repeated % 29 === 0 ? '' : `Pw-${String((repeated * 7) % 400)}!x`;
    const url = repeated % 23 === 0 ? '' : `https://site${String(repeated % 300)}.example`;
    const title = repeated % 41 === 0 ? '' : `Konto ${String(repeated % 700)}`;
    rows.push(
      [
        title,
        url,
        username,
        password,
        `Notiz ${String(repeated % 50)}`,
        `Ordner ${String(repeated % 5)}`,
        `"tag${String(repeated % 3)},gemeinsam"`,
      ].join(','),
    );
  }
  return rows.join('\n');
}

function existingEntries(count: number): VaultEntry[] {
  return Array.from({ length: count }, (_, index) =>
    credentialEntry({
      id: `existing-${String(index).padStart(4, '0')}`,
      title: `Konto ${String((index * 3) % 700)}`,
      username: `person${String(index % 12)}@example.de`,
      password: `Pw-${String((index * 11) % 400)}!x`,
      websites: [`https://site${String((index * 5) % 300)}.example`],
      deletedAt: index % 17 === 0 ? '2025-02-01T00:00:00.000Z' : null,
    }),
  );
}

/** Makes every time-slice check see an elapsed slice, so each checkpoint yields. */
function advanceClockOnEveryRead(): void {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => (now += 20));
}

function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => undefined;
  const promise = new Promise<void>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function digest(value: unknown): string {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

describe('Importvorschau in Zeitscheiben', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('liefert für 1.000 Zeilen mit gemeinsamen Merkmalen exakt das bisherige Ergebnis', async () => {
    const service = new ImportService();
    const preview = await service.preview({
      format: 'generic-csv',
      sourceName: 'gleich.csv',
      content: importRows(1_000),
      mapping: MAPPING,
      existingEntries: existingEntries(400),
    });
    const { token, ...withoutToken } = preview;
    const prepared = service.materialize(
      token,
      preview.candidates.map((candidate) => candidate.sourceIndex),
    );
    const remapped = await service.remap(
      token,
      { ...MAPPING, username: 'note', note: 'username' },
      existingEntries(400),
    );
    const { token: remapToken, ...remappedWithoutToken } = remapped;

    expect(remapToken).toBe(token);
    expect(preview.candidates.filter((candidate) => candidate.duplicateOf !== null).length).toBe(
      EXPECTED_DUPLICATES,
    );
    // Digests of the output of the synchronous implementation before time slicing (f1a3ec0).
    expect(digest(withoutToken)).toBe(EXPECTED_PREVIEW_DIGEST);
    expect(digest(prepared)).toBe(EXPECTED_PREPARED_DIGEST);
    expect(digest(remappedWithoutToken)).toBe(EXPECTED_REMAP_DIGEST);
  });

  it('hält die Main-Ereignisschleife bei 5.000 Zeilen nie länger als 250 ms an', async () => {
    const content = importRows(5_000);
    const service = new ImportService();
    let maxGap = 0;
    let last = performance.now();
    const probe = setInterval(() => {
      const now = performance.now();
      maxGap = Math.max(maxGap, now - last);
      last = now;
    }, 2);
    try {
      const preview = await service.preview({
        format: 'generic-csv',
        sourceName: 'gross.csv',
        content,
        mapping: MAPPING,
      });
      expect(preview.candidates).toHaveLength(5_000);
      maxGap = Math.max(maxGap, performance.now() - last);
    } finally {
      clearInterval(probe);
    }
    expect(maxGap).toBeLessThanOrEqual(250);
  }, 60_000);

  it('bricht eine laufende Vorschau bei einer Sperre ab und löscht den Vergleichsschlüssel', async () => {
    advanceClockOnEveryRead();
    const key = Buffer.alloc(32, 0x5a);
    let matching = false;
    const reached = deferred();
    const gate = deferred();
    const service = new ImportService({
      duplicates: new DuplicateService({
        createHmacKey: () => {
          matching = true;
          return key;
        },
      }),
      yieldControl: () => {
        if (!matching) return Promise.resolve();
        reached.resolve();
        return gate.promise;
      },
    });
    const running = service.preview({
      format: 'generic-csv',
      sourceName: 'sperre.csv',
      content: importRows(20),
      mapping: MAPPING,
      existingEntries: existingEntries(5),
    });

    await reached.promise;
    expect(key.some((value) => value !== 0)).toBe(true);
    service.clear();
    gate.resolve();

    await expect(running).rejects.toMatchObject({ code: 'CANCELLED' });
    expect(key.every((value) => value === 0)).toBe(true);
  });

  it('lässt nur die neueste Zuordnung derselben Vorschau gewinnen', async () => {
    const gate = deferred();
    let holdYields = false;
    const service = new ImportService({
      yieldControl: () => (holdYields ? gate.promise : Promise.resolve()),
    });
    const preview = await service.preview({
      format: 'generic-csv',
      sourceName: 'zuordnung.csv',
      content: importRows(20),
      mapping: MAPPING,
    });
    advanceClockOnEveryRead();
    holdYields = true;
    const older = service.remap(preview.token, { ...MAPPING, title: 'note' });
    holdYields = false;
    const newer = service.remap(preview.token, { ...MAPPING, title: 'folder' });
    gate.resolve();

    await expect(older).rejects.toMatchObject({ code: 'CANCELLED' });
    const result = await newer;
    expect(result.mapping?.title).toBe('folder');
    expect(result.candidates[0]?.title).toBe('Ordner 0');
    expect(service.materialize(preview.token, [0])[0]?.entry.title).toBe('Ordner 0');
  });
});

const EXPECTED_DUPLICATES = 780;
const EXPECTED_PREVIEW_DIGEST = '43e881d2d274dd6bf6107fb04c49c934cde6a0285e69678d4772241139865e2a';
const EXPECTED_PREPARED_DIGEST = 'f95fd57493831f3e95ef95275228192ec847d83e541cc4329cb1b2aaf99b2ed1';
const EXPECTED_REMAP_DIGEST = '268d865f68db288882595233c2c24e5c70bccbc5068e5c31db11d61fbfa6fb8e';
