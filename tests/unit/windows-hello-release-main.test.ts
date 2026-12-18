import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as WindowsHelloModule from '../../src/main/native/windows-hello';
import type * as ProfileServiceModule from '../../src/main/services/profile-service';

// Stage 7-4 packages resources/native/kryptris_native.node into the release build as well. With
// WINDOWS_HELLO_AVAILABLE off, release main must never load it: main/index.ts passes no adapter
// outside e2e-flags, so the controller falls back to createWindowsHelloLoader(), which has to
// return before process.dlopen. The loader below runs as on Windows; only dlopen is replaced.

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
        resourcesPath: path.join('C:', 'Programme', 'Kryptris', 'resources'),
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
import { VaultaController } from '../../src/main/vaulta-controller';
import { WINDOWS_HELLO_AVAILABLE } from '../../src/shared/features.generated';

const MASTER_PASSWORD = 'Synthetisches-Release-Masterpasswort!123';
const NEW_MASTER_PASSWORD = 'Neues-Release-Masterpasswort!456';

const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});

describe('Release-Main und das native Modul', () => {
  it('reicht außerhalb von e2e-flags keinen Adapter an den Controller', async () => {
    expect(WINDOWS_HELLO_AVAILABLE).toBe(false);
    expect(createE2EWindowsHello).toBeNull();
    const main = await readFile('src/main/index.ts', 'utf8');
    expect(main).toContain('const e2eWindowsHello = createE2EWindowsHello?.() ?? null;');
    expect(main).toContain(
      '...(e2eWindowsHello === null ? {} : { loadAdapter: () => e2eWindowsHello }),',
    );
  });

  it('lädt das Modul bei ausgeschaltetem Schalter nie, auch nicht unter Windows', async () => {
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
    // As src/main/index.ts builds it for the release variant: a device folder, no adapter.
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
    expect(loader.created).toBe(1);

    await controller.initialize();
    const pending = await controller.beginSetup({
      masterPassword: MASTER_PASSWORD,
      enableRecovery: false,
      vaultName: 'Privat',
    });
    await controller.completeSetup({ pendingId: pending.pendingId, confirmation: {} });
    expect((await controller.getFactorStatus()).windowsHello).toBeUndefined();
    await expect(
      controller.enableWindowsHello({ masterPassword: MASTER_PASSWORD }),
    ).rejects.toMatchObject({ code: 'FEATURE_DISABLED' });
    await controller.changeMasterPassword({
      currentPassword: MASTER_PASSWORD,
      newPassword: NEW_MASTER_PASSWORD,
    });
    await controller.lock();
    expect((await controller.getState()).factorStatus).not.toHaveProperty('windowsHello');
    await expect(controller.quickUnlockHello()).rejects.toMatchObject({
      code: 'FEATURE_DISABLED',
    });
    await controller.unlock({ masterPassword: NEW_MASTER_PASSWORD });
    await controller.lock();
    controller.dispose();

    expect(loader.dlopen).not.toHaveBeenCalled();
  });
});
