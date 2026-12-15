import { mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:fs/promises', async (importOriginal) =>
  (await import('./fs-faults')).wrapFsPromises(await importOriginal<object>()),
);

import { AtomicFileWriter } from '../../src/main/storage/atomic-file';
import { setTransientRetryPolicy } from '../../src/main/storage/fs-retry';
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
