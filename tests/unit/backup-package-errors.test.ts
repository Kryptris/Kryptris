import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { BackupHealthService } from '../../src/main/services/backup-health-service';
import { BackupService } from '../../src/main/services/backup-service';
import type { ProfileService } from '../../src/main/services/profile-service';
import { VaultPackageService } from '../../src/main/services/vault-package-service';
import type { VaultService } from '../../src/main/services/vault-service';
import type { AttachmentService } from '../../src/main/services/attachment-service';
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

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-backup-errors-'));
  roots.push(root);
  return root;
}

function packages(withExclusiveVaults: VaultService['withExclusiveVaults']): VaultPackageService {
  return new VaultPackageService({
    vaultService: { withExclusiveVaults } as unknown as VaultService,
    attachmentService: {} as unknown as AttachmentService,
  });
}

describe('Fehler zu Backup und Tresor-Paket in der Sprache beim Werfen', () => {
  it('nennt Backup-Fehler', async () => {
    const root = await tempRoot();
    const backups = new BackupService({ rootDir: root, profileService: {} as ProfileService });
    const empty = () =>
      backups.createMigrationSnapshot({
        destination: path.join(root, 'snapshot.vaulta-backup'),
        sourcePaths: [],
        expectedSources: {},
      });
    expect(await errorIn('de', empty)).toMatchObject({
      code: 'INVALID_INPUT',
      message: 'Ein Migrations-Snapshot darf nicht leer sein.',
    });
    expect((await errorIn('en', empty)).message).toBe('A migration snapshot must not be empty.');

    const missing = () =>
      backups.inspectBackup(path.join(root, 'fehlt.vaulta-backup'), { type: 'master', value: 'x' });
    expect((await errorIn('de', missing)).message).toBe('Die Backup-Datei wurde nicht gefunden.');
    expect((await errorIn('en', missing)).message).toBe('The backup file was not found.');
  });

  it('beschreibt die Bereinigung nach einem unterbrochenen Restore nicht als Abschluss', async () => {
    const root = await tempRoot();
    const target = path.join(root, 'profile');
    const rollback = path.join(root, '.profile.vaulta-restore-rollback');
    const discard = path.join(root, '.profile.vaulta-restore-discard');
    const backups = new BackupService({ rootDir: target, profileService: {} as ProfileService });
    const recover = () => backups.recoverInterruptedRestore(target);

    await mkdir(target);
    await writeFile(path.join(target, 'unverified'), 'neu');
    await mkdir(rollback);
    await writeFile(path.join(rollback, 'previous'), 'alt');
    expect(await errorIn('de', recover)).toMatchObject({
      code: 'CONFLICT',
      message:
        'Restore-Recovery hat sowohl einen unverifizierten Zielstand als auch einen Rollback gefunden. Beide Stände bleiben unangetastet.',
    });
    expect((await errorIn('en', recover)).message).toBe(
      'While cleaning up after an interrupted restore, Kryptris found both an unverified new state and a rollback. Both states are left untouched.',
    );

    await mkdir(discard);
    expect(await errorIn('de', recover)).toMatchObject({
      code: 'CONFLICT',
      message:
        'Restore-Recovery hat gleichzeitig Rollback- und Cleanup-Daten gefunden. Beide bleiben unangetastet.',
    });
    expect((await errorIn('en', recover)).message).toBe(
      'While cleaning up after an interrupted restore, Kryptris found both rollback and clean-up data. Both are left untouched.',
    );
  });

  it('nennt ungültige Zeitpunkte des Backup-Status als ganze Sätze', async () => {
    const root = await tempRoot();
    const health = (stored: unknown) =>
      new BackupHealthService({
        rootDir: root,
        profile: {
          getProtectedMetadata: <T>() => Promise.resolve(stored as T),
          setProtectedMetadata: () => Promise.resolve(),
        },
        inspector: { inspectBackupWithActiveProfile: () => Promise.reject(new Error('unbenutzt')) },
      });
    const record = () => health(null).recordSuccessfulBackup('kein Datum');
    expect(await errorIn('de', record)).toMatchObject({
      code: 'INVALID_INPUT',
      message: 'Der Backup-Zeitpunkt ist ungültig.',
    });
    expect((await errorIn('en', record)).message).toBe('The time of the backup is invalid.');

    const stored = () =>
      health({
        version: 1,
        lastSuccessfulBackupAt: null,
        lastFailure: null,
        lastSemanticVerificationAt: 'kein Datum',
      }).inspect(null);
    expect(await errorIn('de', stored)).toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Der letzte Prüfzeitpunkt ist ungültig.',
    });
    expect((await errorIn('en', stored)).message).toBe('The time of the last check is invalid.');
  });

  it('nennt Fehler des Tresor-Pakets mit Grenzen und Endung', async () => {
    const root = await tempRoot();
    const run: VaultService['withExclusiveVaults'] = (_ids, action) => action();
    const input = {
      vaultId: 'tresor-1',
      exportPassword: 'Export-Passwort!1',
      destination: path.join(root, 'paket.txt'),
      includeAttachments: false,
    };

    const password = () => packages(run).exportPackage({ ...input, exportPassword: '' });
    expect((await errorIn('de', password)).message).toBe(
      'Das Exportpasswort muss 1 bis 4096 Zeichen lang sein.',
    );
    expect((await errorIn('en', password)).message).toBe(
      'The export password must be between 1 and 4,096 characters long.',
    );

    const extension = () => packages(run).exportPackage(input);
    expect((await errorIn('de', extension)).message).toBe(
      'Das Tresor-Paket muss die Endung .kryptris-vault besitzen.',
    );
    expect((await errorIn('en', extension)).message).toBe(
      'The vault package must have the extension .kryptris-vault.',
    );

    const unexpected = () =>
      packages(() => Promise.reject(new Error('intern'))).exportPackage(input);
    expect(await errorIn('de', unexpected)).toEqual({
      code: 'INTERNAL',
      message: 'Das Tresor-Paket konnte nicht exportiert werden.',
      action: 'Versuche die Aktion erneut.',
    });
    expect(await errorIn('en', unexpected)).toEqual({
      code: 'INTERNAL',
      message: 'The vault package could not be exported.',
      action: 'Try the action again.',
    });

    const garbage = path.join(root, 'kaputt.kryptris-vault');
    await writeFile(garbage, Buffer.from('kein Paket'));
    const inspect = () =>
      packages(run).inspectPackage({ packagePath: garbage, exportPassword: 'Export-Passwort!1' });
    expect((await errorIn('de', inspect)).message).toBe('Das Tresor-Paket ist unvollständig.');
    expect((await errorIn('en', inspect)).message).toBe('The vault package is incomplete.');
  });
});
