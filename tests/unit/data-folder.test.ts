import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import ts from 'typescript';
import { afterEach, describe, expect, it } from 'vitest';

import {
  dataFolderMove,
  holdsVaultData,
  pathAfterMove,
  resolveDataFolder,
  stillSameFolder,
  type DataFolderDecision,
  type DataFolderFs,
  type DataFolderOutcome,
} from '../../src/main/data-folder';

const roots: string[] = [];

afterEach(() => {
  for (const root of roots.splice(0)) {
    spawnSync('chattr', ['-i', root]);
    fs.rmSync(root, { recursive: true, force: true });
  }
});

function tempAppData(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kryptris-datenordner-'));
  roots.push(root);
  return root;
}

/** Relative path plus sha256 for files, 'dir' or the link target: the folder's fingerprint. */
function fingerprint(root: string): string {
  const out: string[] = [];
  const walk = (dir: string, relative: string): void => {
    const entries = fs
      .readdirSync(dir, { withFileTypes: true })
      .sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const absolute = path.join(dir, entry.name);
      const name = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isSymbolicLink()) out.push(`${name} link:${fs.readlinkSync(absolute)}`);
      else if (entry.isDirectory()) {
        out.push(`${name}/ dir`);
        walk(absolute, name);
      } else {
        const digest = createHash('sha256').update(fs.readFileSync(absolute)).digest('hex');
        out.push(`${name} ${digest}`);
      }
    }
  };
  walk(root, '');
  return out.join('\n');
}

/** A userData-style folder with a synthetic profile under data/ and Chromium state. */
function seedProfileFolder(folder: string): void {
  fs.mkdirSync(path.join(folder, 'data', 'vaults'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'data', 'profile.json'), '{"synthetisch":true}');
  fs.writeFileSync(path.join(folder, 'data', 'audit.vaulta'), 'synthetisch');
  fs.writeFileSync(path.join(folder, 'data', 'vaults', 'tresor.vaulta'), 'synthetisch');
  fs.mkdirSync(path.join(folder, 'logs'));
  fs.writeFileSync(path.join(folder, 'logs', 'kryptris-fehler.jsonl'), '{"v":1}\n');
  fs.writeFileSync(path.join(folder, 'Local State'), '{"os_crypt":{"encrypted_key":"RFBBUEk="}}');
  fs.mkdirSync(path.join(folder, 'Local Storage', 'leveldb'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'Local Storage', 'leveldb', 'CURRENT'), 'MANIFEST-000001\n');
  fs.mkdirSync(path.join(folder, 'IndexedDB'));
  fs.writeFileSync(path.join(folder, 'Preferences'), '{}');
}

function chromiumOnly(folder: string): void {
  fs.mkdirSync(path.join(folder, 'Local Storage'), { recursive: true });
  fs.writeFileSync(path.join(folder, 'Local State'), '{}');
}

function errno(code: string): NodeJS.ErrnoException {
  return Object.assign(new Error(`${code}: simulated`), { code });
}

/** An fs whose renameSync throws `code` and never touches the disk. */
function failingRename(code: string): DataFolderFs & { renames: number } {
  const faulty = {
    ...fs,
    renames: 0,
    renameSync: () => {
      faulty.renames += 1;
      throw errno(code);
    },
  };
  return faulty;
}

const noSleep = (): void => undefined;

describe('resolveDataFolder', () => {
  it('benennt Vaulta mit Profil einmal um: gleicher Inhalt, gleicher Ordner (kein Kopieren)', () => {
    const appData = tempAppData();
    const legacy = path.join(appData, 'Vaulta');
    seedProfileFolder(legacy);
    const before = fingerprint(legacy);
    const inode = fs.statSync(legacy).ino;

    const decision = resolveDataFolder({ appData, platform: 'linux' });

    expect(decision).toMatchObject({
      outcome: 'moved',
      folder: path.join(appData, 'Kryptris'),
      code: null,
      identity: null,
      legacyIdentity: null,
      showHint: false,
    });
    expect(fs.existsSync(legacy)).toBe(false);
    expect(fingerprint(decision.folder)).toBe(before);
    expect(fs.statSync(decision.folder).ino).toBe(inode);
  });

  it('ändert beim zweiten Start nichts mehr', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    resolveDataFolder({ appData, platform: 'linux' });
    const before = fingerprint(appData);

    expect(resolveDataFolder({ appData, platform: 'linux' }).outcome).toBe('already-moved');
    expect(fingerprint(appData)).toBe(before);
  });

  it('legt bei einer neuen Installation selbst keinen Ordner an', () => {
    const appData = tempAppData();

    const decision = resolveDataFolder({ appData, platform: 'win32' });

    expect(decision).toMatchObject({ outcome: 'fresh', folder: path.join(appData, 'Kryptris') });
    expect(fs.readdirSync(appData)).toEqual([]);
  });

  it('nutzt Kryptris, lässt Vaulta unberührt und meldet den Hinweis, wenn beide Daten haben', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    seedProfileFolder(path.join(appData, 'Kryptris'));
    const before = fingerprint(appData);
    const legacyInfo = fs.statSync(path.join(appData, 'Vaulta'), { bigint: true });

    const decision = resolveDataFolder({ appData, platform: 'win32' });

    expect(decision).toMatchObject({
      outcome: 'both-with-data',
      folder: path.join(appData, 'Kryptris'),
      showHint: true,
      legacyHoldsData: true,
      identity: null,
      legacyIdentity: `${String(legacyInfo.dev)}:${String(legacyInfo.ino)}`,
    });
    expect(fingerprint(appData)).toBe(before);
  });

  it('bleibt bei Vaulta, wenn Kryptris existiert, aber keinen Tresor enthält', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    chromiumOnly(path.join(appData, 'Kryptris'));
    const before = fingerprint(appData);

    const decision = resolveDataFolder({ appData, platform: 'win32' });

    expect(decision).toMatchObject({
      outcome: 'target-without-data',
      folder: path.join(appData, 'Vaulta'),
      showHint: false,
    });
    expect(decision.identity).not.toBeNull();
    expect(fingerprint(appData)).toBe(before);
  });

  it('bleibt bei Vaulta, wenn ein früher Zugriff einen leeren Kryptris-Ordner angelegt hat', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    fs.mkdirSync(path.join(appData, 'Kryptris'));

    const decision = resolveDataFolder({ appData, platform: 'win32' });

    expect(decision).toMatchObject({
      outcome: 'target-without-data',
      folder: path.join(appData, 'Vaulta'),
    });
  });

  it('benennt ein Vaulta ohne Tresor (nur Chromium-Dateien) ebenfalls um', () => {
    const appData = tempAppData();
    chromiumOnly(path.join(appData, 'Vaulta'));

    expect(resolveDataFolder({ appData, platform: 'win32' }).outcome).toBe('moved');
  });

  it('nutzt Kryptris ohne Hinweis, wenn Vaulta keinen Tresor enthält', () => {
    const appData = tempAppData();
    chromiumOnly(path.join(appData, 'Vaulta'));
    seedProfileFolder(path.join(appData, 'Kryptris'));
    const before = fingerprint(appData);

    const decision = resolveDataFolder({ appData, platform: 'win32' });

    expect(decision).toMatchObject({ outcome: 'both-legacy-without-data', showHint: false });
    expect(decision.folder).toBe(path.join(appData, 'Kryptris'));
    expect(fingerprint(appData)).toBe(before);
  });

  for (const code of [
    'EPERM',
    'EACCES',
    'EBUSY',
    'EXDEV',
    'EROFS',
    'ENAMETOOLONG',
    'EIO',
    'EINVAL',
    'UNKNOWN',
  ]) {
    it(`nutzt bei ${code} beim Umbenennen den alten Ordner unverändert und versucht es beim nächsten Start erneut`, () => {
      const appData = tempAppData();
      seedProfileFolder(path.join(appData, 'Vaulta'));
      const before = fingerprint(appData);

      const decision = resolveDataFolder({
        appData,
        platform: 'win32',
        fs: failingRename(code),
        sleep: noSleep,
      });

      expect(decision).toMatchObject({
        outcome: 'rename-failed',
        code,
        folder: path.join(appData, 'Vaulta'),
      });
      expect(decision.identity).not.toBeNull();
      expect(fingerprint(appData)).toBe(before);
      expect(fs.existsSync(path.join(appData, 'Kryptris'))).toBe(false);
      expect(resolveDataFolder({ appData, platform: 'win32' }).outcome).toBe('moved');
    });
  }

  it('versucht EPERM, EBUSY und EACCES unter Windows höchstens eine Sekunde lang erneut', () => {
    for (const code of ['EPERM', 'EBUSY', 'EACCES']) {
      const appData = tempAppData();
      seedProfileFolder(path.join(appData, 'Vaulta'));
      const faulty = failingRename(code);
      const delays: number[] = [];

      resolveDataFolder({
        appData,
        platform: 'win32',
        fs: faulty,
        sleep: (ms) => delays.push(ms),
      });

      expect(delays).toEqual([50, 100, 200, 300, 350]);
      expect(delays.reduce((sum, ms) => sum + ms, 0)).toBeLessThanOrEqual(1_000);
      expect(faulty.renames).toBe(6);
    }
  });

  it('wartet außerhalb von Windows und bei anderen Fehlern nicht', () => {
    const delays: number[] = [];
    for (const [platform, code] of [
      ['linux', 'EPERM'],
      ['win32', 'EXDEV'],
    ] as const) {
      const appData = tempAppData();
      seedProfileFolder(path.join(appData, 'Vaulta'));
      const faulty = failingRename(code);
      resolveDataFolder({ appData, platform, fs: faulty, sleep: (ms) => delays.push(ms) });
      expect(faulty.renames).toBe(1);
    }
    expect(delays).toEqual([]);
  });

  it('benennt um, sobald ein kurzzeitig gesperrter Ordner wieder frei ist', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    let failures = 2;
    const flaky: DataFolderFs = {
      ...fs,
      renameSync: (from, to) => {
        if (failures > 0) {
          failures -= 1;
          throw errno('EBUSY');
        }
        fs.renameSync(from, to);
      },
    };

    const decision = resolveDataFolder({ appData, platform: 'win32', fs: flaky, sleep: noSleep });

    expect(decision.outcome).toBe('moved');
    expect(fs.existsSync(path.join(appData, 'Vaulta'))).toBe(false);
  });

  for (const code of ['ENOENT', 'EEXIST', 'ENOTEMPTY']) {
    it(`behält bei dauerhaftem ${code} den alten Ordner`, () => {
      const appData = tempAppData();
      seedProfileFolder(path.join(appData, 'Vaulta'));
      const faulty = failingRename(code);

      const decision = resolveDataFolder({
        appData,
        platform: 'win32',
        fs: faulty,
        sleep: noSleep,
      });

      expect(decision).toMatchObject({
        outcome: 'rename-failed',
        folder: path.join(appData, 'Vaulta'),
      });
      expect(faulty.renames).toBe(2);
    });
  }

  it('erkennt, dass ein gleichzeitiger Start den Ordner schon umbenannt hat', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    const raced: DataFolderFs = {
      ...fs,
      renameSync: (from, to) => {
        fs.renameSync(from, to); // the other start wins
        throw errno('ENOENT');
      },
    };

    const decision = resolveDataFolder({ appData, platform: 'win32', fs: raced });

    expect(decision).toMatchObject({
      outcome: 'already-moved',
      folder: path.join(appData, 'Kryptris'),
    });
  });

  it('nimmt Kryptris, wenn das Umbenennen scheitert, ein anderer Start aber umbenannt hat', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    const other: DataFolderFs = {
      ...fs,
      renameSync: (from, to) => {
        fs.renameSync(from, to);
        throw errno('EPERM');
      },
    };

    const decision = resolveDataFolder({ appData, platform: 'linux', fs: other });

    expect(decision).toMatchObject({
      outcome: 'moved-by-other',
      code: 'EPERM',
      folder: path.join(appData, 'Kryptris'),
    });
  });

  it('benennt nichts um, solange eine ältere Version läuft (Windows-lockfile)', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    fs.writeFileSync(path.join(appData, 'Vaulta', 'lockfile'), '');
    const counting = failingRename('EPERM');

    const decision = resolveDataFolder({ appData, platform: 'win32', fs: counting });

    expect(decision).toMatchObject({
      outcome: 'legacy-in-use',
      folder: path.join(appData, 'Vaulta'),
      legacyHoldsData: true,
    });
    expect(counting.renames).toBe(0);
  });

  it('benennt nichts um, solange eine ältere Version läuft (SingletonLock)', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    fs.symlinkSync('rechner-12345', path.join(appData, 'Vaulta', 'SingletonLock'));

    expect(resolveDataFolder({ appData, platform: 'linux' }).outcome).toBe('legacy-in-use');
  });

  it('benennt einen Link namens Vaulta als Link um; die Daten bleiben, wo sie sind', () => {
    const appData = tempAppData();
    const elsewhere = tempAppData();
    seedProfileFolder(elsewhere);
    const before = fingerprint(elsewhere);
    fs.symlinkSync(elsewhere, path.join(appData, 'Vaulta'), 'dir');

    const decision = resolveDataFolder({ appData, platform: 'linux' });

    expect(decision.outcome).toBe('moved');
    expect(fs.lstatSync(decision.folder).isSymbolicLink()).toBe(true);
    expect(fs.realpathSync(decision.folder)).toBe(fs.realpathSync(elsewhere));
    expect(fingerprint(elsewhere)).toBe(before);
  });

  for (const linked of ['Kryptris', 'Vaulta'] as const) {
    it(`meldet keinen zweiten Tresor, wenn ${linked} ein Link auf den anderen Ordner ist`, () => {
      const appData = tempAppData();
      const other = linked === 'Kryptris' ? 'Vaulta' : 'Kryptris';
      seedProfileFolder(path.join(appData, other));
      fs.symlinkSync(path.join(appData, other), path.join(appData, linked), 'junction');
      const before = fingerprint(path.join(appData, other));
      const counting = failingRename('EPERM');

      const decision = resolveDataFolder({ appData, platform: 'linux', fs: counting });

      expect(decision).toMatchObject({
        outcome: 'same-folder',
        folder: path.join(appData, 'Kryptris'),
        showHint: false,
        legacyHoldsData: false,
      });
      expect(dataFolderMove(decision)).toBeNull();
      expect(counting.renames).toBe(0);
      expect(fs.lstatSync(path.join(appData, linked)).isSymbolicLink()).toBe(true);
      expect(fingerprint(path.join(appData, other))).toBe(before);
    });
  }

  it('lässt eine Datei namens Vaulta unberührt', () => {
    const appData = tempAppData();
    fs.writeFileSync(path.join(appData, 'Vaulta'), 'kein Ordner');

    const decision = resolveDataFolder({ appData, platform: 'win32' });

    expect(decision).toMatchObject({
      outcome: 'legacy-not-directory',
      folder: path.join(appData, 'Kryptris'),
    });
    expect(fs.readFileSync(path.join(appData, 'Vaulta'), 'utf8')).toBe('kein Ordner');
  });

  it('behält Vaulta, wenn Kryptris nicht geprüft werden kann', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    const target = path.join(appData, 'Kryptris');
    const counting = failingRename('EPERM');
    const faulty: DataFolderFs = {
      ...counting,
      lstatSync: ((file: fs.PathLike, options?: fs.StatSyncOptions) => {
        if (file === target) throw errno('EACCES');
        return fs.lstatSync(file, options);
      }) as typeof fs.lstatSync,
    };

    const decision = resolveDataFolder({ appData, platform: 'win32', fs: faulty });

    expect(decision).toMatchObject({
      outcome: 'target-unreadable',
      code: 'EACCES',
      folder: path.join(appData, 'Vaulta'),
    });
    expect(counting.renames).toBe(0);
  });

  it('behält Vaulta, wenn Vaulta nicht geprüft werden kann, und zeigt keine Einrichtung', () => {
    const appData = tempAppData();
    const legacy = path.join(appData, 'Vaulta');
    seedProfileFolder(legacy);
    const counting = failingRename('EPERM');
    const faulty: DataFolderFs = {
      ...counting,
      lstatSync: ((file: fs.PathLike, options?: fs.StatSyncOptions) => {
        if (file === legacy) throw errno('EACCES');
        return fs.lstatSync(file, options);
      }) as typeof fs.lstatSync,
    };

    expect(resolveDataFolder({ appData, platform: 'win32', fs: faulty })).toMatchObject({
      outcome: 'legacy-unreadable',
      code: 'EACCES',
      folder: legacy,
    });
    expect(counting.renames).toBe(0);
    expect(fs.existsSync(path.join(appData, 'Kryptris'))).toBe(false);
  });

  it('wirft nie: ein unerwarteter Fehler wählt den vorhandenen alten Ordner', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    const legacy = path.join(appData, 'Vaulta');
    const counting = failingRename('EPERM');
    // A stat result without methods makes the decision itself throw.
    const broken: DataFolderFs = {
      ...counting,
      lstatSync: ((file: fs.PathLike, options?: fs.StatSyncOptions) =>
        file === legacy ? {} : fs.lstatSync(file, options)) as typeof fs.lstatSync,
    };

    expect(resolveDataFolder({ appData, platform: 'win32', fs: broken })).toMatchObject({
      outcome: 'resolver-error',
      code: 'UNKNOWN',
      folder: legacy,
      identity: null,
    });
    expect(counting.renames).toBe(0);
    expect(fs.existsSync(path.join(appData, 'Kryptris'))).toBe(false);
  });

  it('wirft nie: ist der alte Ordner danach nicht da, wählt ein unerwarteter Fehler Kryptris', () => {
    const appData = tempAppData();
    const legacy = path.join(appData, 'Vaulta');
    let legacyLooks = 0;
    const broken: DataFolderFs = {
      ...fs,
      lstatSync: ((file: fs.PathLike, options?: fs.StatSyncOptions) => {
        if (file !== legacy) return fs.lstatSync(file, options);
        legacyLooks += 1;
        if (legacyLooks === 1) return {};
        throw errno('ENOENT');
      }) as typeof fs.lstatSync,
    };

    expect(resolveDataFolder({ appData, platform: 'win32', fs: broken })).toMatchObject({
      outcome: 'resolver-error',
      folder: path.join(appData, 'Kryptris'),
    });
  });

  it('nutzt Vaulta bei einem echten EPERM (unveränderlicher Elternordner) und zieht danach um', (context) => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    const before = fingerprint(appData);
    if (spawnSync('chattr', ['+i', appData]).status !== 0) {
      context.skip();
      return;
    }
    try {
      const decision = resolveDataFolder({ appData, platform: 'linux' });
      expect(decision).toMatchObject({ outcome: 'rename-failed', code: 'EPERM' });
      expect(decision.folder).toBe(path.join(appData, 'Vaulta'));
      expect(fingerprint(appData)).toBe(before);
    } finally {
      spawnSync('chattr', ['-i', appData]);
    }
    expect(resolveDataFolder({ appData, platform: 'linux' }).outcome).toBe('moved');
  });

  it('benennt bei 16 gleichzeitigen Starts genau einmal um; alle wählen Kryptris', async () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    const before = fingerprint(path.join(appData, 'Vaulta'));
    const inode = fs.statSync(path.join(appData, 'Vaulta'), { bigint: true }).ino;
    // The resolver needs only node:fs and node:path: transpiled on its own, plain node runs it.
    const moduleFile = path.join(tempAppData(), 'data-folder.cjs');
    const source = fs.readFileSync('src/main/data-folder.ts', 'utf8');
    fs.writeFileSync(
      moduleFile,
      ts.transpileModule(source, {
        compilerOptions: {
          module: ts.ModuleKind.CommonJS,
          target: ts.ScriptTarget.ES2022,
          esModuleInterop: true,
        },
      }).outputText,
    );
    const go = path.join(tempAppData(), 'los');
    const child = `
      const fs = require('node:fs');
      const { resolveDataFolder } = require(${JSON.stringify(moduleFile)});
      while (!fs.existsSync(${JSON.stringify(go)})) {}
      process.stdout.write(JSON.stringify(resolveDataFolder({ appData: ${JSON.stringify(appData)} })));
    `;
    const runs = Array.from(
      { length: 16 },
      () =>
        new Promise<{ outcome: string; folder: string }>((resolve, reject) => {
          const process_ = spawn(process.execPath, ['-e', child]);
          let out = '';
          process_.stdout.on('data', (chunk: Buffer) => (out += String(chunk)));
          // 'close' (not 'exit') fires only after stdout is drained, so the JSON is complete.
          process_.on('close', (code) => {
            if (code === 0) resolve(JSON.parse(out) as { outcome: string; folder: string });
            else reject(new Error(`exit ${String(code)}`));
          });
        }),
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    fs.writeFileSync(go, '');

    const results = await Promise.all(runs);

    // The folder is renamed once: same directory, same content, no Vaulta left. How many starts
    // report 'moved' depends on the platform. rename(2) resolves both paths in one call, so the
    // losers fail with ENOENT. MoveFileExW opens Vaulta first and renames the open handle
    // afterwards; a start whose handle was opened before the winner's rename then renames the
    // folder to the name it already has, which NTFS completes as a no-op with success (MS-FSA
    // 2.1.5.15.12), so on Windows several starts can report 'moved'. A start whose two looks
    // straddle the rename sees neither folder and reports 'fresh'. Every outcome picks Kryptris.
    const outcomes = results.map((result) => result.outcome);
    expect(outcomes).toContain('moved');
    for (const outcome of outcomes) {
      expect(['moved', 'moved-by-other', 'already-moved', 'fresh']).toContain(outcome);
    }
    if (process.platform !== 'win32') {
      expect(outcomes.filter((outcome) => outcome === 'moved')).toHaveLength(1);
    }
    expect(results.every((result) => result.folder === path.join(appData, 'Kryptris'))).toBe(true);
    expect(fs.statSync(path.join(appData, 'Kryptris'), { bigint: true }).ino).toBe(inode);
    expect(fingerprint(path.join(appData, 'Kryptris'))).toBe(before);
    expect(fs.existsSync(path.join(appData, 'Vaulta'))).toBe(false);
  }, 60_000);

  it("meldet 'moved', wenn MoveFileExW den schon umbenannten Ordner auf seinen Namen umbenennt", () => {
    // The Windows race above, deterministic: this start opened Vaulta before another start renamed
    // it, so its own rename to Kryptris succeeds as a no-op. The decision is that of a real move.
    const appData = tempAppData();
    const legacy = path.join(appData, 'Vaulta');
    const target = path.join(appData, 'Kryptris');
    seedProfileFolder(legacy);
    const before = fingerprint(legacy);
    const noOpRename: DataFolderFs & { renames: number } = {
      ...fs,
      renames: 0,
      renameSync: (from: fs.PathLike, to: fs.PathLike) => {
        noOpRename.renames += 1;
        fs.renameSync(from, to); // the other start
      },
    };

    const decision = resolveDataFolder({ appData, platform: 'win32', fs: noOpRename });

    expect(noOpRename.renames).toBe(1);
    expect(decision).toMatchObject({
      outcome: 'moved',
      folder: target,
      identity: null,
      legacyIdentity: null,
      showHint: false,
    });
    expect(stillSameFolder(decision)).toBe(true);
    expect(dataFolderMove(decision)).toEqual({ from: legacy, to: target });
    expect(fingerprint(target)).toBe(before);
    expect(fs.existsSync(legacy)).toBe(false);
  });
});

describe('stillSameFolder', () => {
  it('erkennt, dass ein anderer Start den gewählten alten Ordner ersetzt hat', () => {
    const appData = tempAppData();
    const legacy = path.join(appData, 'Vaulta');
    seedProfileFolder(legacy);
    const decision = resolveDataFolder({
      appData,
      platform: 'win32',
      fs: failingRename('EBUSY'),
      sleep: noSleep,
    });
    expect(decision.folder).toBe(legacy);
    expect(stillSameFolder(decision)).toBe(true);

    fs.renameSync(legacy, path.join(appData, 'Kryptris')); // another start wins meanwhile
    fs.mkdirSync(legacy); // the single-instance lock creates userData again

    expect(stillSameFolder(decision)).toBe(false);
    expect(resolveDataFolder({ appData, platform: 'win32' }).folder).toBe(
      path.join(appData, 'Kryptris'),
    );
  });

  it('prüft nichts, wenn Kryptris gewählt wurde', () => {
    const appData = tempAppData();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    const decision = resolveDataFolder({ appData, platform: 'win32' });

    expect(decision.identity).toBeNull();
    expect(stillSameFolder(decision)).toBe(true);
  });
});

describe('holdsVaultData', () => {
  it('zählt Profil, Protokoll und nicht leere Tresor- oder Anhangsordner', () => {
    const appData = tempAppData();
    const folder = path.join(appData, 'Ordner');
    fs.mkdirSync(path.join(folder, 'data', 'vaults'), { recursive: true });
    fs.mkdirSync(path.join(folder, 'data', 'attachments'));
    expect(holdsVaultData(folder)).toBe(false);

    fs.mkdirSync(path.join(folder, 'data', 'attachments', 'a1'));
    expect(holdsVaultData(folder)).toBe(true);
    fs.rmdirSync(path.join(folder, 'data', 'attachments', 'a1'));
    fs.writeFileSync(path.join(folder, 'data', 'vaults', 'v.vaulta'), '');
    expect(holdsVaultData(folder)).toBe(true);
    fs.rmSync(path.join(folder, 'data', 'vaults', 'v.vaulta'));
    fs.writeFileSync(path.join(folder, 'data', 'audit.vaulta'), '');
    expect(holdsVaultData(folder)).toBe(true);
    fs.rmSync(path.join(folder, 'data', 'audit.vaulta'));
    fs.writeFileSync(path.join(folder, 'data', 'profile.json'), '{}');
    expect(holdsVaultData(folder)).toBe(true);
  });
});

describe('pathAfterMove', () => {
  const move = {
    from: 'C:\\Users\\Nutzer\\AppData\\Roaming\\Vaulta',
    to: 'C:\\Users\\Nutzer\\AppData\\Roaming\\Kryptris',
  };

  it('verschiebt unter Windows einen Pfad im alten Ordner ohne Rücksicht auf Groß/Klein', () => {
    expect(
      pathAfterMove('c:\\users\\nutzer\\appdata\\roaming\\vaulta\\Backups', move, 'win32'),
    ).toBe('C:\\Users\\Nutzer\\AppData\\Roaming\\Kryptris\\Backups');
    expect(pathAfterMove(move.from, move, 'win32')).toBe(move.to);
  });

  it('lässt Pfade außerhalb des alten Ordners unverändert', () => {
    expect(
      pathAfterMove('C:\\Users\\Nutzer\\AppData\\Roaming\\Vaulta-Backups', move, 'win32'),
    ).toBeNull();
    expect(pathAfterMove('D:\\Backups', move, 'win32')).toBeNull();
  });

  it('vergleicht außerhalb von Windows genau', () => {
    const posix = { from: '/home/n/.config/Vaulta', to: '/home/n/.config/Kryptris' };
    expect(pathAfterMove('/home/n/.config/Vaulta/b', posix, 'linux')).toBe(
      '/home/n/.config/Kryptris/b',
    );
    expect(pathAfterMove('/home/n/.config/vaulta/b', posix, 'linux')).toBeNull();
  });
});

describe('dataFolderMove', () => {
  it('nennt alten und neuen Ordner nur, wenn dieser Start den umgezogenen Ordner nutzt', () => {
    const appData = tempAppData();
    const legacy = path.join(appData, 'Vaulta');
    const target = path.join(appData, 'Kryptris');
    seedProfileFolder(legacy);

    const moved = resolveDataFolder({ appData });
    expect(moved.outcome).toBe('moved');
    expect(dataFolderMove(moved)).toEqual({ from: legacy, to: target });
    const again = resolveDataFolder({ appData });
    expect(again.outcome).toBe('already-moved');
    expect(dataFolderMove(again)).toEqual({ from: legacy, to: target });
  });

  it('nennt nichts bei einem frischen Start oder einer Rückfalllösung', () => {
    const appData = tempAppData();
    expect(dataFolderMove(resolveDataFolder({ appData }))).toBeNull();
    seedProfileFolder(path.join(appData, 'Vaulta'));
    fs.writeFileSync(path.join(appData, 'Vaulta', 'lockfile'), '');
    const inUse = resolveDataFolder({ appData, platform: 'win32' });
    expect(inUse.outcome).toBe('legacy-in-use');
    expect(dataFolderMove(inUse)).toBeNull();
  });
});

describe('dataFolderMove für jedes andere Ergebnis', () => {
  const others: readonly DataFolderOutcome[] = [
    'fresh',
    'same-folder',
    'moved-by-other',
    'both-legacy-without-data',
    'target-without-data',
    'both-with-data',
    'target-unreadable',
    'legacy-unreadable',
    'legacy-not-directory',
    'legacy-in-use',
    'rename-failed',
    'raced',
    'resolver-error',
  ];

  it.each(others)('verschiebt bei %s keinen gespeicherten Pfad', (outcome) => {
    const decision: DataFolderDecision = {
      folder: path.join(tempAppData(), 'Kryptris'),
      outcome,
      code: null,
      identity: null,
      legacyIdentity: null,
      showHint: outcome === 'both-with-data',
      legacyHoldsData: false,
    };
    expect(dataFolderMove(decision)).toBeNull();
  });
});

describe('Deinstallation', () => {
  it('behält den Datenordner: deleteAppDataOnUninstall bleibt aus', () => {
    // After the move %APPDATA%\Kryptris is the folder NSIS would delete with this option.
    const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8')) as {
      build?: { nsis?: { deleteAppDataOnUninstall?: unknown } };
    };
    expect(manifest.build?.nsis?.deleteAppDataOnUninstall).toBe(false);
  });
});
