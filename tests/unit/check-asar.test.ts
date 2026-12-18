import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { writeAsar } from './asar-fixture';

const CHECK_ASAR = path.resolve('scripts/check-asar.cjs');

const manifest = (name: string, version: string, extra: object = {}) =>
  JSON.stringify({ name, version, ...extra });

/** A slim archive as the release build packs it. */
function releaseContents(): Record<string, string> {
  return {
    'package.json': manifest('kryptris', '2.0.0', {
      dependencies: { zod: '4.6.7', '@zxcvbn-ts/core': '4.3.0' },
    }),
    'dist/main/main/index.js': 'main',
    'dist/main/preload/index.js': 'preload',
    'dist/main/main/security/argon2-worker.cjs': 'worker',
    'dist/renderer/index.html': '<!doctype html>',
    'dist/renderer/assets/index.js': 'renderer',
    'node_modules/zod/package.json': manifest('zod', '4.6.7'),
    'node_modules/zod/LICENSE': 'MIT',
    'node_modules/zod/index.js': 'zod',
    'node_modules/@zxcvbn-ts/core/package.json': manifest('@zxcvbn-ts/core', '4.3.0'),
    'node_modules/@zxcvbn-ts/core/dist/index.js': 'core',
    'node_modules/@zxcvbn-ts/core/README.md': 'readme',
  };
}

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** resources/native/ as build.extraResources fills it; null leaves the folder out. */
const NATIVE_MODULE: Record<string, string> = { 'kryptris_native.node': 'MZ module' };

async function checkAsar(
  contents: Record<string, string>,
  native: Record<string, string> | null = NATIVE_MODULE,
) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-asar-'));
  directories.push(dir);
  const file = path.join(dir, 'app.asar');
  await writeAsar(file, contents);
  if (native !== null) {
    await mkdir(path.join(dir, 'native'));
    for (const [name, body] of Object.entries(native)) {
      await writeFile(path.join(dir, 'native', name), body);
    }
  }
  return spawnSync(process.execPath, [CHECK_ASAR, file], { encoding: 'utf8' });
}

describe('check-asar.cjs', () => {
  it('akzeptiert ein schlankes Archiv; @zxcvbn-ts/core ist durch die Ergänzung abgedeckt', async () => {
    const result = await checkAsar(releaseContents());
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('2 Pakete');
  });

  it.each([
    'package.json',
    'dist/main/main/index.js',
    'dist/main/preload/index.js',
    'dist/main/main/security/argon2-worker.cjs',
    'dist/renderer/index.html',
  ])('lehnt ein Archiv ohne %s ab', async (required) => {
    const contents = releaseContents();
    delete contents[required];
    const result = await checkAsar(contents);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`Pflichtdatei fehlt: ${required}`);
  });

  it('lehnt ein Archiv ab, in dem eine Laufzeitabhängigkeit fehlt', async () => {
    const contents = releaseContents();
    delete contents['node_modules/zod/package.json'];
    const result = await checkAsar(contents);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Abhängigkeit fehlt: node_modules/zod');
  });

  it.each([
    'react',
    'react-dom',
    'scheduler',
    'lucide-react',
    'react-markdown',
    '@simplewebauthn/browser',
    'otpauth',
    'yauzl',
    'yazl',
  ])('lehnt das Oberflächenpaket %s ab', async (name) => {
    const result = await checkAsar({
      ...releaseContents(),
      [`node_modules/${name}/package.json`]: manifest(name, '1.0.0'),
      [`node_modules/${name}/LICENSE`]: 'MIT',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`Nur für die Oberfläche: node_modules/${name}`);
  });

  it.each([
    'dist/main/main/index.js.map',
    'node_modules/zod/index.d.ts',
    'node_modules/zod/index.d.mts',
    'node_modules/zod/src/index.ts',
    'node_modules/hash-wasm/src/argon2.c',
  ])('lehnt %s ab', async (entry) => {
    const result = await checkAsar({ ...releaseContents(), [entry]: 'source' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('1 Quell- oder Map-Datei(en)');
  });

  it('lehnt ein Paket ohne Lizenzdatei und ohne geprüfte Ergänzung ab', async () => {
    const result = await checkAsar({
      ...releaseContents(),
      'node_modules/@zxcvbn-ts/core/package.json': manifest('@zxcvbn-ts/core', '4.4.0'),
      'node_modules/papaparse/package.json': manifest('papaparse', '5.5.4'),
      'node_modules/papaparse/LICENSE.md': 'MIT',
      'node_modules/papaparse/node_modules/nested/package.json': manifest('nested', '1.0.0'),
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Keine Lizenzdatei und keine Ergänzung: @zxcvbn-ts/core@4.4.0');
    expect(result.stderr).toContain('Keine Lizenzdatei und keine Ergänzung: nested@1.0.0');
    expect(result.stderr).not.toContain('papaparse');
  });

  it('erkennt NOTICE- und THIRD_PARTY_LICENSES-Dateien als Lizenzhinweise', async () => {
    const result = await checkAsar({
      ...releaseContents(),
      'node_modules/@zxcvbn-ts/language-de/package.json': manifest(
        '@zxcvbn-ts/language-de',
        '4.1.2',
      ),
      'node_modules/@zxcvbn-ts/language-de/NOTICE.md': 'notice',
      'node_modules/@zxcvbn-ts/language-de/THIRD_PARTY_LICENSES.md': 'licences',
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('verlangt das native Modul neben app.asar (Stufe 7-4)', async () => {
    for (const native of [null, {}]) {
      const result = await checkAsar(releaseContents(), native);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain('Natives Modul fehlt: resources/native/kryptris_native.node');
    }
  });

  it('lehnt weitere Dateien in resources/native und ein Modul ohne PE-Kopf ab', async () => {
    const extra = await checkAsar(releaseContents(), {
      ...NATIVE_MODULE,
      'kryptris_native.pdb': 'symbols',
    });
    expect(extra.status).toBe(1);
    expect(extra.stderr).toContain('Unerwartete Datei in resources/native: kryptris_native.pdb');
    const text = await checkAsar(releaseContents(), { 'kryptris_native.node': 'text' });
    expect(text.status).toBe(1);
    expect(text.stderr).toContain('resources/native/kryptris_native.node ist keine Windows-DLL.');
  });

  it('lehnt ein Node-API-Modul in app.asar ab', async () => {
    const result = await checkAsar({
      ...releaseContents(),
      'dist/main/native/kryptris_native.node': 'MZ',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'Node-API-Modul in app.asar: dist/main/native/kryptris_native.node',
    );
  });
});
