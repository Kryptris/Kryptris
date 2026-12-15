import { randomUUID } from 'node:crypto';
import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest';

import type * as ProfileServiceModule from '../../src/main/services/profile-service';
import type * as VaultPackageServiceModule from '../../src/main/services/vault-package-service';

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

const testKeyDerivation = vi.hoisted(() => ({
  parameters: {
    algorithm: 'argon2id' as const,
    memorySizeKiB: 64,
    iterations: 1,
    parallelism: 1,
    hashLength: 32 as const,
  },
  allowUnsafeParametersForTests: true,
}));

/** Real ProfileService with the small, test-only Argon2id parameters of the storage suites. */
vi.mock('../../src/main/services/profile-service', async (importOriginal) => {
  const original = await importOriginal<typeof ProfileServiceModule>();
  const { KeyDerivationService } = await import('../../src/main/security/key-derivation');

  class TestProfileService extends original.ProfileService {
    public constructor(options: ConstructorParameters<typeof original.ProfileService>[0]) {
      super({ ...options, keyDerivation: new KeyDerivationService(testKeyDerivation) });
    }
  }

  return { ...original, ProfileService: TestProfileService };
});

/** The same for the password of an exported vault package. */
vi.mock('../../src/main/services/vault-package-service', async (importOriginal) => {
  const original = await importOriginal<typeof VaultPackageServiceModule>();
  const { KeyDerivationService } = await import('../../src/main/security/key-derivation');

  class TestVaultPackageService extends original.VaultPackageService {
    public constructor(options: ConstructorParameters<typeof original.VaultPackageService>[0]) {
      super({ ...options, keyDerivation: new KeyDerivationService(testKeyDerivation) });
    }
  }

  return { ...original, VaultPackageService: TestVaultPackageService };
});

import {
  createDefaultEntryLifecycleMetadata,
  type AppState,
  type AutoLockDeadlineEvent,
  type EntryInput,
  type EntryListQuery,
  type SavedViewFilters,
  type VaultChangedEvent,
  type VaultDocument,
} from '../../src/shared/models';
import type { VaultService } from '../../src/main/services/vault-service';
import { VaultaController } from '../../src/main/vaulta-controller';

const MASTER_PASSWORD = 'Synthetisches-Änderungssignal-Masterpasswort!123';
const PACKAGE_PASSWORD = 'Synthetisches-Paket-Passwort!456';
const COLOR = '#14b8a6';
const roots: string[] = [];
const controllers: VaultaController[] = [];

async function cleanUp(): Promise<void> {
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  dialogMock.showOpenDialog.mockReset();
  dialogMock.showSaveDialog.mockReset();
}

interface Row {
  name: string;
  /** Runs the call and returns the vaults it changed; preparation is not recorded. */
  run: (harness: Harness) => Promise<string[]>;
}

function row<Prepared, Result>(
  name: string,
  prepare: (harness: Harness) => Promise<Prepared>,
  act: (harness: Harness, prepared: Prepared) => Promise<Result>,
  changed: (harness: Harness, prepared: Prepared, result: Result) => string[] = (harness) => [
    harness.vaultId,
  ],
): Row {
  return {
    name,
    run: async (harness) => {
      const prepared = await prepare(harness);
      harness.events.length = 0;
      return changed(harness, prepared, await act(harness, prepared));
    },
  };
}

const nothing = (): Promise<void> => Promise.resolve();

/** Writes that may change the folders, the tags or what saved views refer to. */
const CONTENT: Row[] = [
  row('das Anlegen eines Ordners', nothing, (harness) =>
    harness.controller.createFolder({
      vaultId: harness.vaultId,
      name: `Ordner ${randomUUID()}`,
      color: COLOR,
    }),
  ),
  row('das Ändern eines Ordners', createFolder, (harness, id) =>
    harness.controller.updateFolder({
      vaultId: harness.vaultId,
      id,
      name: `Umbenannt ${randomUUID()}`,
      color: COLOR,
    }),
  ),
  row('das Löschen eines Ordners', createFolder, (harness, id) =>
    harness.controller.deleteFolder({ vaultId: harness.vaultId, id }),
  ),
  row(
    'das Umbenennen eines Tags',
    (harness) => createTaggedEntry(harness, ['Umbenennen']),
    (harness) =>
      harness.controller.renameTag({
        vaultId: harness.vaultId,
        tag: 'Umbenennen',
        name: 'Umbenannt',
      }),
  ),
  row(
    'das Zusammenführen von Tags',
    (harness) => createTaggedEntry(harness, ['Quelle', 'Ziel']),
    (harness) =>
      harness.controller.mergeTags({
        vaultId: harness.vaultId,
        sourceTags: ['Quelle'],
        targetName: 'Ziel',
      }),
  ),
  row(
    'das Löschen eines Tags',
    (harness) => createTaggedEntry(harness, ['Löschen']),
    (harness) => harness.controller.deleteTag({ vaultId: harness.vaultId, tag: 'Löschen' }),
  ),
  row('die Stapelaktion „Tags hinzufügen“', createEntry, (harness, entryId) =>
    harness.controller.runProductivityBatch({
      vaultId: harness.vaultId,
      entryIds: [entryId],
      action: { type: 'tags-add', tags: ['Stapel'] },
    }),
  ),
  row(
    'die Stapelaktion „Tags entfernen“',
    (harness) => createTaggedEntry(harness, ['Stapel']),
    (harness, entryId) =>
      harness.controller.runProductivityBatch({
        vaultId: harness.vaultId,
        entryIds: [entryId],
        action: { type: 'tags-remove', tags: ['Stapel'] },
      }),
  ),
  row(
    'den Import eines Tresor-Pakets für den neuen Tresor',
    async (harness) => {
      const file = path.join(harness.root, `paket-${randomUUID()}.kryptris-vault`);
      dialogMock.showSaveDialog.mockResolvedValueOnce({ canceled: false, filePath: file });
      await harness.controller.exportVaultPackage({
        vaultId: harness.vaultId,
        exportPassword: PACKAGE_PASSWORD,
        includeAttachments: false,
      });
      dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [file] });
      const preview = await harness.controller.previewVaultPackage({
        exportPassword: PACKAGE_PASSWORD,
      });
      if (preview === null) throw new Error('Die Paketvorschau fehlt.');
      return preview;
    },
    (harness, preview) =>
      harness.controller.importVaultPackage({
        token: preview.token,
        exportPassword: PACKAGE_PASSWORD,
        targetVaultName: `Importiert ${randomUUID()}`,
        allowNameConflict: false,
      }),
    (_harness, _preview, imported) => [imported.vaultId],
  ),
  row(
    'das Anlegen eines Tresors für den neuen Tresor',
    nothing,
    (harness) => harness.controller.createVault({ name: `Tresor ${randomUUID()}`, color: COLOR }),
    (_harness, _prepared, created) => [created.id],
  ),
  row(
    'das Ändern eines Eintrags, das einen neuen Tag hinzufügt',
    (harness) => createTaggedEntry(harness, ['Alt']),
    (harness, entryId) =>
      harness.controller.updateEntry({
        vaultId: harness.vaultId,
        entryId,
        entry: { ...credential('Mit neuem Tag'), tags: ['Alt', `Neu ${randomUUID()}`] },
      }),
  ),
  row(
    'das endgültige Löschen des letzten Eintrags mit einem Tag',
    async (harness) => {
      const entryId = await createTaggedEntry(harness, [`Einzeln ${randomUUID()}`]);
      await harness.controller.moveEntryToTrash({ vaultId: harness.vaultId, entryId });
      return entryId;
    },
    (harness, entryId) =>
      harness.controller.purgeEntry({
        vaultId: harness.vaultId,
        entryId,
        masterPassword: MASTER_PASSWORD,
      }),
  ),
];

/** Writes that leave the folders and the tag summary as they were. */
const ENTRIES: Row[] = [
  row('das Anlegen eines Eintrags', nothing, (harness) =>
    harness.controller.createEntry({ vaultId: harness.vaultId, entry: credential('Angelegt') }),
  ),
  row('das Ändern eines Eintrags', createEntry, (harness, entryId) =>
    harness.controller.updateEntry({
      vaultId: harness.vaultId,
      entryId,
      entry: credential('Geändert'),
    }),
  ),
  row('das Umschalten des Favoriten', createEntry, (harness, entryId) =>
    harness.controller.toggleFavorite({ vaultId: harness.vaultId, entryId }),
  ),
  row('das Verschieben in den Papierkorb', createEntry, (harness, entryId) =>
    harness.controller.moveEntryToTrash({ vaultId: harness.vaultId, entryId }),
  ),
  row('das Wiederherstellen aus dem Papierkorb', createTrashedEntry, (harness, entryId) =>
    harness.controller.restoreEntry({ vaultId: harness.vaultId, entryId }),
  ),
  row('das endgültige Löschen', createTrashedEntry, (harness, entryId) =>
    harness.controller.purgeEntry({
      vaultId: harness.vaultId,
      entryId,
      masterPassword: MASTER_PASSWORD,
    }),
  ),
  row('das Hinzufügen eines Anhangs', createEntry, (harness, entryId) =>
    addAttachment(harness, entryId),
  ),
  row(
    'das Entfernen eines Anhangs',
    async (harness) => {
      const entryId = await createEntry(harness);
      return { entryId, attachmentId: await addAttachment(harness, entryId) };
    },
    (harness, reference) =>
      harness.controller.removeAttachment({ vaultId: harness.vaultId, ...reference }),
  ),
  row('einen CSV-Import', previewCsvImport, async (harness, preview) => {
    const result = await harness.controller.executeImport({
      token: preview.token,
      vaultId: harness.vaultId,
      selectedRows: preview.candidates.map((candidate) => candidate.sourceIndex),
    });
    expect(result.imported).toBe(2);
  }),
  row('die Stapelaktion „Favorit setzen“', createEntry, (harness, entryId) =>
    harness.controller.runProductivityBatch({
      vaultId: harness.vaultId,
      entryIds: [entryId],
      action: { type: 'favorite', value: true },
    }),
  ),
  row(
    'die Stapelaktion „Ordner zuweisen“',
    async (harness) => ({
      entryId: await createEntry(harness),
      folderId: await createFolder(harness),
    }),
    (harness, { entryId, folderId }) =>
      harness.controller.runProductivityBatch({
        vaultId: harness.vaultId,
        entryIds: [entryId],
        action: { type: 'folder-set', folderId },
      }),
  ),
  row('die Stapelaktion „Papierkorb“', createEntry, (harness, entryId) =>
    harness.controller.runProductivityBatch({
      vaultId: harness.vaultId,
      entryIds: [entryId],
      action: { type: 'trash' },
    }),
  ),
  row('die Stapelaktion „Wiederherstellen“', createTrashedEntry, (harness, entryId) =>
    harness.controller.runProductivityBatch({
      vaultId: harness.vaultId,
      entryIds: [entryId],
      action: { type: 'restore' },
    }),
  ),
  row('die Stapelaktion „Endgültig löschen“', createTrashedEntry, (harness, entryId) =>
    harness.controller.runProductivityBatch({
      vaultId: harness.vaultId,
      entryIds: [entryId],
      action: { type: 'purge', masterPassword: MASTER_PASSWORD, confirmationCount: 1 },
    }),
  ),
  row(
    'die Stapelaktion „In Tresor kopieren“ nur für den Zieltresor',
    createEntry,
    (harness, entryId) =>
      harness.controller.runProductivityBatch({
        vaultId: harness.vaultId,
        entryIds: [entryId],
        action: { type: 'copy-to-vault', targetVaultId: harness.otherVaultId },
      }),
    (harness) => [harness.otherVaultId],
  ),
  row(
    'die Stapelaktion „In Tresor verschieben“ für beide Tresore',
    createEntry,
    (harness, entryId) =>
      harness.controller.runProductivityBatch({
        vaultId: harness.vaultId,
        entryIds: [entryId],
        action: { type: 'move-to-vault', targetVaultId: harness.otherVaultId },
      }),
    (harness) => [harness.vaultId, harness.otherVaultId],
  ),
  row(
    'die Papierkorb-Bereinigung für jeden Tresor mit abgelaufenen Einträgen',
    async (harness) => {
      await createTrashedEntry(harness);
      const withTrash: string[] = [];
      for (const vaultId of [harness.vaultId, harness.otherVaultId]) {
        const trash = await harness.controller.listEntries({
          ...listQuery(vaultId),
          view: 'trash',
        });
        if (trash.length > 0) withTrash.push(vaultId);
      }
      return withTrash;
    },
    (harness) => {
      const sweep = Reflect.get(harness.controller, 'sweepExpiredTrash') as (
        context: { cutoff: string; assertActive: () => void },
        epoch: number,
      ) => Promise<void>;
      const requireUnlocked = Reflect.get(harness.controller, 'requireUnlocked') as () => number;
      return sweep.call(
        harness.controller,
        { cutoff: new Date(Date.now() + 60_000).toISOString(), assertActive: () => undefined },
        requireUnlocked.call(harness.controller),
      );
    },
    (_harness, withTrash) => withTrash,
  ),
  row(
    'das Zusammenführen von Dubletten',
    async (harness) => {
      const reference = async () => {
        const entryId = await createEntry(harness, 'Dublette');
        const stored = await harness.controller.getEntryEditModel({
          vaultId: harness.vaultId,
          entryId,
        });
        return { vaultId: harness.vaultId, entryId, updatedAt: stored.updatedAt };
      };
      return { survivor: await reference(), duplicate: await reference() };
    },
    (harness, pair) =>
      harness.controller.mergeDuplicates({ ...pair, fieldChoices: [], collectionChoices: [] }),
  ),
  row(
    'eine Datenqualitäts-Korrektur',
    async (harness) => {
      await harness.controller.createEntry({
        vaultId: harness.vaultId,
        entry: credential('Doppelte Website', {
          websites: ['https://doppelt.example.invalid', 'https://doppelt.example.invalid'],
        }),
      });
      const report = await harness.controller.scanDataQuality({
        requestId: randomUUID(),
        vaultId: harness.vaultId,
        refresh: true,
      });
      const finding = report.findings.find((candidate) => candidate.fixCode !== null);
      if (finding === undefined) throw new Error('Es gibt keinen korrigierbaren Befund.');
      return harness.controller.previewDataQualityFix({
        vaultId: harness.vaultId,
        findingId: finding.id,
      });
    },
    (harness, preview) => harness.controller.applyDataQualityFix({ token: preview.token }),
  ),
  row(
    'das Ändern eines Tresors',
    nothing,
    (harness) =>
      harness.controller.updateVault({
        id: harness.otherVaultId,
        name: `Umbenannt ${randomUUID()}`,
        color: COLOR,
      }),
    (harness) => [harness.otherVaultId],
  ),
  row(
    'das Ändern eines Eintrags mit unveränderten Tags',
    (harness) => createTaggedEntry(harness, ['Bleibt']),
    (harness, entryId) =>
      harness.controller.updateEntry({
        vaultId: harness.vaultId,
        entryId,
        entry: { ...credential('Tags unverändert'), tags: ['Bleibt'] },
      }),
  ),
];

const USAGE: Row[] = [
  row('das Kopieren eines Feldes', createEntry, (harness, entryId) =>
    harness.controller.copyEntryField({
      vaultId: harness.vaultId,
      entryId,
      fieldPath: 'data.username',
    }),
  ),
  row('das Anzeigen eines Geheimnisses', createEntry, (harness, entryId) =>
    harness.controller.revealEntryField({
      vaultId: harness.vaultId,
      entryId,
      fieldPath: 'data.password',
      masterPassword: MASTER_PASSWORD,
    }),
  ),
  row(
    'das Kopieren eines Einmalcodes',
    async (harness) => {
      const created = await harness.controller.createEntry({
        vaultId: harness.vaultId,
        entry: credential('Mit Einmalcode', {
          totp: {
            secret: 'JBSWY3DPEHPK3PXP',
            issuer: 'Synthetik',
            account: 'synthetik@example.invalid',
            algorithm: 'SHA1',
            digits: 6,
            period: 30,
          },
        }),
      });
      return created.id;
    },
    (harness, entryId) => harness.controller.copyTotp({ vaultId: harness.vaultId, entryId }),
  ),
  row(
    'den Export eines privaten Schlüssels',
    async (harness) => {
      const created = await harness.controller.createEntry({
        vaultId: harness.vaultId,
        entry: {
          ...credential('SSH-Schlüssel'),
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
      dialogMock.showSaveDialog.mockResolvedValueOnce({
        canceled: false,
        filePath: path.join(harness.root, `schluessel-${randomUUID()}.key`),
      });
      return created.id;
    },
    async (harness, entryId) => {
      await expect(
        harness.controller.exportPrivateKey({
          vaultId: harness.vaultId,
          entryId,
          masterPassword: MASTER_PASSWORD,
          confirmation: 'PRIVATEN SCHLÜSSEL EXPORTIEREN',
        }),
      ).resolves.toBe(true);
    },
  ),
];

const VIEWS: Row[] = [
  row('das Speichern einer Ansicht', nothing, (harness) => saveView(harness)),
  row(
    'das Sortieren der Ansichten',
    async (harness) => [await saveView(harness), await saveView(harness)],
    async (harness, created) => {
      const views = await harness.controller.listSavedViews(harness.vaultId);
      const moved = new Set(created);
      await harness.controller.reorderSavedViews({
        vaultId: harness.vaultId,
        orderedIds: [
          ...created.toReversed(),
          ...views.map((view) => view.id).filter((id) => !moved.has(id)),
        ],
      });
    },
  ),
  row('das Löschen einer Ansicht', saveView, (harness, id) =>
    harness.controller.deleteSavedView({ vaultId: harness.vaultId, id }),
  ),
];

const SILENT: Row[] = [
  row('die Eintragsliste', nothing, (harness) =>
    harness.controller.listEntries(listQuery(harness.vaultId)),
  ),
  row('die Eintragsdetails', createEntry, (harness, entryId) =>
    harness.controller.getEntryDetail({ vaultId: harness.vaultId, entryId }),
  ),
  row('den Sicherheitscheck', nothing, (harness) =>
    harness.controller.scanSecurity(harness.vaultId),
  ),
  row('Ordner, Tags und Ansichten', nothing, async (harness) => {
    await harness.controller.listFolders(harness.vaultId);
    await harness.controller.listTags(harness.vaultId);
    await harness.controller.listSavedViews(harness.vaultId);
  }),
  row('den Anwendungszustand', nothing, (harness) => harness.controller.getState()),
  row('die Auswahl eines Tresors', nothing, async (harness) => {
    await harness.controller.selectVault(harness.otherVaultId);
    await harness.controller.selectVault(harness.vaultId);
  }),
  row(
    'das Löschen eines Tresors',
    async (harness) => {
      const created = await harness.controller.createVault({ name: 'Wird gelöscht', color: COLOR });
      await harness.controller.selectVault(harness.vaultId);
      return created.id;
    },
    (harness, id) => harness.controller.deleteVault({ id, masterPassword: MASTER_PASSWORD }),
  ),
  row('das Speichern der Einstellungen', nothing, (harness) =>
    harness.controller.updateSettings({
      settings: { ...harness.controller.getSettings(), clipboardClearSeconds: 45 },
      masterPassword: MASTER_PASSWORD,
    }),
  ),
];

describe('VaultaController: Änderungssignal je Schreibweg', () => {
  let harness: Harness;
  let highestRevision = 0;

  beforeAll(async () => {
    harness = await createHarness();
  });

  afterAll(cleanUp);

  async function expectEvents({ run }: Row, kind: VaultChangedEvent['kind'] | null): Promise<void> {
    const changed = await run(harness);

    expect(harness.events.map((event) => ({ vaultId: event.vaultId, kind: event.kind }))).toEqual(
      kind === null ? [] : expect.arrayContaining(changed.map((vaultId) => ({ vaultId, kind }))),
    );
    // One event per changed vault, not one per document write.
    expect(harness.events).toHaveLength(kind === null ? 0 : changed.length);
    for (const event of harness.events) {
      // Nothing but these three keys may ever reach the renderer unasked.
      expect(Object.keys(event).sort()).toEqual(['kind', 'revision', 'vaultId']);
      expect(event.revision).toBeGreaterThan(highestRevision);
      highestRevision = event.revision;
    }
  }

  it.each(CONTENT)('meldet $name als Inhaltsänderung', async (current) => {
    await expectEvents(current, 'content');
  });

  it.each(ENTRIES)('meldet $name als Änderung nur der Einträge', async (current) => {
    await expectEvents(current, 'entries');
  });

  it.each(USAGE)('meldet $name nur als Nutzung', async (current) => {
    await expectEvents(current, 'usage');
  });

  it.each(VIEWS)('meldet $name als Änderung der Ansichten', async (current) => {
    await expectEvents(current, 'views');
  });

  it.each(SILENT)('meldet nichts für $name', async (current) => {
    await expectEvents(current, null);
  });
});

describe('VaultaController: Änderungssignal an der Sperrgrenze', () => {
  afterEach(cleanUp);

  it('meldet den Tresor nicht, den die Einrichtung anlegt', async () => {
    const harness = await createHarness();

    expect(harness.eventsDuringSetup).toEqual([]);
    await expect(harness.controller.listVaults()).resolves.toHaveLength(2);
    // The same recorder hears the first write of the session that follows.
    await createEntry(harness);
    expect(harness.events).toHaveLength(1);
  });

  it('meldet den Tresor nicht, den das Entsperren anlegt', async () => {
    const harness = await createHarness();
    // A profile without any vault gets one while the session is still authenticating.
    const profile = Reflect.get(harness.controller, 'profile') as {
      setProtectedMetadata(namespace: string, value: object): Promise<void>;
    };
    await profile.setProtectedMetadata('vault-keys', {});
    await harness.controller.lock();
    const vaultsDir = path.join(harness.root, 'vaults');
    for (const file of await readdir(vaultsDir)) await rm(path.join(vaultsDir, file));
    harness.events.length = 0;

    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });

    const vaults = await harness.controller.listVaults();
    expect(vaults.map((vault) => vault.name)).toEqual(['Privat']);
    expect(harness.events).toEqual([]);
    await harness.controller.createEntry({
      vaultId: vaults[0]?.id ?? '',
      entry: credential('Nach dem Entsperren'),
    });
    expect(harness.events).toHaveLength(1);
  });

  it('meldet einen Schreibvorgang nicht, der erst nach der Sperre abschließt', async () => {
    const harness = await createHarness();
    const entryId = await createEntry(harness);
    const write = holdNextWrite(vaultService(harness));
    harness.events.length = 0;

    const pending = harness.controller.toggleFavorite({ vaultId: harness.vaultId, entryId });
    await write.reached;
    await harness.controller.lock();
    write.release();

    await expect(pending).resolves.toBe(true);
    expect(harness.events).toEqual([]);
    expect(cache(harness).size).toBe(0);
    await expect(
      harness.controller.toggleFavorite({ vaultId: harness.vaultId, entryId }),
    ).rejects.toMatchObject({ code: 'LOCKED' });
    expect(harness.events).toEqual([]);
    // The write itself was durable.
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    const listed = await harness.controller.listEntries(listQuery(harness.vaultId));
    expect(listed.find((entry) => entry.id === entryId)?.favorite).toBe(true);
    // The next session is heard again.
    await harness.controller.toggleFavorite({ vaultId: harness.vaultId, entryId });
    expect(harness.events).toHaveLength(1);
  });

  it('meldet eine Transaktion nicht, die erst nach der Sperre abschließt', async () => {
    const harness = await createHarness();
    const entryId = await createEntry(harness);
    const transactions = Reflect.get(harness.controller, 'transactions') as {
      execute: (...args: unknown[]) => Promise<unknown>;
    };
    const execute = transactions.execute.bind(transactions);
    // The files are committed; the lock lands before the transaction returns.
    vi.spyOn(transactions, 'execute').mockImplementationOnce(async (...args) => {
      const result = await execute(...args);
      await harness.controller.lock();
      return result;
    });
    harness.events.length = 0;

    await harness.controller
      .moveEntryToTrash({ vaultId: harness.vaultId, entryId })
      .catch(() => undefined);

    expect(harness.events).toEqual([]);
    expect(cache(harness).size).toBe(0);
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    const trash = await harness.controller.listEntries({
      ...listQuery(harness.vaultId),
      view: 'trash',
    });
    expect(trash.map((entry) => entry.id)).toEqual([entryId]);
    // The next session is heard again.
    await harness.controller.restoreEntry({ vaultId: harness.vaultId, entryId });
    expect(harness.events).toHaveLength(1);
  });

  it('meldet der neuen Sitzung einen Schreibvorgang, der Sperre und Entsperren überdauert hat', async () => {
    const harness = await createHarness();
    const entryId = await createEntry(harness);
    const write = holdNextWrite(vaultService(harness));

    const pending = harness.controller.toggleFavorite({ vaultId: harness.vaultId, entryId });
    await write.reached;
    await harness.controller.lock();
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    // What the renderer of the new session pulled before the old write landed.
    const before = await harness.controller.listEntries(listQuery(harness.vaultId));
    expect(before.find((entry) => entry.id === entryId)?.favorite).toBe(false);
    harness.events.length = 0;
    write.release();
    await pending;

    expect(harness.events.map((event) => ({ vaultId: event.vaultId, kind: event.kind }))).toEqual([
      { vaultId: harness.vaultId, kind: 'content' },
    ]);
    const after = await harness.controller.listEntries(listQuery(harness.vaultId));
    expect(after.find((entry) => entry.id === entryId)?.favorite).toBe(true);
  });
});

describe('VaultaController: Anwendungszustand nach einer Inhaltsänderung', () => {
  afterEach(cleanUp);

  it('sendet nach Anlegen, Papierkorb, Wiederherstellen, endgültigem Löschen und Import genau einen Zustand mit den neuen Zählern', async () => {
    const harness = await createHarness();
    let entryId = '';
    const steps: [string, () => Promise<unknown>, string][] = [
      ['Anlegen', async () => (entryId = await createEntry(harness)), '1/0'],
      [
        'Papierkorb',
        () => harness.controller.moveEntryToTrash({ vaultId: harness.vaultId, entryId }),
        '0/1',
      ],
      [
        'Wiederherstellen',
        () => harness.controller.restoreEntry({ vaultId: harness.vaultId, entryId }),
        '1/0',
      ],
      [
        'Papierkorb',
        () => harness.controller.moveEntryToTrash({ vaultId: harness.vaultId, entryId }),
        '0/1',
      ],
      [
        'Endgültig löschen',
        () =>
          harness.controller.purgeEntry({
            vaultId: harness.vaultId,
            entryId,
            masterPassword: MASTER_PASSWORD,
          }),
        '0/0',
      ],
      [
        'CSV-Import',
        async () => {
          const preview = await previewCsvImport(harness);
          await harness.controller.executeImport({
            token: preview.token,
            vaultId: harness.vaultId,
            selectedRows: preview.candidates.map((candidate) => candidate.sourceIndex),
          });
        },
        '2/0',
      ],
    ];

    for (const [name, act, expected] of steps) {
      harness.states.length = 0;
      await act();
      await harness.statePushesSettled();

      expect([name, harness.states.map((state) => counts(harness, state))]).toEqual([
        name,
        [expected],
      ]);
    }
  });

  it('sendet für eine Stapelaktion nur einen Zustand', async () => {
    const harness = await createHarness();
    const entryId = await createEntry(harness);
    await harness.statePushesSettled();
    harness.states.length = 0;

    await harness.controller.runProductivityBatch({
      vaultId: harness.vaultId,
      entryIds: [entryId],
      action: { type: 'trash' },
    });
    await harness.statePushesSettled();

    expect(harness.states.map((state) => counts(harness, state))).toEqual(['0/1']);
  });

  it('sendet für Kopieren, Anzeigen und eine gespeicherte Ansicht keinen Zustand', async () => {
    const harness = await createHarness();
    const entryId = await createEntry(harness);
    await harness.statePushesSettled();
    harness.states.length = 0;
    harness.events.length = 0;

    await harness.controller.copyEntryField({
      vaultId: harness.vaultId,
      entryId,
      fieldPath: 'data.username',
    });
    await harness.controller.revealEntryField({
      vaultId: harness.vaultId,
      entryId,
      fieldPath: 'data.password',
      masterPassword: MASTER_PASSWORD,
    });
    await saveView(harness);
    expect(scheduledStatePush(harness)).toBeNull();
    await harness.statePushesSettled();

    expect(harness.events.map((event) => event.kind)).toEqual(['usage', 'usage', 'views']);
    expect(harness.states).toEqual([]);
  });

  it('fasst die Inhaltsänderungen eines Durchlaufs zu einem Zustand zusammen', async () => {
    const harness = await createHarness();
    const committed = Reflect.get(harness.controller, 'handleVaultCommit') as (commit: {
      vaultId: string;
      kind: 'content';
    }) => void;
    const commit = () =>
      committed.call(harness.controller, { vaultId: harness.vaultId, kind: 'content' });

    // Two commits in the same turn of the event loop, as a batch or an import makes them.
    commit();
    commit();
    await harness.statePushesSettled();
    expect(harness.events.map((event) => event.kind)).toEqual(['content', 'content']);
    expect(harness.states).toHaveLength(1);

    // A commit after that push is followed by a push of its own.
    commit();
    await harness.statePushesSettled();
    expect(harness.states).toHaveLength(2);
  });

  it('sendet nach einer Sperre keinen geplanten Zustand mehr', async () => {
    const harness = await createHarness();
    const entryId = await createEntry(harness);
    await harness.statePushesSettled();
    harness.states.length = 0;

    await harness.controller.toggleFavorite({ vaultId: harness.vaultId, entryId });
    expect(scheduledStatePush(harness)).not.toBeNull();
    await harness.controller.lock();
    expect(scheduledStatePush(harness)).toBeNull();
    await harness.statePushesSettled();

    // Only the state that announces the lock itself.
    expect(harness.states.map((state) => state.locked)).toEqual([true]);
  });

  it('verliert den geplanten Zustand nicht, wenn ein anderer Zustandsabruf scheitert', async () => {
    const harness = await createHarness();
    // Resolves in the turn of its commit, before the scheduled push has started.
    await vaultService(harness).createEntry(harness.vaultId, credential('Direkt geschrieben'));
    expect(scheduledStatePush(harness)).not.toBeNull();
    harness.getState.mockRejectedValueOnce(new Error('Synthetischer Lesefehler'));

    await expect(emitState(harness)).rejects.toThrow('Synthetischer Lesefehler');
    await harness.statePushesSettled();

    expect(harness.states.map((state) => counts(harness, state))).toEqual(['1/0']);
  });

  it('lässt auf einen Zustand von vor der Änderung den geplanten folgen', async () => {
    const harness = await createHarness();
    const getState = harness.getState.getMockImplementation();
    if (getState === undefined) throw new Error('getState ist nicht instrumentiert.');
    // The commit lands after this snapshot was taken and before it is sent.
    harness.getState.mockImplementationOnce(async () => {
      const state = await getState();
      await vaultService(harness).createEntry(harness.vaultId, credential('Währenddessen'));
      return state;
    });

    await emitState(harness);
    await harness.statePushesSettled();

    expect(harness.states.map((state) => counts(harness, state))).toEqual(['0/0', '1/0']);
  });
});

describe('VaultaController: Tageswechsel', () => {
  afterEach(async () => {
    await cleanUp();
    vi.useRealTimers();
  });

  it('meldet nach Mitternacht UTC jeden Tresor als Inhaltsänderung und sendet keinen Zustand', async () => {
    fakeClock(new Date('2026-07-14T23:58:30.000Z'));
    const harness = await createHarness();

    vi.advanceTimersByTime(60_000);
    await harness.statePushesSettled();
    expect(harness.events).toEqual([]);
    vi.advanceTimersByTime(60_000);
    await vi.waitFor(() => expect(harness.events).toHaveLength(2));

    expect(harness.events.map((event) => event.vaultId).sort()).toEqual(
      [harness.vaultId, harness.otherVaultId].sort(),
    );
    for (const event of harness.events) {
      expect(Object.keys(event).sort()).toEqual(['kind', 'revision', 'vaultId']);
      expect(event.kind).toBe('content');
    }
    expect(harness.events[1]?.revision).toBeGreaterThan(harness.events[0]?.revision ?? 0);
    // Nothing was written: the counts in the application state are unchanged.
    await harness.statePushesSettled();
    expect(harness.states).toEqual([]);
    // Once per day.
    vi.advanceTimersByTime(180_000);
    await harness.statePushesSettled();
    expect(harness.events).toHaveLength(2);
  });

  it('prüft den Tag nach einer Sperre nicht mehr und nach dem Entsperren wieder', async () => {
    fakeClock(new Date('2026-07-14T23:58:30.000Z'));
    const harness = await createHarness();
    expect(dayChangeTimer(harness)).not.toBeNull();

    await harness.controller.lock();
    expect(dayChangeTimer(harness)).toBeNull();
    vi.advanceTimersByTime(180_000);
    await harness.statePushesSettled();
    expect(harness.events).toEqual([]);

    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    expect(dayChangeTimer(harness)).not.toBeNull();
    harness.controller.dispose();
    expect(dayChangeTimer(harness)).toBeNull();
  });

  it('meldet einer beendeten Sitzung keinen Tageswechsel', async () => {
    fakeClock(new Date('2026-07-14T23:59:30.000Z'));
    const harness = await createHarness();
    const vaults = vaultService(harness);
    const listVaults = vaults.listVaults.bind(vaults);
    let release: () => void = () => undefined;
    const reached = new Promise<void>((resolveReached) => {
      // The day check has begun to read the vaults when the session ends.
      vi.spyOn(vaults, 'listVaults').mockImplementationOnce(async () => {
        resolveReached();
        await new Promise<void>((resolve) => {
          release = resolve;
        });
        return listVaults();
      });
    });

    vi.advanceTimersByTime(60_000);
    await reached;
    await harness.controller.lock();
    await harness.controller.unlock({ masterPassword: MASTER_PASSWORD });
    harness.events.length = 0;
    release();
    await harness.statePushesSettled();
    await harness.controller.listVaults();

    expect(harness.events).toEqual([]);
    // The new session is heard.
    await createEntry(harness);
    expect(harness.events).toHaveLength(1);
  });
});

describe('VaultaController: Frist der automatischen Sperre', () => {
  afterEach(async () => {
    await cleanUp();
    vi.useRealTimers();
  });

  it('meldet die Frist bei Aktivität gedrosselt und nach einer Sperre nicht mehr', async () => {
    fakeClock();
    const harness = await createHarness();
    vi.advanceTimersByTime(1_000);

    for (let index = 0; index < 50; index += 1) harness.controller.activity();

    const { autoLockAt } = await harness.controller.getState();
    expect(autoLockAt).not.toBeNull();
    // Nothing but the deadline, and one message for the whole burst.
    expect(harness.deadlines).toEqual([{ autoLockAt }]);
    // Activity inside the interval is reported when the interval ends.
    vi.advanceTimersByTime(300);
    harness.controller.activity();
    vi.advanceTimersByTime(700);
    expect(harness.deadlines).toHaveLength(2);

    // A lock ends the wait for the end of the interval.
    vi.advanceTimersByTime(300);
    harness.controller.activity();
    await harness.controller.lock();
    vi.advanceTimersByTime(5_000);
    harness.controller.activity();

    expect(harness.deadlines).toHaveLength(2);
  });

  it('meldet eine geänderte Laufzeit nur mit dem Anwendungszustand', async () => {
    fakeClock();
    const harness = await createHarness();
    vi.advanceTimersByTime(1_000);

    await harness.controller.updateSettings({
      settings: { ...harness.controller.getSettings(), autoLockSeconds: 60 },
      masterPassword: MASTER_PASSWORD,
    });
    vi.advanceTimersByTime(5_000);

    expect(harness.deadlines).toEqual([]);
    expect(harness.states.at(-1)?.settings?.autoLockSeconds).toBe(60);
    expect(harness.states.at(-1)?.autoLockAt).not.toBeNull();
    // The next activity is reported with the new duration.
    harness.controller.activity();
    expect(harness.deadlines).toEqual([
      { autoLockAt: new Date(Date.now() + 60_000).toISOString() },
    ]);
  });
});

describe('VaultaController: Datenqualitäts-Korrektur einer gespeicherten Ansicht', () => {
  afterEach(cleanUp);

  it('meldet die bereinigte Ansicht, damit die Ansichten neu geladen werden', async () => {
    const harness = await createHarness();
    await createEntry(harness, 'Bestand');
    const saved = await harness.controller.saveSavedView({
      vaultId: harness.vaultId,
      name: 'Verwaiste Ansicht',
      filters: {
        search: '',
        view: 'all',
        types: [],
        tags: ['Verwaist'],
        folderId: null,
        security: [],
        smartView: null,
      },
    });
    const report = await harness.controller.scanDataQuality({
      requestId: randomUUID(),
      vaultId: harness.vaultId,
      refresh: true,
    });
    const finding = report.findings.find(
      (candidate) => candidate.code === 'saved-view-orphan-reference',
    );
    if (finding === undefined) throw new Error('Es gibt keinen Befund zur Ansicht.');
    const preview = await harness.controller.previewDataQualityFix({
      vaultId: harness.vaultId,
      findingId: finding.id,
    });
    await harness.statePushesSettled();
    harness.events.length = 0;

    await harness.controller.applyDataQualityFix({ token: preview.token });

    const views = await harness.controller.listSavedViews(harness.vaultId);
    expect(views.find((view) => view.id === saved.id)?.filters.tags).toEqual([]);
    // The renderer loads saved views again only for 'content' or 'views'.
    expect(harness.events.map((event) => event.kind)).toContain('views');
  });
});

describe('VaultaController: ein Favorit ist keine Änderung des Eintrags', () => {
  afterEach(cleanUp);

  /** Two entries, the second changed later: "Zuletzt geändert" shows it first. */
  async function twoEntries(harness: Harness): Promise<[string, string]> {
    const first = await createEntry(harness, 'Älter');
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await createEntry(harness, 'Neuer');
    return [first, second];
  }

  async function updatedAtOf(harness: Harness, entryId: string): Promise<string> {
    const entry = await harness.controller.getEntryEditModel({ vaultId: harness.vaultId, entryId });
    return entry.updatedAt;
  }

  async function recentlyChanged(harness: Harness): Promise<string[]> {
    const listed = await harness.controller.listEntries({
      ...listQuery(harness.vaultId),
      smartView: 'recently-changed',
    });
    return listed.map((entry) => entry.title);
  }

  it('lässt beim Umschalten des Favoriten Änderungsdatum und Platz des Eintrags', async () => {
    const harness = await createHarness();
    const [older] = await twoEntries(harness);
    const before = await updatedAtOf(harness, older);
    const vaultBefore = (await vaultService(harness).readVault(harness.vaultId)).updatedAt;
    await new Promise((resolve) => setTimeout(resolve, 5));
    harness.events.length = 0;

    await expect(
      harness.controller.toggleFavorite({ vaultId: harness.vaultId, entryId: older }),
    ).resolves.toBe(true);

    expect(await updatedAtOf(harness, older)).toBe(before);
    expect(await recentlyChanged(harness)).toEqual(['Neuer', 'Älter']);
    const listed = await harness.controller.listEntries(listQuery(harness.vaultId));
    expect(listed.find((entry) => entry.id === older)).toMatchObject({
      favorite: true,
      updatedAt: before,
    });
    // The vault's revision still moves, and the change is still announced.
    expect((await vaultService(harness).readVault(harness.vaultId)).updatedAt).not.toBe(
      vaultBefore,
    );
    expect(harness.events.map((event) => event.kind)).toEqual(['entries']);
  });

  it.each([true, false])(
    'lässt beim Stapel-Favoriten (%s) die Änderungsdaten der Einträge',
    async (value) => {
      const harness = await createHarness();
      const [older, newer] = await twoEntries(harness);
      if (!value) {
        await harness.controller.runProductivityBatch({
          vaultId: harness.vaultId,
          entryIds: [older, newer],
          action: { type: 'favorite', value: true },
        });
      }
      const before = [await updatedAtOf(harness, older), await updatedAtOf(harness, newer)];
      await new Promise((resolve) => setTimeout(resolve, 5));

      const result = await harness.controller.runProductivityBatch({
        vaultId: harness.vaultId,
        entryIds: [older, newer],
        action: { type: 'favorite', value },
      });

      expect(result.affected).toBe(2);
      expect([await updatedAtOf(harness, older), await updatedAtOf(harness, newer)]).toEqual(
        before,
      );
      expect(await recentlyChanged(harness)).toEqual(['Neuer', 'Älter']);
    },
  );

  it('führt Dubletten nach einem Favoriten zwischen Prüfung und Zusammenführen zusammen und behält den Favoriten', async () => {
    const harness = await createHarness();
    await createEntry(harness, 'Dublette');
    await createEntry(harness, 'Dublette');
    const scan = await harness.controller.scanDuplicates({
      requestId: randomUUID(),
      vaultId: harness.vaultId,
    });
    const candidate = scan.candidates[0];
    if (candidate === undefined) throw new Error('Es wurde kein Dublettenkandidat gefunden.');
    const side = (entry: { vaultId: string; entryId: string; updatedAt: string }) => ({
      vaultId: entry.vaultId,
      entryId: entry.entryId,
      updatedAt: entry.updatedAt,
    });

    await harness.controller.toggleFavorite({
      vaultId: harness.vaultId,
      entryId: candidate.left.entryId,
    });
    await harness.controller.mergeDuplicates({
      survivor: side(candidate.left),
      duplicate: side(candidate.right),
      fieldChoices: [],
      collectionChoices: [],
    });

    const survivor = await harness.controller.getEntryEditModel({
      vaultId: harness.vaultId,
      entryId: candidate.left.entryId,
    });
    expect(survivor).toMatchObject({ favorite: true, deletedAt: null });
  });

  it('lehnt das Zusammenführen nach einer inhaltlichen Änderung weiterhin ab', async () => {
    const harness = await createHarness();
    await createEntry(harness, 'Dublette');
    await createEntry(harness, 'Dublette');
    const scan = await harness.controller.scanDuplicates({
      requestId: randomUUID(),
      vaultId: harness.vaultId,
    });
    const candidate = scan.candidates[0];
    if (candidate === undefined) throw new Error('Es wurde kein Dublettenkandidat gefunden.');
    await new Promise((resolve) => setTimeout(resolve, 5));

    await harness.controller.updateEntry({
      vaultId: harness.vaultId,
      entryId: candidate.left.entryId,
      entry: credential('Dublette', { username: 'anders@example.invalid' }),
    });

    await expect(
      harness.controller.mergeDuplicates({
        survivor: {
          vaultId: candidate.left.vaultId,
          entryId: candidate.left.entryId,
          updatedAt: candidate.left.updatedAt,
        },
        duplicate: {
          vaultId: candidate.right.vaultId,
          entryId: candidate.right.entryId,
          updatedAt: candidate.right.updatedAt,
        },
        fieldChoices: [],
        collectionChoices: [],
      }),
    ).rejects.toMatchObject({ code: 'CONFLICT' });
  });

  it.each(['vor', 'nach'])(
    'wendet eine Datenqualitäts-Korrektur nach einem Favoriten %s der Vorschau an und behält den Favoriten',
    async (moment) => {
      const harness = await createHarness();
      const created = await harness.controller.createEntry({
        vaultId: harness.vaultId,
        entry: credential('Doppelte Website', {
          websites: ['https://doppelt.example.invalid', 'https://doppelt.example.invalid'],
        }),
      });
      const report = await harness.controller.scanDataQuality({
        requestId: randomUUID(),
        vaultId: harness.vaultId,
        refresh: true,
      });
      const finding = report.findings.find((candidate) => candidate.fixCode !== null);
      if (finding === undefined) throw new Error('Es gibt keinen korrigierbaren Befund.');
      const toggle = () =>
        harness.controller.toggleFavorite({ vaultId: harness.vaultId, entryId: created.id });

      if (moment === 'vor') await toggle();
      const preview = await harness.controller.previewDataQualityFix({
        vaultId: harness.vaultId,
        findingId: finding.id,
      });
      if (moment === 'nach') await toggle();
      await harness.controller.applyDataQualityFix({ token: preview.token });

      const fixed = await harness.controller.getEntryEditModel({
        vaultId: harness.vaultId,
        entryId: created.id,
      });
      expect(fixed.favorite).toBe(true);
      expect(fixed.data.type === 'credential' ? fixed.data.value.websites : []).toHaveLength(1);
    },
  );
});

interface Harness {
  controller: VaultaController;
  root: string;
  vaultId: string;
  otherVaultId: string;
  /** Events since the last reset, in the order main sent them. */
  events: VaultChangedEvent[];
  eventsDuringSetup: VaultChangedEvent[];
  /** Pushed application states since the last reset. */
  states: AppState[];
  /** Reported auto-lock deadlines since the last reset. */
  deadlines: AutoLockDeadlineEvent[];
  /** Every state push takes its snapshot through this spy on the real getState. */
  getState: MockInstance<VaultaController['getState']>;
  /** Resolves when no state push is scheduled or being built any more. */
  statePushesSettled: () => Promise<void>;
}

/** The real controller with all of its services on a temporary profile with two vaults. */
async function createHarness(): Promise<Harness> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-vault-changed-'));
  roots.push(root);
  const events: VaultChangedEvent[] = [];
  const states: AppState[] = [];
  const deadlines: AutoLockDeadlineEvent[] = [];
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
    onStateChanged: (state) => states.push(state),
    onVaultChanged: (event) => events.push(event),
    onAutoLockDeadlineChanged: (event) => deadlines.push(event),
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
  if (state.activeVaultId === null) throw new Error('Die Einrichtung hat keinen Tresor angelegt.');
  const eventsDuringSetup = events.splice(0);
  const other = await controller.createVault({ name: 'Arbeit', color: COLOR });
  await controller.selectVault(state.activeVaultId);
  const realGetState = controller.getState.bind(controller);
  let snapshots = 0;
  const getState = vi.spyOn(controller, 'getState').mockImplementation(async () => {
    snapshots += 1;
    try {
      return await realGetState();
    } finally {
      snapshots -= 1;
    }
  });
  const statePushesSettled = async (): Promise<void> => {
    // A scheduled push starts in the check phase of the current turn of the event loop.
    await new Promise((resolve) => setImmediate(resolve));
    await vi.waitFor(() => expect(snapshots).toBe(0));
  };
  await statePushesSettled();
  events.length = 0;
  states.length = 0;
  deadlines.length = 0;
  return {
    controller,
    root,
    vaultId: state.activeVaultId,
    otherVaultId: other.id,
    events,
    eventsDuringSetup,
    states,
    deadlines,
    getState,
    statePushesSettled,
  };
}

/** Fakes the clock and the timers of the controller; file and crypto work keep running for real. */
function fakeClock(now?: Date): void {
  vi.useFakeTimers({
    toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
    ...(now === undefined ? {} : { now }),
  });
}

function dayChangeTimer(harness: Harness): unknown {
  return Reflect.get(harness.controller, 'dayChangeTimer');
}

function scheduledStatePush(harness: Harness): unknown {
  return Reflect.get(harness.controller, 'scheduledStatePush');
}

/** Entry and trash counts of the first vault in a pushed application state. */
function counts(harness: Harness, state: AppState | undefined): string {
  const vault = state?.vaults.find((candidate) => candidate.id === harness.vaultId);
  return vault === undefined ? 'fehlt' : `${vault.entryCount}/${vault.deletedCount}`;
}

async function createEntry(harness: Harness, title = 'Bestand'): Promise<string> {
  const created = await harness.controller.createEntry({
    vaultId: harness.vaultId,
    entry: credential(title),
  });
  return created.id;
}

async function createTrashedEntry(harness: Harness): Promise<string> {
  const entryId = await createEntry(harness);
  await harness.controller.moveEntryToTrash({ vaultId: harness.vaultId, entryId });
  return entryId;
}

async function createTaggedEntry(harness: Harness, tags: string[]): Promise<string> {
  const created = await harness.controller.createEntry({
    vaultId: harness.vaultId,
    entry: { ...credential('Mit Tags'), tags },
  });
  return created.id;
}

async function createFolder(harness: Harness): Promise<string> {
  const folder = await harness.controller.createFolder({
    vaultId: harness.vaultId,
    name: `Ordner ${randomUUID()}`,
    color: COLOR,
  });
  return folder.id;
}

async function addAttachment(harness: Harness, entryId: string): Promise<string> {
  const file = path.join(harness.root, `anhang-${randomUUID()}.txt`);
  await writeFile(file, 'synthetischer Anhang');
  dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [file] });
  const metadata = await harness.controller.addAttachment({ vaultId: harness.vaultId, entryId });
  if (metadata === null) throw new Error('Es wurde kein Anhang hinzugefügt.');
  return metadata.id;
}

async function previewCsvImport(harness: Harness) {
  const file = path.join(harness.root, `import-${randomUUID()}.csv`);
  await writeFile(
    file,
    'name,url,username,password\nImport A,https://a.example.invalid,a@example.invalid,Import-Geheimnis-A-1!\nImport B,https://b.example.invalid,b@example.invalid,Import-Geheimnis-B-2!\n',
  );
  dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [file] });
  const preview = await harness.controller.previewImport({
    vaultId: harness.vaultId,
    format: 'generic-csv',
  });
  if (preview === null) throw new Error('Die Importvorschau fehlt.');
  return preview;
}

function emitState(harness: Harness): Promise<AppState> {
  return (Reflect.get(harness.controller, 'emitState') as () => Promise<AppState>).call(
    harness.controller,
  );
}

async function saveView(harness: Harness): Promise<string> {
  const filters: SavedViewFilters = {
    search: '',
    view: 'all',
    types: [],
    tags: [],
    folderId: null,
    security: [],
    smartView: null,
  };
  const saved = await harness.controller.saveSavedView({
    vaultId: harness.vaultId,
    name: `Ansicht ${randomUUID()}`,
    filters,
  });
  return saved.id;
}

function vaultService(harness: Harness): VaultService {
  return Reflect.get(harness.controller, 'vaults') as VaultService;
}

function cache(harness: Harness): Map<string, VaultDocument> {
  return Reflect.get(vaultService(harness), 'documentCache') as Map<string, VaultDocument>;
}

type WriteVault = (document: VaultDocument, key: Buffer) => Promise<void>;

/** Parks the next vault file write after its key was derived until the test releases it. */
function holdNextWrite(vaults: VaultService): { reached: Promise<void>; release: () => void } {
  const real = (Reflect.get(vaults, 'writeVaultWithKey') as WriteVault).bind(vaults);
  let announceReached: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => {
    announceReached = resolve;
  });
  let release: () => void = () => undefined;
  const released = new Promise<void>((resolve) => {
    release = resolve;
  });
  Reflect.set(vaults, 'writeVaultWithKey', async (...args: Parameters<WriteVault>) => {
    Reflect.deleteProperty(vaults, 'writeVaultWithKey');
    announceReached();
    await released;
    return real(...args);
  });
  return { reached, release };
}

function credential(
  title: string,
  value: Partial<Extract<EntryInput['data'], { type: 'credential' }>['value']> = {},
): EntryInput {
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
        username: 'synthetik@example.invalid',
        password: 'Eigenes-Synthetik-Geheimnis-3!kW#91',
        websites: ['https://example.invalid'],
        appNames: [],
        ...value,
      },
    },
    lifecycle: createDefaultEntryLifecycleMetadata(),
  };
}

function listQuery(vaultId: string): EntryListQuery {
  return {
    vaultId,
    search: '',
    view: 'all',
    types: [],
    tags: [],
    folderId: null,
    security: [],
  };
}
