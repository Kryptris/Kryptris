import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type * as VaultaControllerModule from '../../src/main/vaulta-controller';
import type { IpcResult } from '../../src/shared/ipc';

// The language choice is on in the release build since the owner's acceptance (docs/acceptance.md,
// ADR 0013). This suite runs main/index.ts with the generated release features, unmocked, as the
// installed Kryptris starts: no e2e variables, the data folder below %APPDATA%. Only Electron is a
// stub, and the renderer server answers without a socket. Main reads and writes preferences.json in
// %APPDATA%\Kryptris, keeps an existing 2.0.0 profile German, follows Windows on a first start,
// and system.setLanguage no longer answers FEATURE_DISABLED.

const ORIGIN = 'http://127.0.0.1:43210';

const world = vi.hoisted(() => ({
  appData: '',
  systemLanguages: [] as string[],
  /** Chromium switches main appends, as "name=value". */
  switches: [] as string[],
  userData: null as string | null,
  handlers: new Map<string, (event: unknown, input: unknown) => Promise<unknown>>(),
  startupErrors: [] as string[],
  /** URLs main loaded into its window: the last step of its start. */
  loaded: [] as string[],
}));

/** Records the controllers main creates, so that each case can dispose of its own. */
const controllers = vi.hoisted(() => [] as Array<{ dispose(): void }>);

vi.mock('electron', () => {
  /** Any other part of Electron: every property and call gives another stub, never a thenable. */
  function stub(overrides: Record<PropertyKey, unknown> = {}, constructed?: object): unknown {
    const children = new Map<PropertyKey, unknown>();
    return new Proxy(function electronStub() {}, {
      get: (_target, name) => {
        if (name in overrides) return overrides[name];
        if (name === 'then') return undefined;
        if (!children.has(name)) children.set(name, stub());
        return children.get(name);
      },
      apply: () => stub(),
      construct: () => constructed ?? (stub() as object),
    });
  }
  const webContents = stub({
    id: 1,
    isCrashed: () => false,
    isLoadingMainFrame: () => false,
  });
  const window = stub({
    webContents,
    isDestroyed: () => false,
    loadURL: (url: string) => {
      world.loaded.push(url);
      return Promise.resolve();
    },
  });
  return {
    app: stub({
      isPackaged: false,
      setName: () => undefined,
      getPath: (name: string) => {
        if (name === 'appData') return world.appData;
        if (name === 'userData') return world.userData ?? path.join(world.appData, 'kryptris');
        throw new Error(`unexpected getPath(${name})`);
      },
      setPath: (name: string, value: string) => {
        if (name === 'userData') world.userData = value;
      },
      getAppPath: () => world.appData,
      getVersion: () => '0.0.0-test',
      commandLine: {
        appendSwitch: (name: string, value?: string) => {
          world.switches.push(`${name}=${value ?? ''}`);
        },
      },
      // Chromium keeps its lock in userData and creates the folder for it; main never does.
      requestSingleInstanceLock: () => {
        if (world.userData !== null) fs.mkdirSync(world.userData, { recursive: true });
        return true;
      },
      whenReady: () => Promise.resolve(),
      getPreferredSystemLanguages: () => [...world.systemLanguages],
      getLocale: () => 'en-US',
      exit: (code: number) => {
        world.startupErrors.push(`exit(${String(code)})`);
      },
    }),
    // The one window main creates: the page's frames are checked against its webContents.
    BrowserWindow: stub({}, window as object),
    dialog: stub({
      showErrorBox: (title: string, message: string) => {
        world.startupErrors.push(`${title}: ${message}`);
      },
    }),
    ipcMain: stub({
      handle: (channel: string, handler: (event: unknown, input: unknown) => Promise<unknown>) => {
        world.handlers.set(channel, handler);
      },
    }),
    clipboard: stub(),
    desktopCapturer: stub(),
    Menu: stub(),
    nativeImage: stub(),
    Notification: stub(),
    powerMonitor: stub(),
    session: stub(),
    shell: stub(),
    Tray: stub(),
  };
});

vi.mock('../../src/main/renderer-server', () => ({
  RendererServer: class {
    public start(): Promise<string> {
      return Promise.resolve(ORIGIN);
    }

    public close(): Promise<void> {
      return Promise.resolve();
    }
  },
}));

vi.mock('../../src/main/vaulta-controller', async (importOriginal) => {
  const original = await importOriginal<typeof VaultaControllerModule>();
  class RecordedController extends original.VaultaController {
    public constructor(options: ConstructorParameters<typeof original.VaultaController>[0]) {
      super(options);
      controllers.push(this);
    }
  }
  return { ...original, VaultaController: RecordedController };
});

const savedEnv = {
  VAULTA_E2E_MODE: process.env.VAULTA_E2E_MODE,
  KRYPTRIS_E2E_DATA_DIR: process.env.KRYPTRIS_E2E_DATA_DIR,
  VITE_DEV_SERVER_URL: process.env.VITE_DEV_SERVER_URL,
  LOCALAPPDATA: process.env.LOCALAPPDATA,
};
const processOn = process.on.bind(process);

beforeEach(() => {
  world.appData = fs.mkdtempSync(path.join(os.tmpdir(), 'kryptris-language-release-'));
  world.systemLanguages = ['en-US'];
  world.switches.length = 0;
  world.userData = null;
  world.handlers.clear();
  world.startupErrors.length = 0;
  world.loaded.length = 0;
  delete process.env.VAULTA_E2E_MODE;
  delete process.env.KRYPTRIS_E2E_DATA_DIR;
  delete process.env.VITE_DEV_SERVER_URL;
  // The Windows Hello device folder of this run, never the one of an installed Kryptris.
  process.env.LOCALAPPDATA = path.join(world.appData, 'Local');
  // Main's handlers for uncaught errors belong to the app, not to the test runner.
  vi.spyOn(process, 'on').mockImplementation(((event: string, listener: () => void) =>
    event === 'uncaughtException' || event === 'unhandledRejection'
      ? process
      : processOn(event, listener)) as typeof process.on);
  vi.resetModules();
});

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  const diagnostics = await import('../../src/main/diagnostics/diagnostics');
  diagnostics.installDiagnosticSink(null);
  vi.restoreAllMocks();
  for (const [name, value] of Object.entries(savedEnv)) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  // An ErrorLog append can still be in flight; Node retries ENOTEMPTY, EBUSY and EPERM.
  fs.rmSync(world.appData, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
});

/** The data folder of the installed Kryptris in this run. */
function kryptrisFolder(): string {
  return path.join(world.appData, 'Kryptris');
}

function preferencesFile(): string {
  return path.join(kryptrisFolder(), 'preferences.json');
}

/** Runs main as the installed app starts, up to the page it loads after initialize(). */
async function startMain(): Promise<void> {
  await import('../../src/main/index');
  await vi.waitFor(
    () => {
      expect(world.startupErrors).toEqual([]);
      expect(world.loaded).toEqual([`${ORIGIN}/`]);
    },
    { timeout: 10_000 },
  );
}

async function currentLanguage(): Promise<string> {
  return (await import('../../src/shared/i18n')).getLanguage();
}

/** A call from the page main loaded, the only sender main answers. */
async function invoke(channel: string, input: unknown): Promise<IpcResult<unknown>> {
  const handler = world.handlers.get(channel);
  if (handler === undefined) throw new Error(`Kein Handler für ${channel}`);
  const frame = { url: `${ORIGIN}/` };
  return (await handler(
    { sender: { id: 1, mainFrame: frame }, senderFrame: frame },
    input,
  )) as IpcResult<unknown>;
}

describe('Release-Main und die Sprachauswahl (ADR 0013)', () => {
  it('schaltet die Sprachauswahl im Release-Build ein', async () => {
    const features = await import('../../src/shared/features.generated');
    expect(features.BUILD_VARIANT).toBe('release');
    expect(features.LANGUAGE_CHOICE_AVAILABLE).toBe(true);
  });

  it('liest die gespeicherte Sprache aus %APPDATA%\\Kryptris und setzt --lang vor ready', async () => {
    fs.mkdirSync(kryptrisFolder(), { recursive: true });
    fs.writeFileSync(preferencesFile(), '{"version":1,"language":"en"}\n');
    world.systemLanguages = ['de-DE'];

    await startMain();

    expect(await currentLanguage()).toBe('en');
    expect(world.switches).toContain('lang=en-US');
    expect(fs.readFileSync(preferencesFile(), 'utf8')).toBe('{"version":1,"language":"en"}\n');
  });

  it('startet ein Profil von 2.0.0 ohne preferences.json deutsch und schreibt de, auch auf englischem Windows', async () => {
    fs.mkdirSync(path.join(kryptrisFolder(), 'data'), { recursive: true });
    fs.writeFileSync(path.join(kryptrisFolder(), 'data', 'profile.json'), '{}');
    world.systemLanguages = ['en-US'];

    await startMain();

    expect(await currentLanguage()).toBe('de');
    expect(fs.readFileSync(preferencesFile(), 'utf8')).toBe('{"version":1,"language":"de"}\n');
  });

  it.each([
    [['en-GB', 'de-DE'], 'en'],
    [['de-CH'], 'de'],
    [['fr-FR'], 'en'],
  ])(
    'folgt beim ersten Start der Anzeigesprache von Windows (%j ergibt %s) und speichert sie',
    async (systemLanguages, expected) => {
      world.systemLanguages = systemLanguages;

      await startMain();

      expect(await currentLanguage()).toBe(expected);
      expect(fs.readFileSync(preferencesFile(), 'utf8')).toBe(
        `{"version":1,"language":"${expected}"}\n`,
      );
    },
  );

  it('beantwortet system.setLanguage ohne FEATURE_DISABLED: speichert, schaltet um, gibt den Zustand zurück', async () => {
    world.systemLanguages = ['de-DE'];
    await startMain();
    await expect(invoke('vaulta:system:get-language', undefined)).resolves.toEqual({
      ok: true,
      value: 'de',
    });

    const switched = await invoke('vaulta:system:set-language', { language: 'en' });

    expect(switched).toMatchObject({ ok: true, value: { hasProfile: false, locked: true } });
    expect(fs.readFileSync(preferencesFile(), 'utf8')).toBe('{"version":1,"language":"en"}\n');
    expect(await currentLanguage()).toBe('en');
    await expect(invoke('vaulta:system:get-language', undefined)).resolves.toEqual({
      ok: true,
      value: 'en',
    });
  });
});
