import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs/promises', async (importOriginal) =>
  (await import('./fs-faults')).wrapFsPromises(await importOriginal<object>()),
);

import { AtomicFileWriter } from '../../src/main/storage/atomic-file';
import { setTransientRetryPolicy } from '../../src/main/storage/fs-retry';
import { MultiFileTransactionService } from '../../src/main/storage/multi-file-transaction';
import { setLanguage } from '../../src/shared/i18n';
import { faults } from './fs-faults';

const FAST_RETRY = { attempts: 10, initialDelayMs: 1, maxDelayMs: 4, totalMs: 2_000 };
const roots: string[] = [];

afterEach(async () => {
  faults.length = 0;
  setTransientRetryPolicy(null);
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

async function dataRoot(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-write-faults-'));
  roots.push(root);
  return root;
}

describe('Speichern bei kurz gesperrten Dateien', () => {
  it('wiederholt ein einmal gesperrtes Umbenennen, wenn die Windows-Wiederholung aktiv ist', async () => {
    setTransientRetryPolicy(FAST_RETRY);
    const target = path.join(await dataRoot(), 'vault.vaulta');
    await writeFile(target, 'alt');
    faults.push({ op: 'rename', match: /vault\.vaulta$/u, code: 'EBUSY', times: 1 });

    await new AtomicFileWriter().writeFile(target, Buffer.from('neu'));

    await expect(readFile(target, 'utf8')).resolves.toBe('neu');
    expect(faults[0]?.hits).toBe(2);
  });

  it('meldet dieselbe Sperre ohne Wiederholung sofort und behält den alten Stand', async () => {
    const target = path.join(await dataRoot(), 'vault.vaulta');
    await writeFile(target, 'alt');
    faults.push({ op: 'rename', match: /vault\.vaulta$/u, code: 'EBUSY', times: 1 });

    await expect(
      new AtomicFileWriter().writeFile(target, Buffer.from('neu')),
    ).rejects.toMatchObject({ code: 'EBUSY' });
    await expect(readFile(target, 'utf8')).resolves.toBe('alt');
  });

  it('gibt nach der begrenzten Zahl von Versuchen auf', async () => {
    setTransientRetryPolicy({ ...FAST_RETRY, attempts: 3 });
    const target = path.join(await dataRoot(), 'vault.vaulta');
    await writeFile(target, 'alt');
    faults.push({ op: 'rename', match: /vault\.vaulta$/u, code: 'EPERM' });

    await expect(
      new AtomicFileWriter().writeFile(target, Buffer.from('neu')),
    ).rejects.toMatchObject({ code: 'EPERM' });
    expect(faults[0]?.hits).toBe(3);
    await expect(readFile(target, 'utf8')).resolves.toBe('alt');
  });

  it('stellt beim Start einen Stand trotz kurz gesperrter Datei wieder her', async () => {
    setTransientRetryPolicy(FAST_RETRY);
    const root = await dataRoot();
    const target = path.join(root, 'audit.vaulta');
    await writeFile(target, 'bestätigt');
    await rename(target, `${target}.previous`);
    faults.push({ op: 'rename', match: /audit\.vaulta\.previous$/u, code: 'EBUSY', times: 1 });

    await expect(new AtomicFileWriter().recoverInterruptedWrites(root)).resolves.toMatchObject({
      restoredPrevious: 1,
    });
    await expect(readFile(target, 'utf8')).resolves.toBe('bestätigt');
  });
});

describe('Aufräumen nach dem Austausch einer Datei', () => {
  it('meldet einen installierten Stand als gespeichert, auch wenn der alte Stand bleibt', async () => {
    const target = path.join(await dataRoot(), 'vault.vaulta');
    await writeFile(target, 'alt');
    faults.push({ op: 'rm', match: /vault\.vaulta\.previous$/u, code: 'EBUSY', skip: 1, times: 1 });

    await new AtomicFileWriter().writeFile(target, Buffer.from('neu'));

    await expect(readFile(target, 'utf8')).resolves.toBe('neu');
    await expect(readFile(`${target}.previous`, 'utf8')).resolves.toBe('alt');

    await new AtomicFileWriter().writeFile(target, Buffer.from('neuer'));

    await expect(readFile(target, 'utf8')).resolves.toBe('neuer');
    await expect(readFile(`${target}.previous`)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('meldet einen installierten Stand als gespeichert, auch wenn der Ordner nicht synchronisiert', async () => {
    const root = await dataRoot();
    const target = path.join(root, 'vault.vaulta');
    // Only the directory handle matches; the temporary file's sync runs on its own path.
    faults.push({
      op: 'handle.sync',
      match: /kryptris-write-faults-[^/\\]+$/u,
      code: 'EIO',
      times: 1,
    });

    await new AtomicFileWriter().writeFile(target, Buffer.from('neu'));

    expect(faults[0]?.hits).toBe(1);
    await expect(readFile(target, 'utf8')).resolves.toBe('neu');
  });

  it('legt einen nicht löschbaren alten Stand beiseite und entfernt ihn beim nächsten Start', async () => {
    const root = await dataRoot();
    const target = path.join(root, 'audit.vaulta');
    await writeFile(target, 'neu');
    await writeFile(`${target}.previous`, 'schreibgeschützt');
    faults.push({ op: 'rm', match: /audit\.vaulta\.previous$/u, code: 'EPERM', times: 1 });

    await new AtomicFileWriter().writeFile(target, Buffer.from('neuer'));

    await expect(readFile(target, 'utf8')).resolves.toBe('neuer');
    const stale = (await readdir(root)).filter((name) => name.endsWith('.stale'));
    expect(stale).toHaveLength(1);
    expect(stale[0]).toMatch(/^audit\.vaulta\.previous\.[0-9a-f-]{36}\.stale$/u);

    await new AtomicFileWriter().recoverInterruptedWrites(root);

    expect(await readdir(root)).toEqual(['audit.vaulta']);
  });
});

describe('Fehlgeschlagenes Zurücksetzen einer Mehrdatei-Änderung', () => {
  async function twoVaults() {
    const root = await dataRoot();
    await mkdir(path.join(root, 'vaults'));
    const one = path.join(root, 'vaults', 'one.vaulta');
    const two = path.join(root, 'vaults', 'two.vaulta');
    await writeFile(one, 'eins-alt');
    await writeFile(two, 'zwei-alt');
    const onRollbackFailed = vi.fn<(recovered: boolean) => void>();
    const transactions = new MultiFileTransactionService({ rootDir: root, onRollbackFailed });
    const changes = [
      { type: 'write', relativePath: 'vaults/one.vaulta', contents: Buffer.from('eins-neu') },
      { type: 'write', relativePath: 'vaults/two.vaulta', contents: Buffer.from('zwei-neu') },
    ] as const;
    return { root, one, two, transactions, onRollbackFailed, changes };
  }

  it('sperrt jedes weitere Schreiben, bis das Zurücksetzen gelungen ist', async () => {
    const { one, two, transactions, onRollbackFailed, changes } = await twoVaults();
    // The second file cannot be installed and the installed first one cannot be put back.
    faults.push({
      op: 'rename:dest',
      match: /vaults[\\/](one|two)\.vaulta$/u,
      code: 'EPERM',
      skip: 1,
    });

    await expect(transactions.execute(changes)).rejects.toMatchObject({ code: 'CORRUPT_DATA' });

    expect(onRollbackFailed).toHaveBeenCalledWith(false);
    expect(transactions.isRecoveryRequired()).toBe(true);
    faults.length = 0;
    const guarded = new AtomicFileWriter({}, transactions);
    await expect(guarded.writeFile(one, Buffer.from('später'))).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('unterbrochene Dateiänderung') as unknown,
    });
    await expect(guarded.recoverPreviousIfTargetMissing(two)).resolves.toBe(false);

    await transactions.completePendingRecovery();

    expect(transactions.isRecoveryRequired()).toBe(false);
    await expect(readFile(one, 'utf8')).resolves.toBe('eins-alt');
    await expect(readFile(two, 'utf8')).resolves.toBe('zwei-alt');
    await guarded.writeFile(one, Buffer.from('später'));
    await expect(readFile(one, 'utf8')).resolves.toBe('später');
  });

  it('nennt Sperre und Abhilfe in der Sprache, die beim Fehlschlag gilt', async () => {
    const { one, transactions, changes } = await twoVaults();
    faults.push({
      op: 'rename:dest',
      match: /vaults[\\/](one|two)\.vaulta$/u,
      code: 'EPERM',
      skip: 1,
    });
    setLanguage('en');

    await expect(transactions.execute(changes)).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'The file transaction failed and could not be fully undone.',
      action:
        'Kryptris has been locked. Close programs that lock Kryptris files (for example a virus scanner or OneDrive), then unlock Kryptris again.',
    });
    faults.length = 0;
    const guarded = new AtomicFileWriter({}, transactions);
    await expect(guarded.writeFile(one, Buffer.from('later'))).rejects.toMatchObject({
      code: 'CONFLICT',
      message:
        'Kryptris must complete an interrupted file change before the vault can be opened or changed again.',
      action:
        'Close programs that lock Kryptris files (for example a virus scanner or OneDrive) and try again.',
    });
    setLanguage('de');
    await expect(guarded.writeFile(one, Buffer.from('später'))).rejects.toMatchObject({
      message:
        'Kryptris muss eine unterbrochene Dateiänderung abschließen, bevor der Tresor wieder geöffnet oder geändert werden kann.',
      action:
        'Schließe Programme, die Kryptris-Dateien sperren (z. B. Virenscanner, OneDrive), und versuche es erneut.',
    });
    await transactions.completePendingRecovery();
  });

  it('meldet den ursprünglichen Fehler, wenn der sofortige zweite Versuch alles zurücksetzt', async () => {
    const { one, two, transactions, onRollbackFailed, changes } = await twoVaults();
    // Install of the second file and the first rollback attempt fail; the retry gets through.
    faults.push({
      op: 'rename:dest',
      match: /vaults[\\/](one|two)\.vaulta$/u,
      code: 'EBUSY',
      skip: 1,
      times: 3,
    });

    await expect(transactions.execute(changes)).rejects.toMatchObject({ code: 'EBUSY' });

    expect(onRollbackFailed).toHaveBeenCalledWith(true);
    expect(transactions.isRecoveryRequired()).toBe(false);
    await expect(readFile(one, 'utf8')).resolves.toBe('eins-alt');
    await expect(readFile(two, 'utf8')).resolves.toBe('zwei-alt');
  });

  it('schließt eine noch gesperrte Änderung nicht ab und meldet, was zu tun ist', async () => {
    const { transactions, changes } = await twoVaults();
    faults.push({
      op: 'rename:dest',
      match: /vaults[\\/](one|two)\.vaulta$/u,
      code: 'EPERM',
      skip: 1,
    });
    await expect(transactions.execute(changes)).rejects.toMatchObject({ code: 'CORRUPT_DATA' });

    await expect(transactions.completePendingRecovery()).rejects.toMatchObject({
      code: 'CONFLICT',
      action:
        'Schließe Programme, die Kryptris-Dateien sperren (z. B. Virenscanner, OneDrive), und versuche es erneut.',
    });
    expect(transactions.isRecoveryRequired()).toBe(true);
  });
});
