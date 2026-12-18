import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

const qrMock = vi.hoisted(() => ({
  toDataURL: vi.fn((payload: string) => Promise.resolve(`qr:${payload}`)),
}));

vi.mock('qrcode', () => ({ default: qrMock }));
vi.mock('electron', () => ({
  clipboard: { writeText: vi.fn(), readText: vi.fn(() => ''), clear: vi.fn() },
  desktopCapturer: { getSources: vi.fn(() => Promise.resolve([])) },
  dialog: { showMessageBox: vi.fn(), showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
}));

import {
  WIFI_SECURITY_VALUES,
  createDefaultEntryLifecycleMetadata,
  type WifiSecurity,
} from '../../src/shared/models';
import { KeyDerivationService } from '../../src/main/security/key-derivation';
import { ProfileService } from '../../src/main/services/profile-service';
import { VaultService } from '../../src/main/services/vault-service';
import { VaultaController } from '../../src/main/vaulta-controller';

const roots: string[] = [];
const controllers: VaultaController[] = [];

describe('VaultaController: QR-Code für WLAN', () => {
  afterEach(async () => {
    for (const controller of controllers.splice(0)) controller.dispose();
    await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  });

  it('übersetzt jeden gespeicherten Sicherheitswert in die Art des QR-Codes', async () => {
    const { controller, vaults, vaultId } = await createHarness();
    const expected: Record<WifiSecurity, string> = {
      WPA3: 'WPA',
      WPA2: 'WPA',
      WPA: 'WPA',
      WEP: 'WEP',
      Offen: 'nopass',
      Andere: 'WPA',
    };

    for (const security of WIFI_SECURITY_VALUES) {
      const entry = await vaults.createEntry(vaultId, {
        title: `WLAN ${security}`,
        folderId: null,
        tags: [],
        favorite: false,
        note: '',
        customFields: [],
        data: {
          type: 'wifi',
          value: {
            ssid: 'Synthetik',
            password: 'synthetisch',
            security,
            hidden: false,
            routerAddress: '',
            routerUsername: '',
          },
        },
        lifecycle: createDefaultEntryLifecycleMetadata(),
      });

      await expect(controller.wifiQr({ vaultId, entryId: entry.id })).resolves.toBe(
        `qr:WIFI:T:${expected[security]};S:Synthetik;P:synthetisch;H:false;;`,
      );
    }
  });
});

async function createHarness() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-wifi-qr-'));
  roots.push(root);
  const profile = new ProfileService({
    rootDir: root,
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
  const pending = await profile.beginSetup('Synthetisches-WLAN-Masterpasswort!123', false);
  await profile.completeSetup(pending.pendingId, {});
  const vaults = new VaultService({ rootDir: root, profileService: profile });
  const vault = await vaults.createVault('Synthetischer Tresor', '#14b8a6');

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
  Reflect.set(controller, 'profile', profile);
  Reflect.set(controller, 'vaults', vaults);
  const authentication = Reflect.get(controller, 'authentication') as {
    begin(): number;
    complete(profileUnlocked: boolean, epoch: number): void;
  };
  authentication.complete(true, authentication.begin());
  return { controller, vaults, vaultId: vault.id };
}
