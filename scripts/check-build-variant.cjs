// Build gate for the stage-7 feature switches:
//   node scripts/check-build-variant.cjs [--variant=<name>] [--features-off] [--expect-fakes]
//     <dist-folder|app.asar> [...]
// Each target must have been built for the expected variant (--variant, else
// KRYPTRIS_BUILD_VARIANT, else release): the compiled src/shared/features.generated.ts says so.
// The marker of the e2e-only fakes (src/e2e-support) must be absent from every file, and no file
// may lie in an e2e-support folder (tsc compiles any imported fake there, marked or not), unless
// --expect-fakes asks for the e2e-flags build, which must contain the marker. --features-off also
// requires every *_AVAILABLE flag to be false.
const fs = require('node:fs');
const path = require('node:path');

const { openArchive } = require('./check-asar.cjs');

const FAKE_ADAPTER_MARKER = 'KRYPTRIS_FAKE_ADAPTER_DO_NOT_SHIP';
const FEATURES_FILE = 'main/shared/features.generated.js';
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
      if (options.featuresOff) {
        const on = [...values].filter(([name, value]) => name.endsWith('_AVAILABLE') && value);
        if (on.length > 0) {
          problems.push(`Eingeschaltete Funktionen: ${on.map(([name]) => name).join(', ')}`);
        }
      }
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
  featuresOff: false,
  expectFakes: false,
};
const targets = [];
for (const arg of args) {
  if (arg.startsWith('--variant=')) options.variant = arg.slice('--variant='.length);
  else if (arg === '--features-off') options.featuresOff = true;
  else if (arg === '--expect-fakes') options.expectFakes = true;
  else targets.push(arg);
}
try {
  if (targets.length === 0)
    throw new Error('Mindestens ein dist-Ordner oder eine app.asar ist erforderlich.');
  for (const target of targets) check(path.resolve(target), options);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
