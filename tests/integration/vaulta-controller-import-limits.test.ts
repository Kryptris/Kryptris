import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as ProfileServiceModule from '../../src/main/services/profile-service';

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

import type { EntryListQuery } from '../../src/shared/models';
import type { ImportService } from '../../src/main/services/import-service';
import { VaultaController } from '../../src/main/vaulta-controller';

const MASTER_PASSWORD = 'Synthetisches-Importgrenzen-Masterpasswort!123';
const CANARY = 'KANARIE_IMPORT_GRENZE_';
const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  vi.restoreAllMocks();
});

describe('VaultaController: Import mit Werten über den Grenzen des Tresors', () => {
  it('importiert die gültigen Zeilen, meldet die zu lange und hält den Tresor lesbar', async () => {
    const { root, controller, vaultId } = await createUnlockedProfile();
    const file = path.join(root, 'gemischt.csv');
    await writeFile(
      file,
      [
        'title,username,password,url,tags,totp',
        'Gut,user,secret,https://gut.example,"privat,arbeit",',
        `${'T'.repeat(250)},user,secret,https://titel.example,${'x'.repeat(81)},`,
        `Zu lang,${CANARY}${'u'.repeat(2_000)},secret,https://lang.example,,`,
        'Kurzes TOTP,user,secret,https://totp.example,,JBSWY3DP',
      ].join('\n'),
    );

    const preview = await controller.previewDroppedImport({
      vaultId,
      sourcePath: file,
      format: 'generic-csv',
    });
    if (preview === null) throw new Error('Die Importvorschau fehlt.');

    expect(preview.errors).toEqual([
      {
        row: 3,
        message:
          'Der Benutzername ist länger als 2.000 Zeichen. Der Datensatz wurde nicht importiert.',
      },
    ]);
    expect(preview.candidates.map((candidate) => candidate.sourceIndex)).toEqual([0, 1, 3]);
    expect(JSON.stringify(preview)).not.toContain(CANARY);

    const result = await controller.executeImport({
      token: preview.token,
      vaultId,
      selectedRows: [0, 1, 2, 3],
    });
    expect(result.imported).toBe(3);

    await controller.lock();
    const reopened = createController(root);
    await reopened.initialize();
    await reopened.unlock({ masterPassword: MASTER_PASSWORD });
    const entries = await reopened.listEntries(allEntries(vaultId));
    expect(entries.map((entry) => entry.title).sort()).toEqual(
      ['Gut', 'Kurzes TOTP', 'T'.repeat(200)].sort(),
    );
    const shortTotp = entries.find((entry) => entry.title === 'Kurzes TOTP');
    if (shortTotp === undefined) throw new Error('Der Eintrag mit kurzem TOTP fehlt.');
    const model = await reopened.getEntryEditModel({ vaultId, entryId: shortTotp.id });
    expect(model.data.type === 'credential' && model.data.value.totp).toBeUndefined();
  });

  it('meldet einen ungültigen Eintrag einer veralteten Vorschau, bevor der Tresor sich ändert', async () => {
    const { root, controller, vaultId } = await createUnlockedProfile();
    const file = path.join(root, 'gut.csv');
    await writeFile(file, 'title,username,password,url\nGut,user,secret,https://gut.example\n');
    const preview = await controller.previewDroppedImport({
      vaultId,
      sourcePath: file,
      format: 'generic-csv',
    });
    if (preview === null) throw new Error('Die Importvorschau fehlt.');
    const importer = Reflect.get(controller, 'importer') as ImportService;
    const materialize = importer.materialize.bind(importer);
    vi.spyOn(importer, 'materialize').mockImplementation((token, rows) =>
      materialize(token, rows).map((candidate) => ({
        ...candidate,
        entry: { ...candidate.entry, title: 'T'.repeat(201) },
      })),
    );

    await expect(
      controller.executeImport({ token: preview.token, vaultId, selectedRows: [0] }),
    ).rejects.toMatchObject({
      code: 'INVALID_INPUT',
      message: 'Ein Eintrag aus der Importdatei ist ungültig. Bitte die Vorschau neu laden.',
    });
    await expect(controller.listEntries(allEntries(vaultId))).resolves.toEqual([]);
  });
});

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
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-importgrenzen-'));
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
