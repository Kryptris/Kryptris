import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as ProfileServiceModule from '../../src/main/services/profile-service';

const dialogMock = vi.hoisted(() => ({
  showMessageBox: vi.fn(),
  showOpenDialog: vi.fn(),
  showSaveDialog: vi.fn(),
}));

vi.mock('electron', () => ({
  clipboard: { writeText: vi.fn(), readText: vi.fn(() => ''), clear: vi.fn() },
  desktopCapturer: { getSources: vi.fn(() => Promise.resolve([])) },
  dialog: dialogMock,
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

import { installDiagnosticSink } from '../../src/main/diagnostics/diagnostics';
import { VaultaController } from '../../src/main/vaulta-controller';

const MASTER_PASSWORD = 'Synthetisches-Datenordner-Masterpasswort!123';
const ROAMING = 'C:\\Users\\Nutzer\\AppData\\Roaming';
const MOVE = { from: `${ROAMING}\\Vaulta`, to: `${ROAMING}\\Kryptris` };
const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  installDiagnosticSink(null);
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  vi.clearAllMocks();
});

function createController(
  root: string,
  extra: Pick<
    ConstructorParameters<typeof VaultaController>[0],
    'platform' | 'movedDataFolder'
  > = {},
): VaultaController {
  const controller = new VaultaController({
    rootDir: root,
    version: 'test',
    getWindow: () =>
      ({
        isDestroyed: () => false,
        setContentProtection: vi.fn(),
        webContents: { send: vi.fn() },
      }) as never,
    getOrigin: () => 'https://kryptris.invalid',
    onStateChanged: vi.fn(),
    onLocked: vi.fn(),
    onClipboardCleared: vi.fn(),
    onBackgroundWarning: vi.fn(),
    platform: 'win32',
    ...extra,
  });
  controllers.push(controller);
  return controller;
}

/** A profile whose backup folder was chosen in the folder dialog before the move. */
async function profileWithBackupFolder(backupFolder: string): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-backup-umzug-'));
  roots.push(root);
  const controller = createController(root);
  await controller.initialize();
  const pending = await controller.beginSetup({
    masterPassword: MASTER_PASSWORD,
    enableRecovery: false,
    vaultName: 'Synthetischer Tresor',
  });
  await controller.completeSetup({ pendingId: pending.pendingId, confirmation: {} });
  dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [backupFolder] });
  await controller.chooseBackupFolder();
  const settings = controller.getSettings();
  await controller.updateSettings({ settings: { ...settings, backupFolder } });
  await controller.lock();
  return root;
}

async function unlockedBackupFolder(
  root: string,
  extra: Parameters<typeof createController>[1] = {},
): Promise<string | null> {
  const controller = createController(root, extra);
  await controller.initialize();
  await controller.unlock({ masterPassword: MASTER_PASSWORD });
  const folder = controller.getSettings().backupFolder;
  await controller.lock();
  return folder;
}

describe('Backup-Ordner nach dem Umzug des Datenordners (ADR-0009)', () => {
  it('zieht einen Backup-Ordner im alten Datenordner mit und speichert das', async () => {
    const root = await profileWithBackupFolder(`${ROAMING}\\Vaulta\\Backups`);
    const record = vi.fn();
    installDiagnosticSink({ appRoot: process.cwd(), record, recordSync: vi.fn() });

    await expect(unlockedBackupFolder(root, { movedDataFolder: MOVE })).resolves.toBe(
      `${ROAMING}\\Kryptris\\Backups`,
    );
    expect(record).toHaveBeenCalledWith('startup.data-folder', undefined, {
      reason: 'backup-folder-remapped',
    });
    // Stored: a later start without the move information keeps the new place.
    await expect(unlockedBackupFolder(root)).resolves.toBe(`${ROAMING}\\Kryptris\\Backups`);
  });

  it('erkennt den alten Ordner unter Windows auch in anderer Schreibweise', async () => {
    const root = await profileWithBackupFolder(`${ROAMING.toLowerCase()}\\VAULTA\\Backups`);

    await expect(unlockedBackupFolder(root, { movedDataFolder: MOVE })).resolves.toBe(
      `${ROAMING}\\Kryptris\\Backups`,
    );
  });

  it('lässt einen Backup-Ordner außerhalb des alten Datenordners unverändert', async () => {
    const root = await profileWithBackupFolder(`${ROAMING}\\Vaulta-Backups`);
    const record = vi.fn();
    installDiagnosticSink({ appRoot: process.cwd(), record, recordSync: vi.fn() });

    await expect(unlockedBackupFolder(root, { movedDataFolder: MOVE })).resolves.toBe(
      `${ROAMING}\\Vaulta-Backups`,
    );
    // Only the data-folder event matters here: on Windows the unlock also tries to load the
    // Windows Hello module, which a test run does not have, and records that.
    expect(record).not.toHaveBeenCalledWith('startup.data-folder', undefined, expect.anything());
  });

  it('ändert nichts, solange der Datenordner nicht umgezogen ist', async () => {
    const root = await profileWithBackupFolder(`${ROAMING}\\Vaulta\\Backups`);

    await expect(unlockedBackupFolder(root, { movedDataFolder: null })).resolves.toBe(
      `${ROAMING}\\Vaulta\\Backups`,
    );
  });
});
