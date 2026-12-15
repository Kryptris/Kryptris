import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as ProfileServiceModule from '../../src/main/services/profile-service';

vi.mock('electron', () => ({
  clipboard: { writeText: vi.fn(), readText: vi.fn(() => ''), clear: vi.fn() },
  desktopCapturer: { getSources: vi.fn(() => Promise.resolve([])) },
  dialog: { showMessageBox: vi.fn(), showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
}));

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

import type { EntryInput } from '../../src/shared/models';
import { VaultaError } from '../../src/shared/errors';
import type { KeyDerivationService } from '../../src/main/security/key-derivation';
import type { ProfileService } from '../../src/main/services/profile-service';
import { VaultaController } from '../../src/main/vaulta-controller';

const MASTER_PASSWORD = 'Synthetisches-Robustheit-Masterpasswort!123';
const DERIVATION_FAILED = {
  code: 'INTERNAL',
  message: 'Die Schlüsselableitung konnte nicht ausgeführt werden.',
  action: 'Versuche es erneut.',
};
const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

describe('VaultaController: eine fehlgeschlagene Schlüsselableitung ist kein falsches Passwort', () => {
  it('meldet bei passwortgeschützten Aktionen den internen Fehler mit Handlungshinweis', async () => {
    const harness = await createUnlockedProfile();
    const second = await harness.controller.createVault({ name: 'Zweiter', color: '#14b8a6' });
    const entry = await harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: credentialInput('Synthetischer Zugang'),
    });
    failDerivations(harness.controller);

    const attempts: Array<() => Promise<unknown>> = [
      () =>
        harness.controller.purgeEntry({
          vaultId: harness.vaultId,
          entryId: entry.id,
          masterPassword: MASTER_PASSWORD,
        }),
      () =>
        harness.controller.exportPrivateKey({
          vaultId: harness.vaultId,
          entryId: entry.id,
          masterPassword: MASTER_PASSWORD,
          confirmation: 'PRIVATEN SCHLÜSSEL EXPORTIEREN',
        }),
      () => harness.controller.beginTotp({ masterPassword: MASTER_PASSWORD }),
      () =>
        harness.controller.runProductivityBatch({
          vaultId: harness.vaultId,
          entryIds: [entry.id],
          action: { type: 'purge', masterPassword: MASTER_PASSWORD, confirmationCount: 1 },
        }),
      () => harness.controller.deleteVault({ id: second.id, masterPassword: MASTER_PASSWORD }),
    ];
    for (const attempt of attempts) {
      await expect(attempt()).rejects.toMatchObject(DERIVATION_FAILED);
    }
    await expect(harness.controller.getState()).resolves.toMatchObject({ locked: false });
  });

  it('zählt einen internen Fehler beim Entsperren nicht als Fehlversuch', async () => {
    const harness = await createUnlockedProfile();
    await harness.controller.lock();
    const derive = failDerivations(harness.controller);

    for (let attempt = 0; attempt < 6; attempt += 1) {
      await expect(
        harness.controller.unlock({ masterPassword: MASTER_PASSWORD }),
      ).rejects.toMatchObject(DERIVATION_FAILED);
    }
    expect(Reflect.get(harness.controller, 'failedUnlocks')).toBe(0);

    derive.mockRestore();
    await expect(harness.controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
  });
});

function failDerivations(controller: VaultaController) {
  const profile = Reflect.get(controller, 'profile') as ProfileService;
  const keyDerivation = Reflect.get(profile, 'keyDerivation') as KeyDerivationService;
  return vi
    .spyOn(keyDerivation, 'derive')
    .mockImplementation(() =>
      Promise.reject(
        new VaultaError('INTERNAL', DERIVATION_FAILED.message, DERIVATION_FAILED.action),
      ),
    );
}

async function createUnlockedProfile() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-robustheit-'));
  roots.push(root);
  const controller = createController(root);
  await controller.initialize();
  const pending = await controller.beginSetup({
    masterPassword: MASTER_PASSWORD,
    enableRecovery: false,
    vaultName: 'Synthetischer Tresor',
  });
  const state = await controller.completeSetup({ pendingId: pending.pendingId, confirmation: {} });
  const vaultId = state.activeVaultId;
  if (vaultId === null) throw new Error('Die Einrichtung hat keinen aktiven Tresor geliefert.');
  return { root, controller, vaultId };
}

function createController(root: string): VaultaController {
  const controller = new VaultaController({
    rootDir: root,
    version: 'test',
    getWindow: () =>
      ({
        isDestroyed: () => false,
        setContentProtection: vi.fn(),
        webContents: { send: vi.fn() },
      }) as never,
    getOrigin: () => 'https://vaulta.invalid',
    onStateChanged: vi.fn(),
    onLocked: vi.fn(),
    onClipboardCleared: vi.fn(),
    onBackgroundWarning: vi.fn(),
  });
  controllers.push(controller);
  return controller;
}

function credentialInput(title: string): EntryInput {
  return {
    title,
    folderId: null,
    tags: [],
    favorite: false,
    note: '',
    customFields: [],
    data: {
      type: 'credential',
      value: {
        username: 'synthetisch@example.invalid',
        password: 'Synthetisches-Geheimnis-7!xQ#42',
        websites: ['https://example.invalid'],
        appNames: [],
      },
    },
  };
}
