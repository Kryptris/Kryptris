import { mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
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
import { ERROR_LOG_FILE, ErrorLog } from '../../src/main/diagnostics/error-log';
import { VaultaController } from '../../src/main/vaulta-controller';
import {
  needsBackupConfirmation,
  type AppState,
  type BackgroundWarningEvent,
  type BackupCreateResult,
  type BackupNeedsConfirmation,
  type EntryInput,
} from '../../src/shared/models';

const MASTER_PASSWORD = 'Synthetisches-Anhang-Masterpasswort!123';
const NEW_MASTER_PASSWORD = 'Neues-Synthetisches-Masterpasswort!456';
/** Distinctive, so a grep finds them wherever they leak. */
const ENTRY_TITLE = 'Dienstlicher Zugang Zeta';
const FILE_NAME = 'anhang-zeta.txt';
const MISSING_AFTER_RESTORE =
  'Nach der Wiederherstellung fehlt 1 Anhang. Die Einträge sind vollständig; der Anhang lässt sich nicht öffnen.';
const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  installDiagnosticSink(null);
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

describe('Restore eines Backups ohne unbrauchbaren Anhang', () => {
  it('entsperrt nach dem Restore mit dem Master-Passwort ohne Rücknahme und meldet nur die Anzahl', async () => {
    const harness = await createProfileWithTwoVaults();
    const log = installLog(harness.base);
    await rm(await addAttachment(harness));
    const backup = await rawBackup(harness);
    await harness.controller.createEntry({
      vaultId: harness.privat,
      entry: credentialInput('Nach dem Backup'),
    });
    await harness.controller.lock();
    harness.controller.dispose();

    const restoring = createController(harness.root);
    await restoring.controller.initialize();
    const restored = await restoreFrom(restoring.controller, backup, {
      credential: { type: 'master', value: MASTER_PASSWORD },
    });
    expect(restored?.locked).toBe(true);
    const unlocked = await restoring.controller.unlock({ masterPassword: MASTER_PASSWORD });

    expect(unlocked.status).toBe('unlocked');
    expect(restoring.events.onBackgroundWarning.mock.calls).toEqual([
      [{ message: MISSING_AFTER_RESTORE, action: null }],
    ]);
    const entries = await restoring.controller.listEntries(query(harness.arbeit));
    expect(entries.map((entry) => entry.title)).toEqual([ENTRY_TITLE]);

    // The next start keeps the restored profile: nothing was rolled back.
    await restoring.controller.lock();
    restoring.controller.dispose();
    const next = createController(harness.root);
    const state = await next.controller.initialize();
    expect(state.profileDamaged).toBeUndefined();
    await next.controller.unlock({ masterPassword: MASTER_PASSWORD });
    const privat = await next.controller.listEntries(query(harness.privat));
    expect(privat.map((entry) => entry.title).sort()).toEqual(['Erster Zugang', 'Zweiter Zugang']);
    // Told once: the second unlock has nothing left to report.
    expect(next.events.onBackgroundWarning).not.toHaveBeenCalled();

    const audit = JSON.stringify(await next.controller.listAudit());
    await log.flush();
    const logText = await readFile(path.join(harness.base, 'logs', ERROR_LOG_FILE), 'utf8');
    expect(logText).toContain('background.restore-missing-attachments');
    for (const secret of [ENTRY_TITLE, FILE_NAME]) {
      expect(JSON.stringify(restoring.events.onBackgroundWarning.mock.calls)).not.toContain(secret);
      expect(audit).not.toContain(secret);
      expect(logText).not.toContain(secret);
    }
  });

  it('entsperrt nach dem Restore mit dem Wiederherstellungsschlüssel und meldet die Anzahl', async () => {
    const harness = await createProfileWithTwoVaults({ recovery: true });
    await rm(await addAttachment(harness));
    const backup = await rawBackup(harness);
    await harness.controller.lock();
    harness.controller.dispose();

    const restoring = createController(harness.root);
    await restoring.controller.initialize();
    const restored = await restoreFrom(restoring.controller, backup, {
      credential: { type: 'recovery', value: harness.recoveryKey as string },
      newMasterPassword: NEW_MASTER_PASSWORD,
    });

    expect(restored?.locked).toBe(false);
    expect(restoring.events.onBackgroundWarning.mock.calls).toEqual([
      [{ message: MISSING_AFTER_RESTORE, action: null }],
    ]);
    await restoring.controller.lock();
    restoring.controller.dispose();
    const next = createController(harness.root);
    await next.controller.initialize();
    const state = await next.controller.unlock({ masterPassword: NEW_MASTER_PASSWORD });
    expect(state.status).toBe('unlocked');
    expect(next.events.onBackgroundWarning).not.toHaveBeenCalled();
  });

  it('nennt die fehlenden Anhänge im Probelauf, statt ihn scheitern zu lassen', async () => {
    const harness = await createProfileWithTwoVaults();
    await rm(await addAttachment(harness));
    const backup = await rawBackup(harness);
    dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [backup] });

    const result = await harness.controller.dryRunBackup({
      requestId: 'probelauf-1',
      credential: { type: 'master', value: MASTER_PASSWORD },
    });

    expect(result).toMatchObject({ semanticallyVerified: true, missingAttachments: 1 });
  });

  it('nimmt einen Restore mit beschädigten Anhangsbytes weiterhin zurück', async () => {
    const harness = await createProfileWithTwoVaults();
    await damage(await addAttachment(harness));
    const backup = await rawBackup(harness);
    await harness.controller.lock();
    harness.controller.dispose();

    const restoring = createController(harness.root);
    await restoring.controller.initialize();
    await restoreFrom(restoring.controller, backup, {
      credential: { type: 'master', value: MASTER_PASSWORD },
    });

    await expect(
      restoring.controller.unlock({ masterPassword: MASTER_PASSWORD }),
    ).rejects.toMatchObject({ code: 'CORRUPT_DATA' });
    expect(restoring.events.onBackgroundWarning).not.toHaveBeenCalled();
  });

  it('nennt eine beim Start zurückgenommene Wiederherstellung auf dem Sperrbildschirm', async () => {
    const harness = await createProfileWithTwoVaults();
    const log = installLog(harness.base);
    await damage(await addAttachment(harness));
    const backup = await rawBackup(harness);
    await harness.controller.createEntry({
      vaultId: harness.privat,
      entry: credentialInput('Nach dem Backup'),
    });
    await harness.controller.lock();
    harness.controller.dispose();
    const restoring = createController(harness.root);
    await restoring.controller.initialize();
    await restoreFrom(restoring.controller, backup, {
      credential: { type: 'master', value: MASTER_PASSWORD },
    });
    expect((await restoring.controller.getState()).restoreRolledBack).toBeUndefined();
    await expect(
      restoring.controller.unlock({ masterPassword: MASTER_PASSWORD }),
    ).rejects.toMatchObject({ code: 'CORRUPT_DATA' });
    restoring.controller.dispose();

    const next = createController(harness.root);
    const state = await next.controller.initialize();

    expect(state).toMatchObject({ locked: true, restoreRolledBack: true });
    await log.flush();
    expect(await readFile(path.join(harness.base, 'logs', ERROR_LOG_FILE), 'utf8')).toContain(
      '"reason":"restore-rolled-back"',
    );
    await next.controller.unlock({ masterPassword: MASTER_PASSWORD });
    const privat = await next.controller.listEntries(query(harness.privat));
    expect(privat.map((entry) => entry.title)).toContain('Nach dem Backup');
    await next.controller.lock();
    expect((await next.controller.getState()).restoreRolledBack).toBeUndefined();
  });

  it('meldet beim Entsperren eines Profils ohne Restore keinen fehlenden Anhang', async () => {
    const harness = await createProfileWithTwoVaults();
    await rm(await addAttachment(harness));
    await harness.controller.lock();

    const state = await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });

    expect(state.status).toBe('unlocked');
    expect(harness.events.onBackgroundWarning).not.toHaveBeenCalled();
  });
});

describe('Manuelles Backup ohne unbrauchbare Anhänge', () => {
  it('fragt einmal nach beiden Anhängen und stellt das Backup danach ohne Rücknahme wieder her', async () => {
    const harness = await createProfileWithTwoVaults();
    const log = installLog(harness.base);
    await rm(await addAttachment(harness, FILE_NAME));
    await damage(await addAttachment(harness, 'zweiter-anhang.txt'));
    await addAttachment(harness, 'heil.txt');
    const target = backupTarget(harness);

    const question = expectQuestion(await harness.controller.createBackup());

    expect(question.items).toEqual([
      { kind: 'missing', vaultName: 'Arbeit', entryTitle: ENTRY_TITLE, fileName: FILE_NAME },
      {
        kind: 'damaged',
        vaultName: 'Arbeit',
        entryTitle: ENTRY_TITLE,
        fileName: 'zweiter-anhang.txt',
      },
    ]);
    expect(await exists(target)).toBe(false);
    expect(await readdir(harness.base)).not.toContainEqual(expect.stringMatching(/backup/u));

    const backup = await harness.controller.createBackupSkipping({ token: question.token });

    expect(backup).toMatchObject({
      path: target,
      attachmentCount: 1,
      skippedAttachments: question.items,
    });
    expect(await exists(target)).toBe(true);
    // Neither the status, the audit log, a pushed event nor the error log names the entry.
    const health = JSON.stringify(
      await harness.controller.getBackupHealth({ requestId: 'status-1', refresh: true }),
    );
    expect(health).toContain('lastSuccessfulBackupAt');
    const audit = JSON.stringify(await harness.controller.listAudit());
    expect(audit).toContain('backup-created');
    const pushed = JSON.stringify([
      harness.events.onBackgroundWarning.mock.calls,
      harness.events.onStateChanged.mock.calls,
    ]);
    await log.flush();
    const logText = await readFile(path.join(harness.base, 'logs', ERROR_LOG_FILE), 'utf8');
    for (const secret of [ENTRY_TITLE, FILE_NAME, 'zweiter-anhang.txt']) {
      expect(health).not.toContain(secret);
      expect(audit).not.toContain(secret);
      expect(pushed).not.toContain(secret);
      expect(logText).not.toContain(secret);
    }

    await harness.controller.lock();
    harness.controller.dispose();
    const restoring = createController(harness.root);
    await restoring.controller.initialize();
    await restoreFrom(restoring.controller, target, {
      credential: { type: 'master', value: MASTER_PASSWORD },
    });
    await expect(restoring.controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual(
      { status: 'unlocked' },
    );
    expect(restoring.events.onBackgroundWarning.mock.calls).toEqual([
      [
        {
          message:
            'Nach der Wiederherstellung fehlen 2 Anhänge. Die Einträge sind vollständig; die Anhänge lassen sich nicht öffnen.',
          action: null,
        },
      ],
    ]);
    await restoring.controller.lock();
    restoring.controller.dispose();
    const next = createController(harness.root);
    expect((await next.controller.initialize()).restoreRolledBack).toBeUndefined();
  });

  it('stellt ein so erstelltes Backup auch mit dem Wiederherstellungsschlüssel wieder her', async () => {
    const harness = await createProfileWithTwoVaults({ recovery: true });
    await damage(await addAttachment(harness));
    const target = backupTarget(harness);
    const question = expectQuestion(await harness.controller.createBackup());
    await harness.controller.createBackupSkipping({ token: question.token });
    await harness.controller.lock();
    harness.controller.dispose();

    const restoring = createController(harness.root);
    await restoring.controller.initialize();
    const state = await restoreFrom(restoring.controller, target, {
      credential: { type: 'recovery', value: harness.recoveryKey as string },
      newMasterPassword: NEW_MASTER_PASSWORD,
    });

    expect(state?.locked).toBe(false);
    expect(restoring.events.onBackgroundWarning.mock.calls).toEqual([
      [{ message: MISSING_AFTER_RESTORE, action: null }],
    ]);
  });

  it('schreibt ohne Zustimmung nichts', async () => {
    const harness = await createProfileWithTwoVaults();
    await damage(await addAttachment(harness));
    const target = backupTarget(harness);

    expectQuestion(await harness.controller.createBackup());

    expect(await exists(target)).toBe(false);
    expect((await readdir(harness.base)).sort()).toEqual(['profil']);
    const health = await harness.controller.getBackupHealth({ requestId: 'status-1' });
    expect(health).toMatchObject({ lastSuccessfulBackupAt: null, lastFailure: null });
  });

  it('nennt im Anhang eines anderen Tresors nur den Tresor', async () => {
    const harness = await createProfileWithTwoVaults();
    await rm(await addAttachment(harness));
    await harness.controller.selectVault(harness.privat);
    backupTarget(harness);

    const question = expectQuestion(await harness.controller.createBackup());
    const backup = await harness.controller.createBackupSkipping({ token: question.token });

    expect(question.items).toEqual([
      { kind: 'missing', vaultName: 'Arbeit', entryTitle: null, fileName: null },
    ]);
    expect(backup).toMatchObject({ skippedAttachments: question.items });
    for (const secret of [ENTRY_TITLE, FILE_NAME]) {
      expect(JSON.stringify([question, backup])).not.toContain(secret);
    }
  });

  it('lehnt eine abgelaufene oder schon verwendete Rückfrage ab', async () => {
    const harness = await createProfileWithTwoVaults();
    await damage(await addAttachment(harness));
    const expiredTarget = backupTarget(harness, 'abgelaufen.vaulta-backup');
    const expired = expectQuestion(await harness.controller.createBackup());
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 2 * 60_000 + 1);

    await expect(
      harness.controller.createBackupSkipping({ token: expired.token }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT', message: ABGELAUFEN });
    clock.mockRestore();
    expect(await exists(expiredTarget)).toBe(false);

    backupTarget(harness);
    const question = expectQuestion(await harness.controller.createBackup());
    await harness.controller.createBackupSkipping({ token: question.token });
    await expect(
      harness.controller.createBackupSkipping({ token: question.token }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT', message: ABGELAUFEN });
  });

  it('lehnt die Rückfrage nach einer Sperre ab und schreibt nichts', async () => {
    const harness = await createProfileWithTwoVaults();
    await damage(await addAttachment(harness));
    const target = backupTarget(harness);
    const question = expectQuestion(await harness.controller.createBackup());

    await harness.controller.lock();
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });

    await expect(
      harness.controller.createBackupSkipping({ token: question.token }),
    ).rejects.toMatchObject({ code: 'INVALID_INPUT', message: ABGELAUFEN });
    expect(await exists(target)).toBe(false);
  });

  it('fragt erneut, wenn zwischen Frage und Antwort ein weiterer Anhang unbrauchbar wird', async () => {
    const harness = await createProfileWithTwoVaults();
    await rm(await addAttachment(harness, FILE_NAME));
    const later = await addAttachment(harness, 'spaeter.txt');
    const target = backupTarget(harness);
    const first = expectQuestion(await harness.controller.createBackup());
    expect(first.items).toHaveLength(1);

    await damage(later);
    const second = expectQuestion(
      await harness.controller.createBackupSkipping({ token: first.token }),
    );

    expect(second.token).not.toBe(first.token);
    expect(second.items.map(({ kind, fileName }) => `${kind}:${String(fileName)}`)).toEqual([
      `missing:${FILE_NAME}`,
      'damaged:spaeter.txt',
    ]);
    expect(await exists(target)).toBe(false);
    await expect(
      harness.controller.createBackupSkipping({ token: second.token }),
    ).resolves.toMatchObject({ attachmentCount: 0, skippedAttachments: second.items });
    expect(await exists(target)).toBe(true);
  });
});

describe('Automatisches Backup mit unbrauchbarem Anhang', () => {
  for (const variant of ['missing', 'damaged'] as const) {
    it(`scheitert sichtbar und ohne Titel, wenn ein Anhang ${variant === 'missing' ? 'fehlt' : 'beschädigt ist'}`, async () => {
      const harness = await createProfileWithTwoVaults();
      const log = installLog(harness.base);
      const file = await addAttachment(harness);
      if (variant === 'missing') await rm(file);
      else await damage(file);
      const folder = path.join(harness.base, 'automatisch');
      const internals = harness.controller as unknown as {
        settings: { automaticBackups: boolean; backupFolder: string | null };
        requireUnlocked: () => number;
        createAutomaticBackupLocked: () => Promise<unknown>;
        handleAutomaticBackupFailure: (error: unknown, epoch: number) => Promise<void>;
      };
      internals.settings.automaticBackups = true;
      internals.settings.backupFolder = folder;
      const epoch = internals.requireUnlocked();

      await internals.createAutomaticBackupLocked().then(
        () => {
          throw new Error('Das automatische Backup hätte scheitern müssen.');
        },
        (error: unknown) => internals.handleAutomaticBackupFailure(error, epoch),
      );

      expect(harness.events.onBackgroundWarning.mock.calls).toEqual([
        [
          {
            message:
              'Das automatische Backup ist fehlgeschlagen, weil ein Anhang beschädigt ist oder fehlt.',
            action:
              'Erstelle ein Backup manuell; Kryptris fragt dann, ob ohne diesen Anhang gesichert werden soll.',
          },
        ],
      ]);
      expect(await readdir(folder).catch(() => [])).toEqual([]);
      const health = await harness.controller.getBackupHealth({
        requestId: 'status-1',
        refresh: true,
      });
      expect(health.lastFailure).toMatchObject({
        code: variant === 'missing' ? 'CONFLICT' : 'CORRUPT_DATA',
      });
      await log.flush();
      const logText = await readFile(path.join(harness.base, 'logs', ERROR_LOG_FILE), 'utf8');
      expect(logText).toContain('background.automatic-backup');
      for (const secret of [ENTRY_TITLE, FILE_NAME, 'Arbeit']) {
        expect(JSON.stringify(harness.events.onBackgroundWarning.mock.calls)).not.toContain(secret);
        expect(JSON.stringify(health)).not.toContain(secret);
        expect(logText).not.toContain(secret);
      }
    });
  }
});

const ABGELAUFEN = 'Die Rückfrage ist abgelaufen. Erstelle das Backup erneut.';

function expectQuestion(result: BackupCreateResult | null): BackupNeedsConfirmation {
  if (result === null || !needsBackupConfirmation(result)) {
    throw new Error('Das Backup hat nicht nachgefragt.');
  }
  return result;
}

type Harness = Awaited<ReturnType<typeof createProfileWithTwoVaults>>;

function installLog(base: string): ErrorLog {
  const log = new ErrorLog({
    directory: path.join(base, 'logs'),
    appRoot: path.resolve(__dirname, '..', '..'),
    version: '0.9.0',
  });
  installDiagnosticSink(log);
  return log;
}

/** The bytes of a backup made without the attachment file: BackupService alone. */
async function rawBackup(harness: Harness): Promise<string> {
  const destination = path.join(harness.base, 'roh.vaulta-backup');
  const backups = (
    harness.controller as unknown as {
      backups: { createBackup: (input: object) => Promise<unknown> };
    }
  ).backups;
  await backups.createBackup({ destination, replaceExisting: true });
  return destination;
}

async function restoreFrom(
  controller: VaultaController,
  backup: string,
  input: Parameters<VaultaController['restoreBackup']>[0],
): Promise<AppState | null> {
  dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [backup] });
  dialogMock.showMessageBox.mockResolvedValueOnce({ response: 1 });
  return controller.restoreBackup(input);
}

async function damage(file: string): Promise<void> {
  const bytes = await readFile(file);
  bytes.writeUInt8(bytes.readUInt8(bytes.length - 40) ^ 0xff, bytes.length - 40);
  await writeFile(file, bytes);
}

/** Adds a small attachment to the entry in Arbeit; returns its stored file. */
async function addAttachment(harness: Harness, fileName = FILE_NAME): Promise<string> {
  const source = path.join(harness.base, fileName);
  await writeFile(source, `synthetischer Anhang ${fileName}`);
  const entries = await harness.controller.listEntries(query(harness.arbeit));
  const entryId = entries[0]?.id;
  if (entryId === undefined) throw new Error('Der Eintrag fehlt.');
  const directory = path.join(harness.root, 'attachments', harness.arbeit);
  const before = new Set(await readdir(directory).catch(() => []));
  dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [source] });
  await harness.controller.addAttachment({ vaultId: harness.arbeit, entryId });
  await rm(source);
  const file = (await readdir(directory)).find((name) => !before.has(name));
  if (file === undefined) throw new Error('Die Anhangsdatei fehlt.');
  return path.join(directory, file);
}

/** The next save dialog answers with this backup file. */
function backupTarget(harness: Harness, name = 'manuell.vaulta-backup'): string {
  const target = path.join(harness.base, name);
  dialogMock.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: target });
  return target;
}

async function exists(file: string): Promise<boolean> {
  return stat(file).then(
    () => true,
    () => false,
  );
}

function query(vaultId: string) {
  return {
    vaultId,
    search: '',
    view: 'all' as const,
    types: [],
    tags: [],
    folderId: null,
    security: [],
    smartView: null,
  };
}

async function createProfileWithTwoVaults(options: { recovery?: boolean } = {}) {
  const base = await mkdtemp(path.join(os.tmpdir(), 'kryptris-anhang-'));
  roots.push(base);
  const root = path.join(base, 'profil');
  const { controller, events } = createController(root);
  await controller.initialize();
  const pending = await controller.beginSetup({
    masterPassword: MASTER_PASSWORD,
    enableRecovery: options.recovery === true,
    vaultName: 'Privat',
  });
  const recovery = pending.recovery;
  const state = await controller.completeSetup({
    pendingId: pending.pendingId,
    confirmation:
      recovery === null
        ? {}
        : Object.fromEntries(
            recovery.confirmationIndexes.map((index) => [
              String(index),
              recovery.groups[index] as string,
            ]),
          ),
  });
  const privat = state.activeVaultId;
  if (privat === null) throw new Error('Die Einrichtung hat keinen aktiven Tresor geliefert.');
  for (const title of ['Erster Zugang', 'Zweiter Zugang']) {
    await controller.createEntry({ vaultId: privat, entry: credentialInput(title) });
  }
  // Creating a vault makes it the active one.
  const arbeit = (await controller.createVault({ name: 'Arbeit', color: '#336699' })).id;
  await controller.createEntry({ vaultId: arbeit, entry: credentialInput(ENTRY_TITLE) });
  return {
    base,
    root,
    controller,
    events,
    privat,
    arbeit,
    recoveryKey: recovery?.displayKey ?? null,
  };
}

function createController(root: string) {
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
