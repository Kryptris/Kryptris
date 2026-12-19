import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { requireCurrentFormatVersion } from '../../src/main/migrations/format-version';
import { ForwardMigrationDispatcher } from '../../src/main/migrations/forward-migration-dispatcher';
import { LocalJobCoordinator } from '../../src/main/services/local-job-coordinator';
import { writeExclusiveCleartextFile } from '../../src/main/storage/cleartext-file';
import { EncryptedContainerCodec } from '../../src/main/storage/encrypted-container';
import { MultiFileTransactionService } from '../../src/main/storage/multi-file-transaction';
import {
  assertSafeIdentifier,
  normalizeBackupPath,
  resolveInside,
} from '../../src/main/storage/path-safety';
import { VaultaError } from '../../src/shared/errors';
import { setLanguage, type Language } from '../../src/shared/i18n';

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

function dispatcher(steps: ConstructorParameters<typeof ForwardMigrationDispatcher<number>>[0]) {
  return new ForwardMigrationDispatcher<number>(steps);
}

describe('Fehler zu Speicher und Migration in der Sprache beim Werfen', () => {
  it('nennt Formatversionen mit dem Namen des Formats', async () => {
    const newer = () => requireCurrentFormatVersion(3, 1, 'auditLog');
    expect(await errorIn('de', newer)).toEqual({
      code: 'UNSUPPORTED_FORMAT',
      message:
        'Kryptris-Aktivitätsprotokoll verwendet die neuere Formatversion 3; unterstützt wird Version 1.',
      action:
        'Öffne diese Daten mit einer neueren Kryptris-Version. Die Datei wurde nicht verändert.',
    });
    expect(await errorIn('en', newer)).toEqual({
      code: 'UNSUPPORTED_FORMAT',
      message: 'The Kryptris activity log uses the newer format version 3; version 1 is supported.',
      action: 'Open this data with a newer version of Kryptris. The file has not been changed.',
    });

    const older = () => requireCurrentFormatVersion(0, 1, 'attachmentHeader');
    expect(await errorIn('de', older)).toMatchObject({
      message:
        'Kryptris-Anhangsheader verwendet Formatversion 0; dafür ist kein verlustfreier Migrationspfad registriert.',
      action:
        'Die Datei wurde nicht verändert. Stelle eine kompatible Kryptris-Version oder ein gültiges Backup bereit.',
    });
    expect(await errorIn('en', older)).toMatchObject({
      message:
        'The Kryptris attachment header uses format version 0, for which no lossless migration path is registered.',
      action:
        'The file has not been changed. Provide a compatible version of Kryptris or a valid backup.',
    });

    const invalid = () => requireCurrentFormatVersion('1', 1, 'attachmentFooter');
    expect((await errorIn('de', invalid)).message).toBe(
      'Die Kryptris-Anhangsabschluss-Formatversion ist ungültig.',
    );
    expect((await errorIn('en', invalid)).message).toBe(
      'The format version of the closing record of the Kryptris attachment is invalid.',
    );
  });

  it('nennt Fehler der Migrationskette mit dem Format', async () => {
    const skipping = () =>
      dispatcher({
        formatName: 'profile',
        currentVersion: 3,
        readVersion: (value) => value,
        validateCurrent: () => undefined,
        steps: [{ fromVersion: 1, toVersion: 3, migrate: (value) => value }],
      });
    expect((await errorIn('de', skipping)).message).toBe(
      'Kryptris-Profil: Migrationen müssen genau eine Formatversion vorwärts führen.',
    );
    expect((await errorIn('en', skipping)).message).toBe(
      'Kryptris profile: each migration must move exactly one format version forward.',
    );

    const negative = () =>
      dispatcher({
        formatName: 'container',
        currentVersion: 1,
        readVersion: (value) => value,
        validateCurrent: () => undefined,
      }).migrate(-1);
    expect((await errorIn('de', negative)).message).toBe(
      'Kryptris-Container-Formatversion ist ungültig.',
    );
    expect((await errorIn('en', negative)).message).toBe(
      'The format version of the Kryptris container is invalid.',
    );

    const source = () =>
      dispatcher({
        formatName: 'container',
        currentVersion: 2,
        readVersion: (value) => value,
        validateCurrent: () => undefined,
        steps: [{ fromVersion: -1, toVersion: 0, migrate: (value) => value }],
      });
    expect((await errorIn('de', source)).message).toBe('Quellversion ist ungültig.');
    expect((await errorIn('en', source)).message).toBe('The source version is invalid.');
  });

  it('nennt unsichere Kennungen mit ihrer Bezeichnung', async () => {
    expect((await errorIn('de', () => assertSafeIdentifier('../x', 'vaultId'))).message).toBe(
      'Tresor-ID enthält unzulässige Zeichen.',
    );
    expect((await errorIn('en', () => assertSafeIdentifier('../x', 'vaultId'))).message).toBe(
      'The vault ID contains characters that are not allowed.',
    );
    expect((await errorIn('de', () => assertSafeIdentifier('../x'))).message).toBe(
      'ID enthält unzulässige Zeichen.',
    );
    expect((await errorIn('en', () => assertSafeIdentifier('../x'))).message).toBe(
      'The ID contains characters that are not allowed.',
    );
    expect((await errorIn('en', () => resolveInside('/data', '..', 'x'))).message).toBe(
      'The file path is outside the Kryptris data folder.',
    );
    expect((await errorIn('en', () => normalizeBackupPath('../x'))).message).toBe(
      'The backup contains an unsafe file path.',
    );
  });

  it('nennt Fehler von Dateitransaktion, Container, Export und Auswertung', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-storage-errors-'));
    roots.push(root);
    const transactions = new MultiFileTransactionService({ rootDir: root });
    const empty = () => transactions.execute([]);
    expect((await errorIn('de', empty)).message).toBe(
      'Eine Dateitransaktion benötigt 1 bis 10000 Änderungen.',
    );
    expect((await errorIn('en', empty)).message).toBe(
      'A file transaction needs between 1 and 10,000 changes.',
    );
    const twice = () =>
      transactions.execute([
        { type: 'delete', relativePath: 'vaults/a.vaulta' },
        { type: 'delete', relativePath: 'vaults/a.vaulta' },
      ]);
    expect((await errorIn('en', twice)).message).toBe(
      'The file transaction contains the path vaults/a.vaulta more than once.',
    );

    const damaged = () =>
      new EncryptedContainerCodec().decode(Buffer.from('{'), Buffer.alloc(32), 'vault', 'id');
    expect((await errorIn('de', damaged)).message).toBe(
      'Der verschlüsselte Container ist beschädigt.',
    );
    expect((await errorIn('en', damaged)).message).toBe('The encrypted container is damaged.');

    const relative = () => writeExclusiveCleartextFile('export.csv', () => Promise.resolve());
    expect((await errorIn('de', relative)).message).toBe('Das Exportziel ist ungültig.');
    expect((await errorIn('en', relative)).message).toBe('The export destination is invalid.');
    const protectedTarget = () =>
      writeExclusiveCleartextFile(path.join(root, 'export.csv'), () => Promise.resolve(), {
        forbiddenRoots: [root],
      });
    expect((await errorIn('de', protectedTarget)).message).toBe(
      'Das Exportziel liegt in einem geschützten Kryptris-Datenordner.',
    );
    expect((await errorIn('en', protectedTarget)).message).toBe(
      'The export destination is inside a protected Kryptris data folder.',
    );

    const jobs = new LocalJobCoordinator();
    const invalid = () =>
      jobs.run({ requestId: '', jobKey: 'job', revision: '1' }, () => Promise.resolve());
    expect((await errorIn('de', invalid)).message).toBe(
      'Die lokale Auswertungsanfrage ist ungültig.',
    );
    expect((await errorIn('en', invalid)).message).toBe(
      'The request for a local analysis is invalid.',
    );
  });
});
