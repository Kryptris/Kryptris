import { spawnSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { writeAsar } from './asar-fixture';

const CHECK_SHIPPED_NOTICES = path.resolve('scripts/check-shipped-notices.mjs');

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

const manifest = (name: string, version: string) => JSON.stringify({ name, version });

/** A program folder as electron-builder lays it out, with zod and qrcode packed in app.asar. */
async function programFolder(
  change: (dir: string) => Promise<void> = async () => {},
  packed: Record<string, string> = {},
): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-notices-app-'));
  directories.push(dir);
  await copyFile('LICENSE', path.join(dir, 'LICENSE.txt'));
  await copyFile('THIRD_PARTY_NOTICES.txt', path.join(dir, 'THIRD_PARTY_NOTICES.txt'));
  await writeFile(path.join(dir, 'LICENSE.electron.txt'), 'MIT');
  await writeFile(path.join(dir, 'LICENSES.chromium.html'), '<!doctype html>');
  await mkdir(path.join(dir, 'resources'));
  await writeAsar(path.join(dir, 'resources', 'app.asar'), {
    'package.json': manifest('kryptris', '2.0.0'),
    'dist/main/main/index.js': 'main',
    'node_modules/zod/package.json': manifest('zod', '4.6.7'),
    'node_modules/zod/v4/package.json': JSON.stringify({ type: 'module' }),
    'node_modules/qrcode/package.json': manifest('qrcode', '1.5.4'),
    'node_modules/qrcode/node_modules/pngjs/package.json': manifest('pngjs', '5.0.0'),
    ...packed,
  });
  await change(dir);
  return dir;
}

function check(dir: string, notices?: string) {
  const args = notices === undefined ? [dir] : [dir, notices];
  return spawnSync(process.execPath, [CHECK_SHIPPED_NOTICES, ...args], { encoding: 'utf8' });
}

describe('check-shipped-notices.mjs', () => {
  it('lässt einen vollständigen Programmordner durch', async () => {
    const result = check(await programFolder());
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(
      /Hinweise vollständig: .* \(3 Pakete in app\.asar, \d+ gebündelt/u,
    );
  }, 60_000);

  it('verlangt den GPL-3.0-Originaltext und alle Lizenzdateien neben der EXE', async () => {
    const result = check(
      await programFolder(async (dir) => {
        await writeFile(path.join(dir, 'LICENSE.txt'), 'GPL-3.0');
        await rm(path.join(dir, 'LICENSES.chromium.html'));
      }),
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('LICENSE.txt ist nicht der GPL-3.0-Originaltext.');
    expect(result.stderr).toContain('LICENSES.chromium.html fehlt neben der EXE.');
  }, 60_000);

  it('verlangt die Hinweise des Repositorys und jedes gepackte Paket darin', async () => {
    const result = check(
      await programFolder(
        async (dir) => {
          await writeFile(path.join(dir, 'THIRD_PARTY_NOTICES.txt'), 'veraltet');
        },
        { 'node_modules/left-pad/package.json': manifest('left-pad', '1.3.0') },
      ),
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'Die mitgelieferte THIRD_PARTY_NOTICES.txt weicht von der des Repositorys ab.',
    );
    expect(result.stderr).toContain(
      'left-pad@1.3.0 liegt in app.asar, fehlt aber in den Hinweisen.',
    );
  }, 60_000);

  it('verlangt jedes von Vite gebündelte Paket in der Übersicht', async () => {
    const repository = await readFile('THIRD_PARTY_NOTICES.txt', 'utf8');
    const line = /^react@\S+ +MIT$/mu.exec(repository)?.[0];
    expect(line).toBeDefined();
    const withoutReact = repository.replace(`${line ?? ''}\n`, '');
    let notices = '';
    const result = check(
      await programFolder(async (dir) => {
        notices = path.join(dir, 'hinweise-ohne-react.txt');
        await writeFile(notices, withoutReact);
        await writeFile(path.join(dir, 'THIRD_PARTY_NOTICES.txt'), withoutReact);
      }),
      notices,
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toMatch(/react@\S+ ist gebündelt, fehlt aber in den Hinweisen\./u);
    expect(result.stderr).not.toContain('liegt in app.asar');
  }, 60_000);

  it('lehnt ein natives Modul im Paket ab, solange die Hinweise es nicht abdecken', async () => {
    const result = check(
      await programFolder(async (dir) => {
        await mkdir(path.join(dir, 'resources', 'native'));
        await writeFile(path.join(dir, 'resources', 'native', 'kryptris_native.node'), 'MZ');
      }),
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'resources/native liegt im Paket; die Prüfung braucht dann --include-native.',
    );
  }, 60_000);

  it('verlangt auch für das Browser-Relay die Hinweise des nativen Codes', async () => {
    const result = check(
      await programFolder(async (dir) => {
        await mkdir(path.join(dir, 'resources', 'browser-host'), { recursive: true });
        await writeFile(
          path.join(dir, 'resources', 'browser-host', 'kryptris-browser-host.exe'),
          'MZ',
        );
      }),
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'resources/browser-host liegt im Paket; die Prüfung braucht dann --include-native.',
    );
  }, 60_000);
});
