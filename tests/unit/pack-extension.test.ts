import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';
import yauzl from 'yauzl';

interface PackExtensionModule {
  extensionFiles(dir: string): string[];
  writeExtensionZip(dir: string, zipPath: string): Promise<string[]>;
  packExtension(dir: string, zipPath: string): Promise<string[]>;
}

const pack = (await import(
  pathToFileURL(path.resolve('scripts/pack-extension.mjs')).href
)) as PackExtensionModule;

const directories: string[] = [];
const ICON_SIZES = [16, 32, 48, 128];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function extensionFolder(): Promise<{ root: string; dir: string }> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-pack-extension-'));
  directories.push(root);
  const dir = path.join(root, 'dist-extension');
  for (const [name, text] of Object.entries({
    'sw.js': 'self;',
    'popup.html': '<!doctype html>',
    'manifest.json': '{"manifest_version":3}',
    '_locales/en/messages.json': '{}',
    'assets/popup.js': 'x;',
    'LICENSE.txt': 'GPL',
    'THIRD_PARTY_NOTICES.txt': 'zod',
  })) {
    await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await writeFile(path.join(dir, name), text);
  }
  await mkdir(path.join(dir, 'icons'));
  for (const size of ICON_SIZES) {
    const icon = `icon-${String(size)}.png`;
    await writeFile(
      path.join(dir, 'icons', icon),
      await readFile(path.join('extension/icons', icon)),
    );
  }
  return { root, dir };
}

function entries(zipPath: string): Promise<Array<{ name: string; time: number }>> {
  return new Promise((resolve, reject) => {
    yauzl.open(zipPath, { lazyEntries: true }, (error, zip) => {
      if (error !== null) {
        reject(error);
        return;
      }
      const found: Array<{ name: string; time: number }> = [];
      zip.on('entry', (entry: yauzl.Entry) => {
        found.push({ name: entry.fileName, time: entry.getLastModDate().getFullYear() });
        zip.readEntry();
      });
      zip.on('end', () => resolve(found));
      zip.on('error', reject);
      zip.readEntry();
    });
  });
}

describe('pack-extension.mjs', () => {
  it('packt die Dateien an die Wurzel, manifest.json zuerst, mit festen Zeitstempeln', async () => {
    const { root, dir } = await extensionFolder();
    const first = path.join(root, 'a.zip');
    const second = path.join(root, 'b.zip');
    const files = await pack.writeExtensionZip(dir, first);
    expect(files).toEqual([
      'manifest.json',
      'LICENSE.txt',
      'THIRD_PARTY_NOTICES.txt',
      '_locales/en/messages.json',
      'assets/popup.js',
      'icons/icon-128.png',
      'icons/icon-16.png',
      'icons/icon-32.png',
      'icons/icon-48.png',
      'popup.html',
      'sw.js',
    ]);
    expect(await entries(first)).toEqual(files.map((name) => ({ name, time: 1980 })));
    await pack.writeExtensionZip(dir, second);
    // Same build, same bytes.
    expect(await readFile(second)).toEqual(await readFile(first));
    // Never overwrites an existing ZIP.
    await expect(pack.writeExtensionZip(dir, first)).rejects.toMatchObject({ code: 'EEXIST' });
  });

  it('lehnt einen Ordner ab, den check-extension.mjs für die Release-Variante ablehnt', async () => {
    const { root, dir } = await extensionFolder();
    await expect(pack.packExtension(dir, path.join(root, 'c.zip'))).rejects.toThrow(dir);
    await expect(readFile(path.join(root, 'c.zip'))).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('die gebaute Erweiterung trägt die Symbole, LICENSE.txt und die Hinweise zu jedem gebündelten Paket', async () => {
    const { build } = await import('vite');
    const { packagesOfBundle } = (await import(
      pathToFileURL(path.resolve('scripts/shipped-packages.mjs')).href
    )) as {
      packagesOfBundle: (bundle: object, root: string) => Array<{ name: string; version: string }>;
    };
    const bundled: string[] = [];
    const emitted: Record<string, string> = {};
    const bytes: Record<string, Buffer> = {};
    await build({
      configFile: path.resolve('vite.extension.config.ts'),
      logLevel: 'error',
      plugins: [
        {
          name: 'record',
          generateBundle(_options, bundle) {
            for (const pkg of packagesOfBundle(bundle, process.cwd())) bundled.push(pkg.name);
            for (const [name, item] of Object.entries(bundle)) {
              if (item.type === 'asset') {
                emitted[name] = String(item.source);
                bytes[name] = Buffer.from(item.source);
              }
            }
          },
        },
      ],
      build: { write: false },
    });
    expect(bundled).toContain('zod');
    // The icons travel as bytes, not as text.
    for (const size of ICON_SIZES) {
      const icon = `icons/icon-${String(size)}.png`;
      expect(bytes[icon], icon).toEqual(await readFile(path.join('extension', icon)));
    }
    expect(emitted['LICENSE.txt']).toBe(await readFile('LICENSE', 'utf8'));
    const notices = await readFile('THIRD_PARTY_NOTICES.txt', 'utf8');
    expect(emitted['THIRD_PARTY_NOTICES.txt']).toBe(notices);
    const sections = notices.split(/\r?\n/u);
    for (const name of new Set(bundled)) {
      expect(sections.some((line) => line.startsWith(`${name}@`) && !line.includes(' '))).toBe(
        true,
      );
    }
  }, 120_000);
});
