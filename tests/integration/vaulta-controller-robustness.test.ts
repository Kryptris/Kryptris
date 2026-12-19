import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as ProfileServiceModule from '../../src/main/services/profile-service';
import { clipboard, dialog } from 'electron';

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

import type { AppState, BackgroundWarningEvent, EntryInput } from '../../src/shared/models';
import { VaultaError } from '../../src/shared/errors';
import { setLanguage } from '../../src/shared/i18n';
import type { KeyDerivationService } from '../../src/main/security/key-derivation';
import type { BackupService } from '../../src/main/services/backup-service';
import type { EntryLifecycleService } from '../../src/main/services/entry-lifecycle-service';
import type { ProfileService } from '../../src/main/services/profile-service';
import type { VaultService } from '../../src/main/services/vault-service';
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

describe('VaultaController: Hintergrundwarnungen des automatischen Backups', () => {
  it('meldet eine durch Sperren beendete Sicherung nicht und einen echten Fehler danach einmal', async () => {
    const harness = await createUnlockedProfile();
    const backups = Reflect.get(harness.controller, 'backups') as BackupService;
    const backupFolder = path.join(harness.root, 'sicherungen');
    const held = deferred();
    const started = deferred();
    let running: Promise<unknown> = Promise.resolve();
    const createBackup = vi
      .spyOn(backups, 'createBackup')
      .mockImplementation(async (input: { assertAuthorized?: () => void } = {}) => {
        started.resolve();
        await held.promise;
        input.assertAuthorized?.();
        throw new Error('unerreichbar');
      });
    startAutomaticBackups(harness.controller, backupFolder);
    await started.promise;
    running = createBackup.mock.results[0]?.value as Promise<unknown>;

    await harness.controller.lock();
    held.resolve();
    await running.catch(() => undefined);
    await settle();
    expect(harness.events.onBackgroundWarning).not.toHaveBeenCalled();

    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    createBackup.mockImplementation(() =>
      Promise.reject(Object.assign(new Error('ENOSPC: simuliert'), { code: 'ENOSPC' })),
    );
    startAutomaticBackups(harness.controller, backupFolder);
    await vi.waitFor(() => expect(harness.events.onBackgroundWarning).toHaveBeenCalled());
    // The interval of the same session fails again: no second warning.
    startAutomaticBackups(harness.controller, backupFolder);
    await vi.waitFor(() => expect(createBackup).toHaveBeenCalledTimes(3));
    await settle();

    expect(harness.events.onBackgroundWarning.mock.calls).toEqual([
      [
        {
          message: 'Das automatische Backup ist fehlgeschlagen.',
          action: 'Prüfe Zielordner und freien Speicherplatz.',
        },
      ],
    ]);
  });
});

describe('VaultaController: Hintergrundwarnungen je Sitzung', () => {
  it('meldet einen Fehler, der schon in der letzten Sitzung gemeldet wurde, nach dem Entsperren erneut', async () => {
    const harness = await createUnlockedProfile();
    const backups = Reflect.get(harness.controller, 'backups') as BackupService;
    const backupFolder = path.join(harness.root, 'sicherungen');
    const createBackup = vi
      .spyOn(backups, 'createBackup')
      .mockImplementation(() =>
        Promise.reject(Object.assign(new Error('ENOSPC: simuliert'), { code: 'ENOSPC' })),
      );
    startAutomaticBackups(harness.controller, backupFolder);
    await vi.waitFor(() => expect(harness.events.onBackgroundWarning).toHaveBeenCalledTimes(1));

    await harness.controller.lock();
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    startAutomaticBackups(harness.controller, backupFolder);
    await vi.waitFor(() => expect(createBackup).toHaveBeenCalledTimes(2));
    await settle();

    expect(harness.events.onBackgroundWarning).toHaveBeenCalledTimes(2);
  });
});

describe('VaultaController: Zustandsmeldung nach einer Änderung', () => {
  it('versucht eine fehlgeschlagene Zustandsmeldung einmal erneut', async () => {
    const harness = await createUnlockedProfile();
    await settle();
    const vaults = Reflect.get(harness.controller, 'vaults') as VaultService;
    const listVaults = vaults.listVaults.bind(vaults);
    vi.spyOn(vaults, 'listVaults')
      .mockRejectedValueOnce(Object.assign(new Error('EBUSY: simuliert'), { code: 'EBUSY' }))
      .mockImplementation(listVaults);
    harness.events.onStateChanged.mockClear();

    await harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: credentialInput('Zweiter Zugang'),
    });

    await vi.waitFor(() => expect(harness.events.onStateChanged).toHaveBeenCalledOnce(), {
      timeout: 3_000,
    });
    expect(harness.events.onStateChanged.mock.calls[0]?.[0].vaults[0]?.entryCount).toBe(1);
    expect(harness.events.onBackgroundWarning).not.toHaveBeenCalled();
  });

  it('meldet eine Zustandsmeldung, die auch beim zweiten Versuch scheitert, einmal', async () => {
    const harness = await createUnlockedProfile();
    await settle();
    const vaults = Reflect.get(harness.controller, 'vaults') as VaultService;
    const listVaults = vaults.listVaults.bind(vaults);
    vi.spyOn(vaults, 'listVaults')
      .mockRejectedValueOnce(Object.assign(new Error('EBUSY: simuliert'), { code: 'EBUSY' }))
      .mockRejectedValueOnce(Object.assign(new Error('EBUSY: simuliert'), { code: 'EBUSY' }))
      .mockImplementation(listVaults);

    await harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: credentialInput('Zweiter Zugang'),
    });

    await vi.waitFor(() => expect(harness.events.onBackgroundWarning).toHaveBeenCalledOnce(), {
      timeout: 3_000,
    });
    expect(harness.events.onBackgroundWarning.mock.calls[0]?.[0]).toEqual({
      message: 'Die Anzahl der Einträge konnte nicht aktualisiert werden.',
      action: 'Sperre Kryptris und entsperre es erneut, falls die Zahlen veraltet wirken.',
    });
  });
});

describe('VaultaController: Sperren ist nie halb erledigt', () => {
  it('löscht die Schlüssel und meldet gesperrt, auch wenn die Zwischenablage beim Sperren scheitert', async () => {
    const harness = await createUnlockedProfile();
    const entry = await harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: credentialInput('Synthetischer Zugang'),
    });
    await harness.controller.copyEntryField({
      vaultId: harness.vaultId,
      entryId: entry.id,
      fieldPath: 'data.password',
    });
    await settle();
    harness.events.onBackgroundWarning.mockClear();
    vi.spyOn(clipboard, 'readText').mockImplementationOnce(() => {
      throw new Error('Zwischenablage blockiert');
    });
    vi.mocked(clipboard).clear.mockClear();

    await expect(harness.controller.lock()).resolves.toBeUndefined();

    // Fail closed: the copied secret could not be compared, so the clipboard is cleared anyway.
    expect(vi.mocked(clipboard).clear.mock.calls).toHaveLength(1);

    const profile = Reflect.get(harness.controller, 'profile') as ProfileService;
    expect(profile.isUnlocked()).toBe(false);
    expect(harness.events.onLocked).toHaveBeenCalledOnce();
    expect(harness.events.onStateChanged).toHaveBeenLastCalledWith(
      expect.objectContaining({ locked: true }),
    );
    await expect(harness.controller.getState()).resolves.toMatchObject({ locked: true });
    expect(harness.events.onBackgroundWarning).toHaveBeenCalledOnce();
    expect(harness.events.onBackgroundWarning.mock.calls[0]?.[0]).toEqual({
      message: 'Kryptris ist gesperrt, aber nicht alle Aufräumschritte sind gelungen.',
      action: 'Prüfe die Zwischenablage und starte Kryptris neu, falls etwas auffällig ist.',
    });
  });
});

describe('VaultaController: Sperren wartet auf die Zwischenablage', () => {
  it('meldet gesperrt erst, wenn der kopierte Wert aus der Zwischenablage entfernt ist', async () => {
    const harness = await createUnlockedProfile();
    const entry = await harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: credentialInput('Synthetischer Zugang'),
    });
    await harness.controller.copyEntryField({
      vaultId: harness.vaultId,
      entryId: entry.id,
      fieldPath: 'data.password',
    });
    const copied = vi.mocked(clipboard).writeText.mock.lastCall?.[0] ?? '';
    expect(copied).not.toBe('');
    await settle();
    harness.events.onLocked.mockClear();
    harness.events.onStateChanged.mockClear();
    vi.mocked(clipboard).clear.mockClear();
    // Electron 44+: the clipboard answers asynchronously.
    vi.spyOn(clipboard, 'readText').mockImplementationOnce(() => Promise.resolve(copied));

    await harness.controller.lock();

    expect(vi.mocked(clipboard).clear.mock.calls).toHaveLength(1);
    expect(harness.events.onLocked).toHaveBeenCalledOnce();
    const clearedAt = vi.mocked(clipboard).clear.mock.invocationCallOrder[0] ?? Infinity;
    expect(clearedAt).toBeLessThan(harness.events.onLocked.mock.invocationCallOrder[0] ?? 0);
    const lockedStateAt = harness.events.onStateChanged.mock.calls.findIndex(
      ([state]) => state.locked,
    );
    expect(clearedAt).toBeLessThan(
      harness.events.onStateChanged.mock.invocationCallOrder[lockedStateAt] ?? 0,
    );
  });
});

describe('VaultaController: Sperren bei hängender Zwischenablage', () => {
  it('sperrt und leert, auch wenn das Lesen der Zwischenablage nie antwortet', async () => {
    const harness = await createUnlockedProfile();
    const entry = await harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: credentialInput('Synthetischer Zugang'),
    });
    await harness.controller.copyEntryField({
      vaultId: harness.vaultId,
      entryId: entry.id,
      fieldPath: 'data.password',
    });
    await settle();
    harness.events.onLocked.mockClear();
    vi.mocked(clipboard).clear.mockClear();
    vi.spyOn(clipboard, 'readText').mockImplementationOnce(
      () => new Promise<string>(() => undefined),
    );

    await expect(harness.controller.lock()).resolves.toBeUndefined();

    expect(vi.mocked(clipboard).clear.mock.calls).toHaveLength(1);
    expect(harness.events.onLocked).toHaveBeenCalledOnce();
    await expect(harness.controller.getState()).resolves.toMatchObject({ locked: true });
  });
});

describe('VaultaController: Zeitangaben aus der Zukunft', () => {
  it('erstellt eine automatische Sicherung, wenn die letzte Sicherung in der Zukunft liegt', async () => {
    const harness = await createUnlockedProfile();
    const profile = Reflect.get(harness.controller, 'profile') as ProfileService;
    await profile.setProtectedMetadata(
      'last-automatic-backup',
      new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000).toISOString(),
    );
    const backups = Reflect.get(harness.controller, 'backups') as BackupService;
    const createBackup = vi
      .spyOn(backups, 'createBackup')
      .mockRejectedValue(Object.assign(new Error('ENOSPC: simuliert'), { code: 'ENOSPC' }));

    startAutomaticBackups(harness.controller, path.join(harness.root, 'sicherungen'));

    await vi.waitFor(() => expect(createBackup).toHaveBeenCalledOnce(), { timeout: 3_000 });
  });
});

/**
 * Turns automatic backups on in memory and starts the scheduler the way every unlock starts it.
 * The settings API is not used: it accepts only a Windows path as backup folder.
 */
describe('VaultaController: Import ohne Hänger', () => {
  it('legt importierte Einträge in Zeitscheiben an und hört bei einer Sperre dazwischen auf', async () => {
    const { root, controller, vaultId } = await createUnlockedProfile();
    const rows = ['name,url,username,password'];
    for (let index = 0; index < 30; index += 1) {
      rows.push(
        `Import ${String(index)},https://i${String(index)}.invalid,u${String(index)},P!${String(index)}x`,
      );
    }
    const file = path.join(root, 'import.csv');
    await writeFile(file, rows.join('\n'));
    const preview = await controller.previewDroppedImport({
      vaultId,
      sourcePath: file,
      format: 'generic-csv',
    });
    if (preview === null) throw new Error('Die Importvorschau fehlt.');
    const lifecycle = Reflect.get(controller, 'lifecycle') as EntryLifecycleService;
    const afterSecretChange = lifecycle.afterSecretChange.bind(lifecycle);
    let materialized = 0;
    vi.spyOn(lifecycle, 'afterSecretChange').mockImplementation((...args) => {
      materialized += 1;
      if (materialized === 5) setImmediate(() => void controller.lock());
      return afterSecretChange(...args);
    });
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 20));

    await expect(
      controller.executeImport({
        token: preview.token,
        vaultId,
        selectedRows: preview.candidates.map((candidate) => candidate.sourceIndex),
      }),
    ).rejects.toMatchObject({ code: 'LOCKED' });
    expect(materialized).toBeLessThan(30);
  });
});

function startAutomaticBackups(controller: VaultaController, backupFolder: string): void {
  const settings = Reflect.get(controller, 'settings') as {
    automaticBackups: boolean;
    backupFolder: string | null;
  };
  settings.automaticBackups = true;
  settings.backupFolder = backupFolder;
  (Reflect.get(controller, 'configureAutomaticBackups') as () => void).call(controller);
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/** Lets the promise chains of a finished background job run to their end. */
async function settle(): Promise<void> {
  for (let turn = 0; turn < 5; turn += 1) await new Promise((done) => setImmediate(done));
}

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

describe('VaultaController: Plattform und Infobereich im Zustand', () => {
  it('meldet die Plattform und ob ein Tray-Symbol existiert, auch vor dem Entsperren', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-plattform-'));
    roots.push(root);
    let trayAvailable = false;
    const desktopSettingsPolicy = { apply: vi.fn(), isTrayAvailable: () => trayAvailable };
    const linux = createController(root, { platform: 'linux', desktopSettingsPolicy }).controller;
    await linux.initialize();

    await expect(linux.getState()).resolves.toMatchObject({
      locked: true,
      platform: 'linux',
      trayAvailable: false,
    });
    trayAvailable = true;
    await expect(linux.getState()).resolves.toMatchObject({ trayAvailable: true });

    const windows = createController(root, { platform: 'win32' }).controller;
    await windows.initialize();
    // Without a desktop policy there is no tray to bring a hidden window back from.
    await expect(windows.getState()).resolves.toMatchObject({
      platform: 'win32',
      trayAvailable: false,
    });
    const other = createController(root, { platform: 'freebsd' }).controller;
    await other.initialize();
    await expect(other.getState()).resolves.toMatchObject({ platform: 'linux' });
  });
});

describe('VaultaController: Bestätigung des Schlüsselexports in jeder Sprache', () => {
  it('nimmt die Bestätigung jeder Sprache an und lehnt jede andere ab', async () => {
    const harness = await createUnlockedProfile();
    const entry = await harness.controller.createEntry({
      vaultId: harness.vaultId,
      entry: {
        ...credentialInput('Synthetischer Schlüssel'),
        data: {
          type: 'ssh-key',
          value: {
            host: 'host.example.invalid',
            port: 22,
            username: 'synthetik',
            keyType: 'ed25519',
            fingerprint: '',
            publicKey: '',
            privateKey: 'synthetischer-privater-schluessel',
            passphrase: '',
          },
        },
      },
    });
    // The save dialog is cancelled: an accepted phrase gets that far and writes nothing.
    const save = vi
      .spyOn(dialog, 'showSaveDialog')
      .mockResolvedValue({ canceled: true, filePath: '' });
    const exportWith = (confirmation: string) =>
      harness.controller.exportPrivateKey({
        vaultId: harness.vaultId,
        entryId: entry.id,
        masterPassword: MASTER_PASSWORD,
        confirmation,
      });

    for (const confirmation of [
      'EXPORT',
      'EXPORTIEREN',
      'privaten schlüssel exportieren',
      'EXPORT PRIVATE KEY ',
      '',
    ]) {
      await expect(exportWith(confirmation)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        message: 'Die Exportbestätigung stimmt nicht.',
      });
    }
    expect(save).not.toHaveBeenCalled();

    // Either phrase, whichever language is shown.
    for (const language of ['de', 'en'] as const) {
      setLanguage(language);
      await expect(exportWith('PRIVATEN SCHLÜSSEL EXPORTIEREN')).resolves.toBe(false);
      await expect(exportWith('EXPORT PRIVATE KEY')).resolves.toBe(false);
    }
    expect(save).toHaveBeenCalledTimes(4);
  });
});

describe('VaultaController: Bestätigung des Klartextexports in jeder Sprache', () => {
  it('nimmt die Bestätigung jeder Sprache an und lehnt jede andere ab', async () => {
    const harness = await createUnlockedProfile();
    // The save dialog is cancelled: an accepted phrase gets that far and writes nothing.
    const save = vi
      .spyOn(dialog, 'showSaveDialog')
      .mockResolvedValue({ canceled: true, filePath: '' });
    // Another test of this file may have used the same spy.
    save.mockClear();
    const exportWith = (confirmation: string, warningAccepted = true) =>
      harness.controller.exportData({
        format: 'json',
        vaultIds: [harness.vaultId],
        warningAccepted,
        confirmation,
        includeAttachments: false,
        masterPassword: MASTER_PASSWORD,
      });

    for (const confirmation of [
      'exportieren',
      'EXPORT ',
      'EXPORT PRIVATE KEY',
      'PRIVATEN SCHLÜSSEL EXPORTIEREN',
      '',
    ]) {
      await expect(exportWith(confirmation)).rejects.toMatchObject({
        code: 'INVALID_INPUT',
        message: 'Der Klartext-Export wurde nicht vollständig bestätigt.',
      });
    }
    // The phrase alone does not do: the warning must be accepted as well.
    await expect(exportWith('EXPORT', false)).rejects.toMatchObject({ code: 'INVALID_INPUT' });
    expect(save).not.toHaveBeenCalled();

    // Either phrase, whichever language is shown.
    for (const language of ['de', 'en'] as const) {
      setLanguage(language);
      await expect(exportWith('EXPORTIEREN')).resolves.toBeNull();
      await expect(exportWith('EXPORT')).resolves.toBeNull();
    }
    expect(save).toHaveBeenCalledTimes(4);
  });
});

describe('VaultaController: eigene Fehler in der Sprache beim Werfen', () => {
  it('meldet Tresor, Ordner, Master-Passwort und Exportbestätigung auf Deutsch und Englisch', async () => {
    const harness = await createUnlockedProfile();
    const { controller, vaultId } = harness;
    await controller.createFolder({ vaultId, name: 'Arbeit', color: '#14b8a6' });
    const sameFolder = () => controller.createFolder({ vaultId, name: 'arbeit', color: '#14b8a6' });
    const lastVault = () =>
      controller.deleteVault({ id: vaultId, masterPassword: MASTER_PASSWORD });
    const wrongPassword = () =>
      controller.deleteVault({ id: vaultId, masterPassword: `${MASTER_PASSWORD}-falsch` });
    const unconfirmed = () =>
      controller.exportData({
        format: 'json',
        vaultIds: [vaultId],
        warningAccepted: false,
        confirmation: 'EXPORT',
        includeAttachments: false,
        masterPassword: MASTER_PASSWORD,
      });

    await expect(sameFolder()).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Ein Ordner mit diesem Namen existiert bereits.',
    });
    await expect(lastVault()).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Der letzte Tresor kann nicht gelöscht werden.',
    });
    await expect(wrongPassword()).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'Das Master-Passwort ist falsch.',
    });
    await expect(unconfirmed()).rejects.toMatchObject({
      message: 'Der Klartext-Export wurde nicht vollständig bestätigt.',
    });

    setLanguage('en');
    await expect(sameFolder()).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'A folder with this name already exists.',
    });
    await expect(lastVault()).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'The last vault cannot be deleted.',
    });
    await expect(wrongPassword()).rejects.toMatchObject({
      code: 'AUTH_FAILED',
      message: 'The master password is incorrect.',
    });
    await expect(unconfirmed()).rejects.toMatchObject({
      message: 'The unencrypted export was not fully confirmed.',
    });
    await expect(controller.deleteFolder({ vaultId, id: 'unbekannt' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The folder was not found.',
    });

    setLanguage('de');
    await expect(sameFolder()).rejects.toMatchObject({
      message: 'Ein Ordner mit diesem Namen existiert bereits.',
    });
  });
});

async function createUnlockedProfile() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-robustheit-'));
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

function createController(
  root: string,
  extra: Pick<
    ConstructorParameters<typeof VaultaController>[0],
    'platform' | 'desktopSettingsPolicy'
  > = {},
) {
  const events = {
    onStateChanged: vi.fn<(state: AppState) => void>(),
    onLocked: vi.fn<() => void>(),
    onBackgroundWarning: vi.fn<(warning: BackgroundWarningEvent) => void>(),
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
    ...extra,
  });
  controllers.push(controller);
  return { controller, events };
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
