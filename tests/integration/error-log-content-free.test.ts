import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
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

import type { IpcMain, IpcMainInvokeEvent } from 'electron';

import { installDiagnosticSink } from '../../src/main/diagnostics/diagnostics';
import {
  ERROR_LOG_FILE,
  ERROR_LOG_PREVIOUS_FILE,
  ErrorLog,
} from '../../src/main/diagnostics/error-log';
import { registerIpcHandlers } from '../../src/main/ipc/register-handlers';
import { VaultaController } from '../../src/main/vaulta-controller';
import { VaultaError } from '../../src/shared/errors';
import { IPC_CHANNELS, type IpcResult } from '../../src/shared/ipc';
import type { AppState, EntryInput } from '../../src/shared/models';

const MASTER_PASSWORD = 'Hunter2-Geheim!-Masterpasswort';
const TITLE = 'Sparkasse Girokonto';
const ENTRY_PASSWORD = 'Eintrag-Passwort-7!xQ#42';
const VAULT_NAME = 'Arbeitskonto Mustermann';
const USER_DIRECTORY = 'Max Mustermann';
const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  installDiagnosticSink(null);
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

describe('Fehlerprotokoll: echte Fehler hinterlassen keine Inhalte', () => {
  it('schreibt bei beschädigtem Tresor und gescheiterter Sicherung keinen Titel, kein Passwort und keinen Pfad', async () => {
    const harness = await createProfile();
    const log = installLog(path.join(harness.base, 'logs'));
    await damageAttachment(harness);
    // The damaged attachment: only the question in the invoke response names the entry.
    dialogMock.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: harness.target });
    const attachmentQuestion = await harness.invoke(IPC_CHANNELS.backupCreate, undefined);
    expect(attachmentQuestion).toMatchObject({
      ok: true,
      value: { status: 'needs-confirmation', items: [{ kind: 'damaged', entryTitle: TITLE }] },
    });
    // A damaged vault does not stop the unlock.
    await harness.controller.lock();
    await damageVault(harness);
    await expect(harness.controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
    // An unexpected failure whose message, action and cause carry the title, a password and a path.
    const cause = Object.assign(
      new Error(`EACCES: permission denied, open '${harness.target}' (${ENTRY_PASSWORD})`),
      { code: 'EACCES', syscall: 'open', path: harness.target },
    );
    vi.spyOn(harness.controller, 'createBackup')
      .mockRejectedValueOnce(
        new VaultaError('INTERNAL', `Sicherung von „${TITLE}“ gescheitert`, ENTRY_PASSWORD, {
          cause,
        }),
      )
      .mockRejectedValueOnce(cause);
    expect(await harness.invoke(IPC_CHANNELS.backupCreate, undefined)).toMatchObject({ ok: false });
    expect(await harness.invoke(IPC_CHANNELS.backupCreate, undefined)).toMatchObject({ ok: false });
    await log.flush();

    const text = await readFile(path.join(harness.base, 'logs', ERROR_LOG_FILE), 'utf8');
    for (const secret of [
      TITLE,
      ENTRY_PASSWORD,
      MASTER_PASSWORD,
      VAULT_NAME,
      USER_DIRECTORY,
      'Mustermann',
      harness.base,
      os.tmpdir(),
      'Sicherung von',
      'permission denied',
    ]) {
      expect(text).not.toContain(secret);
    }
    const lines = text
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { area: string; reason?: string; error?: unknown[] });
    expect(lines.map(({ area, reason }) => `${area}:${reason ?? ''}`)).toEqual([
      'storage.damaged:attachment-damaged',
      'storage.damaged:vault-damaged',
      'ipc.unexpected:vaulta:backup:create',
      'ipc.unexpected:vaulta:backup:create',
    ]);
    expect(lines[2]?.error).toMatchObject([
      { name: 'VaultaError', code: 'INTERNAL' },
      { name: 'Error', code: 'EACCES', syscall: 'open' },
    ]);
  });

  it('hält Datei und einen Vorgänger unter der Grenze', async () => {
    const harness = await createProfile();
    const directory = path.join(harness.base, 'logs');
    const log = installLog(directory, 2048);
    vi.spyOn(harness.controller, 'createBackup').mockRejectedValue(new Error(ENTRY_PASSWORD));
    for (let round = 0; round < 25; round += 1) {
      await harness.invoke(IPC_CHANNELS.backupCreate, undefined);
    }
    await log.flush();
    const files = (await readdir(directory)).sort();
    expect(files).toEqual([ERROR_LOG_PREVIOUS_FILE, ERROR_LOG_FILE]);
    for (const file of files) {
      expect((await stat(path.join(directory, file))).size).toBeLessThanOrEqual(2048);
    }
  });

  it('wirft nie, wenn der Protokollordner nicht anlegbar ist', async () => {
    const harness = await createProfile();
    const blocker = path.join(harness.base, 'kein-ordner');
    await writeFile(blocker, 'x');
    const log = installLog(path.join(blocker, 'logs'));
    await harness.controller.lock();
    await damageVault(harness);
    await expect(harness.controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
    vi.spyOn(harness.controller, 'createBackup').mockRejectedValueOnce(new Error('kaputt'));
    expect(await harness.invoke(IPC_CHANNELS.backupCreate, undefined)).toMatchObject({
      ok: false,
      error: { code: 'INTERNAL' },
    });
    await expect(log.flush()).resolves.toBeUndefined();
  });
});

function installLog(directory: string, maxBytes?: number): ErrorLog {
  const log = new ErrorLog({
    directory,
    appRoot: path.resolve(__dirname, '..', '..'),
    version: '0.9.0',
    maxBytes,
  });
  installDiagnosticSink(log);
  return log;
}

/** A profile below a user folder whose name must never reach the log. */
async function createProfile() {
  const base = await mkdtemp(path.join(os.tmpdir(), 'kryptris-log-'));
  roots.push(base);
  const root = path.join(base, USER_DIRECTORY, 'Kryptris');
  await mkdir(root, { recursive: true });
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
    onStateChanged: vi.fn<(state: AppState) => void>(),
    onLocked: vi.fn(),
    onClipboardCleared: vi.fn(),
    onBackgroundWarning: vi.fn(),
  });
  controllers.push(controller);
  await controller.initialize();
  const pending = await controller.beginSetup({
    masterPassword: MASTER_PASSWORD,
    enableRecovery: false,
    vaultName: 'Privat',
  });
  const state = await controller.completeSetup({ pendingId: pending.pendingId, confirmation: {} });
  const first = state.activeVaultId;
  if (first === null) throw new Error('Die Einrichtung hat keinen aktiven Tresor geliefert.');
  await controller.createEntry({ vaultId: first, entry: credentialInput(TITLE) });
  const second = (await controller.createVault({ name: VAULT_NAME, color: '#336699' })).id;
  const entry = await controller.createEntry({ vaultId: second, entry: credentialInput(TITLE) });

  // The real IPC handlers, called as the trusted main window would call them.
  const handlers = new Map<string, (event: IpcMainInvokeEvent, input: unknown) => unknown>();
  const frame = { url: 'https://vaulta.invalid/' };
  registerIpcHandlers({
    ipcMain: {
      handle: (channel: string, handler: (event: IpcMainInvokeEvent, input: unknown) => unknown) =>
        handlers.set(channel, handler),
    } as unknown as IpcMain,
    controller,
    getWindow: () => ({ isDestroyed: () => false, webContents: { id: 1 } }) as never,
    getAllowedOrigin: () => 'https://vaulta.invalid',
    openErrorLog: () => Promise.resolve({ empty: true }),
  });
  const event = { sender: { id: 1, mainFrame: frame }, senderFrame: frame } as never;
  const invoke = async (channel: string, input: unknown) =>
    (await handlers.get(channel)?.(event, input)) as IpcResult<unknown>;

  return {
    base,
    root,
    controller,
    first,
    second,
    entryId: entry.id,
    invoke,
    target: path.join(base, USER_DIRECTORY, `${TITLE}.vaulta-backup`),
  };
}

/** Flips one byte in the first vault's file. */
async function damageVault(harness: Awaited<ReturnType<typeof createProfile>>) {
  const file = path.join(harness.root, 'vaults', `${harness.first}.vaulta`);
  const bytes = await readFile(file);
  const middle = Math.floor(bytes.length / 2);
  bytes.writeUInt8(bytes.readUInt8(middle) ^ 0xff, middle);
  await writeFile(file, bytes);
}

/** Adds an attachment to the entry in the second vault and flips one byte of its stored file. */
async function damageAttachment(harness: Awaited<ReturnType<typeof createProfile>>) {
  const source = path.join(harness.base, USER_DIRECTORY, `${TITLE}.txt`);
  await writeFile(source, ENTRY_PASSWORD);
  dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [source] });
  await harness.controller.addAttachment({ vaultId: harness.second, entryId: harness.entryId });
  const directory = path.join(harness.root, 'attachments', harness.second);
  const [file] = await readdir(directory);
  if (file === undefined) throw new Error('Die Anhangsdatei fehlt.');
  const stored = path.join(directory, file);
  const bytes = await readFile(stored);
  bytes.writeUInt8(bytes.readUInt8(bytes.length - 40) ^ 0xff, bytes.length - 40);
  await writeFile(stored, bytes);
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
        username: 'max.mustermann@example.invalid',
        password: ENTRY_PASSWORD,
        websites: ['https://example.invalid'],
        appNames: [],
      },
    },
  };
}
