// Build gate for the stage-7 feature switches:
//   node scripts/check-build-variant.cjs [--variant=<name>] [--release-features] [--expect-fakes]
//     <dist-folder|app.asar> [...]
// Each target must have been built for the expected variant (--variant, else
// KRYPTRIS_BUILD_VARIANT, else release): the compiled src/shared/features.generated.ts says so.
// The marker of the e2e-only fakes (src/e2e-support) must be absent from every file, and no file
// may lie in an e2e-support folder (tsc compiles any imported fake there, marked or not), unless
// --expect-fakes asks for the e2e-flags build, which must contain the marker. --release-features
// also requires the *_AVAILABLE flags of a release build: exactly RELEASE_FEATURES, any other off.
// The marker of the browser extension's test variant must be absent from every variant, and a
// release build must not let an extension ID of a test variant start its relay (ADR 0012).
const fs = require('node:fs');
const path = require('node:path');

const { openArchive } = require('./check-asar.cjs');

const FAKE_ADAPTER_MARKER = 'KRYPTRIS_FAKE_ADAPTER_DO_NOT_SHIP';
/** The same as EXTENSION_TEST_MARKER in scripts/check-extension.mjs. */
const EXTENSION_TEST_MARKER = 'KRYPTRIS_EXTENSION_TEST_BUILD_DO_NOT_SHIP';
const FEATURES_FILE = 'main/shared/features.generated.js';
/**
 * The switches of a release build: on only for features the owner accepted (docs/acceptance.md).
 * Written out here rather than read from scripts/write-features.mjs, so that a changed release
 * value there fails this check until it is changed here, in the same reviewed commit.
 */
const RELEASE_FEATURES = new Map([
  ['KEY_UNLOCK_AVAILABLE', true],
  ['WINDOWS_HELLO_AVAILABLE', true],
  ['BROWSER_BRIDGE_AVAILABLE', false],
  ['LANGUAGE_CHOICE_AVAILABLE', true],
]);
/**
 * Extension IDs that only test variants may list in BROWSER_EXTENSION_IDS of
 * scripts/write-features.mjs: the ID of the installer test of e2e-flags. The developer ID of the
 * experimental build joins it once it exists.
 */
const TEST_EXTENSION_IDS = ['eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee'];
/** tsc emits each `export const` of the generated file as one such line. */
const EXPORT_LINE = /^exports\.([A-Z_]+) = (?:'([^']*)'|"([^"]*)"|(true|false));$/gmu;

function parseFeatures(source) {
  const values = new Map();
  for (const match of source.matchAll(EXPORT_LINE)) {
    const text = match[2] ?? match[3];
    values.set(match[1], text ?? match[4] === 'true');
  }
  return values;
}

/** What differs from RELEASE_FEATURES: a missing switch, one on too many, one off too many. */
function releaseFeatureProblems(values) {
  const problems = [];
  const missing = [...RELEASE_FEATURES.keys()].filter((name) => !values.has(name));
  if (missing.length > 0) problems.push(`Schalter fehlen: ${missing.join(', ')}`);
  const flags = [...values].filter(([name]) => name.endsWith('_AVAILABLE'));
  const on = flags.filter(([name, value]) => value && RELEASE_FEATURES.get(name) !== true);
  if (on.length > 0) {
    problems.push(`Eingeschaltete Funktionen: ${on.map(([name]) => name).join(', ')}`);
  }
  const off = flags.filter(([name, value]) => !value && RELEASE_FEATURES.get(name) === true);
  if (off.length > 0) {
    problems.push(`Ausgeschaltete Funktionen: ${off.map(([name]) => name).join(', ')}`);
  }
  const ids = String(values.get('BROWSER_EXTENSION_IDS') ?? '').split(',');
  const test = TEST_EXTENSION_IDS.filter((id) => ids.includes(id));
  if (test.length > 0) problems.push(`Erweiterungs-IDs der Testvarianten: ${test.join(', ')}`);
  return problems;
}

/** Every file of a dist folder or an archive, as [name, read()] pairs. */
function filesOf(target) {
  if (target.endsWith('.asar')) {
    const archive = openArchive(target);
    return {
      entries: [...archive.files.keys()]
        .filter((entry) => archive.files.get(entry).link === undefined)
        .map((entry) => [entry, () => archive.read(entry)]),
      features: `dist/${FEATURES_FILE}`,
      close: archive.close,
    };
  }
  const entries = [];
  (function walk(dir) {
    for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, item.name);
      if (item.isDirectory()) walk(full);
      else if (item.isFile()) {
        entries.push([
          path.relative(target, full).split(path.sep).join('/'),
          () => fs.readFileSync(full),
        ]);
      }
    }
  })(target);
  return { entries, features: FEATURES_FILE, close: () => undefined };
}

function check(target, options) {
  const { entries, features, close } = filesOf(target);
  const problems = [];
  try {
    const featuresEntry = entries.find(([name]) => name === features);
    if (featuresEntry === undefined) {
      problems.push(`Pflichtdatei fehlt: ${features}`);
    } else {
      const values = parseFeatures(featuresEntry[1]().toString('utf8'));
      const variant = values.get('BUILD_VARIANT');
      if (variant !== options.variant) {
        problems.push(`Build-Variante ist ${String(variant)}, erwartet ${options.variant}`);
      }
      if (options.releaseFeatures) problems.push(...releaseFeatureProblems(values));
    }
    const marked = entries
      .filter(([, read]) => read().includes(FAKE_ADAPTER_MARKER))
      .map(([name]) => name);
    if (options.expectFakes && marked.length === 0) {
      problems.push(`Der Test-Build enthält die Markierung ${FAKE_ADAPTER_MARKER} nicht`);
    }
    if (!options.expectFakes && marked.length > 0) {
      problems.push(`Testattrappen (${FAKE_ADAPTER_MARKER}) in: ${marked.slice(0, 3).join(', ')}`);
    }
    const extensionTest = entries
      .filter(([, read]) => read().includes(EXTENSION_TEST_MARKER))
      .map(([name]) => name);
    if (extensionTest.length > 0) {
      problems.push(
        `Test-Erweiterung (${EXTENSION_TEST_MARKER}) in: ${extensionTest.slice(0, 3).join(', ')}`,
      );
    }
    const compiled = entries
      .map(([name]) => name)
      .filter((name) => name.split('/').includes('e2e-support'));
    if (!options.expectFakes && compiled.length > 0) {
      problems.push(`Testattrappen aus src/e2e-support: ${compiled.slice(0, 3).join(', ')}`);
    }
  } finally {
    close();
  }
  if (problems.length > 0) throw new Error(`${target}:\n  ${problems.join('\n  ')}`);
  process.stdout.write(
    `Build-Variante ${options.variant} geprüft: ${target} (${entries.length} Dateien)\n`,
  );
}

const args = process.argv.slice(2);
const options = {
  variant: process.env.KRYPTRIS_BUILD_VARIANT || 'release',
  releaseFeatures: false,
  expectFakes: false,
};
const targets = [];
const unknown = [];
for (const arg of args) {
  if (arg.startsWith('--variant=')) options.variant = arg.slice('--variant='.length);
  else if (arg === '--release-features') options.releaseFeatures = true;
  else if (arg === '--expect-fakes') options.expectFakes = true;
  else if (arg.startsWith('--')) unknown.push(arg);
  else targets.push(arg);
}
try {
  // An option that is no longer known (such as the former --features-off) must not pass as a path.
  if (unknown.length > 0) throw new Error(`Unbekannte Option: ${unknown.join(', ')}`);
  if (targets.length === 0)
    throw new Error('Mindestens ein dist-Ordner oder eine app.asar ist erforderlich.');
  for (const target of targets) check(path.resolve(target), options);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
