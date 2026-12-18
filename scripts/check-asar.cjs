// Release gate for a packaged app.asar (node scripts/check-asar.cjs <app.asar> [...]). It fails
// when a file the app needs at runtime is missing, when renderer-only packages (already bundled
// by vite) or source maps, TypeScript or C sources were packed, or when a packed package has
// neither a licence file nor a reviewed supplement. It also checks the folder next to the
// archive: since stage 7-4 resources/native/ holds exactly kryptris_native.node (ADR-0010), and
// no Node-API module lies inside app.asar. The asar header is read directly, so the check needs
// no dependency.
const fs = require('node:fs');
const path = require('node:path');

const REQUIRED_FILES = [
  'package.json',
  'dist/main/main/index.js',
  'dist/main/preload/index.js',
  'dist/main/main/security/argon2-worker.cjs',
  'dist/renderer/index.html',
];

/** Bundled into dist/renderer or not used at runtime at all; must never be packed again. */
const RENDERER_ONLY = new Set([
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  'react-markdown',
  '@simplewebauthn/browser',
  'otpauth',
  'yauzl',
  'yazl',
]);

/** Keep in step with the exclusions in package.json build.files. */
const FORBIDDEN_FILE = /\.(?:map|[cm]?ts|c|h)$/u;

/** build.extraResources copies native/dist/<arch>/ here; electron-builder skips a missing file. */
const NATIVE_DIR = 'native';
const NATIVE_MODULE = 'kryptris_native.node';

const LICENCE_FILE =
  /^(?:licen[cs]e|copying|notice|third[_-]party[_-]licen[cs]es|copyrightnotice)(?:[._-].*)?$/iu;

/**
 * Packages that ship without a licence file, per exact version, and the reviewed licence text in
 * scripts/third-party-notices that covers them. A new version needs a new review.
 */
const LICENCE_SUPPLEMENTS = new Map([['@zxcvbn-ts/core@4.3.0', 'zxcvbn-ts-LICENSE.txt']]);
const SUPPLEMENT_DIR = path.join(__dirname, 'third-party-notices');

/** Problems of resources/native/ next to the archive: exactly the module, a PE file. */
function nativeProblems(file) {
  const dir = path.join(path.dirname(file), NATIVE_DIR);
  let names;
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [`Natives Modul fehlt: resources/${NATIVE_DIR}/${NATIVE_MODULE}`];
  }
  const problems = names
    .filter((name) => name !== NATIVE_MODULE)
    .map((name) => `Unerwartete Datei in resources/${NATIVE_DIR}: ${name}`);
  if (!names.includes(NATIVE_MODULE)) {
    problems.push(`Natives Modul fehlt: resources/${NATIVE_DIR}/${NATIVE_MODULE}`);
    return problems;
  }
  const module = path.join(dir, NATIVE_MODULE);
  const info = fs.lstatSync(module);
  const head = Buffer.alloc(2);
  if (info.isFile()) {
    const fd = fs.openSync(module, 'r');
    try {
      fs.readSync(fd, head, 0, 2, 0);
    } finally {
      fs.closeSync(fd);
    }
  }
  if (!info.isFile() || head.toString('latin1') !== 'MZ') {
    problems.push(`resources/${NATIVE_DIR}/${NATIVE_MODULE} ist keine Windows-DLL.`);
  }
  return problems;
}

/** Reads the asar header: a pickle with the header size, then a pickle with the JSON string. */
function openArchive(file) {
  const fd = fs.openSync(file, 'r');
  const sizePickle = Buffer.alloc(8);
  fs.readSync(fd, sizePickle, 0, 8, 0);
  const headerSize = sizePickle.readUInt32LE(4);
  const headerPickle = Buffer.alloc(headerSize);
  fs.readSync(fd, headerPickle, 0, headerSize, 8);
  const header = JSON.parse(headerPickle.toString('utf8', 8, 8 + headerPickle.readUInt32LE(4)));
  const files = new Map();
  (function walk(node, prefix) {
    for (const [name, child] of Object.entries(node.files ?? {})) {
      const entry = prefix === '' ? name : `${prefix}/${name}`;
      if (child.files !== undefined) walk(child, entry);
      else files.set(entry, child);
    }
  })(header, '');
  const read = (entry) => {
    const info = files.get(entry);
    if (info.unpacked === true) return fs.readFileSync(path.join(`${file}.unpacked`, entry));
    const buffer = Buffer.alloc(info.size);
    fs.readSync(fd, buffer, 0, info.size, 8 + headerSize + Number(info.offset));
    return buffer;
  };
  return {
    files,
    read,
    readJson: (entry) => JSON.parse(read(entry).toString('utf8')),
    close: () => fs.closeSync(fd),
  };
}

function check(file) {
  const archive = openArchive(file);
  const problems = [];
  try {
    for (const required of REQUIRED_FILES) {
      if (!archive.files.has(required)) problems.push(`Pflichtdatei fehlt: ${required}`);
    }

    // Package roots: node_modules/<name>/package.json (also nested) whose manifest has that name.
    const packages = new Map();
    for (const [entry, info] of archive.files) {
      const match = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\/package\.json$/u.exec(entry);
      if (match === null || info.link !== undefined) continue;
      const manifest = archive.readJson(entry);
      if (manifest.name !== match[1]) continue;
      packages.set(entry.slice(0, -'/package.json'.length), manifest);
    }

    if (archive.files.has('package.json')) {
      const dependencies = Object.keys(archive.readJson('package.json').dependencies ?? {});
      for (const name of dependencies) {
        if (!packages.has(`node_modules/${name}`)) {
          problems.push(`Abhängigkeit fehlt: node_modules/${name}`);
        }
      }
    }

    for (const [dir, manifest] of packages) {
      const key = `${manifest.name}@${manifest.version}`;
      if (RENDERER_ONLY.has(manifest.name)) problems.push(`Nur für die Oberfläche: ${dir}`);
      const hasLicence = [...archive.files.keys()].some(
        (entry) =>
          entry.startsWith(`${dir}/`) &&
          !entry.slice(dir.length + 1).includes('/') &&
          LICENCE_FILE.test(path.posix.basename(entry)),
      );
      const supplement = LICENCE_SUPPLEMENTS.get(key);
      if (hasLicence) continue;
      if (supplement === undefined) {
        problems.push(`Keine Lizenzdatei und keine Ergänzung: ${key}`);
      } else if (!fs.existsSync(path.join(SUPPLEMENT_DIR, supplement))) {
        problems.push(`Ergänzung für ${key} fehlt: scripts/third-party-notices/${supplement}`);
      }
    }

    const forbidden = [...archive.files.keys()].filter((entry) => FORBIDDEN_FILE.test(entry));
    if (forbidden.length > 0) {
      problems.push(
        `${forbidden.length} Quell- oder Map-Datei(en), z. B. ${forbidden.slice(0, 3).join(', ')}`,
      );
    }

    const packedModules = [...archive.files.keys()].filter((entry) => entry.endsWith('.node'));
    if (packedModules.length > 0) {
      problems.push(`Node-API-Modul in app.asar: ${packedModules.slice(0, 3).join(', ')}`);
    }
    problems.push(...nativeProblems(file));

    if (problems.length > 0) {
      throw new Error(`${file}:\n  ${problems.join('\n  ')}`);
    }
    process.stdout.write(
      `app.asar geprüft: ${file} (${archive.files.size} Dateien, ${packages.size} Pakete)\n`,
    );
  } finally {
    archive.close();
  }
}

// scripts/check-build-variant.cjs reads archives the same way.
module.exports = { openArchive };

if (require.main === module) {
  const archives = process.argv.slice(2);
  try {
    if (archives.length === 0) throw new Error('Mindestens eine app.asar ist erforderlich.');
    for (const archive of archives) check(path.resolve(archive));
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
