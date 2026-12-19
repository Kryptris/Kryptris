import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as WindowsHelloModule from '../../src/main/native/windows-hello';
import type * as ProfileServiceModule from '../../src/main/services/profile-service';

// Stage 7-4 is on in the release build since the owner's acceptance (docs/acceptance.md). Release
// main passes no adapter (main/index.ts gives one only to e2e-flags), so the controller uses
// createWindowsHelloLoader(), which loads resources/native/kryptris_native.node on first use. The
// loader below runs as on Windows; only dlopen is replaced. This suite runs main with the
// generated release features, unmocked: the three Windows Hello entry points pass the switch, and
// a PC without Windows Hello or without a loadable module only sees it as unavailable.

const RESOURCES = vi.hoisted(() => 'C:/Programme/Kryptris/resources');

const loader = vi.hoisted(() => ({
  created: 0,
  dlopen: vi.fn<(module: { exports: unknown }, filename: string) => void>(),
}));

vi.mock('electron', () => ({
  clipboard: { writeText: vi.fn(), readText: vi.fn(() => ''), clear: vi.fn() },
  desktopCapturer: { getSources: vi.fn(() => Promise.resolve([])) },
  dialog: { showMessageBox: vi.fn(), showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
}));

vi.mock('../../src/main/native/windows-hello', async (importOriginal) => {
  const original = await importOriginal<typeof WindowsHelloModule>();
  return {
    ...original,
    createWindowsHelloLoader: (options: WindowsHelloModule.WindowsHelloLoaderOptions = {}) => {
      loader.created += 1;
      return original.createWindowsHelloLoader({
        ...options,
        platform: 'win32',
        resourcesPath: RESOURCES,
        dlopen: loader.dlopen,
      });
    },
  };
});

/** Real ProfileService with the small, test-only Argon2id parameters of the storage suites. */
vi.mock('../../src/main/services/profile-service', async (importOriginal) => {
  const original = await importOriginal<typeof ProfileServiceModule>();
  const { KeyDerivationService } = await import('../../src/main/security/key-derivation');

  class TestProfileService extends original.ProfileService {
    public constructor(options: ConstructorParameters<typeof original.ProfileService>[0]) {
      super({
        ...options,
        keyDerivation: new KeyDerivationService({
          parameters: {
            algorithm: 'argon2id',
            memorySizeKiB: 64,
            iterations: 1,
            parallelism: 1,
            hashLength: 32,
          },
          allowUnsafeParametersForTests: true,
        }),
      });
    }
  }

  return { ...original, ProfileService: TestProfileService };
});

import { createE2EWindowsHello } from '../../src/main/e2e-adapters.generated';
import { NATIVE_MODULE_FILE } from '../../src/main/native/windows-hello';
import { VaultaController } from '../../src/main/vaulta-controller';
import { WINDOWS_HELLO_AVAILABLE } from '../../src/shared/features.generated';

const MASTER_PASSWORD = 'Synthetisches-Release-Masterpasswort!123';
const NEW_MASTER_PASSWORD = 'Neues-Release-Masterpasswort!456';
const UNAVAILABLE = { supported: false, enrolled: false, validUntil: null, paused: 'none' };

/** The exports of the native module on a PC whose Windows account has no Windows Hello. */
function nativeWithoutHello() {
  return {
    helloIsSupported: vi.fn(() => Promise.resolve(false)),
    helloIsRemoteSession: vi.fn(() => false),
    helloCreate: vi.fn(() => Promise.reject(new Error('not-supported'))),
    helloOpen: vi.fn(() => Promise.reject(new Error('not-found'))),
    helloSign: vi.fn(() => Promise.reject(new Error('not-found'))),
    helloDelete: vi.fn(() => Promise.resolve()),
    helloCancelAll: vi.fn(),
  };
}

const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
  loader.dlopen.mockReset();
});

/** As src/main/index.ts builds it for the release variant: a device folder, no adapter. */
async function releaseController() {
  const base = await mkdtemp(path.join(os.tmpdir(), 'kryptris-release-main-'));
  roots.push(base);
  const window = {
    isDestroyed: () => false,
    setContentProtection: vi.fn(),
    webContents: { send: vi.fn() },
    isMinimized: vi.fn(() => false),
    restore: vi.fn(),
    show: vi.fn(),
    focus: vi.fn(),
    getNativeWindowHandle: vi.fn(() => Buffer.alloc(8)),
  };
  const created = loader.created;
  const controller = new VaultaController({
    rootDir: path.join(base, 'data'),
    version: 'test',
    getWindow: () => window as never,
    getOrigin: () => 'https://vaulta.invalid',
    onStateChanged: vi.fn(),
    onLocked: vi.fn(),
    onClipboardCleared: vi.fn(),
    onBackgroundWarning: vi.fn(),
    windowsHello: { deviceDir: path.join(base, 'device') },
  });
  controllers.push(controller);
  expect(loader.created).toBe(created + 1);
  await controller.initialize();
  const pending = await controller.beginSetup({
    masterPassword: MASTER_PASSWORD,
    enableRecovery: false,
    vaultName: 'Privat',
  });
  await controller.completeSetup({ pendingId: pending.pendingId, confirmation: {} });
  return controller;
}

/** The code each refusal carries; null when the call succeeded. */
function codeOf(call: Promise<unknown>): Promise<string | null> {
  return call.then(
    () => null,
    (error: unknown) => (error as { code?: string }).code ?? 'unknown',
  );
}

describe('Release-Main und Windows Hello', () => {
  it('reicht außerhalb von e2e-flags keinen Adapter an den Controller', async () => {
    expect(WINDOWS_HELLO_AVAILABLE).toBe(true);
    expect(createE2EWindowsHello).toBeNull();
    const main = await readFile('src/main/index.ts', 'utf8');
    expect(main).toContain('const e2eWindowsHello = createE2EWindowsHello?.() ?? null;');
    expect(main).toContain(
      '...(e2eWindowsHello === null ? {} : { loadAdapter: () => e2eWindowsHello }),',
    );
  });

  it('lädt das Modul aus resources/native/ und lehnt keinen Einstieg mit FEATURE_DISABLED ab', async () => {
    loader.dlopen.mockImplementation((module) => {
      module.exports = nativeWithoutHello();
    });
    const controller = await releaseController();

    expect((await controller.getFactorStatus()).windowsHello).toEqual(UNAVAILABLE);
    // Past the switch, in the service: this Windows account has no Windows Hello.
    expect(await codeOf(controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }))).toBe(
      'NOT_FOUND',
    );
    expect(await codeOf(controller.disableWindowsHello())).toBe('NOT_FOUND');
    await controller.changeMasterPassword({
      currentPassword: MASTER_PASSWORD,
      newPassword: NEW_MASTER_PASSWORD,
    });
    await controller.lock();
    expect((await controller.getState()).factorStatus.windowsHello).toEqual(UNAVAILABLE);
    expect(await codeOf(controller.quickUnlockHello())).toBe('NOT_FOUND');
    expect(Reflect.get(controller, 'failedUnlocks')).toBe(0);
    // The refusal is no failed attempt: the password still unlocks at once.
    await controller.unlock({ masterPassword: NEW_MASTER_PASSWORD });
    await controller.lock();

    expect(loader.dlopen).toHaveBeenCalledTimes(1);
    expect(loader.dlopen.mock.calls[0]?.[1]).toBe(
      path.join(RESOURCES, 'native', NATIVE_MODULE_FILE),
    );
  });

  it('zeigt Windows Hello als nicht verfügbar, wenn das Modul nicht lädt', async () => {
    loader.dlopen.mockImplementation(() => {
      throw Object.assign(new Error('kryptris_native.node fehlt'), { code: 'ERR_DLOPEN_FAILED' });
    });
    const controller = await releaseController();

    expect((await controller.getFactorStatus()).windowsHello).toEqual(UNAVAILABLE);
    expect(await codeOf(controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }))).toBe(
      'NOT_FOUND',
    );
    await controller.lock();
    expect(await codeOf(controller.quickUnlockHello())).toBe('NOT_FOUND');
    expect(Reflect.get(controller, 'failedUnlocks')).toBe(0);
    await controller.unlock({ masterPassword: MASTER_PASSWORD });
    // One attempt per process; Kryptris itself works as before.
    expect(loader.dlopen).toHaveBeenCalledTimes(1);
  });
});
