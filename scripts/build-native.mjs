// Builds the Node-API module of native/ (ADR-0010) or the browser relay (ADR 0012) and checks
// the result:
//
//   node scripts/build-native.mjs [--arch=x64|arm64]           Windows only: cargo build, copy to
//                                                             native/dist/<arch>/, check, SHA256SUMS
//   node scripts/build-native.mjs --check=<file> [--arch=...]  checks an existing module only
//   ... --browser-host                                         the same for kryptris-browser-host.exe,
//                                                             in native/dist/browser-host/<arch>/
//
// The arch defaults to the one of the running Node. The check reads the PE file itself: machine
// type of the arch, a DLL, and no import (normal or delay-loaded) of the dynamic C runtime
// (VCRUNTIME*, MSVCP*, MSVCR*, ucrtbase, api-ms-win-crt-*: native/.cargo/config.toml links the CRT
// statically) or of node.exe/node.dll (Node-API symbols are resolved at runtime, so the same file
// loads in Node and in Electron). native/dist/ is ignored by git; electron-builder copies
// native/dist/<arch>/kryptris_native.node to resources/native/ of the package (build.extraResources).
//
// The relay is an executable of the console subsystem (so that Chrome and Edge start it hidden)
// that imports only the system DLLs the Rust standard library uses: no network DLL, no C runtime,
// nothing delay-loaded. Its pipe prefix comes from KRYPTRIS_BUILD_VARIANT (release by default),
// so a test build's relay never finds the pipe of the installed Kryptris. Next to SHA256SUMS it
// writes BUILD_VARIANT; scripts/write-features.mjs embeds the hash only into that variant.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { featuresFor } from './write-features.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NATIVE_DIR = path.join(root, 'native');
const CRATE = 'kryptris-native';
const MODULE_FILE = 'kryptris_native.node';
const RELAY_CRATE = 'kryptris-browser-host';
const RELAY_FILE = 'kryptris-browser-host.exe';

/** The only DLLs the relay may import (the Rust standard library's), compared in lower case. */
const RELAY_IMPORTS = new Set([
  'kernel32.dll',
  'ntdll.dll',
  'api-ms-win-core-synch-l1-2-0.dll',
  'bcryptprimitives.dll',
  'advapi32.dll',
  'userenv.dll',
]);
const IMAGE_FILE_EXECUTABLE_IMAGE = 0x0002;
const SUBSYSTEM_CONSOLE = 3;

const ARCHES = new Map([
  ['x64', { triple: 'x86_64-pc-windows-msvc', machine: 0x8664 }],
  ['arm64', { triple: 'aarch64-pc-windows-msvc', machine: 0xaa64 }],
]);

const FORBIDDEN_IMPORTS = [
  {
    pattern: /^(?:vcruntime|msvcp|msvcr|ucrtbase|api-ms-win-crt-)/iu,
    reason: 'dynamische C-Laufzeit (die CRT muss statisch gelinkt sein)',
  },
  {
    pattern: /^node\.(?:exe|dll)$/iu,
    reason: 'bindet an Node selbst (in Electron nicht ladbar)',
  },
];

const IMAGE_FILE_DLL = 0x2000;
const PE32_PLUS = 0x20b;
const MAX_DESCRIPTORS = 4096;
const MAX_NAME = 256;

class PeError extends Error {}

/** Machine, imported DLLs and delay-loaded DLLs of a PE32+ file; malformed input fails closed. */
function readPe(buffer) {
  const need = (offset, length, what) => {
    if (!Number.isInteger(offset) || offset < 0 || offset + length > buffer.length) {
      throw new PeError(`${what} liegt außerhalb der Datei.`);
    }
    return offset;
  };
  need(0, 0x40, 'Der DOS-Header');
  if (buffer.toString('latin1', 0, 2) !== 'MZ') throw new PeError('Keine PE-Datei (MZ fehlt).');
  const pe = need(buffer.readUInt32LE(0x3c), 24, 'Der PE-Header');
  if (buffer.toString('latin1', pe, pe + 4) !== 'PE\0\0') {
    throw new PeError('Keine PE-Datei (PE-Signatur fehlt).');
  }
  const coff = pe + 4;
  const machine = buffer.readUInt16LE(coff);
  const sectionCount = buffer.readUInt16LE(coff + 2);
  const optionalSize = buffer.readUInt16LE(coff + 16);
  const characteristics = buffer.readUInt16LE(coff + 18);
  const optional = need(coff + 20, optionalSize, 'Der optionale Header');
  if (optionalSize < 112 || buffer.readUInt16LE(optional) !== PE32_PLUS) {
    throw new PeError('Kein PE32+-Abbild (64 Bit).');
  }
  const directoryCount = Math.min(
    buffer.readUInt32LE(optional + 108),
    Math.floor((optionalSize - 112) / 8),
  );
  const directory = (index) =>
    index < directoryCount
      ? {
          rva: buffer.readUInt32LE(optional + 112 + index * 8),
          size: buffer.readUInt32LE(optional + 116 + index * 8),
        }
      : { rva: 0, size: 0 };

  const sectionTable = need(optional + optionalSize, sectionCount * 40, 'Die Abschnittstabelle');
  const sections = [];
  for (let index = 0; index < sectionCount; index += 1) {
    const at = sectionTable + index * 40;
    sections.push({
      virtualSize: buffer.readUInt32LE(at + 8),
      virtualAddress: buffer.readUInt32LE(at + 12),
      rawSize: buffer.readUInt32LE(at + 16),
      rawPointer: buffer.readUInt32LE(at + 20),
    });
  }
  const offsetOf = (rva, length, what) => {
    for (const section of sections) {
      const start = section.virtualAddress;
      if (rva < start || rva >= start + Math.max(section.virtualSize, section.rawSize)) continue;
      const delta = rva - start;
      if (delta + length > section.rawSize) {
        throw new PeError(`${what} reicht über das Ende seines Abschnitts hinaus.`);
      }
      return need(section.rawPointer + delta, length, what);
    }
    throw new PeError(`${what} (RVA 0x${rva.toString(16)}) liegt in keinem Abschnitt.`);
  };
  const nameAt = (rva) => {
    const start = offsetOf(rva, 1, 'Ein DLL-Name');
    const end = buffer.indexOf(0, start);
    if (end === -1 || end - start > MAX_NAME || end === start) {
      throw new PeError('Ein DLL-Name ist leer, zu lang oder nicht abgeschlossen.');
    }
    const name = buffer.toString('latin1', start, end);
    if (!/^[\x21-\x7e]+$/u.test(name)) throw new PeError('Ein DLL-Name ist kein ASCII-Text.');
    return name;
  };
  const descriptors = (dir, size, read, what) => {
    const names = [];
    if (dir.rva === 0) return names;
    for (let index = 0; ; index += 1) {
      if (index >= MAX_DESCRIPTORS) throw new PeError(`${what}: zu viele Einträge.`);
      const at = offsetOf(dir.rva + index * size, size, what);
      if (buffer.subarray(at, at + size).every((byte) => byte === 0)) return names;
      names.push(read(at));
    }
  };

  const imports = descriptors(
    directory(1),
    20,
    (at) => nameAt(buffer.readUInt32LE(at + 12)),
    'Die Importtabelle',
  );
  const delayImports = descriptors(
    directory(13),
    32,
    (at) => {
      // Attribute bit 0 marks RVAs. Without it the fields are 32-bit virtual addresses (old
      // linkers, 32-bit images only), which a PE32+ image cannot hold.
      if ((buffer.readUInt32LE(at) & 1) !== 1) {
        throw new PeError('Ein verzögerter Import nutzt das veraltete Adressformat.');
      }
      return nameAt(buffer.readUInt32LE(at + 4));
    },
    'Die Tabelle der verzögerten Importe',
  );
  return {
    machine,
    isDll: (characteristics & IMAGE_FILE_DLL) !== 0,
    isExecutable: (characteristics & IMAGE_FILE_EXECUTABLE_IMAGE) !== 0,
    // Subsystem: offset 68 of the PE32+ optional header (inside the 112 bytes checked above).
    subsystem: buffer.readUInt16LE(optional + 68),
    imports,
    delayImports,
  };
}

/** Problems of a module file for an arch; an empty list means the module passes. */
function checkModule(buffer, arch) {
  const expected = ARCHES.get(arch);
  const pe = readPe(buffer);
  const problems = [];
  if (pe.machine !== expected.machine) {
    problems.push(
      `Maschinentyp 0x${pe.machine.toString(16)}, erwartet 0x${expected.machine.toString(16)} (${arch}).`,
    );
  }
  if (!pe.isDll) problems.push('Die Datei ist keine DLL.');
  for (const [list, label] of [
    [pe.imports, 'Import'],
    [pe.delayImports, 'Verzögerter Import'],
  ]) {
    for (const name of list) {
      const rule = FORBIDDEN_IMPORTS.find(({ pattern }) => pattern.test(name));
      if (rule !== undefined) problems.push(`${label} ${name}: ${rule.reason}.`);
    }
  }
  return { pe, problems };
}

/** Problems of a relay executable for an arch; an empty list means it passes. */
function checkRelay(buffer, arch) {
  const expected = ARCHES.get(arch);
  const pe = readPe(buffer);
  const problems = [];
  if (pe.machine !== expected.machine) {
    problems.push(
      `Maschinentyp 0x${pe.machine.toString(16)}, erwartet 0x${expected.machine.toString(16)} (${arch}).`,
    );
  }
  if (pe.isDll || !pe.isExecutable) problems.push('Die Datei ist kein Programm (EXE).');
  if (pe.subsystem !== SUBSYSTEM_CONSOLE) {
    problems.push(`Subsystem ${pe.subsystem}, erwartet ${SUBSYSTEM_CONSOLE} (Konsole).`);
  }
  for (const name of pe.imports) {
    if (!RELAY_IMPORTS.has(name.toLowerCase())) {
      problems.push(`Import ${name}: nicht in der Liste der erlaubten System-DLLs.`);
    }
  }
  for (const name of pe.delayImports) {
    problems.push(`Verzögerter Import ${name}: das Relay lädt nichts verzögert.`);
  }
  return { pe, problems };
}

function check(file, arch, relay = false) {
  const { pe, problems } = (relay ? checkRelay : checkModule)(readFileSync(file), arch);
  if (problems.length > 0) throw new PeError(`${file}:\n  ${problems.join('\n  ')}`);
  process.stdout.write(
    `${file} (${arch}): Maschine 0x${pe.machine.toString(16)}, Importe: ${pe.imports.join(', ') || 'keine'}; ` +
      `verzögert: ${pe.delayImports.join(', ') || 'keine'}\n`,
  );
}

/** cwd native/ so that rust-toolchain.toml and .cargo/config.toml apply. --target keeps the
 * static-CRT rustflags off build scripts and proc macros. */
function cargoBuild(crate, triple, env = process.env) {
  if (process.platform !== 'win32') {
    throw new Error('Das native Modul wird nur unter Windows gebaut (MSVC-Linker).');
  }
  const cargo = spawnSync(
    'cargo',
    ['build', '--locked', '--release', '--package', crate, '--target', triple],
    { cwd: NATIVE_DIR, env, stdio: 'inherit', shell: false, windowsHide: true },
  );
  if (cargo.error !== undefined) throw cargo.error;
  if (cargo.status !== 0)
    throw new Error(`cargo build ist mit Status ${cargo.status} fehlgeschlagen.`);
}

/** The environment of the relay build: PIPE_PREFIX of KRYPTRIS_BUILD_VARIANT (release if unset). */
export function relayBuildEnv(env = process.env) {
  const { BUILD_VARIANT, PIPE_PREFIX } = featuresFor(env.KRYPTRIS_BUILD_VARIANT ?? 'release');
  return { variant: BUILD_VARIANT, env: { ...env, KRYPTRIS_PIPE_PREFIX: PIPE_PREFIX } };
}

function buildRelay(arch) {
  const { triple } = ARCHES.get(arch);
  const { variant, env } = relayBuildEnv();
  cargoBuild(RELAY_CRATE, triple, env);
  const outDir = path.join(NATIVE_DIR, 'dist', 'browser-host', arch);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const target = path.join(outDir, RELAY_FILE);
  copyFileSync(path.join(NATIVE_DIR, 'target', triple, 'release', RELAY_FILE), target);
  check(target, arch, true);
  const sha = createHash('sha256').update(readFileSync(target)).digest('hex');
  writeFileSync(path.join(outDir, 'SHA256SUMS'), `${sha}  ${RELAY_FILE}\n`);
  // scripts/write-features.mjs embeds the hash only into a build of the same variant.
  writeFileSync(path.join(outDir, 'BUILD_VARIANT'), `${variant}\n`);
  process.stdout.write(
    `${sha}  native/dist/browser-host/${arch}/${RELAY_FILE} (Variante ${variant}, Pipe-Präfix ${env.KRYPTRIS_PIPE_PREFIX})\n`,
  );
}

function build(arch) {
  const { triple } = ARCHES.get(arch);
  cargoBuild(CRATE, triple);

  const outDir = path.join(NATIVE_DIR, 'dist', arch);
  rmSync(outDir, { recursive: true, force: true });
  mkdirSync(outDir, { recursive: true });
  const target = path.join(outDir, MODULE_FILE);
  copyFileSync(path.join(NATIVE_DIR, 'target', triple, 'release', 'kryptris_native.dll'), target);
  check(target, arch);
  const sha = createHash('sha256').update(readFileSync(target)).digest('hex');
  writeFileSync(path.join(outDir, 'SHA256SUMS'), `${sha}  ${MODULE_FILE}\n`);
  process.stdout.write(`${sha}  native/dist/${arch}/${MODULE_FILE}\n`);
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const args = process.argv.slice(2);
    const option = (name) =>
      args.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
    const relay = args.includes('--browser-host');
    const unknown = args.filter(
      (arg) => arg !== '--browser-host' && !/^--(?:arch|check)=./u.test(arg),
    );
    if (unknown.length > 0) throw new Error(`Unbekannte Argumente: ${unknown.join(' ')}`);
    const arch = option('arch') ?? process.arch;
    if (!ARCHES.has(arch))
      throw new Error(`Nicht unterstützte Architektur: ${arch} (x64 oder arm64).`);
    const file = option('check');
    if (file !== undefined) check(path.resolve(file), arch, relay);
    else if (relay) buildRelay(arch);
    else build(arch);
  } catch (error) {
    process.stderr.write(
      `Natives Modul: ${error instanceof Error ? error.message : String(error)}\n`,
    );
    process.exitCode = 1;
  }
}
