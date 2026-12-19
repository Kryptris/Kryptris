import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import type * as PasswordStrengthModule from '../../src/main/services/password-strength';
import type * as ProfileServiceModule from '../../src/main/services/profile-service';

const strength = vi.hoisted(() => ({ cleared: 0 }));

vi.mock('electron', () => ({
  clipboard: { writeText: vi.fn(), readText: vi.fn(() => ''), clear: vi.fn() },
  desktopCapturer: { getSources: vi.fn(() => Promise.resolve([])) },
  dialog: { showMessageBox: vi.fn(), showOpenDialog: vi.fn(), showSaveDialog: vi.fn() },
  nativeImage: { createFromPath: vi.fn() },
}));

vi.mock('../../src/main/services/password-strength', async (importOriginal) => {
  const original = await importOriginal<typeof PasswordStrengthModule>();
  return {
    ...original,
    clearPasswordStrengthMemo: () => {
      strength.cleared += 1;
      original.clearPasswordStrengthMemo();
    },
  };
});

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

import { evaluatePassword } from '../../src/main/services/password-strength';
import { VaultaController } from '../../src/main/vaulta-controller';
import { setLanguage } from '../../src/shared/i18n';
import type { EntryInput, EntryListQuery } from '../../src/shared/models';

const roots: string[] = [];
const controllers: VaultaController[] = [];

afterEach(async () => {
  setLanguage('de');
  for (const controller of controllers.splice(0)) controller.dispose();
  await Promise.all(roots.splice(0).map((root) => rm(root, { recursive: true, force: true })));
});

describe('VaultaController: Wechsel der Sprache (ADR 0013)', () => {
  it('verwirft die Anzeigetexte aus Caches und Merkliste und sendet den Zustand', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-language-'));
    roots.push(root);
    const onStateChanged = vi.fn();
    const controller = new VaultaController({
      rootDir: path.join(root, 'data'),
      version: 'test',
      getWindow: () => null,
      getOrigin: () => 'https://kryptris.invalid',
      onStateChanged,
      onLocked: vi.fn(),
      onClipboardCleared: vi.fn(),
      onBackgroundWarning: vi.fn(),
    });
    controllers.push(controller);
    const entryViews = Reflect.get(controller, 'entryViews') as { clearCaches(): void };
    const localJobs = Reflect.get(controller, 'localJobs') as { discardResults(): void };
    const clearCaches = vi.spyOn(entryViews, 'clearCaches');
    const discardResults = vi.spyOn(localJobs, 'discardResults');
    const clearedBefore = strength.cleared;

    // Locked and without a profile: a switch on the very first screen.
    const state = await controller.onLanguageChanged();

    expect(state).toMatchObject({ hasProfile: false, locked: true });
    expect(onStateChanged).toHaveBeenCalledExactlyOnceWith(state);
    expect(clearCaches).toHaveBeenCalledOnce();
    expect(discardResults).toHaveBeenCalledExactlyOnceWith();
    expect(strength.cleared).toBe(clearedBefore + 1);
  });

  it('benennt den Anhangsordner eines Klartextexports in der Sprache beim Export', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-language-'));
    roots.push(root);
    const controller = new VaultaController({
      rootDir: path.join(root, 'data'),
      version: 'test',
      getWindow: () => null,
      getOrigin: () => 'https://kryptris.invalid',
      onStateChanged: vi.fn(),
      onLocked: vi.fn(),
      onClipboardCleared: vi.fn(),
      onBackgroundWarning: vi.fn(),
    });
    controllers.push(controller);
    const folder = (
      Reflect.get(controller, 'cleartextAttachmentFolder') as (file: string) => string
    ).bind(controller);
    const exportPath = path.join(root, 'Kryptris-Export.json');

    expect(folder(exportPath)).toMatch(/Kryptris-Export-Anhänge-[0-9a-f]{8}$/u);
    setLanguage('en');
    expect(folder(exportPath)).toMatch(/Kryptris-Export-Attachments-[0-9a-f]{8}$/u);
  });

  it('liefert nach einem Wechsel im entsperrten Zustand nur noch Texte der neuen Sprache', async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-language-'));
    roots.push(root);
    const controller = new VaultaController({
      rootDir: path.join(root, 'data'),
      version: 'test',
      getWindow: () =>
        ({
          isDestroyed: () => false,
          setContentProtection: vi.fn(),
          webContents: { send: vi.fn() },
        }) as never,
      getOrigin: () => 'https://kryptris.invalid',
      onStateChanged: vi.fn(),
      onLocked: vi.fn(),
      onClipboardCleared: vi.fn(),
      onBackgroundWarning: vi.fn(),
    });
    controllers.push(controller);
    await controller.initialize();
    const pending = await controller.beginSetup({
      masterPassword: 'Synthetisches-Sprachwechsel-Masterpasswort!123',
      enableRecovery: false,
      vaultName: 'Privat',
    });
    const state = await controller.completeSetup({
      pendingId: pending.pendingId,
      confirmation: {},
    });
    const vaultId = state.activeVaultId;
    if (vaultId === null) throw new Error('Die Einrichtung hat keinen aktiven Tresor geliefert.');
    const login = await controller.createEntry({ vaultId, entry: weakLogin() });
    await controller.createEntry({ vaultId, entry: secureNote() });
    const query: EntryListQuery = {
      vaultId,
      search: '',
      view: 'all',
      types: [],
      tags: [],
      folderId: null,
      security: [],
    };
    const shown = async () => {
      const [entries, detail, report, audit] = await Promise.all([
        controller.listEntries(query),
        controller.getEntryDetail({ vaultId, entryId: login.id }),
        controller.scanSecurity(vaultId),
        controller.listAudit(),
      ]);
      return {
        subtitles: entries.map((entry) => entry.subtitle).sort(),
        labels: detail.fields.map((field) => field.label),
        findings: report.findings.map((finding) => [finding.title, finding.recommendation]),
        audit: [...new Set(audit.map((event) => event.summary))].sort(),
        // The rating is remembered for the session; a switch must not serve the old language.
        strength: evaluatePassword('passwort', ['Schwacher Zugang']),
      };
    };
    const german = {
      subtitles: ['Sichere Notiz', 'synthetisch@example.invalid'],
      labels: ['Benutzername', 'Passwort', 'Webseite'],
      findings: [
        [
          'Schwaches Passwort',
          'Ersetze es durch ein langes, einzigartiges Passwort oder eine Passphrase.',
        ],
        [
          'Kein lokal bestätigter Zwei-Faktor-Schutz',
          'Prüfe den Anbieter und markiere den lokalen Zwei-Faktor-Status im Eintrag.',
        ],
      ],
      audit: ['Eintrag erstellt', 'Lokales Profil erstellt', 'Tresor erstellt'],
      strength: { score: 1, label: 'Schwach', crackTime: 'weniger als eine Sekunde' },
    };
    // Fetched once in German first, so the caches hold German text.
    expect(await shown()).toEqual(german);

    setLanguage('en');
    await controller.onLanguageChanged();

    expect(await shown()).toEqual({
      subtitles: ['Secure note', 'synthetisch@example.invalid'],
      labels: ['Username', 'Password', 'Website'],
      findings: [
        ['Weak password', 'Replace it with a long, unique password or a passphrase.'],
        [
          'No locally confirmed two-factor protection',
          'Check your account at the provider and mark the local two-factor status in the entry.',
        ],
      ],
      audit: ['Entry created', 'Local profile created', 'Vault created'],
      strength: { score: 1, label: 'Weak', crackTime: 'less than a second' },
    });
    // The activity log itself keeps the German canonical text (ADR 0013).
    const stored = await (
      Reflect.get(controller, 'audit') as {
        readDocument(): Promise<{ events: { summary: string }[] }>;
      }
    ).readDocument();
    expect([...new Set(stored.events.map((event) => event.summary))].sort()).toEqual(german.audit);

    setLanguage('de');
    await controller.onLanguageChanged();
    expect(await shown()).toEqual(german);
  });
});

function weakLogin(): EntryInput {
  return {
    title: 'Schwacher Zugang',
    folderId: null,
    tags: [],
    favorite: false,
    note: '',
    customFields: [],
    data: {
      type: 'credential',
      value: {
        username: 'synthetisch@example.invalid',
        password: 'passwort',
        websites: ['https://example.invalid'],
        appNames: [],
      },
    },
  };
}

function secureNote(): EntryInput {
  return {
    title: 'Notiz',
    folderId: null,
    tags: [],
    favorite: false,
    note: '',
    customFields: [],
    data: { type: 'secure-note', value: { markdown: 'Synthetischer Inhalt' } },
  };
}
