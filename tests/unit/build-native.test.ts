import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const BUILD_NATIVE = path.resolve('scripts/build-native.mjs');
const FIXTURES = path.resolve('tests/fixtures/native');

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

function run(...args: string[]): { status: number | null; stdout: string; stderr: string } {
  const result = spawnSync(process.execPath, [BUILD_NATIVE, ...args], { encoding: 'utf8' });
  return { status: result.status, stdout: result.stdout, stderr: result.stderr };
}

interface SyntheticPe {
  machine?: number;
  magic?: number;
  characteristics?: number;
  imports?: string[];
  delayImports?: string[];
  /** Delay descriptors without the RVA attribute (virtual addresses), as old linkers wrote. */
  delayVaBased?: boolean;
  /** Import directory RVA override, for a directory outside every section. */
  importRva?: number;
}

/**
 * A minimal PE32+ image with one section (RVA 0x1000 at file offset 0x200): import descriptors at
 * 0x1000, delay-load descriptors at 0x1100, names from 0x1180.
 */
function syntheticPe(options: SyntheticPe = {}): Buffer {
  const file = Buffer.alloc(0x400);
  file.write('MZ', 0, 'latin1');
  file.writeUInt32LE(0x40, 0x3c);
  file.write('PE\0\0', 0x40, 'latin1');
  const coff = 0x44;
  file.writeUInt16LE(options.machine ?? 0x8664, coff);
  file.writeUInt16LE(1, coff + 2);
  file.writeUInt16LE(240, coff + 16);
  file.writeUInt16LE(options.characteristics ?? 0x2022, coff + 18);
  const optional = coff + 20;
  file.writeUInt16LE(options.magic ?? 0x20b, optional);
  file.writeBigUInt64LE(0x180000000n, optional + 24);
  file.writeUInt32LE(16, optional + 108);
  const section = optional + 240;
  file.write('.rdata', section, 'latin1');
  file.writeUInt32LE(0x1000, section + 8);
  file.writeUInt32LE(0x1000, section + 12);
  file.writeUInt32LE(0x200, section + 16);
  file.writeUInt32LE(0x200, section + 20);
  const fileOffset = (rva: number): number => rva - 0x1000 + 0x200;

  let nameRva = 0x1180;
  const addName = (name: string): number => {
    const rva = nameRva;
    file.write(`${name}\0`, fileOffset(rva), 'latin1');
    nameRva += name.length + 1;
    return rva;
  };
  const imports = options.imports ?? ['KERNEL32.dll'];
  imports.forEach((name, index) => {
    file.writeUInt32LE(addName(name), fileOffset(0x1000 + index * 20) + 12);
  });
  file.writeUInt32LE(options.importRva ?? 0x1000, optional + 112 + 8);
  file.writeUInt32LE((imports.length + 1) * 20, optional + 116 + 8);
  const delayImports = options.delayImports ?? [];
  delayImports.forEach((name, index) => {
    const at = fileOffset(0x1100 + index * 32);
    const rva = addName(name);
    file.writeUInt32LE(options.delayVaBased === true ? 0 : 1, at);
    file.writeUInt32LE(options.delayVaBased === true ? 0x10000000 + rva : rva, at + 4);
  });
  if (delayImports.length > 0) {
    file.writeUInt32LE(0x1100, optional + 112 + 13 * 8);
    file.writeUInt32LE((delayImports.length + 1) * 32, optional + 116 + 13 * 8);
  }
  return file;
}

async function writeFixture(name: string, content: Buffer): Promise<string> {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-native-'));
  directories.push(dir);
  const file = path.join(dir, name);
  await writeFile(file, content);
  return file;
}

describe('build-native.mjs: PE checks on real lld-linked DLLs', () => {
  it.each([
    ['x64-static.dll', 'x64', 'Maschine 0x8664'],
    ['arm64-static.dll', 'arm64', 'Maschine 0xaa64'],
  ])('accepts %s for %s with system-DLL imports only', (file, arch, machine) => {
    const result = run(`--check=${path.join(FIXTURES, file)}`, `--arch=${arch}`);
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      `(${arch}): ${machine}, Importe: KERNEL32.dll; verzögert: USER32.dll`,
    );
  });

  it('rejects a dynamic VCRUNTIME import', () => {
    const result = run(`--check=${path.join(FIXTURES, 'x64-vcruntime.dll')}`, '--arch=x64');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'Import VCRUNTIME140.dll: dynamische C-Laufzeit (die CRT muss statisch gelinkt sein).',
    );
  });

  it('rejects an api-ms-win-crt DLL even when it is only delay-loaded', () => {
    const result = run(`--check=${path.join(FIXTURES, 'arm64-crt-delay.dll')}`, '--arch=arm64');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'Verzögerter Import api-ms-win-crt-runtime-l1-1-0.dll: dynamische C-Laufzeit',
    );
    expect(result.stderr).not.toContain('KERNEL32');
  });

  it('rejects the machine type of the other architecture', () => {
    const x64AsArm = run(`--check=${path.join(FIXTURES, 'x64-static.dll')}`, '--arch=arm64');
    expect(x64AsArm.status).toBe(1);
    expect(x64AsArm.stderr).toContain('Maschinentyp 0x8664, erwartet 0xaa64 (arm64).');
    const armAsX64 = run(`--check=${path.join(FIXTURES, 'arm64-static.dll')}`, '--arch=x64');
    expect(armAsX64.status).toBe(1);
    expect(armAsX64.stderr).toContain('Maschinentyp 0xaa64, erwartet 0x8664 (x64).');
  });
});

describe('build-native.mjs: PE checks on synthesised headers', () => {
  it('reads the synthetic image like a real one', async () => {
    const file = await writeFixture('ok.node', syntheticPe({ delayImports: ['USER32.dll'] }));
    const result = run(`--check=${file}`, '--arch=x64');
    expect(result.stderr).toBe('');
    expect(result.stdout).toContain('Importe: KERNEL32.dll; verzögert: USER32.dll');
  });

  it.each([
    'MSVCP140.dll',
    'msvcp140_1.dll',
    'vcruntime140_1.DLL',
    'MSVCR120.dll',
    'ucrtbase.dll',
    'API-MS-WIN-CRT-HEAP-L1-1-0.DLL',
    'node.exe',
    'NODE.DLL',
  ])('rejects the import %s, in any case', async (name) => {
    const file = await writeFixture('bad.node', syntheticPe({ imports: ['KERNEL32.dll', name] }));
    const result = run(`--check=${file}`, '--arch=x64');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`Import ${name}: `);
  });

  it('accepts system DLLs whose names only resemble the CRT', async () => {
    const file = await writeFixture(
      'ok.node',
      syntheticPe({ imports: ['KERNEL32.dll', 'api-ms-win-core-synch-l1-2-0.dll', 'ntdll.dll'] }),
    );
    expect(run(`--check=${file}`, '--arch=x64').status).toBe(0);
  });

  it('rejects delay-load descriptors with virtual addresses instead of reading them', async () => {
    const file = await writeFixture(
      'va.node',
      syntheticPe({ delayImports: ['USER32.dll'], delayVaBased: true }),
    );
    const result = run(`--check=${file}`, '--arch=x64');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Ein verzögerter Import nutzt das veraltete Adressformat.');
  });

  it('rejects a 32-bit image, an executable and a non-PE file', async () => {
    const pe32 = await writeFixture('pe32.node', syntheticPe({ magic: 0x10b }));
    expect(run(`--check=${pe32}`, '--arch=x64').stderr).toContain('Kein PE32+-Abbild (64 Bit).');
    const exe = await writeFixture('exe.node', syntheticPe({ characteristics: 0x0022 }));
    expect(run(`--check=${exe}`, '--arch=x64').stderr).toContain('Die Datei ist keine DLL.');
    const text = await writeFixture('text.node', Buffer.from('MZ but nothing else'));
    const result = run(`--check=${text}`, '--arch=x64');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Der DOS-Header liegt außerhalb der Datei.');
  });

  it('fails closed on truncated or inconsistent tables', async () => {
    const truncated = await writeFixture('cut.node', syntheticPe().subarray(0, 0x160));
    const cut = run(`--check=${truncated}`, '--arch=x64');
    expect(cut.status).toBe(1);
    expect(cut.stderr).toContain('Die Abschnittstabelle liegt außerhalb der Datei.');

    const outside = await writeFixture('rva.node', syntheticPe({ importRva: 0x9000 }));
    const lost = run(`--check=${outside}`, '--arch=x64');
    expect(lost.status).toBe(1);
    expect(lost.stderr).toContain('Die Importtabelle (RVA 0x9000) liegt in keinem Abschnitt.');

    // The descriptor runs past the raw data of its section.
    const pastEnd = await writeFixture('end.node', syntheticPe({ importRva: 0x11f8 }));
    expect(run(`--check=${pastEnd}`, '--arch=x64').stderr).toContain(
      'Die Importtabelle reicht über das Ende seines Abschnitts hinaus.',
    );

    const unterminated = syntheticPe();
    unterminated.fill(0x41, 0x200 + 0x180, 0x400);
    const noEnd = await writeFixture('name.node', unterminated);
    expect(run(`--check=${noEnd}`, '--arch=x64').stderr).toContain(
      'Ein DLL-Name ist leer, zu lang oder nicht abgeschlossen.',
    );
  });
});

describe('build-native.mjs --browser-host: the relay executable', () => {
  it.each([
    ['x64-console.exe', 'x64', 'Maschine 0x8664'],
    ['arm64-console.exe', 'arm64', 'Maschine 0xaa64'],
  ])('accepts %s for %s: console program with system-DLL imports', (file, arch, machine) => {
    const result = run(`--check=${path.join(FIXTURES, file)}`, `--arch=${arch}`, '--browser-host');
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(
      `(${arch}): ${machine}, Importe: KERNEL32.dll, ntdll.dll; verzögert: keine`,
    );
  });

  it('rejects a GUI program, which Chrome would start visibly', () => {
    const result = run(
      `--check=${path.join(FIXTURES, 'x64-gui.exe')}`,
      '--arch=x64',
      '--browser-host',
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Subsystem 2, erwartet 3 (Konsole).');
  });

  it('rejects any DLL outside the allow-list, such as the network DLL', () => {
    const result = run(
      `--check=${path.join(FIXTURES, 'x64-ws2.exe')}`,
      '--arch=x64',
      '--browser-host',
    );
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(
      'Import WS2_32.dll: nicht in der Liste der erlaubten System-DLLs.',
    );
  });

  it('rejects a DLL, a delay-loaded import and the wrong machine', () => {
    const dll = run(
      `--check=${path.join(FIXTURES, 'x64-static.dll')}`,
      '--arch=x64',
      '--browser-host',
    );
    expect(dll.status).toBe(1);
    expect(dll.stderr).toContain('Die Datei ist kein Programm (EXE).');
    expect(dll.stderr).toContain('Verzögerter Import USER32.dll: das Relay lädt nichts verzögert.');
    const machine = run(
      `--check=${path.join(FIXTURES, 'x64-console.exe')}`,
      '--arch=arm64',
      '--browser-host',
    );
    expect(machine.stderr).toContain('Maschinentyp 0x8664, erwartet 0xaa64 (arm64).');
  });

  it('keeps the module check strict: an executable is no module', () => {
    const result = run(`--check=${path.join(FIXTURES, 'x64-console.exe')}`, '--arch=x64');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Die Datei ist keine DLL.');
  });

  it('builds the relay with the pipe prefix of KRYPTRIS_BUILD_VARIANT', async () => {
    const { relayBuildEnv } = (await import(pathToFileURL(BUILD_NATIVE).href)) as {
      relayBuildEnv: (env: Record<string, string | undefined>) => {
        variant: string;
        env: Record<string, string | undefined>;
      };
    };
    expect(relayBuildEnv({}).env.KRYPTRIS_PIPE_PREFIX).toBe('kryptris-browser-');
    expect(relayBuildEnv({ KRYPTRIS_BUILD_VARIANT: 'release' }).variant).toBe('release');
    expect(relayBuildEnv({ KRYPTRIS_BUILD_VARIANT: 'experimental' }).env).toMatchObject({
      KRYPTRIS_PIPE_PREFIX: 'kryptris-browser-exp-',
    });
    expect(() => relayBuildEnv({ KRYPTRIS_BUILD_VARIANT: 'other' })).toThrow(/Unbekannte/u);
  });
});

describe('build-native.mjs: command line', () => {
  it('rejects unknown arguments and architectures', () => {
    expect(run('--release').stderr).toContain('Unbekannte Argumente: --release');
    expect(run('--arch=ia32').stderr).toContain('Nicht unterstützte Architektur: ia32');
  });

  it.skipIf(process.platform === 'win32')('builds only on Windows', () => {
    const result = run('--arch=x64');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Das native Modul wird nur unter Windows gebaut');
  });
});
