import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const require = createRequire(import.meta.url);
const CHECK_FUSES = path.resolve('scripts/check-fuses.cjs');
/** The sentinel @electron/fuses searches for; the wire follows it: version, length, one byte each. */
const SENTINEL = 'dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX';
const ON = '1'.charCodeAt(0);
const OFF = '0'.charCodeAt(0);
/** Electron 45.8.0 ships this wire: 9 fuses, version 1 (read from the Linux binary). */
const ELECTRON_45_DEFAULTS = [ON, OFF, ON, ON, OFF, OFF, OFF, ON, ON];
/** What a release binary must carry after scripts/after-pack.cjs. */
const RELEASE = [OFF, ON, OFF, OFF, ON, ON, OFF, OFF, ON];

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function fixture(fuses: number[], length = fuses.length): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-fuses-'));
  directories.push(dir);
  const executable = path.join(dir, 'Kryptris.exe');
  await writeFile(
    executable,
    Buffer.concat([
      Buffer.from('MZ synthetic binary '),
      Buffer.from(SENTINEL),
      Buffer.from([1, length, ...fuses]),
      Buffer.from(' tail'),
    ]),
  );
  return executable;
}

function checkFuses(executable: string) {
  return spawnSync(process.execPath, [CHECK_FUSES, executable], { encoding: 'utf8' });
}

describe('check-fuses.cjs', () => {
  it('akzeptiert genau die neun Fuses des Release-Builds', async () => {
    const result = checkFuses(await fixture(RELEASE));
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it.each(RELEASE.map((_, index) => index))('lehnt eine abweichende Fuse %i ab', async (index) => {
    const fuses = [...RELEASE];
    fuses[index] = fuses[index] === ON ? OFF : ON;
    const result = checkFuses(await fixture(fuses));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('nicht wie erwartet gesetzt');
  });

  it('lehnt eine Fuse-Leitung mit einer zusätzlichen, ungeprüften Fuse ab', async () => {
    const result = checkFuses(await fixture([...RELEASE, ON]));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('10 Fuses, erwartet sind genau 9');
  });

  it('lehnt eine zu kurze Fuse-Leitung ab', async () => {
    const result = checkFuses(await fixture(RELEASE.slice(0, 8)));
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('8 Fuses, erwartet sind genau 9');
  });

  it('nennt Kryptris.exe, wenn keine Datei übergeben wird', () => {
    const result = spawnSync(process.execPath, [CHECK_FUSES], { encoding: 'utf8' });
    expect(result.status).not.toBe(0);
    expect(result.stderr).toContain('Mindestens eine Kryptris.exe ist erforderlich.');
  });
});

describe('after-pack.cjs', () => {
  it('setzt alle neun Fuses so, wie check-fuses.cjs sie verlangt', async () => {
    const executable = await fixture(ELECTRON_45_DEFAULTS);
    const hardenElectron = require('../../scripts/after-pack.cjs') as (
      context: unknown,
    ) => Promise<void>;
    await hardenElectron({
      electronPlatformName: 'win32',
      appOutDir: path.dirname(executable),
      packager: { appInfo: { productFilename: 'Kryptris' } },
    });

    const wire = (await readFile(executable)).subarray(
      Buffer.byteLength('MZ synthetic binary ') + SENTINEL.length + 2,
    );
    expect([...wire.subarray(0, 9)]).toEqual(RELEASE);
    expect(checkFuses(executable).status).toBe(0);
  });

  it('bricht ab, wenn die Fuse-Leitung mehr Fuses hat, als es setzt', async () => {
    const executable = await fixture([...ELECTRON_45_DEFAULTS, ON]);
    const hardenElectron = require('../../scripts/after-pack.cjs') as (
      context: unknown,
    ) => Promise<void>;
    await expect(
      hardenElectron({
        electronPlatformName: 'win32',
        appOutDir: path.dirname(executable),
        packager: { appInfo: { productFilename: 'Kryptris' } },
      }),
    ).rejects.toThrow(/strictlyRequireAllFuses/u);
  });
});
