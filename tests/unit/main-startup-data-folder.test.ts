import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as DataFolderModule from '../../src/main/data-folder';
import type * as ErrorLogModule from '../../src/main/diagnostics/error-log';
import type * as BackgroundWarningsModule from '../../src/main/services/background-warnings';
import type { BackgroundWarningEvent } from '../../src/shared/models';

/** Every call of the mocked Electron app and of the data-folder steps, in order. */
const calls = vi.hoisted(() => [] as string[]);
const world = vi.hoisted(() => ({
  appData: '',
  onLock: (): boolean => true,
  /** Chromium switches main appends, as "name=value". */
  switches: [] as string[],
}));

vi.mock('electron', () => {
  const record =
    (name: string, result?: () => unknown) =>
    (...args: unknown[]) => {
      calls.push(`${name}(${args.map((arg) => JSON.stringify(arg)).join(', ')})`);
      return result?.();
    };
  return {
    app: {
      setName: record('setName'),
      getPath: (name: string) => {
        calls.push(`getPath("${name}")`);
        if (name === 'appData') return world.appData;
        if (name === 'userData') {
          const set = calls.findLast((call) => call.startsWith('setPath("userData"'));
          // Electron's default; the real one creates this folder on the first read.
          if (set === undefined) return `${world.appData}/kryptris`;
          return (JSON.parse(`[${set.slice('setPath('.length, -1)}]`) as string[])[1];
        }
        throw new Error(`unexpected getPath(${name})`);
      },
      setPath: record('setPath'),
      getAppPath: () => world.appData,
      getVersion: () => '0.0.0-test',
      enableSandbox: record('enableSandbox'),
      commandLine: {
        appendSwitch: (name: string, value?: string) => {
          world.switches.push(`${name}=${value ?? ''}`);
        },
      },
      requestSingleInstanceLock: () => {
        calls.push('requestSingleInstanceLock()');
        return world.onLock();
      },
      releaseSingleInstanceLock: record('releaseSingleInstanceLock'),
      relaunch: record('relaunch'),
      exit: record('exit'),
      quit: record('quit'),
    },
    BrowserWindow: {},
    dialog: {},
    ipcMain: {},
    Menu: {},
    nativeImage: {},
    Notification: {},
    powerMonitor: {},
    session: {},
    shell: {},
    Tray: {},
  };
});

/** The build identity main sees; a test build must never touch Vaulta or Kryptris. */
const build = vi.hoisted(() => ({ experimental: false, languageChoice: false }));
vi.mock('../../src/shared/features.generated', () => ({
  // Getters: the mocked module is evaluated once, the cases switch the variant.
  get BUILD_VARIANT() {
    return build.experimental ? 'experimental' : 'release';
  },
  get APP_ID() {
    return build.experimental ? 'de.kryptris.desktop.experimental' : 'de.kryptris.desktop';
  },
  get PRODUCT_NAME() {
    return build.experimental ? 'Kryptris Experimentell' : 'Kryptris';
  },
  get DATA_DIR_NAME() {
    return build.experimental ? 'Kryptris-Experimentell' : 'Kryptris';
  },
  get LANGUAGE_CHOICE_AVAILABLE() {
    return build.languageChoice;
  },
}));

vi.mock('../../src/main/data-folder', async (importOriginal) => {
  const original = await importOriginal<typeof DataFolderModule>();
  return {
    ...original,
    resolveDataFolder: (options: DataFolderModule.ResolveDataFolderOptions) => {
      calls.push('resolveDataFolder');
      return original.resolveDataFolder(options);
    },
  };
});

vi.mock('../../src/main/services/background-warnings', async (importOriginal) => {
  const original = await importOriginal<typeof BackgroundWarningsModule>();
  class RecordingDelivery extends original.BackgroundWarningDelivery {
    public override push(warning: BackgroundWarningEvent): void {
      calls.push(`backgroundWarnings.push(${JSON.stringify(warning.title ?? warning.message)})`);
      super.push(warning);
    }
  }
  return { ...original, BackgroundWarningDelivery: RecordingDelivery };
});

vi.mock('../../src/main/diagnostics/error-log', async (importOriginal) => {
  const original = await importOriginal<typeof ErrorLogModule>();
  class RecordingErrorLog extends original.ErrorLog {
    public constructor(options: ErrorLogModule.ErrorLogOptions) {
      calls.push(
        `new ErrorLog(${JSON.stringify(path.relative(world.appData, options.directory))})`,
      );
      super(options);
    }
  }
  return { ...original, ErrorLog: RecordingErrorLog };
});

const savedEnv = {
  VAULTA_E2E_MODE: process.env.VAULTA_E2E_MODE,
  KRYPTRIS_E2E_DATA_DIR: process.env.KRYPTRIS_E2E_DATA_DIR,
};
const savedArgv = process.argv;

beforeEach(() => {
  calls.length = 0;
  world.appData = fs.mkdtempSync(path.join(os.tmpdir(), 'kryptris-start-'));
  world.onLock = () => true;
  world.switches.length = 0;
  build.experimental = false;
  build.languageChoice = false;
  delete process.env.VAULTA_E2E_MODE;
  delete process.env.KRYPTRIS_E2E_DATA_DIR;
  vi.resetModules();
});

afterEach(async () => {
  const diagnostics = await import('../../src/main/diagnostics/diagnostics');
  diagnostics.installDiagnosticSink(null);
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  process.argv = savedArgv;
  fs.rmSync(world.appData, { recursive: true, force: true });
});

/** Runs main's module body; every case ends before the app handlers are installed. */
async function startMain(): Promise<void> {
  await import('../../src/main/index');
}

/** Marks the old folder as held by a running older version, the way the resolver checks it. */
const IN_USE_MARKER = process.platform === 'win32' ? 'lockfile' : 'SingletonLock';

function markInUse(folder: string): void {
  const marker = path.join(folder, IN_USE_MARKER);
  if (process.platform === 'win32') fs.writeFileSync(marker, '');
  else fs.symlinkSync('rechner-1', marker);
}

function seedLegacyProfile(): string {
  const legacy = path.join(world.appData, 'Vaulta');
  fs.mkdirSync(path.join(legacy, 'data'), { recursive: true });
  fs.writeFileSync(path.join(legacy, 'data', 'profile.json'), '{}');
  return legacy;
}

describe('Start des Main-Prozesses: Datenordner (ADR-0009)', () => {
  it('liest userData erst nach setPath und entscheidet vor Fehlerprotokoll und Sperre', async () => {
    seedLegacyProfile();
    world.onLock = () => false;

    await startMain();

    const userDataRead = calls.indexOf('getPath("userData")');
    const userDataSet = calls.findIndex((call) => call.startsWith('setPath("userData"'));
    expect(userDataSet).toBeGreaterThan(-1);
    expect(userDataRead).toBeGreaterThan(userDataSet);
    expect(calls.indexOf('resolveDataFolder')).toBeLessThan(userDataSet);
    expect(calls.slice(0, 4)).toEqual([
      'setName("Kryptris")',
      'getPath("appData")',
      'resolveDataFolder',
      `setPath("userData", ${JSON.stringify(path.join(world.appData, 'Kryptris'))})`,
    ]);
    const errorLog = calls.findIndex((call) => call.startsWith('new ErrorLog'));
    expect(calls[errorLog]).toBe(`new ErrorLog(${JSON.stringify(path.join('Kryptris', 'logs'))})`);
    expect(errorLog).toBeGreaterThan(userDataSet);
    expect(calls.indexOf('enableSandbox()')).toBeGreaterThan(errorLog);
    expect(calls.indexOf('requestSingleInstanceLock()')).toBeGreaterThan(errorLog);
    expect(calls.at(-1)).toBe('quit()');
    expect(fs.existsSync(path.join(world.appData, 'Vaulta'))).toBe(false);
    expect(fs.existsSync(path.join(world.appData, 'Kryptris', 'data', 'profile.json'))).toBe(true);
  });

  it('schreibt die Entscheidung als eine Zeile ohne Pfad in das Fehlerprotokoll', async () => {
    seedLegacyProfile();
    world.onLock = () => false;

    await startMain();

    const log = fs.readFileSync(
      path.join(world.appData, 'Kryptris', 'logs', 'kryptris-fehler.jsonl'),
      'utf8',
    );
    const lines = log
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ area: 'startup.data-folder', reason: 'moved' });
    expect(lines[0]).not.toHaveProperty('error');
    expect(log).not.toContain(world.appData);
    expect(log).not.toMatch(/Vaulta/u);
  });

  it('setzt userData im E2E-Test auf den eigenen Testordner und zieht nichts um', async () => {
    seedLegacyProfile();
    const e2e = path.join(world.appData, 'e2e');
    process.env.KRYPTRIS_E2E_DATA_DIR = e2e;
    world.onLock = () => false;

    await startMain();

    expect(calls).not.toContain('resolveDataFolder');
    expect(calls).not.toContain('getPath("appData")');
    expect(calls).toContain(`setPath("userData", ${JSON.stringify(path.join(e2e, 'chromium'))})`);
    expect(calls).toContain(`new ErrorLog(${JSON.stringify(path.join('e2e', 'logs'))})`);
    expect(fs.existsSync(path.join(world.appData, 'Vaulta', 'data', 'profile.json'))).toBe(true);
  });

  it('lässt userData im reinen E2E-Modus wie bisher unverändert', async () => {
    seedLegacyProfile();
    process.env.VAULTA_E2E_MODE = 'workspace';
    world.onLock = () => false;

    await startMain();

    expect(calls).not.toContain('resolveDataFolder');
    expect(calls.some((call) => call.startsWith('setPath("userData"'))).toBe(false);
    expect(fs.existsSync(path.join(world.appData, 'Vaulta'))).toBe(true);
  });

  it('hält den Hinweis bereit, wenn beide Ordner einen Tresor haben, und nur dann', async () => {
    const hint = 'backgroundWarnings.push("Älterer Datenordner gefunden")';
    seedLegacyProfile();
    world.onLock = () => false;

    await startMain();
    expect(calls).not.toContain(hint);

    calls.length = 0;
    vi.resetModules();
    seedLegacyProfile(); // an older version created a new vault after the move
    await startMain();

    expect(calls).toContain(
      `setPath("userData", ${JSON.stringify(path.join(world.appData, 'Kryptris'))})`,
    );
    expect(calls.filter((call) => call === hint)).toHaveLength(1);
    expect(calls.indexOf(hint)).toBeLessThan(calls.indexOf('requestSingleInstanceLock()'));
  });

  it('startet einmal neu, wenn ein anderer Start den alten Ordner während der Sperre umbenannt hat', async () => {
    const legacy = seedLegacyProfile();
    markInUse(legacy); // an older version runs
    process.argv = ['/pfad/Kryptris', '--start-minimized'];
    world.onLock = () => {
      // The older version ends, another start moves the folder, the lock recreates Vaulta.
      fs.unlinkSync(path.join(legacy, IN_USE_MARKER));
      fs.renameSync(legacy, path.join(world.appData, 'Kryptris'));
      fs.mkdirSync(legacy);
      return true;
    };

    await startMain();

    const lock = calls.indexOf('requestSingleInstanceLock()');
    expect(calls.slice(lock + 1)).toEqual([
      'releaseSingleInstanceLock()',
      'relaunch({"args":["--start-minimized","--kryptris-relaunched"]})',
      'exit(0)',
    ]);
  });

  it('startet nach dem einen Neustart nicht noch einmal neu', async () => {
    const legacy = seedLegacyProfile();
    markInUse(legacy);
    process.argv = ['/pfad/Kryptris', '--kryptris-relaunched'];
    world.onLock = () => {
      fs.unlinkSync(path.join(legacy, IN_USE_MARKER));
      fs.renameSync(legacy, path.join(world.appData, 'Kryptris'));
      fs.mkdirSync(legacy);
      return true;
    };

    await startMain();

    const lock = calls.indexOf('requestSingleInstanceLock()');
    expect(calls.slice(lock + 1)).toEqual(['releaseSingleInstanceLock()', 'exit(0)']);
  });

  it('beendet einen zweiten Start ohne Neustart, wenn der alte Ordner gleich geblieben ist', async () => {
    const legacy = seedLegacyProfile();
    markInUse(legacy);
    world.onLock = () => false;

    await startMain();

    expect(calls).toContain(`setPath("userData", ${JSON.stringify(legacy)})`);
    const lock = calls.indexOf('requestSingleInstanceLock()');
    expect(calls.slice(lock + 1)).toEqual(['quit()']);
    expect(fs.existsSync(path.join(world.appData, 'Kryptris'))).toBe(false);
  });

  it('nutzt im experimentellen Build einen eigenen Ordner und lässt Vaulta und Kryptris unberührt', async () => {
    const legacy = seedLegacyProfile();
    const current = path.join(world.appData, 'Kryptris');
    fs.mkdirSync(path.join(current, 'data'), { recursive: true });
    fs.writeFileSync(path.join(current, 'data', 'profile.json'), '{}');
    build.experimental = true;
    world.onLock = () => false;

    await startMain();

    const own = path.join(world.appData, 'Kryptris-Experimentell');
    expect(calls).not.toContain('resolveDataFolder');
    expect(calls.slice(0, 3)).toEqual([
      'setName("Kryptris Experimentell")',
      'getPath("appData")',
      `setPath("userData", ${JSON.stringify(own)})`,
    ]);
    expect(calls).toContain(
      `new ErrorLog(${JSON.stringify(path.join('Kryptris-Experimentell', 'logs'))})`,
    );
    expect(calls.some((call) => call.startsWith('backgroundWarnings.push'))).toBe(false);
    expect(calls.at(-1)).toBe('quit()');
    expect(fs.readdirSync(legacy)).toEqual(['data']);
    expect(fs.readdirSync(current)).toEqual(['data']);
  });
});

describe('Start des Main-Prozesses: Sprache (ADR 0013)', () => {
  function storeLanguage(folder: string, language: string): void {
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(
      path.join(folder, 'preferences.json'),
      `${JSON.stringify({ version: 1, language })}\n`,
    );
  }

  async function currentLanguage(): Promise<string> {
    return (await import('../../src/shared/i18n')).getLanguage();
  }

  it('liest die Sprache aus dem Ordner der Sitzung und setzt --lang vor ready', async () => {
    build.languageChoice = true;
    storeLanguage(path.join(world.appData, 'Kryptris'), 'en');
    world.onLock = () => false;

    await startMain();

    expect(await currentLanguage()).toBe('en');
    expect(world.switches).toContain('lang=en-US');
  });

  it('nimmt im E2E-Lauf den Testordner, nicht den Chromium-Ordner darin', async () => {
    build.languageChoice = true;
    const e2e = path.join(world.appData, 'e2e');
    storeLanguage(e2e, 'en');
    storeLanguage(path.join(e2e, 'chromium'), 'de');
    process.env.KRYPTRIS_E2E_DATA_DIR = e2e;
    world.onLock = () => false;

    await startMain();

    expect(await currentLanguage()).toBe('en');
  });

  it('startet bei einer nicht lesbaren Datei deutsch und lässt sie stehen', async () => {
    build.languageChoice = true;
    // A folder in place of the file: reading it fails with EISDIR, not ENOENT.
    const blocked = path.join(world.appData, 'Kryptris', 'preferences.json');
    fs.mkdirSync(blocked, { recursive: true });
    world.onLock = () => false;

    await startMain();

    expect(await currentLanguage()).toBe('de');
    expect(world.switches.some((entry) => entry.startsWith('lang='))).toBe(false);
    expect(fs.statSync(blocked).isDirectory()).toBe(true);
  });

  it('liest im experimentellen Build nur den eigenen Ordner', async () => {
    build.languageChoice = true;
    build.experimental = true;
    storeLanguage(path.join(world.appData, 'Kryptris'), 'en');
    world.onLock = () => false;

    await startMain();

    expect(await currentLanguage()).toBe('de');
    expect(world.switches.some((entry) => entry.startsWith('lang='))).toBe(false);
  });

  it('lässt die Datei bei ausgeschaltetem Schalter liegen und bleibt deutsch', async () => {
    const folder = path.join(world.appData, 'Kryptris');
    storeLanguage(folder, 'en');
    world.onLock = () => false;

    await startMain();

    expect(await currentLanguage()).toBe('de');
    expect(world.switches.some((entry) => entry.startsWith('lang='))).toBe(false);
    expect(fs.readFileSync(path.join(folder, 'preferences.json'), 'utf8')).toBe(
      '{"version":1,"language":"en"}\n',
    );
  });
});
