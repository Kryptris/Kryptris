// Runs only on win32 (the windows-2025 CI job runs `pnpm test`): the Windows assumptions of
// ADR-0009 that Linux cannot show.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { resolveDataFolder } from '../../src/main/data-folder';

/** Holds <file> open like Chromium's process singleton (write access, read sharing only). */
function holdLikeChromium(file: string, deleteOnClose: boolean): Promise<ChildProcess> {
  const options = deleteOnClose ? "'DeleteOnClose'" : "'None'";
  const script =
    `$f = [System.IO.FileStream]::new('${file.replace(/'/gu, "''")}', 'OpenOrCreate', 'ReadWrite', 'Read', 4096, ${options}); ` +
    `[Console]::Out.WriteLine('held'); [Console]::Out.Flush(); Start-Sleep -Seconds 60; $f.Dispose()`;
  const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script]);
  return new Promise((resolve, reject) => {
    child.stdout.on('data', (chunk: Buffer) => {
      if (String(chunk).includes('held')) resolve(child);
    });
    child.on('error', reject);
    child.on('exit', (code) => reject(new Error(`powershell exited early: ${String(code)}`)));
  });
}

const held: ChildProcess[] = [];
const roots: string[] = [];

afterEach(async () => {
  for (const child of held.splice(0)) {
    const exited = new Promise((resolve) => child.once('exit', resolve));
    child.kill();
    await exited;
  }
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

function seededAppData(): string {
  const appData = mkdtempSync(path.join(tmpdir(), 'kryptris-datenordner-win-'));
  roots.push(appData);
  mkdirSync(path.join(appData, 'Vaulta', 'data'), { recursive: true });
  writeFileSync(path.join(appData, 'Vaulta', 'data', 'profile.json'), '{}');
  return appData;
}

describe.runIf(process.platform === 'win32')('Datenordner-Umzug unter Windows', () => {
  it('NTFS verweigert das Umbenennen, solange eine Datei darin wie von Chromium offen ist', async () => {
    const appData = seededAppData();
    const legacy = path.join(appData, 'Vaulta');
    held.push(await holdLikeChromium(path.join(legacy, 'data', 'held.bin'), false));
    let code: string | undefined;
    try {
      renameSync(legacy, path.join(appData, 'Kryptris'));
    } catch (error) {
      code = (error as NodeJS.ErrnoException).code;
    }
    expect(['EPERM', 'EACCES', 'EBUSY']).toContain(code);

    // The resolver retries for at most a second, then keeps the old folder untouched.
    const decision = resolveDataFolder({ appData, platform: 'win32' });

    expect(decision).toMatchObject({ outcome: 'rename-failed', folder: legacy });
    expect(existsSync(path.join(appData, 'Kryptris'))).toBe(false);
  });

  it('erkennt eine laufende ältere Version an Vaulta\\lockfile und benennt nichts um', async () => {
    const appData = seededAppData();
    held.push(await holdLikeChromium(path.join(appData, 'Vaulta', 'lockfile'), true));

    const decision = resolveDataFolder({ appData, platform: 'win32' });

    expect(decision.outcome).toBe('legacy-in-use');
    expect(existsSync(path.join(appData, 'Kryptris'))).toBe(false);
  });

  it('behandelt einen kleingeschriebenen Ordner "kryptris" als vorhandenes Ziel', () => {
    const appData = seededAppData();
    mkdirSync(path.join(appData, 'kryptris')); // what Electron creates if userData is read too early

    const decision = resolveDataFolder({ appData, platform: 'win32' });

    expect(decision).toMatchObject({
      outcome: 'target-without-data',
      folder: path.join(appData, 'Vaulta'),
    });
  });
});
