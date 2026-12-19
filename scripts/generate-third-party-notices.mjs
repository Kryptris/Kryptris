// Writes THIRD_PARTY_NOTICES.txt from the packages Kryptris actually ships (the shipped set of
// scripts/shipped-packages.mjs: the production closure packed into app.asar plus every package
// vite bundles into dist/renderer or dist/main/preload).
//
//   node scripts/generate-third-party-notices.mjs            writes THIRD_PARTY_NOTICES.txt
//   node scripts/generate-third-party-notices.mjs --check    fails if the file is stale
//   add --file=<path> to check or write another copy
//   add --include-native to add the native module (ADR-0010): the Rust crates linked into it
//   (scripts/cargo-packages.mjs, needs cargo) and the Rust standard library
//   (native/rust-std-licenses.json). Since stage 7-4 the package carries the module
//   (resources/native/), so the committed file is written and checked with it.
//
// Licence, NOTICE and third-party files are copied verbatim. Packages without a licence file get
// a reviewed supplement from scripts/third-party-notices, pinned per exact version, so an update
// fails here until a human reviews it again. The file is committed, shipped next to Kryptris.exe
// (build.extraFiles) and checked against the package by scripts/check-shipped-notices.mjs.
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { cargoPackages } from './cargo-packages.mjs';
import { packageLicense } from './license-expression.mjs';
import {
  bundledPackages,
  packageInfo,
  productionPackages,
  resolvePackageDir,
} from './shipped-packages.mjs';

const root = process.cwd();
const check = process.argv.slice(2).includes('--check');
const includeNative = process.argv.slice(2).includes('--include-native');
const NATIVE_PLACE = 'kryptris_native.node';
// --file=<path> checks or writes another copy (used by the tests); default is the repo's file.
const fileArgument = process.argv.slice(2).find((argument) => argument.startsWith('--file='));
const OUTPUT = fileArgument
  ? path.resolve(fileArgument.slice('--file='.length))
  : path.join(root, 'THIRD_PARTY_NOTICES.txt');
const SUPPLEMENT_DIR = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'third-party-notices',
);
const REGENERATE =
  'Neu erzeugen mit: node scripts/generate-third-party-notices.mjs --include-native';

/** Package licences compatible with Kryptris' GPL-3.0-or-later (manifest "license" field). */
const ALLOWED = new Set([
  '0BSD',
  'Apache-2.0',
  'BSD-2-Clause',
  'BSD-3-Clause',
  'BlueOak-1.0.0',
  'CC0-1.0',
  'ISC',
  'MIT',
  'Python-2.0',
  'Unlicense',
]);

/** Root files copied verbatim: licences, Apache NOTICE files and data notices. */
const NOTICE_FILE =
  /^(?:licen[cs]e|copying|notice|third[_-]party[_-]licen[cs]es|copyrightnotice)(?:[._-].*)?$/iu;

/**
 * Packages without a licence file of their own, or with licence terms outside it, per exact
 * version. Keep in step with LICENCE_SUPPLEMENTS in scripts/check-asar.cjs.
 */
const SUPPLEMENTS_BY_PACKAGE = new Map([
  [
    '@zxcvbn-ts/core@4.3.0',
    {
      files: ['zxcvbn-ts-LICENSE.txt'],
      note:
        'Das npm-Paket enthält keine Lizenzdatei; package.json nennt "MIT" und die README verweist auf ' +
        'LICENSE.txt des Repositorys https://github.com/zxcvbn-ts/zxcvbn (Stand Tag ' +
        '@zxcvbn-ts/core@4.3.0, Commit f85444e5abd102b197bd2959880766de8dbaab3e).',
    },
  ],
  [
    '@zxcvbn-ts/language-common@4.2.0',
    {
      files: ['zxcvbn-ts-LICENSE.txt'],
      note: 'MIT-Lizenz des Repositorys wie bei @zxcvbn-ts/core.',
    },
  ],
  [
    '@zxcvbn-ts/language-de@4.1.2',
    {
      files: ['zxcvbn-ts-LICENSE.txt'],
      note: 'MIT-Lizenz des Repositorys wie bei @zxcvbn-ts/core.',
    },
  ],
  [
    'hash-wasm@4.13.0',
    {
      cHeaders: 'src',
      files: ['golang-x-crypto-LICENSE.txt'],
      note:
        'Die LICENSE von hash-wasm verweist für die eingebetteten, nach WebAssembly übersetzten ' +
        'C-Implementierungen auf die Kopfkommentare der Dateien in src/. Sie folgen hier wörtlich. ' +
        'src/argon2.c beruht laut Kopfkommentar auf der Argon2-Implementierung von Go ' +
        '(golang.org/x/crypto, BSD-3-Clause); deren Lizenz folgt ebenfalls (Stand Commit ' +
        '24b868333c623ffdcd702e89b01310ea42220786).',
    },
  ],
]);

/** The same for Rust crates of the native module; used only with --include-native. */
const NATIVE_SUPPLEMENTS = new Map(
  [
    ['napi@3.8.5', '78eb068d0a6a9664831c7f031318af11b990f1ac'],
    ['napi-sys@3.4.1', 'd9cb526c15e63ba30e06b4d169068c9854180595'],
  ].map(([key, commit]) => [
    key,
    {
      files: ['napi-rs-LICENSE.txt'],
      note:
        'Der Crate enthält keine Lizenzdatei; Cargo.toml nennt "MIT". Die Lizenz folgt aus LICENSE ' +
        `des Repositorys https://github.com/napi-rs/napi-rs (Stand Commit ${commit}).`,
    },
  ]),
);

class NoticesError extends Error {}

/** File text with LF line ends, no BOM and no trailing whitespace at the end. */
const text = (file) =>
  readFileSync(file, 'utf8')
    .replace(/^\uFEFF/u, '')
    .replace(/\r\n?/gu, '\n')
    .replace(/\s+$/u, '');

/** The leading block comment, or the leading run of // lines, of a C source file. */
function leadingComment(file) {
  const source = text(file);
  const block = /^\s*(\/\*[\s\S]*?\*\/)/u.exec(source);
  if (block !== null) return block[1];
  const comment = [];
  for (const line of source.split('\n')) {
    if (/^\s*\/\//u.test(line)) comment.push(line);
    else if (comment.length > 0 || line.trim() !== '') break;
  }
  return comment.join('\n');
}

function noticesFor(pkg) {
  const key = `${pkg.name}@${pkg.version}`;
  const supplement = SUPPLEMENTS_BY_PACKAGE.get(key);
  const texts = [];
  for (const file of readdirSync(pkg.dir).sort()) {
    if (NOTICE_FILE.test(file) && statSync(path.join(pkg.dir, file)).isFile()) {
      texts.push({ title: file, body: text(path.join(pkg.dir, file)) });
    }
  }
  if (supplement !== undefined) {
    for (const file of supplement.files) {
      texts.push({
        title: `${file} (Ergänzung, siehe Hinweis)`,
        body: text(path.join(SUPPLEMENT_DIR, file)),
      });
    }
    if (supplement.cHeaders !== undefined) {
      const dir = path.join(pkg.dir, supplement.cHeaders);
      const sources = readdirSync(dir)
        .filter((file) => file.endsWith('.c'))
        .sort();
      if (sources.length === 0) {
        throw new NoticesError(`${key}: keine C-Quellen in ${supplement.cHeaders}/ gefunden.`);
      }
      for (const file of sources) {
        const comment = leadingComment(path.join(dir, file));
        if (comment === '') {
          throw new NoticesError(
            `${key}: ${supplement.cHeaders}/${file} hat keinen Kopfkommentar.`,
          );
        }
        texts.push({ title: `${supplement.cHeaders}/${file} (Kopfkommentar)`, body: comment });
      }
    }
  }
  // A NOTICE or THIRD_PARTY_LICENSES file alone does not carry the package's own licence.
  if (!texts.some((entry) => !/^(?:notice|third)/iu.test(entry.title))) {
    throw new NoticesError(
      `${key} hat keine Lizenzdatei und keine geprüfte Ergänzung in SUPPLEMENTS_BY_PACKAGE.`,
    );
  }
  return { texts, note: supplement?.note };
}

function copyrightLines(texts) {
  const lines = new Set();
  for (const { body } of texts) {
    for (const line of body.split('\n')) {
      const trimmed = line.trim().replace(/^[*/#\s]+/u, '');
      if (
        /^(?:\(c\)|©|copyright\b)/iu.test(trimmed) &&
        // Licence boilerplate such as "copyright notice, this list of conditions ...".
        !/^copyright\s+(?:holders?|license|notice)\b/iu.test(trimmed) &&
        !/\{yyyy\}|\[yyyy\]/u.test(trimmed) &&
        trimmed.length < 160
      ) {
        lines.add(trimmed);
      }
    }
  }
  return [...lines];
}

/** The crates of the native module (both targets) and of the Rust standard library. */
function nativePackages() {
  const nativeDir = path.join(root, 'native');
  const std = JSON.parse(readFileSync(path.join(nativeDir, 'rust-std-licenses.json'), 'utf8'));
  const packages = [];
  const crates = cargoPackages(nativeDir);
  for (const [key, pkg] of crates) {
    const supplement = NATIVE_SUPPLEMENTS.get(key);
    const texts = readdirSync(pkg.dir)
      .filter((file) => NOTICE_FILE.test(file) && statSync(path.join(pkg.dir, file)).isFile())
      .sort()
      .map((file) => ({ title: file, body: text(path.join(pkg.dir, file)) }));
    for (const file of supplement?.files ?? []) {
      texts.push({
        title: `${file} (Ergänzung, siehe Hinweis)`,
        body: text(path.join(SUPPLEMENT_DIR, file)),
      });
    }
    if (texts.length === 0) {
      throw new NoticesError(
        `${key} (Rust-Crate) hat keine Lizenzdatei und keine geprüfte Ergänzung in NATIVE_SUPPLEMENTS.`,
      );
    }
    packages.push({
      name: pkg.name,
      version: pkg.version,
      place: `${NATIVE_PLACE} (Rust-Crate)`,
      native: { license: pkg.license, texts, repository: pkg.repository, note: supplement?.note },
    });
  }
  for (const key of NATIVE_SUPPLEMENTS.keys()) {
    if (!crates.has(key)) {
      throw new NoticesError(
        `Ergänzung für ${key} passt zu keinem Rust-Crate (Version geändert? Angaben neu prüfen).`,
      );
    }
  }
  for (const pkg of std.packages) {
    packages.push({
      name: pkg.name,
      version: pkg.version,
      place: `${NATIVE_PLACE} (Rust-Standardbibliothek ${std.toolchain})`,
      native: {
        license: pkg.license,
        texts: pkg.texts.map(({ title, id }) => ({ title, body: std.texts[id].body })),
        repository: pkg.repository,
        note: pkg.note,
      },
    });
  }
  return { toolchain: std.toolchain, packages };
}

async function render() {
  const all = new Map();
  const places = new Map();
  const add = (pkg, place) => {
    const key = `${pkg.name}@${pkg.version}`;
    all.set(key, pkg);
    places.set(key, new Set([...(places.get(key) ?? []), place]));
  };
  for (const pkg of productionPackages(root)) add(pkg, 'app.asar');
  for (const pkg of await bundledPackages(root)) add(pkg, 'Oberfläche (gebündelt)');
  const native = includeNative ? nativePackages() : null;
  for (const pkg of native?.packages ?? []) {
    const key = `${pkg.name}@${pkg.version}`;
    if (all.has(key) && all.get(key).native?.license !== pkg.native.license) {
      throw new NoticesError(`${key} kommt mit verschiedenen Lizenzangaben mehrfach vor.`);
    }
    add(pkg, pkg.place);
  }

  const problems = [];
  const entries = [...all.keys()]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key) => {
      const pkg = all.get(key);
      if (pkg.native !== undefined) {
        const accepted = packageLicense(pkg.name, pkg.native.license, ALLOWED);
        if (accepted === null) {
          problems.push(`${key}: Lizenz "${pkg.native.license}" ist nicht freigegeben.`);
        }
        const note = [pkg.native.note, accepted?.note].filter(Boolean).join(' ') || undefined;
        return {
          key,
          spdx: pkg.native.license,
          texts: pkg.native.texts,
          note,
          repository: pkg.native.repository,
          places: [...places.get(key)].sort(),
        };
      }
      const spdx = typeof pkg.manifest.license === 'string' ? pkg.manifest.license : 'UNBEKANNT';
      if (!ALLOWED.has(spdx)) problems.push(`${key}: Lizenz "${spdx}" ist nicht freigegeben.`);
      const { texts, note } = noticesFor(pkg);
      const repository =
        typeof pkg.manifest.repository === 'string'
          ? pkg.manifest.repository
          : pkg.manifest.repository?.url;
      return { key, spdx, texts, note, repository, places: [...places.get(key)].sort() };
    });
  for (const key of SUPPLEMENTS_BY_PACKAGE.keys()) {
    if (!all.has(key)) {
      problems.push(
        `Ergänzung für ${key} passt zu keinem ausgelieferten Paket (Version geändert? Angaben neu prüfen).`,
      );
    }
  }
  if (problems.length > 0) throw new NoticesError(problems.join('\n'));

  // Identical texts are printed once; every package refers to its text blocks by id.
  const blocks = new Map();
  for (const entry of entries) {
    entry.blockIds = entry.texts.map(({ title, body }) => {
      const id = createHash('sha256').update(body).digest('hex').slice(0, 12);
      if (!blocks.has(id)) blocks.set(id, { id, title, body, users: [] });
      blocks.get(id).users.push(entry.key);
      return id;
    });
  }

  const electron = packageInfo(resolvePackageDir('electron', root));
  const rule = '='.repeat(78);
  const thin = '-'.repeat(78);
  const out = [
    rule,
    'KRYPTRIS – HINWEISE ZU KOMPONENTEN DRITTER (THIRD-PARTY NOTICES)',
    rule,
    '',
    'Kryptris selbst steht unter der GNU General Public License, Version 3 oder (nach deiner',
    'Wahl) jeder späteren Version (SPDX: GPL-3.0-or-later); siehe LICENSE.txt.',
    '',
    'Kryptris enthält die unten aufgeführten Komponenten Dritter. Sie stehen unter ihren eigenen',
    'Lizenzen, deren Texte hier unverändert wiedergegeben sind. Alle sind mit der GPL-3.0',
    'vereinbar.',
    '',
    'Diese Datei wird mit scripts/generate-third-party-notices.mjs erzeugt. Bitte nicht von Hand',
    'bearbeiten.',
    '',
    thin,
    'ELECTRON UND CHROMIUM',
    thin,
    `Kryptris läuft auf Electron ${electron.version} (Lizenz: ${electron.manifest.license}). Electron enthält`,
    'Chromium, Node.js, V8, FFmpeg und weitere Komponenten. Ihre Lizenztexte liegen im',
    'Programmordner neben Kryptris.exe:',
    '  LICENSE.electron.txt     Lizenz von Electron (Wortlaut unten)',
    '  LICENSES.chromium.html   Lizenzen von Chromium und aller darin enthaltenen Komponenten',
    '',
    text(path.join(electron.dir, 'LICENSE')),
    '',
    ...(native === null
      ? []
      : [
          thin,
          'NATIVES MODUL (RUST)',
          thin,
          `${NATIVE_PLACE} ist in Rust geschrieben (Rust ${native.toolchain}). Es enthält die unten mit`,
          `„${NATIVE_PLACE}“ gekennzeichneten Crates und Teile der Rust-Standardbibliothek.`,
          'Die C-Laufzeit von Microsoft Visual C++ ist statisch gelinkt. Sie gehört als',
          'Systembibliothek zum Compiler (GPL-3.0, Abschnitt 1) und wird hier nicht aufgeführt.',
          'Builds mit Browser-Anbindung enthalten außerdem das Relay kryptris-browser-host.exe.',
          'Es ist ebenfalls in Rust geschrieben und enthält außer Teilen der',
          'Rust-Standardbibliothek keine Crates; die C-Laufzeit ist auch dort statisch gelinkt.',
          '',
        ]),
    thin,
    `ÜBERSICHT (${entries.length} Pakete)`,
    thin,
  ];
  for (const entry of entries) out.push(`${entry.key.padEnd(58)} ${entry.spdx}`);
  out.push('');
  for (const entry of entries) {
    out.push(rule, entry.key, rule);
    out.push(`Lizenz:      ${entry.spdx}`);
    out.push(`Enthalten:   ${entry.places.join(', ')}`);
    if (entry.repository) out.push(`Quelle:      ${entry.repository}`);
    for (const line of copyrightLines(entry.texts)) out.push(`Copyright:   ${line}`);
    if (entry.note) out.push(`Hinweis:     ${entry.note}`);
    out.push(
      `Texte:       ${entry.texts.map((t, i) => `${t.title} [${entry.blockIds[i]}]`).join(', ')}`,
      '',
    );
  }
  out.push(rule, 'LIZENZ- UND HINWEISTEXTE', rule, '');
  for (const block of [...blocks.values()].sort((a, b) => (a.id < b.id ? -1 : 1))) {
    out.push(
      thin,
      `[${block.id}] ${block.title}`,
      `Gilt für: ${block.users.join(', ')}`,
      thin,
      '',
      block.body,
      '',
    );
  }
  return {
    result: `${out.join('\n').replace(/[ \t]+$/gmu, '')}\n`,
    packages: entries.length,
    texts: blocks.size,
  };
}

try {
  const { result, packages, texts } = await render();
  if (check) {
    let current;
    try {
      current = readFileSync(OUTPUT, 'utf8').replace(/\r\n/gu, '\n');
    } catch {
      throw new NoticesError(`THIRD_PARTY_NOTICES.txt fehlt. ${REGENERATE}`);
    }
    if (current !== result) {
      throw new NoticesError(`THIRD_PARTY_NOTICES.txt ist veraltet. ${REGENERATE}`);
    }
    process.stdout.write(`Drittanbieter-Hinweise aktuell: ${packages} Pakete.\n`);
  } else {
    writeFileSync(OUTPUT, result);
    process.stdout.write(
      `THIRD_PARTY_NOTICES.txt geschrieben: ${packages} Pakete, ${texts} Texte, ${Buffer.byteLength(result)} Bytes.\n`,
    );
  }
} catch (error) {
  process.stderr.write(
    `Drittanbieter-Hinweise: ${error instanceof Error ? error.message : String(error)}\n`,
  );
  process.exitCode = 1;
}
