import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, mkdir, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';

import { ESLint, Linter } from 'eslint';
import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';

import { writeAsar } from './asar-fixture';

type Features = Record<string, string | boolean>;
type LintConfig = { rules?: Record<string, Linter.RuleEntry> };
interface WriteFeaturesModule {
  BUILD_VARIANTS: string[];
  featuresFor(variant?: string): Features;
  renderFeatures(variant: string): string;
  renderE2EAdapters(variant: string): string;
  renderBrowserHost(variant: string, distDir?: string): string;
}

const WRITE_FEATURES = path.resolve('scripts/write-features.mjs');
const CHECK_BUILD_VARIANT = path.resolve('scripts/check-build-variant.cjs');
const MARKER = 'KRYPTRIS_FAKE_ADAPTER_DO_NOT_SHIP';
const FLAGS = [
  'KEY_UNLOCK_AVAILABLE',
  'WINDOWS_HELLO_AVAILABLE',
  'BROWSER_BRIDGE_AVAILABLE',
  'LANGUAGE_CHOICE_AVAILABLE',
];
const IDENTITY = [
  'APP_ID',
  'PRODUCT_NAME',
  'DATA_DIR_NAME',
  'BROWSER_HOST_NAME',
  'PIPE_PREFIX',
  'HELLO_CREDENTIAL_PREFIX',
];

const generator = (await import(pathToFileURL(WRITE_FEATURES).href)) as WriteFeaturesModule;

/** The generated module as main sees it after tsc, with its re-exports stubbed. */
function evaluate(source: string): Features {
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  }).outputText;
  const exports: Features = {};
  runInNewContext(js, { exports, require: () => ({ FAKE_ADAPTER_MARKER: MARKER }) });
  return exports;
}

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function tempDir(): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-variant-'));
  directories.push(dir);
  return dir;
}

/** The compiled features file as tsc writes it into dist/main/shared. */
function compiledFeatures(variant: string): string {
  return ts.transpileModule(generator.renderFeatures(variant), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
  }).outputText;
}

async function distFolder(variant: string, extra: Record<string, string> = {}): Promise<string> {
  const dist = path.join(await tempDir(), 'dist');
  const files = {
    'main/shared/features.generated.js': compiledFeatures(variant),
    'main/main/index.js': 'main',
    'renderer/index.html': '<!doctype html>',
    ...extra,
  };
  for (const [name, text] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dist, name)), { recursive: true });
    await writeFile(path.join(dist, name), text);
  }
  return dist;
}

function checkVariant(args: string[], variant?: string) {
  const env = { ...process.env };
  if (variant === undefined) delete env.KRYPTRIS_BUILD_VARIANT;
  else env.KRYPTRIS_BUILD_VARIANT = variant;
  return spawnSync(process.execPath, [CHECK_BUILD_VARIANT, ...args], { encoding: 'utf8', env });
}

describe('write-features.mjs', () => {
  it('schaltet im Release-Build alles außer der Browser-Anbindung ein und behält die Identität von 2.0.0', () => {
    const release = generator.featuresFor();
    expect(generator.featuresFor('')).toEqual(release);
    expect(release).toEqual({
      BUILD_VARIANT: 'release',
      // All three accepted by the owner on 19 Dec 2026 (docs/acceptance.md, Stufe 7-2, Stufe 7-4
      // and the languages of the interface).
      KEY_UNLOCK_AVAILABLE: true,
      WINDOWS_HELLO_AVAILABLE: true,
      BROWSER_BRIDGE_AVAILABLE: false,
      LANGUAGE_CHOICE_AVAILABLE: true,
      APP_ID: 'de.kryptris.desktop',
      PRODUCT_NAME: 'Kryptris',
      DATA_DIR_NAME: 'Kryptris',
      BROWSER_HOST_NAME: 'org.kryptris.browser',
      PIPE_PREFIX: 'kryptris-browser-',
      HELLO_CREDENTIAL_PREFIX: 'Kryptris-',
      // ADR 0012: the store IDs come with the switch; until then the release registers nothing.
      BROWSER_EXTENSION_IDS: '',
    });
  });

  it('gibt Testbuilds alle Funktionen und eine eigene Identität', () => {
    const release = generator.featuresFor('release');
    const identities = new Set<string>();
    for (const variant of ['experimental', 'e2e-flags']) {
      const values = generator.featuresFor(variant);
      expect(values.BUILD_VARIANT).toBe(variant);
      for (const flag of FLAGS) expect(values[flag], flag).toBe(true);
      for (const key of IDENTITY) {
        expect(values[key], key).not.toBe(release[key]);
        identities.add(`${key}=${String(values[key])}`);
      }
      // NTFS compares without case: neither the old nor the release folder.
      expect(['vaulta', 'kryptris']).not.toContain(String(values.DATA_DIR_NAME).toLowerCase());
    }
    expect(identities.size).toBe(2 * IDENTITY.length);
    expect(generator.featuresFor('experimental')).toMatchObject({
      APP_ID: 'de.kryptris.desktop.experimental',
      PRODUCT_NAME: 'Kryptris Experimentell',
      DATA_DIR_NAME: 'Kryptris-Experimentell',
      BROWSER_HOST_NAME: 'org.kryptris.browser.experimental',
      PIPE_PREFIX: 'kryptris-browser-exp-',
      HELLO_CREDENTIAL_PREFIX: 'Kryptris-Experimentell-',
    });
  });

  it.each(['release', 'experimental', 'e2e-flags'])(
    'erzeugt für %s ein Modul mit genau diesen Werten',
    (variant) => {
      const source = generator.renderFeatures(variant);
      const values = evaluate(source);
      const expected: Features = { ...generator.featuresFor(variant) };
      if (variant === 'e2e-flags') expected.FAKE_ADAPTER_MARKER = MARKER;
      expect(values).toEqual(expected);
      // Only the e2e-flags build may reach the fakes.
      expect(source.includes("from '../e2e-support'")).toBe(variant === 'e2e-flags');
    },
  );

  it.each(['release', 'experimental', 'e2e-flags'])(
    'gibt main nur in e2e-flags die nachgebildete Windows-Hello-Schnittstelle (%s)',
    (variant) => {
      const source = generator.renderE2EAdapters(variant);
      const js = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
      }).outputText;
      const exports: Record<string, unknown> = {};
      const required: string[] = [];
      const fake = () => 'fake';
      const hook = () => null;
      const bridge = () => 'bridge';
      runInNewContext(js, {
        exports,
        require: (name: string) => {
          required.push(name);
          return {
            createE2EWindowsHello: fake,
            runInstallerRegistrationTest: hook,
            createE2EBrowserBridge: bridge,
          };
        },
      });
      if (variant === 'e2e-flags') {
        expect(required).toEqual([
          '../e2e-support/fake-windows-hello',
          '../e2e-support/installer-registration',
          '../e2e-support/fake-browser-bridge',
        ]);
        expect(exports.createE2EWindowsHello).toBe(fake);
        expect(exports.runInstallerRegistrationTest).toBe(hook);
        expect(exports.createE2EBrowserBridge).toBe(bridge);
      } else {
        // A type-only import: the release main requires nothing and gets no fake and no
        // installer test hook.
        expect(required).toEqual([]);
        expect(exports.createE2EWindowsHello).toBeNull();
        expect(exports.runInstallerRegistrationTest).toBeNull();
        expect(exports.createE2EBrowserBridge).toBeNull();
      }
    },
  );

  it('nennt nur gültige Erweiterungs-IDs und die Test-ID nur in e2e-flags', () => {
    for (const variant of generator.BUILD_VARIANTS) {
      const ids = String(generator.featuresFor(variant).BROWSER_EXTENSION_IDS);
      for (const id of ids === '' ? [] : ids.split(',')) expect(id).toMatch(/^[a-p]{32}$/u);
    }
    expect(generator.featuresFor('e2e-flags').BROWSER_EXTENSION_IDS).toBe(
      'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
    );
    expect(generator.featuresFor('experimental').BROWSER_EXTENSION_IDS).toBe('');
  });

  it('übernimmt den Hash des Relays nur aus einem Build derselben Variante mit Anbindung', async () => {
    const dist = await tempDir();
    const x64 = 'a'.repeat(64);
    const arm64 = 'b'.repeat(64);
    const relay = async (arch: string, variant: string, sum: string) => {
      await mkdir(path.join(dist, arch), { recursive: true });
      await writeFile(path.join(dist, arch, 'SHA256SUMS'), sum);
      await writeFile(path.join(dist, arch, 'BUILD_VARIANT'), `${variant}\n`);
    };
    const hashes = (variant: string): unknown => {
      const js = ts.transpileModule(generator.renderBrowserHost(variant, dist), {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2023 },
      }).outputText;
      const exports: Record<string, unknown> = {};
      runInNewContext(js, { exports });
      return exports.BROWSER_HOST_SHA256;
    };
    expect(hashes('experimental')).toEqual({});
    await relay('x64', 'experimental', `${x64}  kryptris-browser-host.exe\n`);
    await relay('arm64', 'experimental', `${arm64}  kryptris-browser-host.exe\n`);
    expect(hashes('experimental')).toEqual({ x64, arm64 });
    // Built for another variant (another pipe prefix), or the switch is off: nothing.
    expect(hashes('e2e-flags')).toEqual({});
    await relay('x64', 'release', `${x64}  kryptris-browser-host.exe\n`);
    expect(hashes('release')).toEqual({});
    // A malformed SHA256SUMS is no hash.
    await relay('arm64', 'experimental', `${arm64}  other.exe\n`);
    expect(hashes('experimental')).toEqual({});
  });

  it('bricht bei einer unbekannten Variante und bei e2e-flags außerhalb des eigenen Builds ab', async () => {
    const file = path.resolve('src/shared/features.generated.ts');
    const before = await readFile(file, 'utf8');
    expect(() => generator.featuresFor('Release')).toThrow('Unbekannte KRYPTRIS_BUILD_VARIANT');
    const result = spawnSync(process.execPath, [WRITE_FEATURES], {
      encoding: 'utf8',
      env: { ...process.env, KRYPTRIS_BUILD_VARIANT: 'nightly' },
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Unbekannte KRYPTRIS_BUILD_VARIANT "nightly"');
    // pnpm build, test or lint never write the variant that reaches the fakes.
    const fakes = spawnSync(process.execPath, [WRITE_FEATURES], {
      encoding: 'utf8',
      env: { ...process.env, KRYPTRIS_BUILD_VARIANT: 'e2e-flags' },
    });
    expect(fakes.status).toBe(1);
    expect(fakes.stderr).toContain('nur mit pnpm build:e2e-flags');
    expect(await readFile(file, 'utf8')).toBe(before);
  });

  it('nutzt dieselbe Markierung wie src/e2e-support', async () => {
    const support = await readFile('src/e2e-support/index.ts', 'utf8');
    const check = await readFile(CHECK_BUILD_VARIANT, 'utf8');
    expect(support).toContain(`export const FAKE_ADAPTER_MARKER = '${MARKER}';`);
    expect(check).toContain(`const FAKE_ADAPTER_MARKER = '${MARKER}';`);
    const mainBuild = JSON.parse(await readFile('tsconfig.main-build.json', 'utf8')) as {
      include: string[];
    };
    expect(mainBuild.include.join('\n')).not.toContain('e2e-support');
  });

  it('lässt src/e2e-support nur über die generierte Datei importieren', async () => {
    // src/e2e-support/index.ts asks every fake to reference the marker.
    for (const name of await readdir('src/e2e-support')) {
      expect(await readFile(path.join('src/e2e-support', name), 'utf8')).toContain(
        'FAKE_ADAPTER_MARKER',
      );
    }
    const eslint = new ESLint();
    const rule = ((await eslint.calculateConfigForFile('src/main/index.ts')) as LintConfig).rules?.[
      'no-restricted-imports'
    ];
    expect(rule).toBeDefined();
    for (const file of [
      'src/shared/features.generated.ts',
      'src/main/e2e-adapters.generated.ts',
      'src/e2e-support/index.ts',
    ]) {
      const config = (await eslint.calculateConfigForFile(file)) as LintConfig;
      expect(config.rules?.['no-restricted-imports']).toBeUndefined();
    }
    const imports = [
      "import { a } from '../e2e-support';",
      "import { b } from '../e2e-support/fake-hello';",
      "export { c } from '../../e2e-support/index';",
      "import { d } from '../shared/features.generated';",
    ].join('\n');
    const messages = new Linter().verify(imports, {
      languageOptions: { sourceType: 'module' },
      rules: { 'no-restricted-imports': rule },
    });
    expect(messages.map((message) => message.line)).toEqual([1, 2, 3]);
  });
});

describe('check-build-variant.cjs', () => {
  it('akzeptiert einen Release-Ordner ohne Testattrappen und mit den Release-Schaltern', async () => {
    const dist = await distFolder('release');
    const result = checkVariant(['--variant=release', '--release-features', dist]);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Build-Variante release geprüft');
  });

  it('erwartet ohne Angabe die Variante aus KRYPTRIS_BUILD_VARIANT, sonst release', async () => {
    const experimental = await distFolder('experimental');
    expect(checkVariant([experimental]).status).toBe(1);
    expect(checkVariant([experimental], 'experimental').status).toBe(0);
  });

  it('lehnt eine andere Variante, eingeschaltete Funktionen und fehlende Werte ab', async () => {
    const experimental = await distFolder('experimental');
    const wrong = checkVariant(['--variant=release', experimental]);
    expect(wrong.status).toBe(1);
    expect(wrong.stderr).toContain('Build-Variante ist experimental, erwartet release');
    const on = checkVariant(['--variant=experimental', '--release-features', experimental]);
    expect(on.status).toBe(1);
    expect(on.stderr).toContain('Eingeschaltete Funktionen: BROWSER_BRIDGE_AVAILABLE');
    expect(on.stderr).not.toContain('LANGUAGE_CHOICE_AVAILABLE');
    expect(on.stderr).not.toContain('Ausgeschaltete Funktionen');
    const empty = await tempDir();
    const missing = checkVariant(['--variant=release', empty]);
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('Pflichtdatei fehlt: main/shared/features.generated.js');
  });

  it('verlangt mit --release-features genau die Schalter des Release-Builds', async () => {
    const release = compiledFeatures('release');
    const withFeatures = (source: string) =>
      distFolder('release', { 'main/shared/features.generated.js': source });
    const off = await withFeatures(
      release.replace(
        'exports.KEY_UNLOCK_AVAILABLE = true;',
        'exports.KEY_UNLOCK_AVAILABLE = false;',
      ),
    );
    const offResult = checkVariant(['--variant=release', '--release-features', off]);
    expect(offResult.status).toBe(1);
    expect(offResult.stderr).toContain('Ausgeschaltete Funktionen: KEY_UNLOCK_AVAILABLE');
    // Without --release-features only the variant counts.
    expect(checkVariant(['--variant=release', off]).status).toBe(0);
    const helloOff = await withFeatures(
      release.replace(
        'exports.WINDOWS_HELLO_AVAILABLE = true;',
        'exports.WINDOWS_HELLO_AVAILABLE = false;',
      ),
    );
    const helloOffResult = checkVariant(['--variant=release', '--release-features', helloOff]);
    expect(helloOffResult.status).toBe(1);
    expect(helloOffResult.stderr).toContain('Ausgeschaltete Funktionen: WINDOWS_HELLO_AVAILABLE');
    const bridge = await withFeatures(
      release.replace(
        'exports.BROWSER_BRIDGE_AVAILABLE = false;',
        'exports.BROWSER_BRIDGE_AVAILABLE = true;',
      ),
    );
    expect(checkVariant(['--variant=release', '--release-features', bridge]).stderr).toContain(
      'Eingeschaltete Funktionen: BROWSER_BRIDGE_AVAILABLE',
    );
    const languageOff = await withFeatures(
      release.replace(
        'exports.LANGUAGE_CHOICE_AVAILABLE = true;',
        'exports.LANGUAGE_CHOICE_AVAILABLE = false;',
      ),
    );
    const languageOffResult = checkVariant([
      '--variant=release',
      '--release-features',
      languageOff,
    ]);
    expect(languageOffResult.status).toBe(1);
    expect(languageOffResult.stderr).toContain(
      'Ausgeschaltete Funktionen: LANGUAGE_CHOICE_AVAILABLE',
    );
    const missing = await withFeatures(
      release.replace(/^exports\.LANGUAGE_CHOICE_AVAILABLE = true;$/mu, ''),
    );
    expect(checkVariant(['--variant=release', '--release-features', missing]).stderr).toContain(
      'Schalter fehlen: LANGUAGE_CHOICE_AVAILABLE',
    );
    // A switch the check does not know yet must be off in a release build.
    const unknown = await withFeatures(`${release}exports.FUTURE_AVAILABLE = true;\n`);
    expect(checkVariant(['--variant=release', '--release-features', unknown]).stderr).toContain(
      'Eingeschaltete Funktionen: FUTURE_AVAILABLE',
    );
    const unknownOff = await withFeatures(`${release}exports.FUTURE_AVAILABLE = false;\n`);
    expect(checkVariant(['--variant=release', '--release-features', unknownOff]).status).toBe(0);
    // ADR 0012: the ID of a test variant never starts the relay of a release build.
    const testId = await withFeatures(
      release.replace(
        "exports.BROWSER_EXTENSION_IDS = '';",
        "exports.BROWSER_EXTENSION_IDS = 'abcdefghijklmnopabcdefghijklmnop,eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee';",
      ),
    );
    expect(checkVariant(['--variant=release', '--release-features', testId]).stderr).toContain(
      'Erweiterungs-IDs der Testvarianten: eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee',
    );
  });

  it('lehnt unbekannte Optionen ab, auch das frühere --features-off', async () => {
    const dist = await distFolder('release');
    const result = checkVariant(['--variant=release', '--features-off', dist]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Unbekannte Option: --features-off');
  });

  it('findet die Markierung der Testattrappen in jeder Datei', async () => {
    const dist = await distFolder('release', {
      'renderer/assets/index.js': `const x = "${MARKER}";`,
    });
    const result = checkVariant(['--variant=release', dist]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`Testattrappen (${MARKER}) in: renderer/assets/index.js`);
  });

  it('verlangt die Markierung im e2e-flags-Build, damit die Suche nachweislich greift', async () => {
    const without = await distFolder('e2e-flags');
    const missing = checkVariant(['--expect-fakes', without], 'e2e-flags');
    expect(missing.status).toBe(1);
    expect(missing.stderr).toContain('enthält die Markierung');
    const withFakes = await distFolder('e2e-flags', {
      'main/e2e-support/index.js': `exports.FAKE_ADAPTER_MARKER = '${MARKER}';`,
    });
    expect(checkVariant(['--expect-fakes', withFakes], 'e2e-flags').status).toBe(0);
    expect(checkVariant([withFakes], 'e2e-flags').status).toBe(1);
  });

  it('lehnt die Testvariante der Browser-Erweiterung in jeder Variante ab', async () => {
    const marker = 'KRYPTRIS_EXTENSION_TEST_BUILD_DO_NOT_SHIP';
    const check = await readFile('scripts/check-extension.mjs', 'utf8');
    expect(check).toContain(`export const EXTENSION_TEST_MARKER = '${marker}';`);
    const contents = { 'renderer/extension/manifest.json': `{"version_name":"${marker}"}` };
    const release = checkVariant(['--variant=release', await distFolder('release', contents)]);
    expect(release.status).toBe(1);
    expect(release.stderr).toContain(
      `Test-Erweiterung (${marker}) in: renderer/extension/manifest.json`,
    );
    const withFakes = await distFolder('e2e-flags', {
      ...contents,
      'main/e2e-support/index.js': `exports.FAKE_ADAPTER_MARKER = '${MARKER}';`,
    });
    expect(checkVariant(['--expect-fakes', withFakes], 'e2e-flags').stderr).toContain(
      'Test-Erweiterung',
    );
  });

  it('lehnt kompilierte Dateien aus src/e2e-support auch ohne Markierung ab', async () => {
    const dist = await distFolder('release', {
      'main/e2e-support/fake-hello.js': 'exports.x = 1;',
    });
    const result = checkVariant(['--variant=release', dist]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'Testattrappen aus src/e2e-support: main/e2e-support/fake-hello.js',
    );
  });

  it('prüft eine gepackte app.asar ebenso', async () => {
    const file = path.join(await tempDir(), 'app.asar');
    const contents = {
      'package.json': '{}',
      'dist/main/shared/features.generated.js': compiledFeatures('release'),
      'node_modules/zod/index.js': 'zod',
    };
    await writeAsar(file, contents);
    expect(checkVariant(['--variant=release', '--release-features', file]).status).toBe(0);
    await writeAsar(file, { ...contents, 'node_modules/zod/index.js': MARKER });
    const marked = checkVariant(['--variant=release', file]);
    expect(marked.status).toBe(1);
    expect(marked.stderr).toContain('node_modules/zod/index.js');
    await writeAsar(file, { ...contents, 'dist/main/shared/features.generated.js': '' });
    expect(checkVariant(['--variant=release', file]).stderr).toContain(
      'Build-Variante ist undefined, erwartet release',
    );
  });
});

describe('pnpm make und pnpm package', () => {
  it('packen unter der Release-Identität nur einen Release-Build', () => {
    // KRYPTRIS_BUILD_VARIANT left set in the shell would otherwise pass the build's own check.
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      scripts: Record<string, string>;
    };
    for (const name of ['make', 'package']) {
      expect(scripts[name]).toMatch(
        /(?:^|&& )npm run build && node scripts\/check-build-variant\.cjs --variant=release dist && electron-builder /u,
      );
    }
  });
});

describe('electron-builder.experimental.cjs', () => {
  it('packt den Testbuild unter der Identität von write-features.mjs, nur als ZIP', () => {
    const { build } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      build: Record<string, unknown> & { win: Record<string, unknown> };
    };
    const config = createRequire(import.meta.url)(
      path.resolve('electron-builder.experimental.cjs'),
    ) as Record<string, unknown>;
    const experimental = generator.featuresFor('experimental');
    expect(config.appId).toBe(experimental.APP_ID);
    expect(config.productName).toBe(experimental.PRODUCT_NAME);
    expect(config.artifactName).toBe('Kryptris-experimentell-${version}-${arch}.${ext}');
    expect(config.win).toEqual({
      ...build.win,
      target: [{ target: 'zip', arch: ['x64', 'arm64'] }],
    });
    expect(config).not.toHaveProperty('nsis');
    // The browser relay of this variant next to the native module (ADR 0012); the release
    // configuration gets it together with BROWSER_BRIDGE_AVAILABLE.
    expect(experimental.BROWSER_BRIDGE_AVAILABLE).toBe(true);
    expect(config.extraResources).toEqual([
      ...(build.extraResources as unknown[]),
      {
        from: 'native/dist/browser-host/${arch}/kryptris-browser-host.exe',
        to: 'browser-host/kryptris-browser-host.exe',
      },
    ]);
    expect(JSON.stringify(build.extraResources)).not.toContain('browser-host');
    // Everything else, the afterPack fuses included, is the release configuration.
    const rest = { ...config };
    const release = { ...build };
    for (const key of ['appId', 'productName', 'artifactName', 'win', 'nsis', 'extraResources']) {
      delete rest[key];
      delete release[key];
    }
    expect(rest).toEqual(release);
    expect(build.appId).toBe(generator.featuresFor('release').APP_ID);
    expect(build.productName).toBe(generator.featuresFor('release').PRODUCT_NAME);
  });
});

describe('electron-builder.e2e-flags.cjs', () => {
  const file = path.resolve('electron-builder.e2e-flags.cjs');
  const load = (version: string | undefined): Record<string, unknown> => {
    const require = createRequire(import.meta.url);
    delete require.cache[file];
    const before = process.env.KRYPTRIS_INSTALLER_TEST_VERSION;
    if (version === undefined) delete process.env.KRYPTRIS_INSTALLER_TEST_VERSION;
    else process.env.KRYPTRIS_INSTALLER_TEST_VERSION = version;
    try {
      return require(file) as Record<string, unknown>;
    } finally {
      if (before === undefined) delete process.env.KRYPTRIS_INSTALLER_TEST_VERSION;
      else process.env.KRYPTRIS_INSTALLER_TEST_VERSION = before;
      delete require.cache[file];
    }
  };

  it('packt den Installertest unter der Identität von e2e-flags mit Relay, nur als x64-NSIS', () => {
    const { build } = JSON.parse(readFileSync('package.json', 'utf8')) as {
      build: Record<string, unknown> & {
        files: string[];
        nsis: Record<string, unknown>;
        win: Record<string, unknown>;
        directories: Record<string, unknown>;
      };
    };
    const config = load('0.9.0');
    const e2e = generator.featuresFor('e2e-flags');
    expect(config.appId).toBe(e2e.APP_ID);
    expect(config.productName).toBe(e2e.PRODUCT_NAME);
    expect(e2e.BROWSER_BRIDGE_AVAILABLE).toBe(true);
    expect(config.extraMetadata).toEqual({ version: '0.9.0' });
    expect(config.directories).toEqual({
      ...build.directories,
      output: 'release/installer-test-0.9.0',
    });
    expect(config.files).toEqual([
      { from: 'dist-e2e-flags', to: 'dist', filter: ['**/*', '!**/*.map'] },
      ...build.files.filter((pattern) => !pattern.includes('dist/')),
    ]);
    expect(config.extraResources).toEqual([
      {
        from: 'native/dist/browser-host/${arch}/kryptris-browser-host.exe',
        to: 'browser-host/kryptris-browser-host.exe',
      },
    ]);
    expect(config.win).toEqual({ ...build.win, target: [{ target: 'nsis', arch: ['x64'] }] });
    expect(config.nsis).toEqual({
      ...build.nsis,
      artifactName: 'Kryptris-e2e-${version}-${arch}-Setup.${ext}',
      shortcutName: 'Kryptris E2E',
      createDesktopShortcut: false,
      createStartMenuShortcut: false,
    });
    // Same hooks as the release: fuses and the product version of the exe.
    expect(config.afterPack).toBe(build.afterPack);
    expect(config.afterSign).toBe(build.afterSign);
  });

  it('verlangt eine Version x.y.z', () => {
    expect(() => load(undefined)).toThrow('KRYPTRIS_INSTALLER_TEST_VERSION');
    expect(() => load('2.0.0-beta.1')).toThrow('KRYPTRIS_INSTALLER_TEST_VERSION');
  });
});
