import { mkdtemp, rm, truncate, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { OpenDialogOptions } from 'electron';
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

import type { EntryListQuery } from '../../src/shared/models';
import { MAX_IMPORT_SOURCE_BYTES } from '../../src/main/services/safe-import-source-reader';
import { VaultaController } from '../../src/main/vaulta-controller';
import { PROTON_ITEMS, protonCsv, protonExport } from '../unit/proton-pass-fixtures';
import { buildYazlZip } from '../unit/zip-fixtures';

const MASTER_PASSWORD = 'Synthetisches-Proton-Import-Masterpasswort!123';
const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

describe('VaultaController: Import eines Proton-Pass-Exports', () => {
  it('liest eine unverschlüsselte Proton-Pass-ZIP-Datei direkt und speichert die Einträge', async () => {
    const { root, controller, vaultId } = await createUnlockedProfile();
    const file = path.join(root, 'Proton Pass_export_2026-12-17.zip');
    await writeFile(
      file,
      await buildYazlZip([
        {
          name: 'Proton Pass/data.json',
          content: Buffer.from(
            protonExport(
              [PROTON_ITEMS.login, PROTON_ITEMS.note, PROTON_ITEMS.card, PROTON_ITEMS.alias],
              'Arbeit',
            ),
            'utf8',
          ),
          stream: true,
        },
      ]),
    );

    await expect(
      controller.previewDroppedImport({ vaultId, sourcePath: file, format: 'chrome-csv' }),
    ).rejects.toMatchObject({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Kryptris liest ZIP-Dateien nur als Proton-Pass-Export.',
    });
    const detected = await controller.previewDroppedImport({ vaultId, sourcePath: file });
    expect(detected?.format).toBe('protonpass-json');
    const preview = await controller.previewDroppedImport({
      vaultId,
      sourcePath: file,
      format: 'protonpass-json',
    });
    if (preview === null) throw new Error('Die Importvorschau fehlt.');
    expect(preview.sourceName).toBe('Proton Pass_export_2026-12-17.zip');
    expect(preview.errors).toEqual([
      { row: 4, message: 'Proton-Aliasse werden nicht importiert.' },
    ]);

    const result = await controller.executeImport({
      token: preview.token,
      vaultId,
      selectedRows: [0, 1, 2],
    });
    expect(result.imported).toBe(3);
    await controller.lock();
    await expectReopenedEntries(root, vaultId, 'Arbeit', [
      ['Geheime Notiz', 'secure-note'],
      ['Karte', 'credit-card'],
      ['Portal', 'credential'],
    ]);
  });

  it('bietet ZIP-Dateien im Dateidialog nur für Proton Pass und die Erkennung an', async () => {
    const { root, controller, vaultId } = await createUnlockedProfile();
    const file = path.join(root, 'Proton Pass_export_2026-12-17.zip');
    await writeFile(
      file,
      await buildYazlZip([
        {
          name: 'Proton Pass/data.json',
          content: Buffer.from(protonExport([PROTON_ITEMS.login]), 'utf8'),
        },
      ]),
    );
    const showOpenDialog = dialogMock.showOpenDialog;
    const extensionsFor = async (format?: 'protonpass-json' | 'chrome-csv') => {
      showOpenDialog.mockResolvedValueOnce({ canceled: true, filePaths: [] });
      await expect(
        controller.previewImport(format === undefined ? { vaultId } : { vaultId, format }),
      ).resolves.toBeNull();
      const options = showOpenDialog.mock.lastCall?.[1] as OpenDialogOptions | undefined;
      return options?.filters?.find((filter) => filter.name === 'Passwort-Exporte')?.extensions;
    };

    expect(await extensionsFor('protonpass-json')).toEqual(['zip', 'json', 'csv']);
    expect(await extensionsFor()).toEqual(['zip', 'json', 'csv']);
    expect(await extensionsFor('chrome-csv')).toEqual(['json', 'csv']);

    showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [file] });
    const preview = await controller.previewImport({ vaultId, format: 'protonpass-json' });
    expect(preview?.format).toBe('protonpass-json');
    expect(preview?.candidates.map((candidate) => candidate.title)).toEqual(['Portal']);
  });

  it('verweigert Binärdateien unter einem Textformat, die keine ZIP-Datei sind', async () => {
    const { root, controller, vaultId } = await createUnlockedProfile();
    const file = path.join(root, 'export.csv');
    await writeFile(file, Buffer.from([0x6e, 0x61, 0x6d, 0x65, 0x00, 0x01, 0x02, 0x0a]));

    await expect(
      controller.previewDroppedImport({ vaultId, sourcePath: file, format: 'chrome-csv' }),
    ).rejects.toMatchObject({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Die Datei ist keine Textdatei.',
    });
  });

  it('erklärt bei einer zu großen ZIP-Datei, wie Proton Pass ohne Dateianhänge exportiert', async () => {
    const { root, controller, vaultId } = await createUnlockedProfile();
    const zip = path.join(root, 'Proton Pass_export_mit_Anhaengen.zip');
    const json = path.join(root, 'riesig.json');
    for (const file of [zip, json]) {
      await writeFile(file, '');
      await truncate(file, MAX_IMPORT_SOURCE_BYTES + 1);
    }

    await expect(
      controller.previewDroppedImport({ vaultId, sourcePath: zip, format: 'protonpass-json' }),
    ).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
      action: 'Exportiere in Proton Pass erneut ohne Dateianhänge oder als CSV-Datei.',
    });
    await expect(
      controller.previewDroppedImport({ vaultId, sourcePath: json, format: 'protonpass-json' }),
    ).rejects.toMatchObject({
      code: 'FILE_TOO_LARGE',
      message: 'Die Importdatei ist zu groß.',
      action: null,
    });
  });

  it('erkennt einen Proton-Pass-CSV-Export und speichert Karten und Identitäten als solche', async () => {
    const { root, controller, vaultId } = await createUnlockedProfile();
    const file = path.join(root, 'Proton Pass_export_2026-12-17.csv');
    await writeFile(
      file,
      protonCsv(
        [
          PROTON_ITEMS.login,
          PROTON_ITEMS.card,
          PROTON_ITEMS.identity,
          PROTON_ITEMS.note,
          PROTON_ITEMS.alias,
        ],
        'Arbeit',
      ),
    );

    const preview = await controller.previewDroppedImport({ vaultId, sourcePath: file });
    if (preview === null) throw new Error('Die Importvorschau fehlt.');
    expect(preview.format).toBe('protonpass-csv');
    expect(preview.errors).toEqual([
      { row: 5, message: 'Proton-Aliasse werden nicht importiert.' },
    ]);
    const result = await controller.executeImport({
      token: preview.token,
      vaultId,
      selectedRows: preview.candidates.map((candidate) => candidate.sourceIndex),
    });
    expect(result.imported).toBe(4);
    const card = (await controller.listEntries(allEntries(vaultId))).find(
      (entry) => entry.title === 'Karte',
    );
    if (card === undefined) throw new Error('Die Karte fehlt.');
    const model = await controller.getEntryEditModel({ vaultId, entryId: card.id });
    expect(model.data).toMatchObject({
      type: 'credit-card',
      value: { number: '4111111111111111', expiryMonth: 7, expiryYear: 2030, cardType: 'Visa' },
    });
    expect(model.note).toBe('Kartennotiz');
    await controller.lock();
    await expectReopenedEntries(root, vaultId, 'Arbeit', [
      ['Ausweis', 'identity'],
      ['Geheime Notiz', 'secure-note'],
      ['Karte', 'credit-card'],
      ['Portal', 'credential'],
    ]);
  });
});

async function expectReopenedEntries(
  root: string,
  vaultId: string,
  folderName: string,
  expected: ReadonlyArray<readonly [title: string, type: string]>,
): Promise<void> {
  const reopened = createController(root);
  await reopened.initialize();
  await reopened.unlock({ masterPassword: MASTER_PASSWORD });
  const entries = await reopened.listEntries(allEntries(vaultId));
  expect(
    entries
      .map((entry) => [entry.title, entry.type])
      .sort((left, right) => String(left[0]).localeCompare(String(right[0]), 'de')),
  ).toEqual(expected);
  const folders = await reopened.listFolders(vaultId);
  expect(folders.map((folder) => folder.name)).toEqual([folderName]);
  expect(entries.every((entry) => entry.folderId === folders[0]?.id)).toBe(true);
  const login = entries.find((entry) => entry.title === 'Portal');
  if (login === undefined) throw new Error('Der Login fehlt.');
  const model = await reopened.getEntryEditModel({ vaultId, entryId: login.id });
  expect(model.data).toMatchObject({
    type: 'credential',
    value: {
      username: 'person',
      password: 'login-geheim',
      websites: ['https://portal.example.invalid', 'https://login.example.invalid/'],
    },
  });
  expect(model.customFields.map((field) => field.label)).toContain('E-Mail');
}

function allEntries(vaultId: string): EntryListQuery {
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

async function createUnlockedProfile() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-proton-import-'));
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
  return { root, controller, vaultId };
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
