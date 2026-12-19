// Packs the release build of the browser extension (dist-extension/, ADR 0012) into the ZIP that
// the owner uploads to the Chrome Web Store and to Edge Add-ons:
//
//   node scripts/pack-extension.mjs <dist-extension> <Kryptris-<version>-browser-extension.zip>
//
// The extension is a release artifact of its own and never part of the app. The ZIP holds the
// folder's files at its root (manifest.json first, then sorted), with a fixed time stamp, so the
// same build gives the same bytes. It refuses a folder that scripts/check-extension.mjs refuses
// for the release variant (the test variant included) and a manifest whose version is not the
// one of package.json.
import { createWriteStream, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { ZipFile } from 'yazl';

import { checkExtension } from './check-extension.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
/** The earliest time a ZIP entry can carry (DOS date); the stores do not read it. */
const FIXED_TIME = new Date(1980, 0, 1, 0, 0, 0);

/** The files of `dir` as forward-slash paths, manifest.json first, the rest sorted. */
export function extensionFiles(dir) {
  const files = [];
  (function walk(current) {
    for (const item of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, item.name);
      if (item.isDirectory()) walk(full);
      else if (item.isFile()) files.push(path.relative(dir, full).split(path.sep).join('/'));
      else throw new Error(`Weder Datei noch Ordner: ${full}`);
    }
  })(dir);
  return files.sort((a, b) =>
    a === 'manifest.json' ? -1 : b === 'manifest.json' ? 1 : a < b ? -1 : a > b ? 1 : 0,
  );
}

/** Writes the ZIP of `dir` to `zipPath` (which must not exist yet); returns the entries. */
export async function writeExtensionZip(dir, zipPath) {
  const zip = new ZipFile();
  const files = extensionFiles(dir);
  for (const file of files) {
    zip.addBuffer(readFileSync(path.join(dir, ...file.split('/'))), file, {
      mtime: FIXED_TIME,
      mode: 0o100644,
    });
  }
  zip.end();
  await pipeline(zip.outputStream, createWriteStream(zipPath, { flags: 'wx' }));
  return files;
}

/** Checks `dir` as the release extension of this version, then writes its ZIP. */
export async function packExtension(dir, zipPath) {
  const problems = checkExtension(dir, 'release');
  if (problems.length > 0) throw new Error(`${dir}:\n  ${problems.join('\n  ')}`);
  const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  const manifest = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
  if (manifest.version !== version) {
    throw new Error(`manifest.json hat die Version ${manifest.version}, erwartet ${version}.`);
  }
  return writeExtensionZip(dir, zipPath);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [dir, zipPath, ...rest] = process.argv.slice(2);
  try {
    if (dir === undefined || zipPath === undefined || rest.length > 0) {
      throw new Error('Aufruf: node scripts/pack-extension.mjs <dist-extension> <ZIP>');
    }
    const files = await packExtension(path.resolve(dir), path.resolve(zipPath));
    process.stdout.write(`${zipPath}: ${files.length} Dateien der Release-Erweiterung\n`);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exitCode = 1;
  }
}
