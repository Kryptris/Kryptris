import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const CHECK_LICENSES = path.resolve('scripts/check-licenses.mjs');
const SHIPPED_PACKAGES = path.resolve('scripts/shipped-packages.mjs');
const LICENSE_EXPRESSION = path.resolve('scripts/license-expression.mjs');
const CARGO_PACKAGES = path.resolve('scripts/cargo-packages.mjs');
const STD_SUPPLEMENT = 'native/rust-std-licenses.json';
const COMPILER_BUILTINS = 'MIT AND Apache-2.0 WITH LLVM-exception AND (MIT OR Apache-2.0)';

/** Runs an ES module snippet that imports a script by URL and prints JSON. */
function evaluate<T>(script: string, code: string): T {
  const result = spawnSync(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      `const m = await import(${JSON.stringify(pathToFileURL(script).href)});\n${code}`,
    ],
    { encoding: 'utf8' },
  );
  expect(result.stderr).toBe('');
  return JSON.parse(result.stdout) as T;
}

interface StdSupplement {
  toolchain: string;
  targets: string[];
  packages: { name: string; version: string; license: string; texts: { id: string }[] }[];
  texts: Record<string, unknown>;
}

/** A project folder with a GPL package.json and a copy of native/ that the test may change. */
async function projectWith(
  change: (std: StdSupplement, toolchain: string) => [StdSupplement, string],
): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-licenses-'));
  directories.push(dir);
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ license: 'GPL-3.0-or-later' }));
  await mkdir(path.join(dir, 'native'));
  const [std, toolchain] = change(
    JSON.parse(readFileSync(STD_SUPPLEMENT, 'utf8')) as StdSupplement,
    readFileSync('native/rust-toolchain.toml', 'utf8'),
  );
  await writeFile(path.join(dir, STD_SUPPLEMENT), JSON.stringify(std));
  await writeFile(path.join(dir, 'native', 'rust-toolchain.toml'), toolchain);
  return dir;
}

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('check-licenses.mjs', () => {
  it('prüft das ausgelieferte Paketset einschließlich der gebündelten Oberflächenpakete', () => {
    const shipped = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const { shippedPackages } = await import(${JSON.stringify(pathToFileURL(SHIPPED_PACKAGES).href)});
         const set = await shippedPackages(process.cwd());
         console.log(JSON.stringify({ size: set.size, names: [...set.values()].map((p) => p.name) }));`,
      ],
      { encoding: 'utf8' },
    );
    expect(shipped.status).toBe(0);
    const { size, names } = JSON.parse(shipped.stdout) as { size: number; names: string[] };
    // Bundled by vite only, no longer in the production closure.
    expect(names).toEqual(
      expect.arrayContaining(['react', 'react-dom', 'lucide-react', '@simplewebauthn/browser']),
    );

    const result = spawnSync(process.execPath, [CHECK_LICENSES], { encoding: 'utf8' });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Lizenz-Allowlist bestanden: ${size} ausgelieferte Pakete`);
  }, 60_000);

  it('verlangt GPL-3.0-or-later als Lizenz von Kryptris', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-licenses-'));
    directories.push(dir);
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ license: 'MIT' }));
    const result = spawnSync(process.execPath, [CHECK_LICENSES], { cwd: dir, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('package.json muss die Lizenz GPL-3.0-or-later tragen.');
  });

  it('wertet SPDX-Ausdrücke streng aus: OR und "/" ja, AND, WITH und Unklares nie', () => {
    const cases: [string, string | null][] = [
      // Success criteria of stage 7-3.
      ['GPL-2.0 OR LGPL-2.1', null],
      ['MIT AND GPL-3.0-only', null],
      ['MIT OR Apache-2.0', 'MIT'],
      ['Unlicense OR MIT', 'MIT'],
      ['MIT/Apache-2.0', 'MIT'],
      // Further rules.
      ['MIT', 'MIT'],
      ['Apache-2.0 OR MIT', 'Apache-2.0'],
      ['GPL-3.0-only OR ISC', 'ISC'],
      ['Apache-2.0/ISC/MIT', 'Apache-2.0'],
      ['MIT / Apache-2.0', 'MIT'],
      ['  MIT\tOR\nApache-2.0  ', 'MIT'],
      ['MIT/Apache-2.0 OR Zlib', 'MIT'],
      ['MIT OR Apache-2.0 AND GPL-3.0-only', null],
      ['MIT AND Apache-2.0', null],
      ['Apache-2.0 WITH LLVM-exception', null],
      ['Apache-2.0 WITH LLVM-exception OR MIT', null],
      ['(MIT OR Apache-2.0)', null],
      ['(MIT OR Apache-2.0) AND Unicode-3.0', null],
      ['MIT or Apache-2.0', null],
      ['mit', null],
      ['MIT+', null],
      ['GPL-2.0+ OR MIT', null],
      ['MIT OR', null],
      ['OR MIT', null],
      ['MIT OR OR Apache-2.0', null],
      ['MIT OR OR', null],
      ['MIT OR OR OR GPL-2.0', null],
      ['MIT OR AND', null],
      ['AND OR MIT', null],
      ['MIT OR WITH', null],
      ['MIT OR with', null],
      ['MIT/AND', null],
      ['MIT//Apache-2.0', null],
      ['MIT/', null],
      ['', null],
      ['LicenseRef-MIT', null],
      [COMPILER_BUILTINS, null],
    ];
    const results = evaluate<(string | null)[]>(
      LICENSE_EXPRESSION,
      `const allowed = new Set(['0BSD', 'Apache-2.0', 'BSD-3-Clause', 'ISC', 'MIT']);
       console.log(JSON.stringify(${JSON.stringify(cases.map(([expression]) => expression))}
         .map((expression) => m.chooseLicense(expression, allowed))));`,
    );
    expect(results).toEqual(cases.map(([, expected]) => expected));
    const nonStrings = evaluate<(string | null)[]>(
      LICENSE_EXPRESSION,
      `const allowed = new Set(['MIT']);
       console.log(JSON.stringify([undefined, null, { type: 'MIT' }, ['MIT']]
         .map((value) => m.chooseLicense(value, allowed))));`,
    );
    expect(nonStrings).toEqual([null, null, null, null]);
  });

  it('lässt compiler_builtins nur über seinen geprüften Ausnahmeeintrag zu', () => {
    const results = evaluate<unknown[]>(
      LICENSE_EXPRESSION,
      `const allowed = new Set(['Apache-2.0', 'MIT']);
       const expression = ${JSON.stringify(COMPILER_BUILTINS)};
       console.log(JSON.stringify([
         m.packageLicense('compiler_builtins', expression, allowed)?.license ?? null,
         m.packageLicense('core', expression, allowed),
         m.packageLicense('compiler_builtins', 'MIT AND Apache-2.0 WITH LLVM-exception', allowed),
         m.packageLicense('compiler_builtins', 'GPL-3.0-only', allowed),
         m.packageLicense('compiler_builtins', 'MIT OR Apache-2.0', allowed)?.license ?? null,
         [...m.LICENSE_EXCEPTIONS.keys()],
       ]));`,
    );
    expect(results).toEqual([COMPILER_BUILTINS, null, null, null, 'MIT', ['compiler_builtins']]);
  });

  it('prüft die Ergänzung zur Rust-Standardbibliothek gegen die Allowlist', () => {
    const std = JSON.parse(readFileSync(STD_SUPPLEMENT, 'utf8')) as StdSupplement;
    const names = std.packages.map((pkg) => pkg.name);
    expect(names).toEqual(expect.arrayContaining(['core', 'alloc', 'std', 'compiler_builtins']));
    expect(std.packages.find((pkg) => pkg.name === 'compiler_builtins')?.license).toBe(
      COMPILER_BUILTINS,
    );
    // Only crates that rust-std ships for the msvc targets: no other platform's crates.
    expect(names).not.toEqual(expect.arrayContaining(['libc']));
    expect(names.filter((name) => /^(?:libc|wasi|hermit-abi|r-efi|dlmalloc)/u.test(name))).toEqual(
      [],
    );
    for (const pkg of std.packages) {
      expect(pkg.texts.length, pkg.name).toBeGreaterThan(0);
      for (const { id } of pkg.texts) expect(std.texts[id], `${pkg.name} ${id}`).toBeDefined();
    }
  });

  it('schlägt fehl, wenn die Toolchain neu gepinnt, die Ergänzung aber nicht neu erzeugt ist', async () => {
    const pinned = await projectWith((std, toolchain) => [
      std,
      toolchain.replace(/^channel = "[^"]+"$/mu, 'channel = "1.101.0"'),
    ]);
    const result = spawnSync(process.execPath, [CHECK_LICENSES], { cwd: pinned, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('native/rust-toolchain.toml pinnt Rust 1.101.0');
    expect(result.stderr).toContain('Neu erzeugen mit: node scripts/rust-std-notices.mjs');

    const targets = await projectWith((std, toolchain) => [
      std,
      toolchain.replace(/, "aarch64-pc-windows-msvc"/u, ''),
    ]);
    const missing = spawnSync(process.execPath, [CHECK_LICENSES], {
      cwd: targets,
      encoding: 'utf8',
    });
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('(x86_64-pc-windows-msvc), native/rust-std-licenses.json');
  });

  it('lehnt eine Ausnahme-Lizenz an einem anderen Crate der Standardbibliothek ab', async () => {
    const dir = await projectWith((std, toolchain) => [
      {
        ...std,
        packages: std.packages.map((pkg) =>
          pkg.name === 'core' ? { ...pkg, license: COMPILER_BUILTINS } : pkg,
        ),
      },
      toolchain,
    ]);
    const result = spawnSync(process.execPath, [CHECK_LICENSES], { cwd: dir, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('core@0.0.0 (Rust-Standardbibliothek)');
    expect(result.stderr).not.toContain('compiler_builtins');
  });

  it('zählt nur normal gelinkte Rust-Crates von crates.io', async () => {
    const registry = 'registry+https://github.com/rust-lang/crates.io-index';
    const pkg = (name: string, kind = 'lib', source: string | null = registry) => ({
      id: `${name} 1.0.0`,
      name,
      version: '1.0.0',
      license: 'MIT',
      source,
      repository: null,
      manifest_path: `/registry/${name}/Cargo.toml`,
      targets: [{ kind: [kind] }],
    });
    const edge = (name: string, kind: string | null) => ({
      pkg: `${name} 1.0.0`,
      dep_kinds: [{ kind, target: null }],
    });
    const metadata = {
      workspace_members: ['own 1.0.0'],
      packages: [
        pkg('own', 'cdylib', null),
        pkg('linked'),
        pkg('transitive'),
        pkg('macro', 'proc-macro'),
        pkg('macro-dep'),
        pkg('builder'),
        pkg('tester'),
      ],
      resolve: {
        nodes: [
          {
            id: 'own 1.0.0',
            deps: [
              edge('linked', null),
              edge('macro', null),
              edge('builder', 'build'),
              edge('tester', 'dev'),
            ],
          },
          { id: 'linked 1.0.0', deps: [edge('transitive', null)] },
          { id: 'transitive 1.0.0', deps: [] },
          { id: 'macro 1.0.0', deps: [edge('macro-dep', null)] },
          { id: 'macro-dep 1.0.0', deps: [] },
          { id: 'builder 1.0.0', deps: [] },
          { id: 'tester 1.0.0', deps: [] },
        ],
      },
    };
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-cargo-'));
    directories.push(dir);
    const file = path.join(dir, 'metadata.json');
    await writeFile(file, JSON.stringify(metadata));
    const names = evaluate<string[]>(
      CARGO_PACKAGES,
      `const { readFileSync } = await import('node:fs');
       const metadata = JSON.parse(readFileSync(${JSON.stringify(file)}, 'utf8'));
       console.log(JSON.stringify(m.linkedPackages(metadata).map((p) => p.name).sort()));`,
    );
    expect(names).toEqual(['linked', 'transitive']);

    // A git or path dependency fails instead of being counted.
    const gitMetadata = {
      ...metadata,
      packages: metadata.packages.map((entry) =>
        entry.name === 'transitive' ? { ...entry, source: 'git+https://example.invalid/x' } : entry,
      ),
    };
    await writeFile(file, JSON.stringify(gitMetadata));
    const result = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const m = await import(${JSON.stringify(pathToFileURL(CARGO_PACKAGES).href)});
         const { readFileSync } = await import('node:fs');
         m.linkedPackages(JSON.parse(readFileSync(${JSON.stringify(file)}, 'utf8')));`,
      ],
      { encoding: 'utf8' },
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('transitive@1.0.0 stammt nicht von crates.io');
  });
});
