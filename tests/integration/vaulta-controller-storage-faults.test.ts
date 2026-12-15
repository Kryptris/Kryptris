import { mkdtemp, readdir, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as ProfileServiceModule from '../../src/main/services/profile-service';
import { clipboard } from 'electron';

vi.mock('node:fs/promises', async (importOriginal) =>
  (await import('./fs-faults')).wrapFsPromises(await importOriginal<object>()),
);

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

import type {
  AppState,
  BackgroundWarningEvent,
  EntryInput,
  EntryListQuery,
  VaultChangedEvent,
} from '../../src/shared/models';
import { AuditService } from '../../src/main/services/audit-service';
import { setTransientRetryPolicy } from '../../src/main/storage/fs-retry';
import { VaultaError } from '../../src/shared/errors';
import { VaultaController } from '../../src/main/vaulta-controller';
import { faults } from './fs-faults';

const MASTER_PASSWORD = 'Synthetisches-Speicher-Masterpasswort!123';
const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  faults.length = 0;
  setTransientRetryPolicy(null);
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

describe('VaultaController: Aufräumfehler nach dem Speichern', () => {
  it('zeigt einen gespeicherten Eintrag, auch wenn der alte Dateistand nicht gelöscht werden konnte', async () => {
    // Windows retries a transient lock by default; this test needs the lock to stay.
    setTransientRetryPolicy(null);
    const harness = await createUnlockedProfile();
    const vaultFile = new RegExp(`${harness.vaultId}\\.vaulta\\.previous$`, 'u');
    faults.push({ op: 'rm', match: vaultFile, code: 'EBUSY', skip: 1, times: 1 });

    const created = await harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: credentialInput('Nach dem Austausch gespeichert'),
    });

    expect(faults[0]?.hits).toBe(2);
    const listed = await harness.controller.listEntries(query(harness.vaultId));
    expect(listed.map((entry) => entry.id)).toContain(created.id);
    expect(await readdir(path.join(harness.root, 'vaults'))).toContain(
      `${harness.vaultId}.vaulta.previous`,
    );
  });
});

describe('VaultaController: fehlgeschlagenes Zurücksetzen einer Mehrdatei-Änderung', () => {
  it('nimmt danach keine Änderung an, die beim nächsten Start verloren ginge', async () => {
    const harness = await createUnlockedProfile();
    const { controller, vaultId } = harness;
    const work = await controller.createVault({ name: 'Arbeit', color: '#14b8a6' });
    const moved = await controller.createEntry({ vaultId, entry: credentialInput('Wandert') });
    const kept = await controller.createEntry({ vaultId, entry: credentialInput('Bleibt') });
    // The second vault file cannot be installed and the first cannot be put back: a file
    // stays locked by another program.
    faults.push({
      op: 'rename:dest',
      match: /vaults[\\/][^\\/]+\.vaulta$/u,
      code: 'EPERM',
      skip: 1,
    });

    await expect(
      controller.runProductivityBatch({
        vaultId,
        entryIds: [moved.id],
        action: { type: 'move-to-vault', targetVaultId: work.id },
      }),
    ).rejects.toMatchObject({ code: 'CORRUPT_DATA' });

    await expect(controller.getState()).resolves.toMatchObject({ locked: true });
    expect(harness.events.onLocked).toHaveBeenCalled();
    await expect(
      controller.updateEntry({ vaultId, entryId: kept.id, entry: credentialInput('Verloren') }),
    ).rejects.toMatchObject({ code: 'LOCKED' });
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).rejects.toMatchObject({
      code: 'CONFLICT',
      message: expect.stringContaining('unterbrochene Dateiänderung') as unknown,
    });

    faults.length = 0;
    await controller.unlock({ masterPassword: MASTER_PASSWORD });
    const counts = (await controller.getState()).vaults.map(
      (vault) => `${vault.name}:${vault.entryCount}`,
    );
    expect(counts.sort()).toEqual(['Arbeit:0', 'Synthetischer Tresor:2']);
    await controller.updateEntry({
      vaultId,
      entryId: kept.id,
      entry: credentialInput('Nach der Wiederherstellung'),
    });

    const restarted = createController(harness.root).controller;
    await restarted.initialize();
    await restarted.unlock({ masterPassword: MASTER_PASSWORD });
    const titles = (await restarted.listEntries(query(vaultId))).map((entry) => entry.title);
    expect(titles.sort()).toEqual(['Nach der Wiederherstellung', 'Wandert']);
    await expect(restarted.listEntries(query(work.id))).resolves.toEqual([]);
  });
});

describe('VaultaController: Nutzungszeitpunkt bei vollem Datenträger', () => {
  it('kopiert und zeigt den Wert, warnt einmal und meldet keine Nutzung', async () => {
    const harness = await createUnlockedProfile();
    const { controller, vaultId, events } = harness;
    const entry = await controller.createEntry({ vaultId, entry: credentialInput('Voll') });
    events.onVaultChanged.mockClear();
    faults.push({ op: 'handle.writeFile', match: /vaulta-tmp-/u, code: 'ENOSPC' });

    await expect(
      controller.copyEntryField({ vaultId, entryId: entry.id, fieldPath: 'data.password' }),
    ).resolves.toBeUndefined();
    expect(vi.mocked(clipboard).writeText.mock.lastCall).toEqual([
      'Synthetisches-Geheimnis-7!xQ#42',
    ]);
    await expect(
      controller.revealEntryField({ vaultId, entryId: entry.id, fieldPath: 'data.password' }),
    ).resolves.toBe('Synthetisches-Geheimnis-7!xQ#42');

    expect(events.onBackgroundWarning).toHaveBeenCalledTimes(1);
    expect(events.onBackgroundWarning).toHaveBeenCalledWith({
      message:
        'Die letzte Verwendung des Eintrags wurde nicht gespeichert. Auf dem Datenträger ist kein Speicherplatz mehr frei.',
      action: 'Gib Speicherplatz frei und versuche es erneut.',
    });
    expect(events.onVaultChanged).not.toHaveBeenCalled();
    await expect(
      controller.getEntryEditModel({ vaultId, entryId: entry.id }),
    ).resolves.toMatchObject({
      lastUsedAt: null,
    });

    faults.length = 0;
    await controller.copyEntryField({ vaultId, entryId: entry.id, fieldPath: 'data.password' });
    expect(events.onVaultChanged).toHaveBeenCalledWith(
      expect.objectContaining({ vaultId, kind: 'usage' }),
    );
  });
});

describe('VaultaController: Aktivitätsprotokoll beim Entsperren', () => {
  it('entsperrt mit einer Warnung und trägt die Ereignisse beim nächsten Speichern nach', async () => {
    const harness = await createUnlockedProfile();
    const { controller, vaultId, events } = harness;
    const auditTypes = async () => (await controller.listAudit()).map((event) => event.type);
    const before = await auditTypes();
    await controller.lock();
    faults.push({ op: 'rename:dest', match: /audit\.vaulta$/u, code: 'EBUSY', times: 1 });

    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
    await expect(controller.getState()).resolves.toMatchObject({ locked: false });

    expect(events.onBackgroundWarning).toHaveBeenCalledTimes(1);
    expect(events.onBackgroundWarning).toHaveBeenCalledWith({
      message:
        'Das Aktivitätsprotokoll konnte nicht ergänzt werden; Kryptris holt das nach. Eine Datei von Kryptris wird gerade von einem anderen Programm verwendet oder ist gesperrt (z. B. Virenscanner, OneDrive).',
      action: 'Warte einen Moment und versuche es erneut.',
    });
    expect(await auditTypes()).toEqual(before);

    faults.length = 0;
    await controller.createEntry({ vaultId, entry: credentialInput('Nach dem Entsperren') });
    // The content write and the two events that waited since the unlock.
    await vi.waitFor(async () => {
      expect((await auditTypes()).sort()).toEqual(
        [...before, 'entry-created', 'locked', 'unlocked'].sort(),
      );
    });
    expect(events.onBackgroundWarning).toHaveBeenCalledTimes(1);
  });
});

describe('VaultaController: abgebrochenes Entsperren', () => {
  it('trägt für ein abgebrochenes Entsperren kein Entsperren nach', async () => {
    const harness = await createUnlockedProfile();
    const { controller, vaultId } = harness;
    await controller.lock();
    // The session is locked while the unlock writes its first audit record, which then fails.
    const record = vi.spyOn(AuditService.prototype, 'record').mockImplementationOnce(async () => {
      await controller.lock();
      throw new VaultaError('LOCKED', 'Kryptris ist gesperrt.');
    });

    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).rejects.toMatchObject({
      code: 'LOCKED',
    });
    record.mockRestore();
    await controller.unlock({ masterPassword: MASTER_PASSWORD });
    await controller.createEntry({ vaultId, entry: credentialInput('Danach') });

    await vi.waitFor(async () => {
      const types = (await controller.listAudit()).map((event) => event.type);
      expect(types.filter((type) => type === 'unlocked')).toHaveLength(1);
    });
  });
});

describe('VaultaController: Wiederherstellung beim Start', () => {
  it('stellt eine unterbrochene Speicherung trotz kurz gesperrter Datei wieder her', async () => {
    const harness = await createUnlockedProfile();
    harness.controller.dispose();
    await rename(
      path.join(harness.root, 'audit.vaulta'),
      path.join(harness.root, 'audit.vaulta.previous'),
    );
    setTransientRetryPolicy({ attempts: 10, initialDelayMs: 1, maxDelayMs: 4, totalMs: 2000 });
    faults.push({ op: 'rename:dest', match: /audit\.vaulta$/u, code: 'EBUSY', times: 1 });

    const restarted = createController(harness.root).controller;
    await expect(restarted.initialize()).resolves.toMatchObject({ locked: true });
    expect(await readdir(harness.root)).toContain('audit.vaulta');
    expect(await readdir(harness.root)).not.toContain('audit.vaulta.previous');
  });

  it('meldet eine dauerhaft gesperrte Datei auf Deutsch und ohne Pfad', async () => {
    const harness = await createUnlockedProfile();
    harness.controller.dispose();
    await rename(
      path.join(harness.root, 'audit.vaulta'),
      path.join(harness.root, 'audit.vaulta.previous'),
    );
    faults.push({ op: 'rename:dest', match: /audit\.vaulta$/u, code: 'EBUSY' });

    const restarted = createController(harness.root).controller;
    const failure: unknown = await restarted.initialize().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(VaultaError);
    expect(failure).toMatchObject({
      message:
        'Eine Datei von Kryptris wird gerade von einem anderen Programm verwendet oder ist gesperrt (z. B. Virenscanner, OneDrive).',
      action: 'Warte einen Moment und versuche es erneut.',
    });
    expect((failure as VaultaError).message).not.toContain(harness.root);
  });
});

async function createUnlockedProfile() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-speicherfehler-'));
  roots.push(root);
  const { controller, events } = createController(root);
  await controller.initialize();
  const pending = await controller.beginSetup({
    masterPassword: MASTER_PASSWORD,
    enableRecovery: false,
    vaultName: 'Synthetischer Tresor',
  });
  const state = await controller.completeSetup({ pendingId: pending.pendingId, confirmation: {} });
  const vaultId = state.activeVaultId;
  if (vaultId === null) throw new Error('Die Einrichtung hat keinen aktiven Tresor geliefert.');
  return { root, controller, vaultId, events };
}

function createController(root: string) {
  const events = {
    onStateChanged: vi.fn<(state: AppState) => void>(),
    onLocked: vi.fn<() => void>(),
    onBackgroundWarning: vi.fn<(warning: BackgroundWarningEvent) => void>(),
    onVaultChanged: vi.fn<(event: VaultChangedEvent) => void>(),
  };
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
    onStateChanged: events.onStateChanged,
    onLocked: events.onLocked,
    onClipboardCleared: vi.fn(),
    onBackgroundWarning: events.onBackgroundWarning,
    onVaultChanged: events.onVaultChanged,
  });
  controllers.push(controller);
  return { controller, events };
}

function query(vaultId: string): EntryListQuery {
  return {
    vaultId,
    search: '',
    view: 'all',
    types: [],
    tags: [],
    folderId: null,
    security: [],
    smartView: null,
  };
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
