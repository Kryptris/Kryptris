import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import type { MessageBoxOptions, OpenDialogOptions, SaveDialogOptions } from 'electron';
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

import { setLanguage, type Language } from '../../src/shared/i18n';
import type { BackgroundWarningEvent } from '../../src/shared/models';
import { VaultaController } from '../../src/main/vaulta-controller';

const MASTER_PASSWORD = 'Synthetisches-Dialog-Masterpasswort!123';
const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
  dialogMock.showMessageBox.mockReset();
  dialogMock.showOpenDialog.mockReset();
  dialogMock.showSaveDialog.mockReset();
  vi.restoreAllMocks();
});

interface DialogCopy {
  readonly title: string;
  readonly filters?: readonly { name: string; extensions: string[] }[];
  readonly defaultPath?: string | RegExp;
}

/** Each file dialog main opens, cancelled, with what it must show in each language. */
const DIALOGS: readonly {
  readonly name: string;
  readonly kind: 'open' | 'save';
  readonly open: (harness: Harness) => Promise<unknown>;
  readonly copy: Record<Language, DialogCopy>;
}[] = [
  {
    name: 'TOTP-QR-Code',
    kind: 'open',
    open: ({ controller }) => controller.importTotpQr('file'),
    copy: {
      de: {
        title: 'TOTP-QR-Code lokal einlesen',
        filters: [{ name: 'Bilder', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      },
      en: {
        title: 'Read TOTP QR code locally',
        filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
      },
    },
  },
  {
    name: 'Anhang',
    kind: 'open',
    open: ({ controller, vaultId, entryId }) => controller.addAttachment({ vaultId, entryId }),
    copy: {
      de: { title: 'Datei verschlüsselt anhängen' },
      en: { title: 'Encrypt and attach a file' },
    },
  },
  {
    name: 'Backup erstellen',
    kind: 'save',
    open: ({ controller }) => controller.createBackup(),
    copy: {
      de: {
        title: 'Verschlüsseltes Kryptris-Backup erstellen',
        defaultPath: /^Kryptris-\d{4}-\d{2}-\d{2}\.vaulta-backup$/u,
        filters: [{ name: 'Kryptris-Backup', extensions: ['vaulta-backup'] }],
      },
      en: {
        title: 'Create encrypted Kryptris backup',
        defaultPath: /^Kryptris-\d{4}-\d{2}-\d{2}\.vaulta-backup$/u,
        filters: [{ name: 'Kryptris backup', extensions: ['vaulta-backup'] }],
      },
    },
  },
  {
    name: 'Backup probeweise prüfen',
    kind: 'open',
    open: ({ controller }) =>
      controller.dryRunBackup({
        requestId: 'probe',
        credential: { type: 'master', value: MASTER_PASSWORD },
      }),
    copy: {
      de: {
        title: 'Backup probeweise prüfen',
        filters: [{ name: 'Kryptris-Backup', extensions: ['vaulta-backup'] }],
      },
      en: {
        title: 'Check backup in a dry run',
        filters: [{ name: 'Kryptris backup', extensions: ['vaulta-backup'] }],
      },
    },
  },
  {
    name: 'Backup wiederherstellen',
    kind: 'open',
    open: ({ controller }) =>
      controller.restoreBackup({ credential: { type: 'master', value: MASTER_PASSWORD } }),
    copy: {
      de: {
        title: 'Verschlüsseltes Kryptris-Backup wiederherstellen',
        filters: [{ name: 'Kryptris-Backup', extensions: ['vaulta-backup'] }],
      },
      en: {
        title: 'Restore encrypted Kryptris backup',
        filters: [{ name: 'Kryptris backup', extensions: ['vaulta-backup'] }],
      },
    },
  },
  {
    name: 'Backup-Ordner',
    kind: 'open',
    open: ({ controller }) => controller.chooseBackupFolder(),
    copy: {
      de: { title: 'Ordner für automatische Backups wählen' },
      en: { title: 'Choose folder for automatic backups' },
    },
  },
  {
    name: 'Import',
    kind: 'open',
    open: ({ controller, vaultId }) => controller.previewImport({ vaultId, format: 'chrome-csv' }),
    copy: {
      de: {
        title: 'Passwortdaten importieren',
        filters: [
          { name: 'Passwort-Exporte', extensions: ['json', 'csv'] },
          { name: 'Alle Dateien', extensions: ['*'] },
        ],
      },
      en: {
        title: 'Import password data',
        filters: [
          { name: 'Password exports', extensions: ['json', 'csv'] },
          { name: 'All files', extensions: ['*'] },
        ],
      },
    },
  },
  {
    name: 'Tresor-Paket exportieren',
    kind: 'save',
    open: ({ controller, vaultId }) =>
      controller.exportVaultPackage({
        vaultId,
        exportPassword: 'Synthetisches-Paket-Passwort!123',
        includeAttachments: false,
      }),
    copy: {
      de: {
        title: 'Verschlüsseltes Tresor-Paket exportieren',
        defaultPath: /^Kryptris-Tresor-\d{4}-\d{2}-\d{2}\.kryptris-vault$/u,
        filters: [{ name: 'Kryptris-Tresor-Paket', extensions: ['kryptris-vault'] }],
      },
      en: {
        title: 'Export encrypted vault package',
        defaultPath: /^Kryptris-vault-\d{4}-\d{2}-\d{2}\.kryptris-vault$/u,
        filters: [{ name: 'Kryptris vault package', extensions: ['kryptris-vault'] }],
      },
    },
  },
  {
    name: 'Tresor-Paket auswählen',
    kind: 'open',
    open: ({ controller }) =>
      controller.previewVaultPackage({ exportPassword: 'Synthetisches-Paket-Passwort!123' }),
    copy: {
      de: {
        title: 'Kryptris-Tresor-Paket auswählen',
        filters: [{ name: 'Kryptris-Tresor-Paket', extensions: ['kryptris-vault'] }],
      },
      en: {
        title: 'Choose Kryptris vault package',
        filters: [{ name: 'Kryptris vault package', extensions: ['kryptris-vault'] }],
      },
    },
  },
  {
    name: 'Klartextexport',
    kind: 'save',
    open: ({ controller, vaultId }) =>
      controller.exportData({
        format: 'json',
        vaultIds: [vaultId],
        warningAccepted: true,
        confirmation: 'EXPORTIEREN',
        includeAttachments: false,
        masterPassword: MASTER_PASSWORD,
      }),
    copy: {
      de: {
        title: 'Unverschlüsselte Daten exportieren',
        defaultPath: 'Kryptris-Klartext-Export.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      },
      en: {
        title: 'Export unencrypted data',
        defaultPath: 'Kryptris-unencrypted-export.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      },
    },
  },
  {
    name: 'Datenleckliste',
    kind: 'open',
    open: ({ controller }) =>
      controller.importBreachList({
        requestId: 'liste',
        sourceLabel: 'Synthetische Liste',
        sourceDate: '2026-12-01',
      }),
    copy: {
      de: {
        title: 'Lokale Datenleckliste importieren',
        filters: [{ name: 'SHA-1-Hashliste', extensions: ['txt'] }],
      },
      en: {
        title: 'Import local breach list',
        filters: [{ name: 'SHA-1 hash list', extensions: ['txt'] }],
      },
    },
  },
];

describe('VaultaController: Dialoge und Hinweise in der Sprache des Augenblicks (ADR 0013)', () => {
  it('beschriftet jeden Dateidialog beim Öffnen, die Dateiendungen bleiben', async () => {
    const harness = await createUnlockedProfile();
    for (const language of ['en', 'de'] as const) {
      setLanguage(language);
      for (const dialog of DIALOGS) {
        const show = dialog.kind === 'open' ? dialogMock.showOpenDialog : dialogMock.showSaveDialog;
        show.mockClear();
        show.mockResolvedValueOnce(
          dialog.kind === 'open'
            ? { canceled: true, filePaths: [] }
            : { canceled: true, filePath: '' },
        );

        await expect(dialog.open(harness), `${dialog.name} (${language})`).resolves.toBeOneOf([
          null,
          false,
        ]);

        const options = show.mock.lastCall?.[1] as OpenDialogOptions & SaveDialogOptions;
        const expected = dialog.copy[language];
        expect(options.title, `${dialog.name} (${language})`).toBe(expected.title);
        expect(options.filters, `${dialog.name} (${language})`).toEqual(expected.filters);
        if (expected.defaultPath instanceof RegExp)
          expect(options.defaultPath).toMatch(expected.defaultPath);
        else expect(options.defaultPath).toBe(expected.defaultPath);
      }
    }
  });

  it('beschriftet den Export eines Anhangs beim Öffnen, der Dateiname bleibt', async () => {
    const harness = await createUnlockedProfile();
    const source = path.join(harness.root, 'synthetisch.txt');
    await writeFile(source, 'Synthetischer Anhang');
    dialogMock.showOpenDialog.mockResolvedValueOnce({ canceled: false, filePaths: [source] });
    const attachment = await harness.controller.addAttachment({
      vaultId: harness.vaultId,
      entryId: harness.entryId,
    });
    if (attachment === null) throw new Error('Der Anhang fehlt.');
    const exportTitle = async (): Promise<SaveDialogOptions> => {
      dialogMock.showSaveDialog.mockResolvedValueOnce({ canceled: true, filePath: '' });
      await expect(
        harness.controller.exportAttachment({
          vaultId: harness.vaultId,
          entryId: harness.entryId,
          attachmentId: attachment.id,
        }),
      ).resolves.toBe(false);
      return dialogMock.showSaveDialog.mock.lastCall?.[1] as SaveDialogOptions;
    };

    setLanguage('en');
    expect(await exportTitle()).toEqual({
      title: 'Decrypt and export attachment',
      defaultPath: 'synthetisch.txt',
    });
    setLanguage('de');
    expect(await exportTitle()).toEqual({
      title: 'Anhang entschlüsselt exportieren',
      defaultPath: 'synthetisch.txt',
    });
  });

  it('fragt vor dem Wiederherstellen in der aktuellen Sprache, Knöpfe und Abbruch bleiben gleich', async () => {
    const harness = await createUnlockedProfile();
    const backups = Reflect.get(harness.controller, 'backups') as {
      inspectBackup(): Promise<unknown>;
    };
    vi.spyOn(backups, 'inspectBackup').mockResolvedValue(undefined);
    const restore = async (): Promise<MessageBoxOptions> => {
      dialogMock.showOpenDialog.mockResolvedValueOnce({
        canceled: false,
        filePaths: [path.join(harness.root, 'synthetisch.vaulta-backup')],
      });
      dialogMock.showMessageBox.mockResolvedValueOnce({ response: 0, checkboxChecked: false });
      await expect(
        harness.controller.restoreBackup({
          credential: { type: 'master', value: MASTER_PASSWORD },
        }),
      ).resolves.toBeNull();
      return dialogMock.showMessageBox.mock.lastCall?.[1] as MessageBoxOptions;
    };

    setLanguage('en');
    expect(await restore()).toEqual({
      type: 'warning',
      title: 'Replace local data?',
      message: 'The verified backup completely replaces the current local Kryptris profile.',
      detail:
        'This cannot be undone. Kryptris checks integrity and access keys before the replacement.',
      buttons: ['Cancel', 'Restore'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
    setLanguage('de');
    expect(await restore()).toEqual({
      type: 'warning',
      title: 'Lokale Daten ersetzen?',
      message: 'Das geprüfte Backup ersetzt das aktuelle lokale Kryptris-Profil vollständig.',
      detail:
        'Dieser Vorgang kann nicht rückgängig gemacht werden. Kryptris prüft Integrität und Zugangsschlüssel vor dem Austausch.',
      buttons: ['Abbrechen', 'Wiederherstellen'],
      defaultId: 0,
      cancelId: 0,
      noLink: true,
    });
  });

  it('formuliert Hinweise aus dem Hintergrund beim Melden, mit echter Mehrzahl', async () => {
    const harness = await createUnlockedProfile();
    const warn = (run: () => void): BackgroundWarningEvent => {
      harness.warnings.mockClear();
      (
        Reflect.get(harness.controller, 'backgroundWarnings') as { resetSession(): void }
      ).resetSession();
      run();
      return harness.warnings.mock.lastCall?.[0] as BackgroundWarningEvent;
    };
    const missing = (count: number) =>
      warn(() => {
        Reflect.set(harness.controller, 'missingAttachmentsAfterRestore', count);
        (
          Reflect.get(harness.controller, 'reportMissingAttachmentsAfterRestore') as () => void
        ).call(harness.controller);
      }).message;

    setLanguage('en');
    expect(missing(1)).toBe(
      'After the restore, 1 attachment is missing. The entries are complete; the attachment cannot be opened.',
    );
    expect(missing(3)).toBe(
      'After the restore, 3 attachments are missing. The entries are complete; the attachments cannot be opened.',
    );
    expect(
      warn(() => {
        Reflect.set(harness.controller, 'derivationInProcessNoticed', false);
        (Reflect.get(harness.controller, 'reportDerivationInProcess') as () => void).call(
          harness.controller,
        );
      }),
    ).toEqual({
      message:
        'Key derivation is running in the main process this time. The window may not respond for a moment.',
      action: 'Reinstall Kryptris if this notice appears repeatedly.',
    });

    setLanguage('de');
    expect(missing(1)).toBe(
      'Nach der Wiederherstellung fehlt 1 Anhang. Die Einträge sind vollständig; der Anhang lässt sich nicht öffnen.',
    );
    expect(missing(3)).toBe(
      'Nach der Wiederherstellung fehlen 3 Anhänge. Die Einträge sind vollständig; die Anhänge lassen sich nicht öffnen.',
    );
  });
});

interface Harness {
  readonly root: string;
  readonly controller: VaultaController;
  readonly vaultId: string;
  readonly entryId: string;
  readonly warnings: ReturnType<typeof vi.fn<(warning: BackgroundWarningEvent) => void>>;
}

async function createUnlockedProfile(): Promise<Harness> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-desktop-language-'));
  roots.push(root);
  const warnings = vi.fn<(warning: BackgroundWarningEvent) => void>();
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
    onBackgroundWarning: warnings,
  });
  controllers.push(controller);
  await controller.initialize();
  const pending = await controller.beginSetup({
    masterPassword: MASTER_PASSWORD,
    enableRecovery: false,
    vaultName: 'Synthetischer Tresor',
  });
  const state = await controller.completeSetup({ pendingId: pending.pendingId, confirmation: {} });
  const vaultId = state.activeVaultId;
  if (vaultId === null) throw new Error('Die Einrichtung hat keinen aktiven Tresor geliefert.');
  const entry = await controller.createEntry({
    vaultId,
    entry: {
      title: 'Synthetischer Eintrag',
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
    },
  });
  return { root, controller, vaultId, entryId: entry.id, warnings };
}
