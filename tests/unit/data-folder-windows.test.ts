// Runs only on win32 (the windows-2025 CI job runs `pnpm test`): the Windows assumptions of
// ADR-0009 that Linux cannot show.
import {
  closeSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  renameSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { resolveDataFolder } from '../../src/main/data-folder';

/**
 * libuv's flag for an open without any sharing (include/uv/win.h: UV_FS_O_EXLOCK 0x10000000;
 * src/win/fs.c fs__open passes share mode 0 to CreateFileW for it). Node does not export it on
 * Windows but hands numeric flags to libuv unchanged.
 */
const UV_FS_O_EXLOCK = 0x10000000;

/**
 * Holds <file> open in this process the way Chromium's process singleton holds its lockfile:
 * with write access and without FILE_SHARE_DELETE (Chromium shares read only; this shares
 * nothing). NTFS refuses to rename a folder while a file below it is open, so the rename is
 * refused at least as strictly. The open is synchronous: no helper process whose start-up time
 * counts against the test, and the handle is registered before anything can time out.
 */
function holdLikeChromium(file: string): void {
  held.push(openSync(file, constants.O_RDWR | constants.O_CREAT | UV_FS_O_EXLOCK));
}

const held: number[] = [];
const roots: string[] = [];

afterEach(() => {
  for (const fd of held.splice(0)) closeSync(fd);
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
  it('NTFS verweigert das Umbenennen, solange eine Datei darin wie von Chromium offen ist', () => {
    const appData = seededAppData();
    const legacy = path.join(appData, 'Vaulta');
    holdLikeChromium(path.join(legacy, 'data', 'held.bin'));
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

  it('erkennt eine laufende ältere Version an Vaulta\\lockfile und benennt nichts um', () => {
    const appData = seededAppData();
    holdLikeChromium(path.join(appData, 'Vaulta', 'lockfile'));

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
