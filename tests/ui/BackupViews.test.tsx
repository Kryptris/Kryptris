// @vitest-environment jsdom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BackupView } from '../../src/renderer/components/BackupAuditViews';
import { ExportView, VaultPackageExportPanel } from '../../src/renderer/components/TransferViews';
import { useManualBackup } from '../../src/renderer/hooks/useManualBackup';
import type { VaultaApi } from '../../src/shared/ipc';
import type {
  AppState,
  BackupCreateResult,
  BackupHealthSnapshot,
  LocalJobProgressEvent,
} from '../../src/shared/models';
import { DEFAULT_SETTINGS } from '../../src/shared/models';

const healthSnapshot: BackupHealthSnapshot = {
  targetReachable: true,
  sameDriveWarning: true,
  backupCount: 8,
  unreadableBackupCount: 1,
  totalSize: 4096,
  generations: { daily: 3, weekly: 2, monthly: 1 },
  latestBackup: {
    createdAt: '2026-08-09T10:00:00.000Z',
    size: 1024,
    vaultCount: 2,
    attachmentCount: 4,
    automatic: false,
  },
  lastSuccessfulBackupAt: '2026-08-09T10:00:00.000Z',
  lastFailure: { occurredAt: '2026-08-08T10:00:00.000Z', code: 'UNSAFE_PATH' },
  lastSemanticVerificationAt: '2026-08-09T10:05:00.000Z',
};

const state: AppState = {
  hasProfile: true,
  locked: false,
  activeVaultId: 'vault-1',
  vaults: [
    {
      id: 'vault-1',
      name: 'Privat',
      color: '#25d2c8',
      entryCount: 0,
      deletedCount: 0,
      updatedAt: '2026-08-09T10:00:00.000Z',
    },
  ],
  factorStatus: { totpEnabled: false, securityKeys: [], recoveryEnabled: true },
  settings: DEFAULT_SETTINGS,
  autoLockAt: '2099-01-01T00:00:00.000Z',
  version: '1.0.0',
  platform: 'win32',
  trayAvailable: true,
};

interface TestApi {
  api: VaultaApi;
  getHealth: ReturnType<typeof vi.fn>;
  dryRun: ReturnType<typeof vi.fn>;
  restore: ReturnType<typeof vi.fn>;
  cancelJob: ReturnType<typeof vi.fn>;
  emitProgress: (event: LocalJobProgressEvent) => void;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((complete) => {
    resolve = complete;
  });
  return { promise, resolve };
}

function createApi(
  overrides: {
    dryRun?: ReturnType<typeof vi.fn>;
    create?: ReturnType<typeof vi.fn>;
    createSkipping?: ReturnType<typeof vi.fn> | undefined;
  } = {},
): TestApi {
  let progressListener: ((event: LocalJobProgressEvent) => void) | null = null;
  const getHealth = vi.fn(() => Promise.resolve(healthSnapshot));
  const dryRun = overrides.dryRun ?? vi.fn(() => Promise.resolve(null));
  const restore = vi.fn(() => Promise.resolve(null));
  const cancelJob = vi.fn(() => Promise.resolve(true));
  const api = {
    backup: {
      create: overrides.create ?? vi.fn(() => Promise.resolve(null)),
      createSkipping:
        overrides.createSkipping ??
        vi.fn(() => Promise.reject(new Error('Keine offene Rückfrage.'))),
      getHealth,
      dryRun,
      restore,
      chooseFolder: vi.fn(() => Promise.resolve(null)),
    },
    settings: { update: vi.fn(() => Promise.resolve(DEFAULT_SETTINGS)) },
    quality: { cancelJob },
    events: {
      onLocalJobProgress: vi.fn((listener: (event: LocalJobProgressEvent) => void) => {
        progressListener = listener;
        return vi.fn();
      }),
    },
  } as unknown as VaultaApi;
  return {
    api,
    getHealth,
    dryRun,
    restore,
    cancelJob,
    emitProgress: (event) => progressListener?.(event),
  };
}

beforeEach(() => {
  vi.stubGlobal('crypto', { randomUUID: vi.fn(() => 'backup-request-1') });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Backup-Sicherheitsstatus', () => {
  it('zeigt nur pfadfreie Statusdaten, Generationen und einen übersetzten Fehlercode', async () => {
    const testApi = createApi();
    window.vaulta = testApi.api;

    render(
      <BackupView
        state={state}
        notify={vi.fn()}
        onStateChange={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );

    expect(await screen.findByText('Backup-Ziel erreichbar')).toBeInTheDocument();
    expect(screen.getByText('Getrennten Speicherort verwenden')).toBeInTheDocument();
    expect(screen.getByText('Nicht alle Backups lesbar')).toBeInTheDocument();
    expect(screen.getByText('Tägliche Generationen')).toBeInTheDocument();
    expect(screen.getByText('Wöchentliche Generationen')).toBeInTheDocument();
    expect(screen.getByText('Monatliche Generationen')).toBeInTheDocument();
    expect(
      screen.getByText(/Das Backup-Ziel wurde aus Sicherheitsgründen abgelehnt/u),
    ).toBeInTheDocument();
    expect(screen.queryByText(/C:\\|\/Users\/|backup-secret/u)).not.toBeInTheDocument();
    expect(testApi.getHealth).toHaveBeenCalledWith({
      requestId: 'backup-request-1',
      refresh: false,
    });

    fireEvent.click(screen.getByRole('button', { name: 'Aktualisieren' }));
    await waitFor(() =>
      expect(testApi.getHealth).toHaveBeenLastCalledWith({
        requestId: 'backup-request-1',
        refresh: true,
      }),
    );
  });

  it('führt einen abbrechbaren Probelauf aus, ohne die Wiederherstellung aufzurufen', async () => {
    const dryRunDeferred = deferred<{
      profileId: string;
      createdAt: string;
      fileCount: number;
      vaultCount: number;
      attachmentCount: number;
      automatic: boolean;
      verifiedAt: string;
      semanticallyVerified: true;
      missingAttachments: number;
    } | null>();
    const dryRun = vi.fn(() => dryRunDeferred.promise);
    const testApi = createApi({ dryRun });
    window.vaulta = testApi.api;

    render(
      <BackupView
        state={state}
        notify={vi.fn()}
        onStateChange={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );
    await screen.findByText('Backup-Ziel erreichbar');

    fireEvent.click(screen.getByRole('button', { name: 'Probelauf starten' }));
    const dialog = screen.getByRole('dialog', { name: 'Verschlüsseltes Backup probeweise prüfen' });
    fireEvent.change(
      within(dialog).getByLabelText('Master-Passwort des Backups für den Probelauf'),
      {
        target: { value: 'Synthetisches-Testpasswort-123!' },
      },
    );
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Backup auswählen und probeweise prüfen' }),
    );

    await waitFor(() =>
      expect(dryRun).toHaveBeenCalledWith({
        requestId: 'backup-request-1',
        credential: { type: 'master', value: 'Synthetisches-Testpasswort-123!' },
      }),
    );
    testApi.emitProgress({
      requestId: 'backup-request-1',
      job: 'backup-dry-run',
      phase: 'semantisch-pruefen',
      completed: 1,
      total: 2,
    });
    await waitFor(() =>
      expect(
        within(dialog).getByRole('progressbar', {
          name: /Profil, Tresore, Anhänge und Protokoll werden geprüft/u,
        }),
      ).toHaveAttribute('aria-valuetext', '1 von 2 Schritten abgeschlossen'),
    );

    fireEvent.click(within(dialog).getByRole('button', { name: 'Probelauf abbrechen' }));
    await waitFor(() =>
      expect(testApi.cancelJob).toHaveBeenCalledWith({ requestId: 'backup-request-1' }),
    );
    expect(testApi.restore).not.toHaveBeenCalled();

    dryRunDeferred.resolve({
      profileId: 'synthetisches-profil',
      createdAt: '2026-08-09T10:00:00.000Z',
      fileCount: 4,
      vaultCount: 2,
      attachmentCount: 4,
      automatic: false,
      verifiedAt: '2026-08-09T10:05:00.000Z',
      semanticallyVerified: true,
      missingAttachments: 0,
    });
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Verschlüsseltes Backup probeweise prüfen' }),
      ).not.toBeInTheDocument(),
    );
    expect(testApi.restore).not.toHaveBeenCalled();
  });

  it('prüft einen Probelauf auch mit Wiederherstellungsschlüssel, ohne ein neues Passwort anzufordern', async () => {
    const dryRun = vi.fn(() => Promise.resolve(null));
    const testApi = createApi({ dryRun });
    window.vaulta = testApi.api;

    render(
      <BackupView
        state={state}
        notify={vi.fn()}
        onStateChange={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );
    await screen.findByText('Backup-Ziel erreichbar');
    fireEvent.click(screen.getByRole('button', { name: 'Probelauf starten' }));
    const dialog = screen.getByRole('dialog', { name: 'Verschlüsseltes Backup probeweise prüfen' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Wiederherstellungsschlüssel' }));

    expect(within(dialog).queryByLabelText('Neues Master-Passwort')).not.toBeInTheDocument();
    fireEvent.change(within(dialog).getByLabelText('Wiederherstellungsschlüssel'), {
      target: { value: 'SYNTHETISCHER-RECOVERY-SCHLUESSEL' },
    });
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Backup auswählen und probeweise prüfen' }),
    );

    await waitFor(() =>
      expect(dryRun).toHaveBeenCalledWith({
        requestId: 'backup-request-1',
        credential: { type: 'recovery', value: 'SYNTHETISCHER-RECOVERY-SCHLUESSEL' },
      }),
    );
    expect(testApi.restore).not.toHaveBeenCalled();
  });

  it('nennt nach dem Probelauf die Zahl der beim Erstellen übersprungenen Anhänge', async () => {
    const dryRun = vi.fn(() =>
      Promise.resolve({
        profileId: 'synthetisches-profil',
        createdAt: '2026-08-09T10:00:00.000Z',
        fileCount: 4,
        vaultCount: 2,
        attachmentCount: 1,
        automatic: false,
        verifiedAt: '2026-08-09T10:05:00.000Z',
        semanticallyVerified: true,
        missingAttachments: 2,
      }),
    );
    const testApi = createApi({ dryRun });
    window.vaulta = testApi.api;
    const notify = vi.fn();

    render(
      <BackupView state={state} notify={notify} onStateChange={vi.fn()} onOpenSettings={vi.fn()} />,
    );
    await screen.findByText('Backup-Ziel erreichbar');
    fireEvent.click(screen.getByRole('button', { name: 'Probelauf starten' }));
    const dialog = screen.getByRole('dialog', { name: 'Verschlüsseltes Backup probeweise prüfen' });
    fireEvent.change(
      within(dialog).getByLabelText('Master-Passwort des Backups für den Probelauf'),
      { target: { value: 'Synthetisches-Backup-Passwort' } },
    );
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Backup auswählen und probeweise prüfen' }),
    );

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith(
        'warning',
        'Backup probeweise geprüft',
        'Probelauf bestanden – 2 Anhänge fehlen in diesem Backup (beim Erstellen übersprungen).',
      ),
    );
  });
});

const BACKUP_INFO = {
  path: 'D:\\Backup\\kryptris.vaulta-backup',
  createdAt: '2026-08-09T10:00:00.000Z',
  size: 2048,
  vaultCount: 2,
  attachmentCount: 3,
  automatic: false,
};

const QUESTION = {
  status: 'needs-confirmation' as const,
  token: '2f1b6c1e-8d4f-4b1a-9c55-6e0f9b8a7c21',
  items: [
    {
      kind: 'damaged' as const,
      vaultName: 'Arbeit',
      entryTitle: 'Dienstlicher Zugang',
      fileName: 'anhang.txt',
    },
    { kind: 'missing' as const, vaultName: 'Privat', entryTitle: null, fileName: null },
  ],
};

describe('Backup ohne unbrauchbare Anhänge', () => {
  function renderBackupView(
    create: ReturnType<typeof vi.fn>,
    createSkipping?: ReturnType<typeof vi.fn>,
  ) {
    const testApi = createApi({ create, createSkipping });
    window.vaulta = testApi.api;
    const notify = vi.fn();
    render(
      <BackupView state={state} notify={notify} onStateChange={vi.fn()} onOpenSettings={vi.fn()} />,
    );
    return { notify };
  }

  it('fragt im Fenster nach, fokussiert Abbrechen und schreibt nach Escape nichts', async () => {
    const create = vi.fn(() => Promise.resolve(QUESTION));
    const createSkipping = vi.fn(() => Promise.resolve({ ...BACKUP_INFO, skippedAttachments: [] }));
    const { notify } = renderBackupView(create, createSkipping);
    await screen.findByText('Backup-Ziel erreichbar');

    const start = screen.getByRole('button', { name: 'Backup jetzt erstellen' });
    act(() => start.focus());
    fireEvent.click(start);
    const dialog = await screen.findByRole('dialog', {
      name: 'Backup ohne unbrauchbare Anhänge erstellen?',
    });

    expect(
      within(dialog).getByText(
        '• anhang.txt – „Dienstlicher Zugang“ im Tresor „Arbeit“ (beschädigt)',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('• Ein Anhang im Tresor „Privat“ (fehlt)')).toBeInTheDocument();
    expect(
      within(dialog).getByText(
        'Alle anderen Daten werden gesichert. Ohne Bestätigung wird nichts geschrieben.',
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toHaveFocus(),
    );

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // The busy button that asked gets the focus back once it can take it again.
    await waitFor(() => expect(start).toHaveFocus());
    expect(createSkipping).not.toHaveBeenCalled();
    expect(notify).not.toHaveBeenCalledWith('success', expect.anything(), expect.anything());
    expect(screen.queryByText('Letztes Backup dieser Sitzung')).not.toBeInTheDocument();
  });

  it('sichert nach Zustimmung ohne die Anhänge und nennt sie nur im Fenster', async () => {
    const create = vi.fn(() => Promise.resolve(QUESTION));
    const createSkipping = vi.fn(() =>
      Promise.resolve({ ...BACKUP_INFO, skippedAttachments: QUESTION.items }),
    );
    const { notify } = renderBackupView(create, createSkipping);
    await screen.findByText('Backup-Ziel erreichbar');

    const start = screen.getByRole('button', { name: 'Backup jetzt erstellen' });
    act(() => start.focus());
    fireEvent.click(start);
    const dialog = await screen.findByRole('dialog', {
      name: 'Backup ohne unbrauchbare Anhänge erstellen?',
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ohne diese Anhänge sichern' }));

    const result = await screen.findByText('Backup erstellt. Nicht enthalten:');
    await waitFor(() => expect(start).toHaveFocus());
    expect(createSkipping).toHaveBeenCalledWith({ token: QUESTION.token });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const notice = result.closest('.notice') as HTMLElement;
    expect(notice).toHaveTextContent(
      'anhang.txt – „Dienstlicher Zugang“ im Tresor „Arbeit“ (beschädigt)',
    );
    expect(notice).toHaveTextContent('Ein Anhang im Tresor „Privat“ (fehlt)');
    expect(notify).toHaveBeenCalledWith(
      'warning',
      'Verschlüsseltes Backup erstellt',
      '2 Anhänge sind nicht enthalten.',
    );
    expect(JSON.stringify(notify.mock.calls)).not.toContain('Dienstlicher Zugang');
    expect(JSON.stringify(notify.mock.calls)).not.toContain('anhang.txt');
  });

  it('gibt den Fokus zurück, auch wenn vor dem Besetztzustand noch einmal gerendert wird', async () => {
    function Harness({
      busy,
      create,
    }: {
      busy: boolean;
      create: () => Promise<BackupCreateResult | null>;
    }) {
      const manualBackup = useManualBackup();
      return (
        <>
          <button type="button" disabled={busy} onClick={() => void manualBackup.run(create)}>
            Sichern
          </button>
          {manualBackup.dialog}
        </>
      );
    }
    const create = vi.fn(() => Promise.resolve(QUESTION));
    const createSkipping = vi.fn(() =>
      Promise.resolve({ ...BACKUP_INFO, skippedAttachments: QUESTION.items }),
    );
    window.vaulta = createApi({ create, createSkipping }).api;
    const { rerender } = render(<Harness busy={false} create={create} />);

    const start = screen.getByRole('button', { name: 'Sichern' });
    act(() => start.focus());
    fireEvent.click(start);
    // A render between the click and the busy button, as when the effects of an earlier render
    // were still pending at the click; the opener must survive it.
    rerender(<Harness busy={false} create={create} />);
    rerender(<Harness busy create={create} />);
    const dialog = await screen.findByRole('dialog', {
      name: 'Backup ohne unbrauchbare Anhänge erstellen?',
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ohne diese Anhänge sichern' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(createSkipping).toHaveBeenCalledWith({ token: QUESTION.token });

    rerender(<Harness busy={false} create={create} />);
    await waitFor(() => expect(start).toHaveFocus());
  });

  it('fragt erneut, wenn beim Schreiben ein weiterer Anhang unbrauchbar wurde', async () => {
    const create = vi.fn(() => Promise.resolve(QUESTION));
    const second = {
      ...QUESTION,
      token: '7a0c1d2e-3f4b-4c5d-8e6f-9a0b1c2d3e4f',
      items: [
        ...QUESTION.items,
        { kind: 'missing' as const, vaultName: 'Arbeit', entryTitle: 'Neu', fileName: 'neu.pdf' },
      ],
    };
    const createSkipping = vi
      .fn()
      .mockResolvedValueOnce(second)
      .mockResolvedValueOnce({ ...BACKUP_INFO, skippedAttachments: second.items });
    renderBackupView(create, createSkipping);
    await screen.findByText('Backup-Ziel erreichbar');

    fireEvent.click(screen.getByRole('button', { name: 'Backup jetzt erstellen' }));
    fireEvent.click(
      within(
        await screen.findByRole('dialog', { name: 'Backup ohne unbrauchbare Anhänge erstellen?' }),
      ).getByRole('button', { name: 'Ohne diese Anhänge sichern' }),
    );

    expect(
      await screen.findByText('• neu.pdf – „Neu“ im Tresor „Arbeit“ (fehlt)'),
    ).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ohne diese Anhänge sichern' }));
    expect(await screen.findByText('Backup erstellt. Nicht enthalten:')).toBeInTheDocument();
    expect(createSkipping).toHaveBeenNthCalledWith(2, { token: second.token });
  });

  it('stellt beim Export im Kryptris-Format dieselbe Frage und exportiert nichts im Klartext', async () => {
    const create = vi.fn(() => Promise.resolve(QUESTION));
    const createSkipping = vi.fn(() =>
      Promise.resolve({ ...BACKUP_INFO, skippedAttachments: QUESTION.items }),
    );
    const exportData = vi.fn(() => Promise.resolve(null));
    window.vaulta = {
      backup: { create, createSkipping },
      transfer: { export: exportData },
      vaultPackages: {},
    } as unknown as VaultaApi;
    const notify = vi.fn();
    render(<ExportView state={state} notify={notify} />);

    fireEvent.click(screen.getByRole('button', { name: 'Exportziel wählen' }));
    let dialog = await screen.findByRole('dialog', {
      name: 'Backup ohne unbrauchbare Anhänge erstellen?',
    });
    await waitFor(() =>
      expect(within(dialog).getByRole('button', { name: 'Abbrechen' })).toHaveFocus(),
    );
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(createSkipping).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Exportziel wählen' }));
    dialog = await screen.findByRole('dialog', {
      name: 'Backup ohne unbrauchbare Anhänge erstellen?',
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ohne diese Anhänge sichern' }));

    expect(await screen.findByText('Backup erstellt. Nicht enthalten:')).toBeInTheDocument();
    expect(create).toHaveBeenCalledWith({ automatic: false });
    expect(createSkipping).toHaveBeenCalledWith({ token: QUESTION.token });
    expect(exportData).not.toHaveBeenCalled();
    expect(notify).toHaveBeenCalledWith(
      'warning',
      'Verschlüsseltes Backup exportiert',
      `${BACKUP_INFO.path} – 2 Anhänge sind nicht enthalten.`,
    );
  });
});

describe('Export und Tresor-Paket: die Hauptaktion steht oben', () => {
  const precedes = (first: Element, second: Element) =>
    Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);

  it('setzt „Exportziel wählen“ vor die Formatwahl und sendet damit das Formular', async () => {
    const exportData = vi.fn(() => Promise.resolve(null));
    window.vaulta = { transfer: { export: exportData } } as unknown as VaultaApi;
    render(<ExportView state={state} notify={vi.fn()} />);

    const submit = screen.getByRole('button', { name: 'Exportziel wählen' });
    expect(precedes(submit, screen.getByRole('heading', { name: 'Format' }))).toBe(true);
    // Klartext stays behind every confirmation, wherever the button sits.
    fireEvent.click(screen.getByRole('button', { name: /^JSON/u }));
    expect(submit).toBeDisabled();
    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Ich verstehe, dass die Datei unverschlüsselt ist.' }),
    );
    fireEvent.change(screen.getByLabelText('Zur Bestätigung EXPORTIEREN eingeben'), {
      target: { value: 'EXPORTIEREN' },
    });
    fireEvent.change(screen.getByLabelText('Master-Passwort'), {
      target: { value: 'nur-ein-testwert' },
    });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() =>
      expect(exportData).toHaveBeenCalledWith(
        expect.objectContaining({ format: 'json', confirmation: 'EXPORTIEREN' }),
      ),
    );
  });

  it('setzt „Paketexportziel wählen“ vor die Felder des Pakets', async () => {
    const exportVaultPackage = vi.fn(() => Promise.resolve(null));
    window.vaulta = { transfer: { exportVaultPackage } } as unknown as VaultaApi;
    render(<VaultPackageExportPanel state={state} notify={vi.fn()} />);

    const submit = screen.getByRole('button', { name: 'Paketexportziel wählen' });
    expect(precedes(submit, screen.getByRole('combobox', { name: 'Tresor' }))).toBe(true);
    expect(submit).toBeDisabled();
    const [password, repeat] = screen.getAllByLabelText(/^Exportpasswort/u);
    fireEvent.change(password!, { target: { value: 'nur-ein-testwert' } });
    fireEvent.change(repeat!, { target: { value: 'nur-ein-testwert' } });
    fireEvent.click(submit);
    await waitFor(() =>
      expect(exportVaultPackage).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        exportPassword: 'nur-ein-testwert',
        includeAttachments: true,
      }),
    );
  });
});
