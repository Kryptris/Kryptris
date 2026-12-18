// Writes native/rust-std-licenses.json: the crates of the Rust standard library that are linked
// into the native module (ADR-0010), with their licences and licence texts, for the pinned
// toolchain of native/rust-toolchain.toml.
//
//   node scripts/rust-std-notices.mjs            writes the file (review the diff, then commit)
//   node scripts/rust-std-notices.mjs --check    fails if the file is stale
//
// Source is the rust-src component: library/Cargo.lock gives the dependency closure of std,
// and a crate counts only if the rust-std component of every msvc target ships its rlib (this
// drops the crates of other platforms, such as libc or wasi). Licences come from the crates'
// Cargo.toml, texts from their own licence files or, for the crates of the Rust repository
// itself, from the licence texts of the toolchain (share/doc/rust/licenses).
// scripts/check-licenses.mjs fails when rust-toolchain.toml pins another version than this file.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NATIVE_DIR = path.join(root, 'native');
const OUTPUT = path.join(NATIVE_DIR, 'rust-std-licenses.json');
const REGENERATE = 'Neu erzeugen mit: node scripts/rust-std-notices.mjs';

/** Root files copied verbatim, as in scripts/generate-third-party-notices.mjs. */
const NOTICE_FILE =
  /^(?:licen[cs]e|copying|notice|third[_-]party[_-]licen[cs]es|copyrightnotice)(?:[._-].*)?$/iu;

/** Licence texts of the Rust project, from <sysroot>/share/doc/rust/licenses. */
const RUST_TEXTS = ['MIT', 'Apache-2.0', 'LLVM-exception'];

/**
 * Crates of the Rust repository without a licence field. The repository's COPYRIGHT puts all of
 * its code under MIT OR Apache-2.0 unless stated otherwise; a new entry needs a review.
 */
const UNLABELLED_RUST_CRATES = new Set(['windows-link']);
const RUST_REPOSITORY_LICENSE = 'MIT OR Apache-2.0';

class StdNoticesError extends Error {}

const text = (file) =>
  readFileSync(file, 'utf8')
    .replace(/^\uFEFF/u, '')
    .replace(/\r\n?/gu, '\n')
    .replace(/\s+$/u, '');

/** channel and targets of native/rust-toolchain.toml. */
export function toolchainPin(nativeDir = NATIVE_DIR) {
  const toml = readFileSync(path.join(nativeDir, 'rust-toolchain.toml'), 'utf8');
  const channel = /^channel\s*=\s*"([^"]+)"\s*$/mu.exec(toml)?.[1];
  const targets = /^targets\s*=\s*\[([^\]]*)\]/mu.exec(toml)?.[1];
  if (channel === undefined || targets === undefined) {
    throw new StdNoticesError('native/rust-toolchain.toml braucht channel und targets.');
  }
  return {
    channel,
    targets: [...targets.matchAll(/"([^"]+)"/gu)].map((match) => match[1]).sort(),
  };
}

function rustc(args) {
  // cwd native/: rustup picks the toolchain of rust-toolchain.toml.
  const result = spawnSync('rustc', args, {
    cwd: NATIVE_DIR,
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
  });
  if (result.error !== undefined) throw result.error;
  if (result.status !== 0) {
    throw new StdNoticesError(`rustc ${args.join(' ')} ist fehlgeschlagen:\n${result.stderr}`);
  }
  return result.stdout.trim();
}

/** [package] name, version, license and repository of a Cargo.toml (string values only). */
function manifest(file) {
  const section = /^\[package\]\s*$([\s\S]*?)(?=^\[|(?![\s\S]))/mu.exec(readFileSync(file, 'utf8'));
  if (section === null) return null;
  const field = (name) =>
    new RegExp(`^${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')\\s*$`, 'mu')
      .exec(section[1])
      ?.slice(1)
      .find((value) => value !== undefined);
  return {
    name: field('name'),
    version: field('version'),
    license: field('license'),
    repository: field('repository'),
  };
}

/** Packages of a Cargo.lock: name, version, source and dependency references. */
function lockPackages(file) {
  return readFileSync(file, 'utf8')
    .split(/^\[\[package\]\]\s*$/mu)
    .slice(1)
    .map((block) => ({
      name: /^name = "([^"]+)"$/mu.exec(block)?.[1],
      version: /^version = "([^"]+)"$/mu.exec(block)?.[1],
      source: /^source = "([^"]+)"$/mu.exec(block)?.[1],
      dependencies: [
        ...(/^dependencies = \[\n([\s\S]*?)^\]/mu.exec(block)?.[1].matchAll(/"([^"]+)"/gu) ?? []),
      ].map((match) => match[1]),
    }));
}

/** Folders of the path crates under library/ (outside vendor/), keyed by name@version. */
function pathCrates(library) {
  const crates = new Map();
  (function walk(dir, depth) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === 'vendor' || entry.name.startsWith('.')) continue;
      const child = path.join(dir, entry.name);
      const file = path.join(child, 'Cargo.toml');
      if (existsSync(file)) {
        const info = manifest(file);
        if (info?.name !== undefined && info.version !== undefined) {
          crates.set(`${info.name}@${info.version}`, { dir: child, ...info });
        }
      }
      if (depth < 2) walk(child, depth + 1);
    }
  })(library, 0);
  return crates;
}

/** Crate names (lib names) of the rlibs that the rust-std component of a target ships. */
function shippedRlibs(sysroot, target) {
  const dir = path.join(sysroot, 'lib', 'rustlib', target, 'lib');
  if (!existsSync(dir)) {
    throw new StdNoticesError(`rust-std für ${target} fehlt (${dir}). rustup target add ${target}`);
  }
  return new Set(
    readdirSync(dir).flatMap((file) => /^lib(.+)-[0-9a-f]+\.rlib$/u.exec(file)?.[1] ?? []),
  );
}

export function render() {
  const pin = toolchainPin();
  const version = rustc(['-V']);
  if (!version.startsWith(`rustc ${pin.channel} `)) {
    throw new StdNoticesError(
      `rustc meldet „${version}“, native/rust-toolchain.toml pinnt ${pin.channel}.`,
    );
  }
  const sysroot = rustc(['--print', 'sysroot']);
  const library = path.join(sysroot, 'lib', 'rustlib', 'src', 'rust', 'library');
  const lockFile = path.join(library, 'Cargo.lock');
  if (!existsSync(lockFile)) {
    throw new StdNoticesError(`rust-src fehlt (${lockFile}). rustup component add rust-src`);
  }

  // Dependency closure of std in the lock file (all platforms).
  const lock = lockPackages(lockFile);
  const find = (reference) => {
    const [name, version] = reference.split(' ');
    const matches = lock.filter(
      (pkg) => pkg.name === name && (version ?? pkg.version) === pkg.version,
    );
    if (matches.length !== 1) {
      throw new StdNoticesError(`library/Cargo.lock: „${reference}“ ist nicht eindeutig.`);
    }
    return matches[0];
  };
  const closure = new Set();
  const queue = [find('std')];
  while (queue.length > 0) {
    const pkg = queue.pop();
    if (closure.has(pkg)) continue;
    closure.add(pkg);
    for (const reference of pkg.dependencies) queue.push(find(reference));
  }

  const rlibs = pin.targets.map((target) => shippedRlibs(sysroot, target));
  const linked = [...closure].filter((pkg) => {
    const libName = pkg.name.replaceAll('-', '_');
    const shipped = rlibs.map((set) => set.has(libName));
    if (shipped.some(Boolean) && !shipped.every(Boolean)) {
      throw new StdNoticesError(`${pkg.name} liegt nicht für alle Ziele als rlib vor.`);
    }
    return shipped[0];
  });
  if (!linked.some((pkg) => pkg.name === 'std') || !linked.some((pkg) => pkg.name === 'core')) {
    throw new StdNoticesError('std oder core fehlen unter den rlibs der Ziele.');
  }

  const texts = new Map();
  const addText = (title, body) => {
    const id = createHash('sha256').update(body).digest('hex').slice(0, 12);
    if (!texts.has(id)) texts.set(id, { id, title, body });
    return id;
  };
  const rustTexts = RUST_TEXTS.map((name) => {
    const file = path.join(sysroot, 'share', 'doc', 'rust', 'licenses', `${name}.txt`);
    if (!existsSync(file)) throw new StdNoticesError(`Lizenztext fehlt: ${file}`);
    return { name, id: addText(`Rust: ${name}.txt`, text(file)) };
  });
  const rustText = (name) => rustTexts.find((entry) => entry.name === name).id;

  const crates = pathCrates(library);
  const packages = linked
    .map((pkg) => {
      const key = `${pkg.name}@${pkg.version}`;
      const vendored = pkg.source !== undefined;
      const info = vendored
        ? { dir: path.join(library, 'vendor', `${pkg.name}-${pkg.version}`) }
        : crates.get(key);
      if (info === undefined || !existsSync(path.join(info.dir, 'Cargo.toml'))) {
        throw new StdNoticesError(`Quelle von ${key} nicht gefunden.`);
      }
      const meta = manifest(path.join(info.dir, 'Cargo.toml'));
      let license = meta.license;
      let note;
      if (license === undefined) {
        if (vendored || !UNLABELLED_RUST_CRATES.has(pkg.name)) {
          throw new StdNoticesError(`${key} hat kein Lizenzfeld und ist nicht geprüft.`);
        }
        license = RUST_REPOSITORY_LICENSE;
        note =
          'Ohne eigenes Lizenzfeld; als Teil des Rust-Repositorys gilt dessen Lizenz MIT OR Apache-2.0.';
      }
      // A crate of the Rust repository may take its licence files from an enclosing folder
      // below library/ (compiler_builtins: library/compiler-builtins/LICENSE.txt).
      let own = [];
      for (let dir = info.dir; own.length === 0 && dir !== library; dir = path.dirname(dir)) {
        own = readdirSync(dir)
          .filter((file) => NOTICE_FILE.test(file) && statSync(path.join(dir, file)).isFile())
          .sort()
          .map((file) => ({
            title: path.relative(library, path.join(dir, file)).replaceAll(path.sep, '/'),
            id: addText(file, text(path.join(dir, file))),
          }));
        if (vendored) break;
      }
      // Without licence files of its own, a crate of the Rust repository gets the project's texts.
      const shared =
        own.length > 0
          ? []
          : [
              { title: 'Rust: MIT.txt', id: rustText('MIT') },
              { title: 'Rust: Apache-2.0.txt', id: rustText('Apache-2.0') },
            ];
      if (license.includes('LLVM-exception')) {
        shared.push({ title: 'Rust: LLVM-exception.txt', id: rustText('LLVM-exception') });
      }
      const licenseTexts = [...own, ...shared];
      if (licenseTexts.length === 0) throw new StdNoticesError(`${key} hat keinen Lizenztext.`);
      return {
        name: pkg.name,
        version: pkg.version,
        license,
        source: vendored ? 'crates.io (in rust-src enthalten)' : 'Rust-Repository (rust-src)',
        ...(meta.repository === undefined ? {} : { repository: meta.repository }),
        ...(note === undefined ? {} : { note }),
        texts: licenseTexts,
      };
    })
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

  const used = new Set(packages.flatMap((pkg) => pkg.texts.map((entry) => entry.id)));
  const document = {
    toolchain: pin.channel,
    rustc: version,
    targets: pin.targets,
    source:
      'rust-src: library/Cargo.lock, Abschluss von std, nur Crates mit rlib in rust-std aller Ziele',
    packages,
    texts: Object.fromEntries(
      [...texts.values()]
        .filter((entry) => used.has(entry.id))
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .map((entry) => [entry.id, { title: entry.title, body: entry.body }]),
    ),
  };
  return `${JSON.stringify(document, null, 2)}\n`;
}

const isMain =
  process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  try {
    const result = render();
    if (process.argv.slice(2).includes('--check')) {
      let current;
      try {
        current = readFileSync(OUTPUT, 'utf8').replace(/\r\n/gu, '\n');
      } catch {
        throw new StdNoticesError(`native/rust-std-licenses.json fehlt. ${REGENERATE}`);
      }
      if (current !== result) {
        throw new StdNoticesError(`native/rust-std-licenses.json ist veraltet. ${REGENERATE}`);
      }
      process.stdout.write('native/rust-std-licenses.json ist aktuell.\n');
    } else {
      writeFileSync(OUTPUT, result);
      process.stdout.write(
        `native/rust-std-licenses.json geschrieben (${Buffer.byteLength(result)} Bytes).\n`,
      );
    }
  } catch (error) {
    process.stderr.write(
      `Rust-Standardbibliothek: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
