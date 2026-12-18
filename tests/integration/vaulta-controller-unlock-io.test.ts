import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, open, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as FsPromises from 'node:fs/promises';

import type * as ProfileServiceModule from '../../src/main/services/profile-service';

/** Bytes the code under test reads from stored attachment files (`*.vatt`). */
const attachmentIo = vi.hoisted(() => ({ bytesRead: 0 }));

vi.mock('node:fs/promises', async (importOriginal) => {
  const original = await importOriginal<typeof FsPromises>();
  const isAttachment = (file: unknown): boolean =>
    typeof file === 'string' && file.endsWith('.vatt');
  const open = async (...input: Parameters<typeof original.open>) => {
    const handle = await original.open(...input);
    if (!isAttachment(input[0])) return handle;
    const read = handle.read.bind(handle) as (...args: unknown[]) => Promise<{ bytesRead: number }>;
    handle.read = (async (...args: unknown[]) => {
      const result = await read(...args);
      attachmentIo.bytesRead += result.bytesRead;
      return result;
    }) as typeof handle.read;
    return handle;
  };
  const readFile = async (...input: Parameters<typeof original.readFile>) => {
    const content = await original.readFile(...input);
    if (isAttachment(input[0])) attachmentIo.bytesRead += content.length;
    return content;
  };
  return { ...original, default: { ...original, open, readFile }, open, readFile };
});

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

import type { BackgroundWarningEvent, EntryInput } from '../../src/shared/models';
import { AttachmentService } from '../../src/main/services/attachment-service';
import { BackupHealthService } from '../../src/main/services/backup-health-service';
import type { ProfileService } from '../../src/main/services/profile-service';
import { VaultaController } from '../../src/main/vaulta-controller';

const MASTER_PASSWORD = 'Synthetisches-Entsperr-Masterpasswort!123';
const WRONG_PASSWORD = 'Synthetisches-falsches-Masterpasswort!123';
const ACTIVE_VAULT_NAMESPACE = 'active-vault';
const roots: string[] = [];
const controllers: VaultaController[] = [];
const backgroundWarning = vi.fn<(warning: BackgroundWarningEvent) => void>();

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  // Reset first: a failing removal must not leave this test's calls to the next test.
  vi.restoreAllMocks();
  backgroundWarning.mockReset();
  dialogMock.showOpenDialog.mockReset();
  dialogMock.showSaveDialog.mockReset();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('VaultaController: Anhänge beim Entsperren', () => {
  it('liest und entschlüsselt beim Entsperren keinen Anhang und prüft ihn weiterhin beim Export', async () => {
    const harness = await createLockedProfileWithAttachment();
    // Every decrypt path of the service ends in this one private method.
    const decrypt = vi.spyOn(
      AttachmentService.prototype as unknown as { decryptAndVerifyHandle: () => Promise<unknown> },
      'decryptAndVerifyHandle',
    );

    const stored = await readFile(harness.attachmentPath);
    // Magic (8 bytes), header length (4 bytes) and the header; the encrypted payload follows.
    const headerEnd = 12 + stored.readUInt32BE(8);
    expect(stored.length).toBeGreaterThan(10 * headerEnd);

    attachmentIo.bytesRead = 0;
    await expect(unlock(harness.controller)).resolves.toEqual({ status: 'unlocked' });
    expect(decrypt).not.toHaveBeenCalled();
    // Unlock looks at the header of a stored attachment (twice today), never at its payload.
    expect(attachmentIo.bytesRead).toBeLessThanOrEqual(2 * headerEnd);

    const target = path.join(harness.root, 'export-intakt.txt');
    dialogMock.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });
    await expect(harness.controller.exportAttachment(harness.reference)).resolves.toBe(true);
    expect(decrypt).toHaveBeenCalledTimes(1);
    expect(attachmentIo.bytesRead).toBeGreaterThanOrEqual(stored.length);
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

  it('fragt vor einer Sicherung mit beschädigtem Anhang nach und hinterlässt keine Datei', async () => {
    const harness = await unlockWithDamagedAttachment();
    const target = path.join(harness.root, 'sicherung.vaulta-backup');
    dialogMock.showSaveDialog.mockResolvedValue({ canceled: false, filePath: target });

    await expect(harness.controller.createBackup()).resolves.toMatchObject({
      status: 'needs-confirmation',
      items: [{ kind: 'damaged' }],
    });
    await expect(stat(target)).rejects.toMatchObject({ code: 'ENOENT' });
  });

  it('nennt nach einer automatischen Sicherung mit beschädigtem Anhang den unbrauchbaren Anhang', async () => {
    const harness = await unlockWithDamagedAttachment();
    const backupFolder = path.join(harness.root, 'sicherungen');
    await mkdir(backupFolder);

    const failureStored = startAutomaticBackups(harness.controller, backupFolder);

    await vi.waitFor(() => {
      expect(backgroundWarning).toHaveBeenCalled();
    });
    await failureStored();
    expect(backgroundWarning.mock.calls).toEqual([
      [
        {
          message:
            'Das automatische Backup ist fehlgeschlagen, weil ein Anhang beschädigt ist oder fehlt.',
          action:
            'Erstelle ein Backup manuell; Kryptris fragt dann, ob ohne diesen Anhang gesichert werden soll.',
        },
      ],
    ]);
    expect(await readdir(backupFolder)).toEqual([]);
    await expect(harness.controller.getState()).resolves.toMatchObject({ locked: false });
  });

  it('verweist bei einem unbrauchbaren Zielordner weiterhin auf Zielordner und Speicherplatz', async () => {
    const harness = await createLockedProfileWithAttachment();
    await unlock(harness.controller);
    const notAFolder = path.join(harness.root, 'kein-ordner');
    await writeFile(notAFolder, 'synthetisch');

    const failureStored = startAutomaticBackups(harness.controller, notAFolder);

    await vi.waitFor(() => {
      expect(backgroundWarning).toHaveBeenCalled();
    });
    await failureStored();
    expect(backgroundWarning.mock.calls).toEqual([
      [
        {
          message: 'Das automatische Backup ist fehlgeschlagen.',
          action: 'Prüfe Zielordner und freien Speicherplatz.',
        },
      ],
    ]);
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

describe('VaultaController: profile.json beim Entsperren', () => {
  it('schreibt profile.json bei unverändertem Entsperren nicht und protokolliert das Entsperren', async () => {
    const harness = await createLockedProfile();
    const profilePath = path.join(harness.root, 'profile.json');
    const auditPath = path.join(harness.root, 'audit.vaulta');
    const before = await snapshotFile(profilePath);
    const beforeDirectory = await readdir(harness.root);
    const auditBefore = await readFile(auditPath);

    await expect(unlock(harness.controller)).resolves.toEqual({ status: 'unlocked' });

    // Every header write uses a fresh nonce and replaces the file through a rename.
    expect(await snapshotFile(profilePath)).toEqual(before);
    expect(await readdir(harness.root)).toEqual(beforeDirectory);
    const state = await harness.controller.getState();
    expect(state.activeVaultId).toBe(harness.vaultId);
    expect(await readFile(auditPath)).not.toEqual(auditBefore);
    const audit = await harness.controller.listAudit({ offset: 0, limit: 2 });
    expect(audit.map((event) => event.type)).toEqual(['unlocked', 'locked']);
  });

  it('schreibt profile.json auch nach Fehlversuchen nicht und protokolliert sie', async () => {
    const harness = await createLockedProfile();
    const profilePath = path.join(harness.root, 'profile.json');
    const before = await snapshotFile(profilePath);

    await expect(unlock(harness.controller, WRONG_PASSWORD)).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    await expect(unlock(harness.controller, WRONG_PASSWORD)).rejects.toMatchObject({
      code: 'AUTH_FAILED',
    });
    expect(await snapshotFile(profilePath)).toEqual(before);
    await expect(unlock(harness.controller)).resolves.toEqual({ status: 'unlocked' });

    expect(await snapshotFile(profilePath)).toEqual(before);
    const audit = await harness.controller.listAudit({ offset: 0, limit: 4 });
    expect(audit.map((event) => event.type)).toEqual([
      'unlocked',
      'unlock-failed',
      'unlock-failed',
      'locked',
    ]);
  });

  it('behält den zuletzt gewählten Tresor ohne erneutes Schreiben', async () => {
    const harness = await createLockedProfile();
    await unlock(harness.controller);
    // Creating a vault makes it the active one; the selection below has to be stored on its own.
    const second = await harness.controller.createVault({
      name: 'Zweiter Tresor',
      color: '#334155',
    });
    expect((await harness.controller.getState()).activeVaultId).toBe(second.id);
    const profilePath = path.join(harness.root, 'profile.json');
    const beforeSelection = await readFile(profilePath);
    await harness.controller.selectVault(harness.vaultId);
    expect(await readFile(profilePath)).not.toEqual(beforeSelection);
    await harness.controller.lock();
    const before = await snapshotFile(profilePath);

    await expect(unlock(harness.controller)).resolves.toEqual({ status: 'unlocked' });

    expect(await snapshotFile(profilePath)).toEqual(before);
    expect((await harness.controller.getState()).activeVaultId).toBe(harness.vaultId);
  });

  it.each([
    ['fehlt', undefined],
    ['verweist auf einen nicht mehr vorhandenen Tresor', '00000000-0000-4000-8000-000000000999'],
    ['ist keine Zeichenkette', 42],
  ])('speichert den aktiven Tresor, wenn der gespeicherte Wert %s', async (_label, stored) => {
    const harness = await createLockedProfile();
    await unlock(harness.controller);
    const profile = controllerProfile(harness.controller);
    if (stored === undefined) await profile.deleteProtectedMetadata(ACTIVE_VAULT_NAMESPACE);
    else await profile.setProtectedMetadata(ACTIVE_VAULT_NAMESPACE, stored);
    await harness.controller.lock();
    const profilePath = path.join(harness.root, 'profile.json');
    const before = await readFile(profilePath);

    await expect(unlock(harness.controller)).resolves.toEqual({ status: 'unlocked' });

    expect(await readFile(profilePath)).not.toEqual(before);
    expect(await profile.getProtectedMetadata(ACTIVE_VAULT_NAMESPACE)).toBe(harness.vaultId);
    expect((await harness.controller.getState()).activeVaultId).toBe(harness.vaultId);
  });

  it('speichert den neu angelegten Tresor, wenn das Schlüsselverzeichnis leer ist', async () => {
    const harness = await createLockedProfile();
    await unlock(harness.controller);
    await controllerProfile(harness.controller).setProtectedMetadata('vault-keys', {});
    await rm(path.join(harness.root, 'vaults', `${harness.vaultId}.vaulta`));
    await harness.controller.lock();

    await expect(unlock(harness.controller)).resolves.toEqual({ status: 'unlocked' });

    const state = await harness.controller.getState();
    expect(state.vaults.map((vault) => vault.name)).toEqual(['Privat']);
    expect(state.activeVaultId).toBe(state.vaults[0]?.id);
    expect(state.activeVaultId).not.toBe(harness.vaultId);
    const profile = controllerProfile(harness.controller);
    expect(await profile.getProtectedMetadata(ACTIVE_VAULT_NAMESPACE)).toBe(state.activeVaultId);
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
    onBackgroundWarning: backgroundWarning,
  });
  controllers.push(controller);
  return controller;
}

/**
 * Turns automatic backups on in memory and starts the scheduler the way every unlock starts it.
 * The settings API is not used: it accepts only a Windows path as backup folder.
 *
 * A failed run reports its warning and then stores the failure in profile.json in the
 * background; nothing awaits that write. The returned function waits for exactly that write, so
 * the test neither reads nor removes the data folder while it is still being replaced.
 */
function startAutomaticBackups(
  controller: VaultaController,
  backupFolder: string,
): () => Promise<void> {
  const recordFailure = vi.spyOn(BackupHealthService.prototype, 'recordBackupFailure');
  const settings = Reflect.get(controller, 'settings') as {
    automaticBackups: boolean;
    backupFolder: string | null;
  };
  settings.automaticBackups = true;
  settings.backupFolder = backupFolder;
  (Reflect.get(controller, 'configureAutomaticBackups') as () => void).call(controller);
  return async () => {
    // Called in the same synchronous step that delivers the warning.
    expect(recordFailure).toHaveBeenCalledTimes(1);
    await recordFailure.mock.results[0]?.value;
  };
}

function unlock(controller: VaultaController, masterPassword = MASTER_PASSWORD) {
  return controller.unlock({ masterPassword });
}

function controllerProfile(controller: VaultaController): ProfileService {
  return Reflect.get(controller, 'profile') as ProfileService;
}

/** Content and identity of a file; a rewrite through a temp file and rename changes all three. */
async function snapshotFile(filePath: string) {
  const { ino, mtimeNs } = await stat(filePath, { bigint: true });
  return { bytes: await readFile(filePath), ino, mtimeNs };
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
