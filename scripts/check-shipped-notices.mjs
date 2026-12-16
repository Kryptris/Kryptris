// Release gate for the legal files of a packaged Kryptris:
//   node scripts/check-shipped-notices.mjs <app-dir> [<THIRD_PARTY_NOTICES.txt>]
// <app-dir> is release/win-unpacked, release/win-arm64-unpacked or the NSIS install folder; the
// notices default to the repository's. It fails unless LICENSE.txt (the canonical GPL-3.0 text),
// THIRD_PARTY_NOTICES.txt (identical to those notices), LICENSE.electron.txt and LICENSES.chromium.html lie next to the executable,
// and unless the notices list every package packed in resources/app.asar and every package vite
// bundles into the renderer and preload.
import { createHash } from 'node:crypto';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { bundledPackages } from './shipped-packages.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const GPL_3_SHA256 = '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986';
const LEGAL_FILES = [
  'LICENSE.txt',
  'THIRD_PARTY_NOTICES.txt',
  'LICENSE.electron.txt',
  'LICENSES.chromium.html',
];

const lf = (value) => value.replace(/\r\n/gu, '\n');

/** The name@version lines of the ÜBERSICHT section. */
function listedPackages(notices) {
  const lines = notices.split('\n');
  const start = lines.findIndex((line) => line.startsWith('ÜBERSICHT ('));
  const listed = new Set();
  if (start === -1) return listed;
  for (const line of lines.slice(start + 2)) {
    if (line.trim() === '') break;
    listed.add(line.split(/\s+/u)[0]);
  }
  return listed;
}

/** name@version of every package root (node_modules/<name>/package.json) in an asar archive. */
function asarPackages(file) {
  // Size pickle (UInt32 4, UInt32 header size), then the header pickle (UInt32 payload size,
  // UInt32 JSON size, JSON), then the file data.
  const asar = readFileSync(file);
  if (asar.readUInt32LE(0) !== 4) throw new Error(`Kein ASAR-Archiv: ${file}`);
  const headerSize = asar.readUInt32LE(4);
  const jsonSize = asar.readUInt32LE(12);
  if (16 + jsonSize > 8 + headerSize || 8 + headerSize > asar.length) {
    throw new Error(`ASAR-Header ungültig: ${file}`);
  }
  const header = JSON.parse(asar.subarray(16, 16 + jsonSize).toString('utf8'));
  const dataOffset = 8 + headerSize;
  const packages = new Set();
  const isPackageRoot = (parts) =>
    (parts.length >= 3 && parts.at(-3) === 'node_modules' && !parts.at(-2).startsWith('@')) ||
    (parts.length >= 4 && parts.at(-4) === 'node_modules' && parts.at(-3).startsWith('@'));
  (function walk(node, parts) {
    for (const [name, child] of Object.entries(node.files ?? {})) {
      const next = [...parts, name];
      if (child.files !== undefined) walk(child, next);
      else if (name === 'package.json' && isPackageRoot(next)) {
        if (child.unpacked === true || child.link !== undefined) continue;
        const start = dataOffset + Number(child.offset);
        const manifest = JSON.parse(asar.subarray(start, start + child.size).toString('utf8'));
        if (typeof manifest.name === 'string' && typeof manifest.version === 'string') {
          packages.add(`${manifest.name}@${manifest.version}`);
        }
      }
    }
  })(header, []);
  return packages;
}

function check(appDir, notices, bundled) {
  const problems = [];
  for (const file of LEGAL_FILES) {
    try {
      if (!statSync(path.join(appDir, file)).isFile()) problems.push(`${file} ist keine Datei.`);
    } catch {
      problems.push(`${file} fehlt neben der EXE.`);
    }
  }
  try {
    const sha = createHash('sha256')
      .update(readFileSync(path.join(appDir, 'LICENSE.txt')))
      .digest('hex');
    if (sha !== GPL_3_SHA256) problems.push('LICENSE.txt ist nicht der GPL-3.0-Originaltext.');
  } catch {
    // Reported above.
  }
  try {
    if (lf(readFileSync(path.join(appDir, 'THIRD_PARTY_NOTICES.txt'), 'utf8')) !== notices) {
      problems.push('Die mitgelieferte THIRD_PARTY_NOTICES.txt weicht von der des Repositorys ab.');
    }
  } catch {
    // Reported above.
  }

  const listed = listedPackages(notices);
  if (listed.size === 0) problems.push('Die Übersicht in THIRD_PARTY_NOTICES.txt ist leer.');
  const packed = asarPackages(path.join(appDir, 'resources', 'app.asar'));
  for (const key of [...packed].sort()) {
    if (!listed.has(key)) problems.push(`${key} liegt in app.asar, fehlt aber in den Hinweisen.`);
  }
  for (const key of [...bundled].sort()) {
    if (!listed.has(key)) problems.push(`${key} ist gebündelt, fehlt aber in den Hinweisen.`);
  }

  if (problems.length > 0) throw new Error(`${appDir}:\n  ${problems.join('\n  ')}`);
  process.stdout.write(
    `Hinweise vollständig: ${appDir} (${packed.size} Pakete in app.asar, ${bundled.size} gebündelt, ${listed.size} in der Übersicht)\n`,
  );
}

const [appDir, noticesFile = path.join(root, 'THIRD_PARTY_NOTICES.txt')] = process.argv.slice(2);
try {
  if (appDir === undefined) throw new Error('Ein Programmordner ist erforderlich.');
  const notices = lf(readFileSync(path.resolve(noticesFile), 'utf8'));
  const bundled = new Set((await bundledPackages(root)).map((pkg) => `${pkg.name}@${pkg.version}`));
  check(path.resolve(appDir), notices, bundled);
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
}
