import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const CHECK_ASAR = path.resolve('scripts/check-asar.cjs');

interface AsarNode {
  files: Record<string, AsarNode | { size: number; offset: string }>;
}

/** Writes an asar archive: size pickle, header pickle (JSON string), then the file contents. */
async function writeAsar(file: string, contents: Record<string, string>): Promise<void> {
  const root: AsarNode = { files: {} };
  const data: Buffer[] = [];
  let offset = 0;
  for (const [entry, text] of Object.entries(contents)) {
    const parts = entry.split('/');
    let node = root;
    for (const part of parts.slice(0, -1)) {
      node = (node.files[part] ??= { files: {} }) as AsarNode;
    }
    const buffer = Buffer.from(text);
    node.files[parts.at(-1)!] = { size: buffer.length, offset: String(offset) };
    data.push(buffer);
    offset += buffer.length;
  }
  const json = Buffer.from(JSON.stringify(root));
  const padded = Buffer.alloc(Math.ceil(json.length / 4) * 4);
  json.copy(padded);
  const headerPickle = Buffer.alloc(8 + padded.length);
  headerPickle.writeUInt32LE(4 + padded.length, 0);
  headerPickle.writeUInt32LE(json.length, 4);
  padded.copy(headerPickle, 8);
  const sizePickle = Buffer.alloc(8);
  sizePickle.writeUInt32LE(4, 0);
  sizePickle.writeUInt32LE(headerPickle.length, 4);
  await writeFile(file, Buffer.concat([sizePickle, headerPickle, ...data]));
}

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

async function checkAsar(contents: Record<string, string>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-asar-'));
  directories.push(dir);
  const file = path.join(dir, 'app.asar');
  await writeAsar(file, contents);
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
});
