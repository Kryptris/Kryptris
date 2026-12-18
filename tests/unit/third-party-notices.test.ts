import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const GENERATOR = path.resolve('scripts/generate-third-party-notices.mjs');
const SHIPPED_PACKAGES = path.resolve('scripts/shipped-packages.mjs');
const CARGO_PACKAGES = path.resolve('scripts/cargo-packages.mjs');
const NOTICES = readFileSync('THIRD_PARTY_NOTICES.txt', 'utf8');

/** The name@version lines of the ÜBERSICHT section. */
function overview(notices: string): string[] {
  const lines = notices.split('\n');
  const start = lines.findIndex((line) => line.startsWith('ÜBERSICHT ('));
  const end = lines.indexOf('', start);
  return lines.slice(start + 2, end).map((line) => line.split(/\s+/u)[0] ?? '');
}

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('THIRD_PARTY_NOTICES.txt', () => {
  it('ist aktuell und listet jedes ausgelieferte Paket und jede Crate des nativen Moduls', () => {
    // vitest runs with NODE_ENV=test; the notices must still model the production bundle. Since
    // stage 7-4 the package carries resources/native/, so the notices include the native module
    // (cargo metadata needs the pinned Rust toolchain).
    const result = spawnSync(process.execPath, [GENERATOR, '--include-native', '--check'], {
      encoding: 'utf8',
      env: { ...process.env, NODE_ENV: 'test' },
    });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    const listed = overview(NOTICES);
    expect(result.stdout).toBe(`Drittanbieter-Hinweise aktuell: ${listed.length} Pakete.\n`);

    const shipped = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const { shippedPackages } = await import(${JSON.stringify(pathToFileURL(SHIPPED_PACKAGES).href)});
         console.log(JSON.stringify([...(await shippedPackages(process.cwd())).keys()]));`,
      ],
      { encoding: 'utf8' },
    );
    expect(shipped.status).toBe(0);
    const crates = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const { cargoPackages } = await import(${JSON.stringify(pathToFileURL(CARGO_PACKAGES).href)});
         console.log(JSON.stringify([...cargoPackages('native').keys()]));`,
      ],
      { encoding: 'utf8' },
    );
    expect(crates.status).toBe(0);
    const std = (
      JSON.parse(readFileSync('native/rust-std-licenses.json', 'utf8')) as {
        packages: Array<{ name: string; version: string }>;
      }
    ).packages.map((pkg) => `${pkg.name}@${pkg.version}`);
    expect(listed.sort()).toEqual(
      [
        ...(JSON.parse(shipped.stdout) as string[]),
        ...(JSON.parse(crates.stdout) as string[]),
        ...std,
      ].sort(),
    );
    expect(listed).toEqual(
      expect.arrayContaining(['react@19.3.1', 'zod@4.6.7', 'napi@3.8.5', 'std@0.0.0']),
    );
  }, 60_000);

  it('enthält Electron, die zxcvbn-Datenhinweise und die C-Kopfkommentare von hash-wasm', () => {
    expect(NOTICES).toContain('ELECTRON UND CHROMIUM');
    expect(NOTICES).toContain('LICENSES.chromium.html');
    expect(NOTICES).toContain('Creative Commons Attribution 4.0 International (CC BY 4.0)');
    expect(NOTICES).toContain("Mark Burnett's ten million passwords release");
    expect(NOTICES).toContain('ODC-BY (Open Data Commons Attribution License)');
    expect(NOTICES).toContain('Copyright (c) 2012-2016 Dan Wheeler and Dropbox, Inc.');
    expect(NOTICES).toContain('Copyright 2009 The Go Authors.');
    const sources = readdirSync('node_modules/hash-wasm/src').filter((file) => file.endsWith('.c'));
    expect(sources.length).toBeGreaterThan(0);
    for (const file of sources) expect(NOTICES).toContain(`src/${file} (Kopfkommentar)`);
    expect(NOTICES).not.toMatch(/\r|\/home\/|\\Users\\|node_modules\/\.pnpm/u);
  });

  it('schlägt bei einer veralteten Datei fehl', async () => {
    // An edited copy, checked from the repo root so pnpm reads the real install on every platform.
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-notices-'));
    directories.push(dir);
    const stale = path.join(dir, 'THIRD_PARTY_NOTICES.txt');
    await writeFile(stale, NOTICES.replace(/^zod@\S+.*\n/mu, ''));
    const result = spawnSync(
      process.execPath,
      [GENERATOR, '--include-native', '--check', `--file=${stale}`],
      { encoding: 'utf8' },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'THIRD_PARTY_NOTICES.txt ist veraltet. Neu erzeugen mit: node scripts/generate-third-party-notices.mjs --include-native',
    );
  }, 60_000);
});
