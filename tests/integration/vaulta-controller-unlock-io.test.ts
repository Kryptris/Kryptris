import { randomUUID } from 'node:crypto';
import { mkdtemp, open, readFile, rm, stat, writeFile } from 'node:fs/promises';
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

import type { EntryInput } from '../../src/shared/models';
import { AttachmentService } from '../../src/main/services/attachment-service';
import { VaultaController } from '../../src/main/vaulta-controller';

const MASTER_PASSWORD = 'Synthetisches-Entsperr-Masterpasswort!123';
const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  vi.restoreAllMocks();
  dialogMock.showOpenDialog.mockReset();
  dialogMock.showSaveDialog.mockReset();
});

describe('VaultaController: Anhänge beim Entsperren', () => {
  it('entschlüsselt beim Entsperren keinen Anhang und prüft ihn weiterhin beim Export', async () => {
    const harness = await createLockedProfileWithAttachment();
    // Every decrypt path of the service ends in this one private method.
    const decrypt = vi.spyOn(
      AttachmentService.prototype as unknown as { decryptAndVerifyHandle: () => Promise<unknown> },
      'decryptAndVerifyHandle',
    );

    await expect(unlock(harness.controller)).resolves.toEqual({ status: 'unlocked' });
    expect(decrypt).not.toHaveBeenCalled();

    const target = path.join(harness.root, 'export-intakt.txt');
    dialogMock.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });
    await expect(harness.controller.exportAttachment(harness.reference)).resolves.toBe(true);
    expect(decrypt).toHaveBeenCalledTimes(1);
    expect(await readFile(target, 'utf8')).toBe(harness.cleartext);
  });

  it('entsperrt ein Profil mit beschädigtem Anhang', async () => {
    const harness = await unlockWithDamagedAttachment();

    await expect(harness.controller.getState()).resolves.toMatchObject({ locked: false });
  });

  it('lehnt die Vorschau eines beschädigten Anhangs ab', async () => {
    const harness = await unlockWithDamagedAttachment();

    await expect(harness.controller.previewAttachment(harness.reference)).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Die verschlüsselten Daten wurden verändert oder sind beschädigt.',
    });
    await expect(harness.controller.getState()).resolves.toMatchObject({ locked: false });
  });

  it('lehnt den Export eines beschädigten Anhangs ab und hinterlässt keine Datei', async () => {
    const harness = await unlockWithDamagedAttachment();
    const target = path.join(harness.root, 'export-beschaedigt.txt');
    dialogMock.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    await expect(harness.controller.exportAttachment(harness.reference)).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Die verschlüsselten Daten wurden verändert oder sind beschädigt.',
    });
    await expect(stat(target)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('meldet einen beschädigten Anhang in der Integritätsprüfung als kritisch', async () => {
    const harness = await unlockWithDamagedAttachment();

    const integrity = await harness.controller.scanIntegrity({ requestId: randomUUID() });

    expect(integrity.success).toBe(false);
    expect(integrity.findings).toEqual([
      expect.objectContaining({ code: 'attachment-container-invalid', severity: 'critical' }),
    ]);
  });

  it('meldet einen beschädigten Anhang in der Datenqualitätsprüfung', async () => {
    const harness = await unlockWithDamagedAttachment();

    const quality = await harness.controller.scanDataQuality({
      requestId: randomUUID(),
      vaultId: harness.vaultId,
    });

    expect(quality.findings).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'attachment-file-corrupt' })]),
    );
  });

  it('lehnt eine Sicherung mit beschädigtem Anhang ab und hinterlässt keine Datei', async () => {
    const harness = await unlockWithDamagedAttachment();
    const target = path.join(harness.root, 'sicherung.vaulta-backup');
    dialogMock.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    await expect(harness.controller.createBackup()).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Die verschlüsselten Daten wurden verändert oder sind beschädigt.',
    });
    await expect(stat(target)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('lehnt ein Tresorpaket mit beschädigtem Anhang ab und hinterlässt keine Datei', async () => {
    const harness = await unlockWithDamagedAttachment();
    const target = path.join(harness.root, 'paket.kryptris-vault');
    dialogMock.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    await expect(
      harness.controller.exportVaultPackage({
        vaultId: harness.vaultId,
        exportPassword: 'Synthetisches-Export-Passwort!456',
        includeAttachments: true,
      }),
    ).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Die verschlüsselten Daten wurden verändert oder sind beschädigt.',
    });
    await expect(stat(target)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('lehnt einen Anhang mit neuerer Header-Version weiterhin schon beim Start ab', async () => {
    const harness = await createLockedProfileWithAttachment();
    const bytes = await readFile(harness.attachmentPath);
    const headerLength = bytes.readUInt32BE(8);
    const header = bytes.subarray(12, 12 + headerLength).toString('utf8');
    expect(header).toContain('"version":1');
    Buffer.from(header.replace('"version":1', '"version":2'), 'utf8').copy(bytes, 12);
    await writeFile(harness.attachmentPath, bytes);

    const restarted = createController(harness.root);
    await expect(restarted.initialize()).rejects.toMatchObject({ code: 'UNSUPPORTED_FORMAT' });
  });
});

interface LockedProfile {
  readonly root: string;
  readonly controller: VaultaController;
  readonly vaultId: string;
}

interface LockedProfileWithAttachment extends LockedProfile {
  readonly reference: { vaultId: string; entryId: string; attachmentId: string };
  readonly attachmentPath: string;
  readonly cleartext: string;
}

/** Sets a profile up through the real controller, then locks it. */
async function createLockedProfile(): Promise<LockedProfile> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'vaulta-unlock-io-'));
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
  await controller.lock();
  return { root, controller, vaultId };
}

/** Damages the stored attachment while the profile is locked, then unlocks it. */
async function unlockWithDamagedAttachment(): Promise<LockedProfileWithAttachment> {
  const harness = await createLockedProfileWithAttachment();
  await flipByte(harness.attachmentPath, Math.floor((await stat(harness.attachmentPath)).size / 2));
  await expect(unlock(harness.controller)).resolves.toEqual({ status: 'unlocked' });
  return harness;
}

async function createLockedProfileWithAttachment(): Promise<LockedProfileWithAttachment> {
  const harness = await createLockedProfile();
  await unlock(harness.controller);
  const entry = await harness.controller.createEntry({
    vaultId: harness.vaultId,
    entry: credentialInput('Synthetischer Zugang mit Anhang'),
  });
  const cleartext = 'Synthetischer Anhangsinhalt. '.repeat(400);
  const sourcePath = path.join(harness.root, 'synthetischer-anhang.txt');
  await writeFile(sourcePath, cleartext, 'utf8');
  dialogMock.showOpenDialog.mockResolvedValue({ canceled: false, filePaths: [sourcePath] });
  const attachment = await harness.controller.addAttachment({
    vaultId: harness.vaultId,
    entryId: entry.id,
  });
  await rm(sourcePath, { force: true });
  if (attachment === null) throw new Error('Der Anhang wurde nicht angelegt.');
  await harness.controller.lock();
  return {
    ...harness,
    reference: { vaultId: harness.vaultId, entryId: entry.id, attachmentId: attachment.id },
    attachmentPath: path.join(
      harness.root,
      'attachments',
      harness.vaultId,
      `${attachment.id}.vatt`,
    ),
    cleartext,
  };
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

function unlock(controller: VaultaController) {
  return controller.unlock({ masterPassword: MASTER_PASSWORD });
}

async function flipByte(filePath: string, offset: number): Promise<void> {
  const handle = await open(filePath, 'r+');
  try {
    const byte = Buffer.alloc(1);
    await handle.read(byte, 0, 1, offset);
    byte[0] = (byte[0] ?? 0) ^ 0x01;
    await handle.write(byte, 0, 1, offset);
  } finally {
    await handle.close();
  }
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
