import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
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

import type { AppState, BackgroundWarningEvent, EntryInput } from '../../src/shared/models';
import { AuditService } from '../../src/main/services/audit-service';
import { VaultaController } from '../../src/main/vaulta-controller';
import { VaultaError } from '../../src/shared/errors';
import { setLanguage } from '../../src/shared/i18n';

const MASTER_PASSWORD = 'Synthetisches-Schaden-Masterpasswort!123';
const UNAVAILABLE_ACTION =
  'Stelle den Tresor aus einem geprüften Backup wieder her oder öffne die Integritätsprüfung unter „Sicherheit“.';
const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

describe('VaultaController: ein beschädigter oder fehlender Tresor sperrt die anderen nicht aus', () => {
  it('entsperrt mit einem beschädigten Tresor und lässt dessen Datei unverändert', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    const arbeitFile = harness.vaultFile(harness.arbeit);
    const bytes = await readFile(arbeitFile);
    const middle = Math.floor(bytes.length / 2);
    bytes.writeUInt8(bytes.readUInt8(middle) ^ 0xff, middle);
    await writeFile(arbeitFile, bytes);
    const before = await sha256(arbeitFile);

    await expect(harness.controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });

    const state = await harness.controller.getState();
    // Arbeit was the active vault before the lock; the first available vault takes over.
    expect(state.activeVaultId).toBe(harness.privat);
    expect(vaultsOf(state)).toEqual([
      { id: harness.privat, name: 'Privat', entryCount: 2, unavailable: undefined },
      { id: harness.arbeit, name: 'Tresor nicht lesbar', entryCount: 0, unavailable: 'damaged' },
    ]);
    await expect(harness.controller.listEntries(query(harness.privat))).resolves.toHaveLength(2);
    const damaged = {
      code: 'CORRUPT_DATA',
      message: 'Dieser Tresor ist beschädigt und kann nicht geöffnet werden.',
      action: UNAVAILABLE_ACTION,
    };
    await expect(harness.controller.listEntries(query(harness.arbeit))).rejects.toMatchObject(
      damaged,
    );
    await expect(harness.controller.selectVault(harness.arbeit)).rejects.toMatchObject(damaged);
    await expect(
      harness.controller.createEntry({ vaultId: harness.arbeit, entry: credentialInput('Neu') }),
    ).rejects.toMatchObject(damaged);
    await expect(
      harness.controller.deleteVault({ id: harness.arbeit, masterPassword: MASTER_PASSWORD }),
    ).rejects.toMatchObject(damaged);
    await expect(
      harness.controller.createEntry({ vaultId: harness.privat, entry: credentialInput('Neu') }),
    ).resolves.toMatchObject({ title: 'Neu' });
    await expect(harness.controller.scanSecurity()).resolves.toBeDefined();
    expect(await sha256(arbeitFile)).toBe(before);
  });

  it('nennt einen nicht lesbaren Tresor in der Sprache, die beim Lesen eingestellt ist', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    const arbeitFile = harness.vaultFile(harness.arbeit);
    const bytes = await readFile(arbeitFile);
    const middle = Math.floor(bytes.length / 2);
    bytes.writeUInt8(bytes.readUInt8(middle) ^ 0xff, middle);
    await writeFile(arbeitFile, bytes);
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });

    setLanguage('en');
    expect(vaultsOf(await harness.controller.getState())).toEqual([
      { id: harness.privat, name: 'Privat', entryCount: 2, unavailable: undefined },
      { id: harness.arbeit, name: 'Unreadable vault', entryCount: 0, unavailable: 'damaged' },
    ]);
    await expect(harness.controller.listEntries(query(harness.arbeit))).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'This vault is damaged and cannot be opened.',
      action:
        'Restore the vault from a verified backup or open the integrity check under “Security”.',
    });

    // The vault list tells a damaged vault apart by the error, not by its text.
    setLanguage('de');
    expect(vaultsOf(await harness.controller.getState())).toEqual([
      { id: harness.privat, name: 'Privat', entryCount: 2, unavailable: undefined },
      { id: harness.arbeit, name: 'Tresor nicht lesbar', entryCount: 0, unavailable: 'damaged' },
    ]);
    await expect(harness.controller.listEntries(query(harness.arbeit))).rejects.toMatchObject({
      message: 'Dieser Tresor ist beschädigt und kann nicht geöffnet werden.',
      action: UNAVAILABLE_ACTION,
    });

    await rm(arbeitFile);
    setLanguage('en');
    await expect(harness.controller.listEntries(query(harness.arbeit))).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'The file of this vault is missing.',
    });
    expect(vaultsOf(await harness.controller.getState())[1]).toMatchObject({
      name: 'Unreadable vault',
      unavailable: 'missing',
    });
  });

  it('startet und entsperrt mit einer abgeschnittenen Tresordatei', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    harness.controller.dispose();
    const arbeitFile = harness.vaultFile(harness.arbeit);
    const bytes = await readFile(arbeitFile);
    await writeFile(arbeitFile, bytes.subarray(0, Math.floor(bytes.length / 2)));

    const { controller } = createController(harness.root);
    await controller.initialize();
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
    expect(vaultsOf(await controller.getState()).map((vault) => vault.unavailable)).toEqual([
      undefined,
      'damaged',
    ]);
    expect(await readFile(arbeitFile)).toEqual(bytes.subarray(0, Math.floor(bytes.length / 2)));
  });

  it('meldet einen fehlenden Tresor als nicht lesbar und legt keinen neuen an', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    await rm(harness.vaultFile(harness.arbeit));

    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });

    const state = await harness.controller.getState();
    expect(state.activeVaultId).toBe(harness.privat);
    expect(vaultsOf(state)).toEqual([
      { id: harness.privat, name: 'Privat', entryCount: 2, unavailable: undefined },
      { id: harness.arbeit, name: 'Tresor nicht lesbar', entryCount: 0, unavailable: 'missing' },
    ]);
    await expect(harness.controller.listEntries(query(harness.arbeit))).rejects.toMatchObject({
      code: 'NOT_FOUND',
      message: 'Die Datei dieses Tresors fehlt.',
      action: UNAVAILABLE_ACTION,
    });
    expect(await readdir(path.join(harness.root, 'vaults'))).toEqual([`${harness.privat}.vaulta`]);
  });

  it('öffnet eine Tresordatei ohne Schlüssel im Verzeichnis nicht', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    const stray = path.join(harness.root, 'vaults', '0f0f0f0f-aaaa-4bbb-8ccc-000000000000.vaulta');
    await writeFile(stray, await readFile(harness.vaultFile(harness.privat)));

    await expect(harness.controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });

    expect(vaultsOf(await harness.controller.getState()).map((vault) => vault.id)).toEqual([
      harness.arbeit,
      harness.privat,
    ]);
  });

  it('legt keinen neuen Tresor an, wenn alle Tresordateien fehlen', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    await rm(harness.vaultFile(harness.arbeit));
    await rm(harness.vaultFile(harness.privat));

    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });

    const state = await harness.controller.getState();
    expect(state.activeVaultId).toBeNull();
    expect(vaultsOf(state).map((vault) => vault.unavailable)).toEqual(['missing', 'missing']);
    expect(await readdir(path.join(harness.root, 'vaults'))).toEqual([]);
  });
});

describe('VaultaController: ein beschädigtes Aktivitätsprotokoll', () => {
  it('entsperrt, warnt einmal mit dem Ausweg und lässt die Datei unverändert', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    const auditFile = path.join(harness.root, 'audit.vaulta');
    const bytes = await readFile(auditFile);
    const middle = Math.floor(bytes.length / 2);
    bytes.writeUInt8(bytes.readUInt8(middle) ^ 0xff, middle);
    await writeFile(auditFile, bytes);
    const before = await sha256(auditFile);

    await expect(harness.controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });

    const damaged = {
      message: 'Das Aktivitätsprotokoll ist beschädigt; neue Ereignisse werden nicht eingetragen.',
      action: 'Stelle das Aktivitätsprotokoll aus einem geprüften Backup wieder her.',
    };
    expect(harness.events.onBackgroundWarning.mock.calls).toEqual([[damaged]]);
    await expect(harness.controller.listAudit()).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Das Aktivitätsprotokoll ist beschädigt.',
      action: damaged.action,
    });
    await expect(harness.controller.listEntries(query(harness.privat))).resolves.toHaveLength(2);
    expect(await sha256(auditFile)).toBe(before);

    setLanguage('en');
    await expect(harness.controller.listAudit()).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'The activity log is damaged.',
      action: 'Restore the activity log from a verified backup.',
    });
  });
});

describe('VaultaController: Speichern bei beschädigtem Aktivitätsprotokoll', () => {
  it('meldet eine gespeicherte Änderung nicht als fehlgeschlagen', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    const auditFile = path.join(harness.root, 'audit.vaulta');
    const bytes = await readFile(auditFile);
    bytes.writeUInt8(bytes.readUInt8(10) ^ 0xff, 10);
    await writeFile(auditFile, bytes);
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });

    await expect(
      harness.controller.createEntry({ vaultId: harness.privat, entry: credentialInput('Neu') }),
    ).resolves.toMatchObject({ title: 'Neu' });
    const [entry] = await harness.controller.listEntries(query(harness.arbeit));
    if (entry === undefined) throw new Error('Der Eintrag Dienstlich fehlt.');
    await expect(
      harness.controller.updateEntry({
        vaultId: harness.arbeit,
        entryId: entry.id,
        entry: credentialInput('Geändert'),
      }),
    ).resolves.toMatchObject({ title: 'Geändert' });

    await expect(harness.controller.listEntries(query(harness.privat))).resolves.toHaveLength(3);
    // The damaged log is reported once for the whole session.
    expect(harness.events.onBackgroundWarning).toHaveBeenCalledTimes(1);
    expect(await readFile(auditFile)).toEqual(bytes);
  });
});

describe('VaultaController: eine Sicherung über beschädigte oder fehlende Dateien', () => {
  it('sagt bei einem fehlenden Tresor, welcher es ist und was zu tun ist', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    await rm(harness.vaultFile(harness.arbeit));
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });

    const target = backupTarget(harness.root);
    await expect(harness.controller.createBackup()).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Die Datei eines Tresors fehlt.',
      action:
        'Der Tresor erscheint in der Tresorliste als „Tresor nicht lesbar“. Stelle ihn aus einem geprüften Backup wieder her.',
    });
    expect(await readdir(path.dirname(target))).not.toContain(path.basename(target));
  });

  it('fragt bei einem fehlenden Anhang nach und nennt den Eintrag und den Tresor', async () => {
    const harness = await createProfileWithTwoVaults();
    const attachmentFile = await addAttachment(harness);
    await rm(attachmentFile);

    const target = backupTarget(harness.root);
    await expect(harness.controller.createBackup()).resolves.toEqual({
      status: 'needs-confirmation',
      token: expect.any(String) as unknown,
      items: [
        { kind: 'missing', vaultName: 'Arbeit', entryTitle: 'Dienstlich', fileName: 'anhang.txt' },
      ],
    });
    expect(await readdir(path.dirname(target))).not.toContain(path.basename(target));
  });

  it('nennt bei einem fehlenden Anhang in einem anderen Tresor keinen Eintrag daraus', async () => {
    const harness = await createProfileWithTwoVaults();
    const attachmentFile = await addAttachment(harness);
    await rm(attachmentFile);
    await harness.controller.selectVault(harness.privat);

    backupTarget(harness.root);
    const result = await harness.controller.createBackup();
    expect(result).toMatchObject({
      status: 'needs-confirmation',
      items: [{ kind: 'missing', vaultName: 'Arbeit', entryTitle: null, fileName: null }],
    });
    expect(JSON.stringify(result)).not.toContain('Dienstlich');
    expect(JSON.stringify(result)).not.toContain('anhang.txt');
  });

  it('fragt bei einem beschädigten Anhang nach und nennt den Eintrag und den Tresor', async () => {
    const harness = await createProfileWithTwoVaults();
    const attachmentFile = await addAttachment(harness);
    const bytes = await readFile(attachmentFile);
    bytes.writeUInt8(bytes.readUInt8(bytes.length - 40) ^ 0xff, bytes.length - 40);
    await writeFile(attachmentFile, bytes);

    const target = backupTarget(harness.root);
    await expect(harness.controller.createBackup()).resolves.toMatchObject({
      status: 'needs-confirmation',
      items: [
        { kind: 'damaged', vaultName: 'Arbeit', entryTitle: 'Dienstlich', fileName: 'anhang.txt' },
      ],
    });
    expect(await readdir(path.dirname(target))).not.toContain(path.basename(target));
  });
});

describe('VaultaController: ein beschädigtes Profil oder eine nicht abschließbare Dateiänderung', () => {
  const startupAction =
    'Stelle ein geprüftes Backup wieder her. Kryptris hat die vorhandenen Dateien nicht verändert.';

  it('startet mit einem abgeschnittenen Profil in die Wiederherstellung und kommt über eine Sicherung zurück', async () => {
    const harness = await createProfileWithTwoVaults();
    const backup = backupTarget(harness.root);
    await harness.controller.createBackup();
    await harness.controller.lock();
    harness.controller.dispose();
    const profileFile = path.join(harness.root, 'profile.json');
    const bytes = await readFile(profileFile);
    await writeFile(profileFile, bytes.subarray(0, Math.floor(bytes.length / 2)));

    const { controller } = createController(harness.root);
    const state = await controller.initialize();
    expect(state).toMatchObject({
      hasProfile: true,
      locked: true,
      vaults: [],
      settings: null,
      profileDamaged: 'profile',
    });
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Das lokale Profil ist beschädigt.',
      action: startupAction,
    });
    await expect(
      controller.beginSetup({
        masterPassword: MASTER_PASSWORD,
        enableRecovery: false,
        vaultName: 'Neu',
      }),
    ).rejects.toMatchObject({ code: 'CORRUPT_DATA', action: startupAction });
    expect((await readFile(profileFile)).length).toBe(Math.floor(bytes.length / 2));

    dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [backup] });
    dialogMock.showMessageBox.mockResolvedValueOnce({ response: 1 });
    const restored = await controller.restoreBackup({
      credential: { type: 'master', value: MASTER_PASSWORD },
    });
    expect(restored).toMatchObject({ hasProfile: true, locked: true });
    expect(restored).not.toHaveProperty('profileDamaged');
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toEqual({
      status: 'unlocked',
    });
    await expect(controller.listEntries(query(harness.privat))).resolves.toHaveLength(2);
  });

  it('startet mit einem leeren Profil in die Wiederherstellung', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    harness.controller.dispose();
    await writeFile(path.join(harness.root, 'profile.json'), '');

    const { controller } = createController(harness.root);
    await expect(controller.initialize()).resolves.toMatchObject({ profileDamaged: 'profile' });
  });

  it('startet mit einer nicht abschließbaren Dateiänderung in die Wiederherstellung', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    harness.controller.dispose();
    const journalFolder = path.join(harness.root, '.vaulta-multi-file-transaction');
    await mkdir(journalFolder);
    await writeFile(path.join(journalFolder, 'journal.json'), '{"beschädigt":');

    const { controller } = createController(harness.root);
    await expect(controller.initialize()).resolves.toMatchObject({
      hasProfile: true,
      locked: true,
      profileDamaged: 'interrupted-change',
    });
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'Eine unterbrochene Dateiänderung lässt sich nicht abschließen.',
      action: startupAction,
    });
    setLanguage('en');
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).rejects.toMatchObject({
      code: 'CORRUPT_DATA',
      message: 'An interrupted file change cannot be completed.',
      action: 'Restore a verified backup. Kryptris has not changed the existing files.',
    });
    expect(await readFile(path.join(journalFolder, 'journal.json'), 'utf8')).toBe('{"beschädigt":');
  });
});

describe('VaultaController: Tresordaten ohne Profil', () => {
  it('richtet über Tresordaten ohne Profil kein neues Profil ein und schreibt nichts', async () => {
    const harness = await createProfileWithTwoVaults();
    await harness.controller.lock();
    harness.controller.dispose();
    await rm(path.join(harness.root, 'profile.json'));
    const before = await listTree(harness.root);

    const { controller } = createController(harness.root);
    await expect(controller.initialize()).resolves.toMatchObject({ hasProfile: false });
    await expect(
      controller.beginSetup({
        masterPassword: MASTER_PASSWORD,
        enableRecovery: false,
        vaultName: 'Neu',
      }),
    ).rejects.toMatchObject({
      code: 'CONFLICT',
      message: 'Im Datenordner liegen noch Tresordaten, aber das Profil dazu fehlt.',
      action:
        'Stelle das Profil aus einem geprüften Backup wieder her. Ein neues Profil könnte diese Daten nicht öffnen.',
    });
    expect(await listTree(harness.root)).toEqual(before);
  });
});

describe('VaultaController: eine abgebrochene Einrichtung', () => {
  it('entfernt ein halb angelegtes Profil, sodass die Einrichtung erneut gelingt', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-einrichtung-'));
    roots.push(root);
    const { controller } = createController(root);
    await controller.initialize();
    const setup = () =>
      controller.beginSetup({
        masterPassword: MASTER_PASSWORD,
        enableRecovery: false,
        vaultName: 'Privat',
      });
    const failure = new VaultaError('INTERNAL', 'Synthetischer Schreibfehler.');
    vi.spyOn(AuditService.prototype, 'record').mockRejectedValueOnce(failure);

    const first = await setup();
    await expect(
      controller.completeSetup({ pendingId: first.pendingId, confirmation: {} }),
    ).rejects.toBe(failure);

    expect(await listTree(root)).toEqual({});
    await expect(controller.getState()).resolves.toMatchObject({
      hasProfile: false,
      locked: true,
    });
    const second = await setup();
    const state = await controller.completeSetup({ pendingId: second.pendingId, confirmation: {} });
    expect(vaultsOf(state).map((vault) => vault.name)).toEqual(['Privat']);
  });

  it('behält ein vollständig geschriebenes Profil, wenn danach gesperrt wird', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-einrichtung-'));
    roots.push(root);
    const { controller } = createController(root);
    await controller.initialize();
    const pending = await controller.beginSetup({
      masterPassword: MASTER_PASSWORD,
      enableRecovery: false,
      vaultName: 'Privat',
    });
    // The original is only ever called with an explicit `this` below.
    // eslint-disable-next-line @typescript-eslint/unbound-method
    const record = AuditService.prototype.record;
    vi.spyOn(AuditService.prototype, 'record').mockImplementation(async function (
      this: AuditService,
      input,
    ) {
      const result = await record.call(this, input);
      // A system lock, a renderer recovery or an uncaught error right after the last write.
      if (input.type === 'vault-created') await controller.lock();
      return result;
    });

    await expect(
      controller.completeSetup({ pendingId: pending.pendingId, confirmation: {} }),
    ).rejects.toMatchObject({ code: 'LOCKED' });
    vi.restoreAllMocks();

    await expect(controller.getState()).resolves.toMatchObject({
      hasProfile: true,
      locked: true,
    });
    await expect(controller.unlock({ masterPassword: MASTER_PASSWORD })).resolves.toMatchObject({
      status: 'unlocked',
    });
    expect(vaultsOf(await controller.getState()).map((vault) => vault.name)).toEqual(['Privat']);
  });
});

/** Every file below root with its hash, to show that nothing was written. */
async function listTree(root: string): Promise<Record<string, string>> {
  const files: Record<string, string> = {};
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    files[path.relative(root, file)] = await sha256(file);
  }
  return files;
}

/** The next save dialog answers with a backup file next to the profile folder. */
function backupTarget(root: string): string {
  const target = path.join(root, '..', `${path.basename(root)}.vaulta-backup`);
  dialogMock.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: target });
  return target;
}

/** Adds a small attachment to the entry 'Dienstlich' in Arbeit; returns its stored file. */
async function addAttachment(harness: Awaited<ReturnType<typeof createProfileWithTwoVaults>>) {
  const source = path.join(harness.root, 'anhang.txt');
  await writeFile(source, 'synthetischer Anhang');
  const entries = await harness.controller.listEntries(query(harness.arbeit));
  const entryId = entries[0]?.id;
  if (entryId === undefined) throw new Error('Der Eintrag Dienstlich fehlt.');
  dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [source] });
  await harness.controller.addAttachment({ vaultId: harness.arbeit, entryId });
  await rm(source);
  const directory = path.join(harness.root, 'attachments', harness.arbeit);
  const [file] = await readdir(directory);
  if (file === undefined) throw new Error('Die Anhangsdatei fehlt.');
  return path.join(directory, file);
}

function vaultsOf(state: AppState) {
  return state.vaults.map(({ id, name, entryCount, unavailable }) => ({
    id,
    name,
    entryCount,
    unavailable,
  }));
}

async function sha256(file: string): Promise<string> {
  return createHash('sha256')
    .update(await readFile(file))
    .digest('hex');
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

async function createProfileWithTwoVaults() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-schaden-'));
  roots.push(root);
  const { controller, events } = createController(root);
  await controller.initialize();
  const pending = await controller.beginSetup({
    masterPassword: MASTER_PASSWORD,
    enableRecovery: false,
    vaultName: 'Privat',
  });
  const state = await controller.completeSetup({ pendingId: pending.pendingId, confirmation: {} });
  const privat = state.activeVaultId;
  if (privat === null) throw new Error('Die Einrichtung hat keinen aktiven Tresor geliefert.');
  for (const title of ['Erster Zugang', 'Zweiter Zugang']) {
    await controller.createEntry({ vaultId: privat, entry: credentialInput(title) });
  }
  // Creating a vault makes it the active one.
  const arbeit = (await controller.createVault({ name: 'Arbeit', color: '#336699' })).id;
  await controller.createEntry({ vaultId: arbeit, entry: credentialInput('Dienstlich') });
  const vaultFile = (id: string) => path.join(root, 'vaults', `${id}.vaulta`);
  return { root, controller, events, privat, arbeit, vaultFile };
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
