// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/unbound-method */

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { App } from '../../src/renderer/App';
import { EntryEditor } from '../../src/renderer/components/EntryEditor';
import {
  BATCH_BAR_INSET,
  ENTRY_ROW_HEIGHT,
  EntryList,
} from '../../src/renderer/components/EntryList';
import { ErrorBoundary } from '../../src/renderer/components/ErrorBoundary';
import { SavedViewManager, TagManager } from '../../src/renderer/components/ProductivityViews';
import { TemplatesView } from '../../src/renderer/components/ReportsTemplatesViews';
import { SecretGenerator } from '../../src/renderer/components/SecretGenerator';
import { SettingsView } from '../../src/renderer/components/SettingsView';
import { Sidebar } from '../../src/renderer/components/Sidebar';
import { ImportView } from '../../src/renderer/components/TransferViews';
import { useToasts, useVaultaState } from '../../src/renderer/hooks/useVaulta';
import { createEmptyEntry, formatDate, newCustomField } from '../../src/renderer/utils';
import { useVaultData } from '../../src/renderer/hooks/useVaultData';
import {
  chooseDetailAction,
  chooseView,
  expectSecurityBadge,
  expectViewCount,
  goTo,
  manageInList,
  openEditorSection,
  openFilters,
  openSecurity,
  openSettings,
  openTool,
  savedViewNames,
  setTypes,
  trashFromDetail,
} from './helpers/navigation';
import {
  createApi,
  countBridgeCalls,
  deferred,
  entryDetail,
  entrySummary,
  EXISTING_PROFILE_SETTINGS,
  main,
  mainError,
  SECURITY_CENTER_CARD_IDS,
  unlockedState,
} from './helpers/api';
import { IPC_CHANNELS, type VaultaApi } from '../../src/shared/ipc';
import { IPC_REQUEST_SCHEMAS } from '../../src/shared/schemas';
import {
  type AppState,
  type AttachmentMetadata,
  type EntryDetail,
  type EntryListQuery,
  type EntrySummary,
  type Folder,
  type ImportMapping,
  type ImportPreview,
  type SavedView,
  type DuplicateScanDto,
  type SecurityCenterAction,
  type SecurityCenterCardId,
  type SecurityReport,
  type UnlockResult,
  type VaultEntry,
  type VaultSummary,
  type VaultaSettings,
} from '../../src/shared/models';

beforeEach(() => {
  vi.stubGlobal('crypto', { randomUUID: () => 'generated-id' });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Records the elements scrolled into view (as `this`); jsdom does not scroll. */
function scrollIntoViewSpy() {
  const spy = vi.fn();
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: spy });
  onTestFinished(() => {
    if (original) Object.defineProperty(Element.prototype, 'scrollIntoView', original);
    else Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  });
  return spy;
}

describe('Vaulta Renderer', () => {
  it('zeigt bei einem neuen Profil die sichere Ersteinrichtung', async () => {
    const state: AppState = {
      ...unlockedState,
      hasProfile: false,
      locked: true,
      activeVaultId: null,
      vaults: [],
      settings: null,
    };
    window.vaulta = createApi(state);

    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Dein sicherer, lokaler Tresor' }),
    ).toBeInTheDocument();
    expect(screen.getByText(/keine Hintertür/i)).toBeInTheDocument();
    expect(
      screen.getByRole('checkbox', { name: /Wiederherstellungsschlüssel erzeugen/i }),
    ).toBeChecked();
    expect(screen.getByRole('button', { name: 'Backup wiederherstellen' })).toBeInTheDocument();
  });

  it('verwirft einen angezeigten Wiederherstellungsschlüssel beim Sperren', async () => {
    const state: AppState = {
      ...unlockedState,
      hasProfile: false,
      locked: true,
      activeVaultId: null,
      vaults: [],
      settings: null,
    };
    const api = createApi(state);
    vi.mocked(api.setup.begin).mockResolvedValue({
      pendingId: 'pending-recovery',
      recovery: {
        displayKey: 'AAAA-BBBB-CCCC',
        groups: ['AAAA', 'BBBB', 'CCCC'],
        confirmationIndexes: [0],
      },
    });
    window.vaulta = api;
    render(<App />);

    fireEvent.change(await screen.findByLabelText('Master-Passwort', { exact: true }), {
      target: { value: 'Sehr-langes-Master-Passwort!123' },
    });
    fireEvent.change(screen.getByLabelText('Master-Passwort wiederholen'), {
      target: { value: 'Sehr-langes-Master-Passwort!123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Profil sicher einrichten' }));

    expect(
      await screen.findByRole('heading', { name: 'Wiederherstellungsschlüssel sichern' }),
    ).toBeInTheDocument();
    expect(screen.getByText('AAAA')).toBeInTheDocument();
    // No eyebrow or icon tile on the one-time recovery step.
    expect(document.querySelector('.eyebrow, .auth-card__icon')).toBeNull();
    expect(screen.queryByText('Einmalige Anzeige')).toBeNull();

    act(() => {
      main(api).emit('onLocked');
    });

    expect(
      await screen.findByRole('heading', { name: 'Dein sicherer, lokaler Tresor' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('AAAA')).not.toBeInTheDocument();
  });

  it('stellt auf einem frischen System ein vollständiges Backup wieder her', async () => {
    const state: AppState = {
      ...unlockedState,
      hasProfile: false,
      locked: true,
      activeVaultId: null,
      vaults: [],
      settings: null,
    };
    const api = createApi(state);
    vi.mocked(api.backup.restore).mockResolvedValue({ ...unlockedState, locked: true });
    window.vaulta = api;
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Backup wiederherstellen' }));
    fireEvent.change(screen.getByLabelText('Master-Passwort des Backups'), {
      target: { value: 'Backup-Master-Passwort!123' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Backup auswählen und prüfen' }));

    await waitFor(() =>
      expect(api.backup.restore).toHaveBeenCalledWith({
        credential: { type: 'master', value: 'Backup-Master-Passwort!123' },
      }),
    );
  });

  it('entsperrt ausschließlich über die typisierte Vaulta-API', async () => {
    const lockedState = { ...unlockedState, locked: true };
    const api = createApi(lockedState);
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(lockedState)
      .mockResolvedValue(unlockedState);
    window.vaulta = api;

    render(<App />);

    const password = await screen.findByLabelText('Master-Passwort');
    // The lock screen carries no eyebrow, icon tile or offline slogan; the footer names the version.
    expect(document.querySelector('.eyebrow, .auth-card__icon')).toBeNull();
    expect(screen.queryByText(/offline/iu)).toBeNull();
    expect(document.querySelector('.auth-footer')?.textContent).toMatch(/^Version /u);
    fireEvent.change(password, { target: { value: 'sehr-langes-master-passwort' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kryptris entsperren' }));

    await waitFor(() =>
      expect(api.auth.unlock).toHaveBeenCalledWith({
        masterPassword: 'sehr-langes-master-passwort',
      }),
    );
    expect(await screen.findByLabelText('Tresor durchsuchen')).toBeInTheDocument();
  });

  it('fragt mit TOTP erst das Passwort und dann nur noch den Code ab', async () => {
    const lockedState = { ...unlockedState, locked: true };
    const api = createApi(lockedState);
    const pendingId = '2f1b6c1e-8d4f-4b1a-9c55-6e0f9b8a7c21';
    vi.mocked(api.auth.unlock).mockResolvedValue({ status: 'totp-required', pendingId });
    vi.mocked(api.auth.completeTotp).mockRejectedValueOnce(
      mainError('Ein gültiger TOTP-Code ist erforderlich.', null, 'AUTH_FACTOR_REQUIRED'),
    );
    window.vaulta = api;
    render(<App />);

    fireEvent.change(await screen.findByLabelText('Master-Passwort'), {
      target: { value: 'sehr-langes-master-passwort' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Kryptris entsperren' }));
    const code = await screen.findByLabelText('6- oder 8-stelliger TOTP-Code');
    expect(screen.getByRole('heading', { name: 'Zusätzlichen Code eingeben' })).toBeVisible();
    expect(screen.queryByLabelText('Master-Passwort')).toBeNull();

    fireEvent.change(code, { target: { value: '111 111' } });
    fireEvent.click(screen.getByRole('button', { name: 'Code bestätigen' }));
    expect(await screen.findByText('Ein gültiger TOTP-Code ist erforderlich.')).toBeVisible();
    // A wrong code keeps the code step; the field is empty for the next code.
    expect(screen.getByLabelText('6- oder 8-stelliger TOTP-Code')).toHaveValue('');

    vi.mocked(api.system.getState).mockResolvedValue(unlockedState);
    fireEvent.change(screen.getByLabelText('6- oder 8-stelliger TOTP-Code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Code bestätigen' }));

    expect(await screen.findByLabelText('Tresor durchsuchen')).toBeInTheDocument();
    expect(api.auth.completeTotp).toHaveBeenNthCalledWith(1, { pendingId, totpCode: '111111' });
    expect(api.auth.completeTotp).toHaveBeenNthCalledWith(2, { pendingId, totpCode: '123456' });
    // The password went to the main process once.
    expect(api.auth.unlock).toHaveBeenCalledTimes(1);
    expect(api.auth.unlock).toHaveBeenCalledWith({ masterPassword: 'sehr-langes-master-passwort' });
  });

  it('gibt die Codeabfrage beim Zurückgehen in Main frei', async () => {
    const lockedState = { ...unlockedState, locked: true };
    const api = createApi(lockedState);
    const pendingId = '2f1b6c1e-8d4f-4b1a-9c55-6e0f9b8a7c21';
    vi.mocked(api.auth.unlock).mockResolvedValue({ status: 'totp-required', pendingId });
    window.vaulta = api;
    render(<App />);

    fireEvent.change(await screen.findByLabelText('Master-Passwort'), {
      target: { value: 'sehr-langes-master-passwort' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Kryptris entsperren' }));
    await screen.findByLabelText('6- oder 8-stelliger TOTP-Code');
    fireEvent.click(screen.getByRole('button', { name: 'Zurück' }));

    expect(await screen.findByLabelText('Master-Passwort')).toHaveValue('');
    expect(api.auth.cancelTotp).toHaveBeenCalledTimes(1);
    expect(api.auth.cancelTotp).toHaveBeenCalledWith({ pendingId });
    expect(api.auth.completeTotp).not.toHaveBeenCalled();
  });

  it('führt nach einer abgelaufenen Codeabfrage zurück zum Master-Passwort', async () => {
    const lockedState = { ...unlockedState, locked: true };
    const api = createApi(lockedState);
    vi.mocked(api.auth.unlock).mockResolvedValue({
      status: 'totp-required',
      pendingId: '2f1b6c1e-8d4f-4b1a-9c55-6e0f9b8a7c21',
    });
    vi.mocked(api.auth.completeTotp).mockRejectedValue(
      mainError(
        'Die Codeabfrage ist abgelaufen. Gib das Master-Passwort erneut ein.',
        null,
        'LOCKED',
      ),
    );
    window.vaulta = api;
    render(<App />);

    fireEvent.change(await screen.findByLabelText('Master-Passwort'), {
      target: { value: 'sehr-langes-master-passwort' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Kryptris entsperren' }));
    fireEvent.change(await screen.findByLabelText('6- oder 8-stelliger TOTP-Code'), {
      target: { value: '123456' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Code bestätigen' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Die Codeabfrage ist abgelaufen. Gib das Master-Passwort erneut ein.',
    );
    expect(screen.getByRole('heading', { name: 'Willkommen zurück' })).toBeVisible();
    // The password field starts empty: the page no longer keeps the password after its step.
    expect(screen.getByLabelText('Master-Passwort')).toHaveValue('');
    expect(screen.queryByLabelText('6- oder 8-stelliger TOTP-Code')).toBeNull();
  });

  it('zeigt beim Entsperren den Fortschritt und nach 5 Sekunden einen Hinweis', async () => {
    const lockedState = { ...unlockedState, locked: true };
    const api = createApi(lockedState);
    const unlock = deferred<UnlockResult>();
    vi.mocked(api.auth.unlock).mockReturnValue(unlock.promise);
    window.vaulta = api;
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Master-Passwort'), {
      target: { value: 'sehr-langes-master-passwort' },
    });

    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      fireEvent.click(screen.getByRole('button', { name: 'Kryptris entsperren' }));
      expect(screen.getByRole('button', { name: 'Wird entsperrt …' })).toBeDisabled();
      act(() => {
        vi.advanceTimersByTime(4_999);
      });
      expect(screen.queryByText(/dauert länger als üblich/u)).not.toBeInTheDocument();
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(screen.getByText('Die Schlüsselableitung dauert länger als üblich …')).toBeVisible();
    } finally {
      vi.useRealTimers();
    }

    await act(async () => {
      unlock.reject(
        mainError(
          'Die Schlüsselableitung hat nicht rechtzeitig geantwortet.',
          'Versuche es erneut. Falls das wiederholt passiert, starte Kryptris neu.',
          'INTERNAL',
        ),
      );
      await unlock.promise.catch(() => undefined);
    });
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Die Schlüsselableitung hat nicht rechtzeitig geantwortet.',
    );
    expect(screen.queryByText(/dauert länger als üblich/u)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kryptris entsperren' })).toBeEnabled();
  });

  it('meldet eine Sperre während des Ladens nicht als Fehler, andere Fehler weiterhin', async () => {
    // As it arrives in the renderer: the context bridge keeps the message, not the error code.
    const rejection = () => new Error('Vaulta wurde während des Vorgangs gesperrt.');
    const pendingApi = (lockBeforeRejection: boolean) => {
      const api = createApi(unlockedState);
      const rejections: Array<(error: Error) => void> = [];
      const pending = () =>
        new Promise<never>((_resolve, reject) => {
          rejections.push(reject);
        });
      vi.mocked(api.entries.list).mockImplementation(pending);
      vi.mocked(api.security.scan).mockImplementation(pending);
      return {
        api,
        // The main process sends the lock event first and then rejects what the lock interrupted.
        settle: () => {
          if (lockBeforeRejection) main(api).emit('onLocked');
          for (const reject of rejections) reject(rejection());
        },
      };
    };

    const locked = pendingApi(true);
    window.vaulta = locked.api;
    const lockedView = render(<App />);
    await waitFor(() => expect(locked.api.entries.list).toHaveBeenCalled());
    await waitFor(() => expect(locked.api.security.scan).toHaveBeenCalled());
    await act(async () => {
      locked.settle();
      await Promise.resolve();
    });

    expect(await screen.findByLabelText('Master-Passwort')).toBeInTheDocument();
    expect(screen.queryByText('Einträge konnten nicht geladen werden')).not.toBeInTheDocument();
    expect(screen.queryByText('Sicherheit konnte nicht geprüft werden')).not.toBeInTheDocument();
    lockedView.unmount();

    const failing = pendingApi(false);
    window.vaulta = failing.api;
    render(<App />);
    await waitFor(() => expect(failing.api.entries.list).toHaveBeenCalled());
    await waitFor(() => expect(failing.api.security.scan).toHaveBeenCalled());
    await act(async () => {
      failing.settle();
      await Promise.resolve();
    });

    expect(await screen.findByText('Einträge konnten nicht geladen werden')).toBeInTheDocument();
    expect(await screen.findByText('Sicherheit konnte nicht geprüft werden')).toBeInTheDocument();
  });

  it.each([false, true])(
    'zeigt ein leeres Geheimnis als Strich ohne Anzeigen und Kopieren (Master-Passwort verlangt: %s)',
    async (requireMasterForReveal) => {
      const api = createApi({
        ...unlockedState,
        settings: { ...EXISTING_PROFILE_SETTINGS, requireMasterForReveal },
      });
      vi.mocked(api.entries.getDetail).mockResolvedValue({
        ...entryDetail,
        fields: [
          {
            path: 'data.password',
            label: 'Passwort',
            kind: 'secret',
            secret: true,
            empty: true,
            copyable: false,
            openable: false,
          },
          {
            path: 'custom.pin',
            label: 'PIN',
            kind: 'secret',
            secret: true,
            empty: false,
            copyable: true,
            openable: false,
          },
        ],
      });
      vi.mocked(api.entries.reveal).mockResolvedValue('4711');
      window.vaulta = api;
      render(<App />);

      const panel = await screen.findByLabelText('Details für GitHub');
      const row = (label: string) =>
        within(panel)
          .getByText(label, { selector: '.display-field__label' })
          .closest<HTMLElement>('.display-field')!;
      const password = row('Passwort');
      expect(within(password).getByText('—')).toBeInTheDocument();
      expect(within(password).getByText('Nicht gespeichert')).toHaveClass('sr-only');
      expect(within(password).queryByLabelText('Maskierter Wert')).toBeNull();
      expect(within(password).queryByRole('button')).toBeNull();

      const pin = row('PIN');
      expect(within(pin).getByLabelText('Maskierter Wert')).toBeInTheDocument();
      expect(within(pin).getByRole('button', { name: 'PIN kopieren' })).toBeInTheDocument();
      fireEvent.click(within(pin).getByRole('button', { name: 'PIN anzeigen' }));
      if (requireMasterForReveal) {
        const confirm = await screen.findByRole('dialog', { name: 'Geheimnis anzeigen' });
        fireEvent.change(within(confirm).getByLabelText('Master-Passwort'), {
          target: { value: 'master-passwort' },
        });
        fireEvent.click(within(confirm).getByRole('button', { name: 'Bestätigen' }));
      }
      expect(await within(pin).findByText('4711')).toHaveClass('secret-value');
      expect(api.entries.reveal).toHaveBeenCalledTimes(1);
      expect(api.entries.reveal).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        entryId: 'entry-1',
        fieldPath: 'custom.pin',
        ...(requireMasterForReveal ? { masterPassword: 'master-passwort' } : {}),
      });
    },
  );

  it('maskiert Geheimnisse und kopiert sie ohne Wert-Rückgabe', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;

    render(<App />);

    expect(await screen.findByRole('heading', { name: 'GitHub' })).toBeInTheDocument();
    expect(screen.getByLabelText('Maskierter Wert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Passwort kopieren' }));

    await waitFor(() =>
      expect(api.entries.copy).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        entryId: 'entry-1',
        fieldPath: 'data.password',
      }),
    );
    expect(api.entries.reveal).not.toHaveBeenCalled();

    // The header copy action keeps its name and tooltip when it shows only the icon.
    const copy = screen.getByRole('button', { name: 'Kopieren' });
    expect(copy).toHaveAttribute('aria-label', 'Kopieren');
    expect(copy).toHaveAttribute('title', 'Kopieren');
    expect(copy).toHaveTextContent('Kopieren');
  });

  it('beschriftet die Zugangsdatenfelder im neuen Eintrag eindeutig', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.list).mockResolvedValue([]);
    window.vaulta = api;
    render(<App />);

    const entryList = await screen.findByLabelText('Eintragsliste');
    fireEvent.click(
      await within(entryList).findByRole('button', { name: 'Ersten Eintrag anlegen' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(within(dialog).getByLabelText('Typ'), { target: { value: 'credential' } });

    expect(within(dialog).getByLabelText('Titel', { exact: true })).toBeInTheDocument();
    expect(
      within(dialog).getByLabelText('Benutzername oder E-Mail', { exact: true }),
    ).toHaveAttribute('name', 'username');
    expect(within(dialog).getByLabelText('Passwort', { exact: true })).toHaveAttribute(
      'name',
      'password',
    );
  });

  it('bietet exakt die festgelegten Auto-Sperrzeiten an', async () => {
    window.vaulta = createApi(unlockedState);
    render(<App />);

    await openSettings();
    const select = await screen.findByLabelText('Sperren nach Inaktivität');
    const options = within(select).getAllByRole('option');

    expect(options.map((option) => option.getAttribute('value'))).toEqual([
      '0',
      '60',
      '300',
      '600',
      '900',
      '1800',
    ]);
    fireEvent.change(select, { target: { value: '0' } });
    // „Sofort“ counts as weaker: it applies after the master password.
    const dialog = await screen.findByRole('dialog', {
      name: 'Sicherheitseinstellungen abschwächen?',
    });
    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'Master-Bestätigung!123' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Änderung übernehmen' }));
    expect(
      await screen.findByText(/sobald die App verlassen oder minimiert wird/i),
    ).toBeInTheDocument();
  });

  it('aktiviert die Papierkorb-Aufbewahrung erst nach erklärter Backup-Bestätigung', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    await openSettings();
    const backupTab = within(
      screen.getByRole('tablist', { name: 'Einstellungsbereiche' }),
    ).getByRole('tab', { name: 'Backups' });
    fireEvent.click(backupTab);
    expect(backupTab).toHaveClass('is-active');
    expect(
      screen.getByRole('heading', { name: 'Automatische Backups' }).closest('section'),
    ).toHaveTextContent('Papierkorb-Aufbewahrung');

    const retention = await screen.findByLabelText('Papierkorb automatisch leeren');
    expect(
      within(retention)
        .getAllByRole('option')
        .map((option) => option.getAttribute('value')),
    ).toEqual(['', '30', '90', '180', '365']);

    fireEvent.change(retention, { target: { value: '30' } });
    let dialog = await screen.findByRole('dialog', { name: 'Papierkorb automatisch leeren?' });
    expect(
      within(dialog).getByText(/Wiederherstellung ist danach nur aus einem zuvor erstellten/i),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/Automatische Backups sind nicht aktiv/i)).toBeInTheDocument();
    const confirm = within(dialog).getByRole('button', { name: 'Automatisch leeren' });
    expect(confirm).toBeDisabled();
    // Cancelling changes nothing.
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('dialog', { name: 'Papierkorb automatisch leeren?' })).toBeNull();
    expect(retention).toHaveValue('');
    expect(api.settings.update).not.toHaveBeenCalled();

    fireEvent.change(retention, { target: { value: '30' } });
    dialog = await screen.findByRole('dialog', { name: 'Papierkorb automatisch leeren?' });
    fireEvent.click(
      within(dialog).getByRole('checkbox', {
        name: /Ich habe verstanden, dass abgelaufene Papierkorb-Einträge endgültig gelöscht/i,
      }),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Automatisch leeren' }));

    await waitFor(() =>
      expect(api.settings.update).toHaveBeenCalledWith({
        settings: { ...EXISTING_PROFILE_SETTINGS, trashRetentionDays: 30 },
      }),
    );
    expect(api.settings.update).toHaveBeenCalledTimes(1);
    expect(await screen.findByLabelText('Papierkorb automatisch leeren')).toHaveValue('30');
    expect(
      screen.getByText(/Wiederherstellung ist danach nur aus einem zuvor erstellten/i),
    ).toBeInTheDocument();
  });

  it('fragt vor einer schwächeren Sicherheitseinstellung das Master-Passwort ab', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    await openSettings();
    const autoLock = await screen.findByLabelText('Sperren nach Inaktivität');
    fireEvent.change(autoLock, { target: { value: '1800' } });

    // The dialog comes first; the control does not move and nothing is sent.
    let dialog = screen.getByRole('dialog', { name: 'Sicherheitseinstellungen abschwächen?' });
    expect(autoLock).toHaveValue('300');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(autoLock).toHaveValue('300');
    expect(api.settings.update).not.toHaveBeenCalled();

    // A refused password keeps the dialog open with main's message.
    vi.mocked(api.settings.update).mockRejectedValueOnce(
      mainError('Das Master-Passwort ist nicht korrekt.', null, 'AUTH_FAILED'),
    );
    fireEvent.change(autoLock, { target: { value: '1800' } });
    dialog = screen.getByRole('dialog', { name: 'Sicherheitseinstellungen abschwächen?' });
    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'falsch' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Änderung übernehmen' }));
    expect(
      await within(dialog).findByText('Das Master-Passwort ist nicht korrekt.'),
    ).toBeInTheDocument();
    expect(autoLock).toHaveValue('300');

    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'Master-Bestätigung!123' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Änderung übernehmen' }));
    await waitFor(() =>
      expect(api.settings.update).toHaveBeenLastCalledWith({
        settings: { ...EXISTING_PROFILE_SETTINGS, autoLockSeconds: 1_800 },
        masterPassword: 'Master-Bestätigung!123',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(autoLock).toHaveValue('1800');
  });

  const toggleItem = (name: RegExp) =>
    screen.getByRole('checkbox', { name }).closest('.toggle-item') as HTMLElement;

  it('übernimmt einen Schalter sofort als einzelne Änderung und meldet „Gespeichert“', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    await openSettings();
    expect(screen.queryByRole('button', { name: 'Speichern' })).toBeNull();
    const option = await screen.findByRole('checkbox', { name: /^Beim Minimieren sperren/u });
    fireEvent.click(option);

    expect(option).toBeChecked();
    await waitFor(() =>
      expect(within(toggleItem(/^Beim Minimieren sperren/u)).getByRole('status')).toHaveTextContent(
        'Gespeichert',
      ),
    );
    expect(api.settings.update).toHaveBeenCalledTimes(1);
    expect(api.settings.update).toHaveBeenCalledWith({
      settings: { ...EXISTING_PROFILE_SETTINGS, lockOnMinimize: true },
    });

    // Leaving and coming back keeps the saved value.
    await goTo('Alle Einträge');
    await openSettings();
    expect(
      await screen.findByRole('checkbox', { name: /^Beim Minimieren sperren/u }),
    ).toBeChecked();
    expect(api.settings.update).toHaveBeenCalledTimes(1);
  });

  it('setzt einen abgelehnten Schalter zurück und zeigt die Meldung von Main darunter', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.settings.update).mockRejectedValueOnce(
      mainError(
        'Die Einstellungen konnten nicht geschrieben werden.',
        'Prüfe den freien Speicher.',
      ),
    );
    window.vaulta = api;
    render(<App />);

    await openSettings('Zwischenablage & Sichtschutz');
    const option = await screen.findByRole('checkbox', { name: /^Fokusmodus/u });
    fireEvent.click(option);

    const alert = await within(toggleItem(/^Fokusmodus/u)).findByRole('alert');
    expect(alert).toHaveTextContent('Die Einstellungen konnten nicht geschrieben werden.');
    expect(alert).toHaveTextContent('Was du tun kannst: Prüfe den freien Speicher.');
    expect(option).not.toBeChecked();
    expect(option).toHaveAccessibleDescription(/Die Einstellungen konnten nicht geschrieben/u);
    expect(document.querySelector('.toast--error')).toBeNull();

    // The message stays until the next change of that control.
    fireEvent.click(option);
    await waitFor(() => expect(within(toggleItem(/^Fokusmodus/u)).queryByRole('alert')).toBeNull());
    await waitFor(() => expect(option).toBeChecked());
  });

  it('meldet eine Ablehnung als Hinweis, wenn die Einstellungen schon verlassen sind', async () => {
    const api = createApi(unlockedState);
    const reply = deferred<VaultaSettings>();
    vi.mocked(api.settings.update).mockImplementationOnce(() => reply.promise);
    window.vaulta = api;
    render(<App />);

    await openSettings('Zwischenablage & Sichtschutz');
    fireEvent.click(await screen.findByRole('checkbox', { name: /^Fokusmodus/u }));
    await goTo('Alle Einträge');
    await act(async () => {
      reply.reject(mainError('Die Einstellungen konnten nicht geschrieben werden.'));
      await Promise.resolve();
    });

    expect(
      (await screen.findByText('Einstellung konnte nicht gespeichert werden')).closest('.toast'),
    ).toHaveTextContent('Die Einstellungen konnten nicht geschrieben werden.');
  });

  it('sendet zwei schnelle Änderungen nacheinander und behält beide', async () => {
    const api = createApi(unlockedState);
    const first = deferred<VaultaSettings>();
    vi.mocked(api.settings.update).mockImplementationOnce(() => first.promise);
    window.vaulta = api;
    render(<App />);

    await openSettings('Zwischenablage & Sichtschutz');
    const focus = await screen.findByRole('checkbox', { name: /^Fokusmodus/u });
    const motion = screen.getByRole('checkbox', { name: /^Reduzierte Bewegung/u });
    fireEvent.click(focus);
    fireEvent.click(motion);
    expect(focus).toBeChecked();
    expect(motion).toBeChecked();
    // One update at a time.
    expect(api.settings.update).toHaveBeenCalledTimes(1);

    await act(async () => {
      first.resolve({ ...EXISTING_PROFILE_SETTINGS, focusMode: true });
      await Promise.resolve();
    });
    await waitFor(() => expect(api.settings.update).toHaveBeenCalledTimes(2));
    expect(api.settings.update).toHaveBeenLastCalledWith({
      settings: { ...EXISTING_PROFILE_SETTINGS, focusMode: true, reducedMotion: true },
    });
    await waitFor(() =>
      expect(document.documentElement).toHaveAttribute('data-reduced-motion', 'true'),
    );
    expect(focus).toBeChecked();
    expect(motion).toBeChecked();
  });

  it('prüft Zahlenfelder vor dem Senden und sendet für ein leeres Feld nie 0', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    await openSettings('Erweitert');
    const events = await screen.findByRole('spinbutton', { name: 'Max. Ereignisse' });
    fireEvent.change(events, { target: { value: '50' } });
    fireEvent.blur(events);
    expect(await screen.findByText('Erlaubt: 100–100.000')).toBeInTheDocument();
    expect(events).toHaveAttribute('aria-invalid', 'true');
    expect(events).toHaveAccessibleDescription('Erlaubt: 100–100.000');

    fireEvent.change(events, { target: { value: '' } });
    fireEvent.keyDown(events, { key: 'Enter' });
    expect(await screen.findByText('Gib eine Zahl ein. Erlaubt: 100–100.000')).toBeInTheDocument();
    expect(events).toHaveValue(null);
    expect(events).not.toHaveDisplayValue('0');
    expect(api.settings.update).not.toHaveBeenCalled();

    fireEvent.change(events, { target: { value: '6000' } });
    expect(screen.queryByText(/Erlaubt:/u)).toBeNull();
    fireEvent.keyDown(events, { key: 'Enter' });
    await waitFor(() =>
      expect(api.settings.update).toHaveBeenCalledWith({
        settings: { ...EXISTING_PROFILE_SETTINGS, auditMaxEvents: 6_000 },
      }),
    );
    expect(api.settings.update).toHaveBeenCalledTimes(1);
    expect(events).toHaveValue(6_000);
  });

  it('legt freie Ordner über die Vaulta-API an', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    await openTool('Ordner verwalten');
    fireEvent.click(screen.getByRole('button', { name: 'Neuer Ordner' }));
    fireEvent.change(screen.getByLabelText('Ordnername'), { target: { value: 'Arbeit' } });
    fireEvent.click(screen.getByRole('button', { name: 'Speichern' }));

    await waitFor(() =>
      expect(api.vaults.createFolder).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        name: 'Arbeit',
        color: '#25d2c8',
      }),
    );
  });

  it('verwendet eine eigene Vorlage als vorausgefüllten neuen Eintrag', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.templates.list).mockResolvedValue([
      {
        id: 'template-1',
        name: 'Serverzugang',
        entryType: 'ssh-key',
        fields: [
          {
            label: 'Notfall-PIN',
            type: 'secret',
            secret: true,
            defaultValue: '4711',
          },
        ],
        createdAt: '2026-07-14T02:00:00.000Z',
        updatedAt: '2026-07-14T02:00:00.000Z',
      },
    ]);
    window.vaulta = api;
    render(<App />);

    await openTool('Eigene Vorlagen');
    fireEvent.click(await screen.findByRole('button', { name: 'Eintrag erstellen' }));

    expect(screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' })).toBeInTheDocument();
    expect(screen.getByLabelText('Titel')).toHaveValue('Serverzugang');
    expect(screen.getByDisplayValue('Notfall-PIN')).toBeInTheDocument();
    expect(screen.getByDisplayValue('4711')).toHaveAttribute('type', 'password');
  });

  it('zeichnet Eintragstypen einfarbig, ohne Farbe je Typ', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.templates.list).mockResolvedValue([
      {
        id: 'template-1',
        name: 'Serverzugang',
        entryType: 'ssh-key',
        fields: [],
        createdAt: '2026-07-14T02:00:00.000Z',
        updatedAt: '2026-07-14T02:00:00.000Z',
      },
    ]);
    window.vaulta = api;
    const { container } = render(<App />);

    await screen.findByRole('option', { name: /^GitHub/u });
    // Rows show a monogram, the open entry its type icon: neither carries a colour of its own.
    await screen.findByLabelText('Details für GitHub');
    const icons = [...container.querySelectorAll('.entry-icon, .entry-avatar')];
    expect(icons.length).toBeGreaterThan(1);
    for (const icon of icons) expect(icon).not.toHaveAttribute('style');
    // A new entry chooses its type in a select, one option per entry type: no coloured tiles.
    fireEvent.click(screen.getByRole('button', { name: 'Neuer Eintrag' }));
    const editor = await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    const typeOptions = within(within(editor).getByLabelText('Typ')).getAllByRole('option');
    expect(typeOptions).toHaveLength(9);
    expect(editor.querySelector('[style]')).toBeNull();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await openTool('Eigene Vorlagen');
    await screen.findByRole('heading', { name: 'Serverzugang' });
    const templateIcon = container.querySelector('.template-card > header svg');
    expect(templateIcon).not.toBeNull();
    expect(templateIcon).not.toHaveAttribute('style');

    await openSecurity('Bericht');
    await waitFor(() => expect(container.querySelectorAll('.chart-row i')).toHaveLength(9));
    for (const bar of container.querySelectorAll<HTMLElement>('.chart-row i')) {
      expect(bar.style.background).toBe('');
      expect(bar.style.width).not.toBe('');
    }
  });

  it('zeigt Zeilen im Raster der Zeilenhöhe mit Monogramm, ohne Tags und mit einer Bedienung je Zeile', () => {
    const rows: EntrySummary[] = [
      { ...entrySummary, id: 'row-1', title: 'GitHub', tags: ['Arbeit', 'Wichtig'] },
      { ...entrySummary, id: 'row-2', title: 'bank', tags: [], favorite: true },
      { ...entrySummary, id: 'row-3', title: 'GitHub', tags: [] },
    ];
    render(
      <EntryList
        section="all"
        title="Alle Einträge"
        viewMenu={null}
        entries={rows}
        sort="updated"
        primaryEntryId={null}
        selectedEntryIds={[]}
        filters={{ types: [], tags: [], folderId: null, security: [] }}
        search=""
        viewActive={false}
        loading={false}
        refreshing={false}
        error={null}
        reveal={null}
        knownFolders={[]}
        focusMode={false}
        onFiltersChange={vi.fn()}
        onSaveView={vi.fn()}
        onManageTags={vi.fn()}
        onSortChange={vi.fn()}
        onSelectionChange={vi.fn()}
        onNew={vi.fn()}
        onImport={vi.fn()}
        onClearSearch={vi.fn()}
        onRetry={vi.fn()}
        onRevealed={vi.fn()}
        onToggleFavorite={vi.fn()}
      />,
    );
    const list = screen.getByRole('listbox', { name: 'Tresoreinträge' });
    // One row pitch for layout, scroll maths and CSS.
    expect(ENTRY_ROW_HEIGHT).toBe(60);
    expect(list.style.getPropertyValue('--list-row-height')).toBe(`${String(ENTRY_ROW_HEIGHT)}px`);
    const options = within(list).getAllByRole('option');
    expect(options.map((option) => option.style.transform)).toEqual([
      'translateY(0px)',
      `translateY(${String(ENTRY_ROW_HEIGHT)}px)`,
      `translateY(${String(2 * ENTRY_ROW_HEIGHT)}px)`,
    ]);
    // A monogram on a colour pair chosen by the title: the same title, the same pair.
    const avatars = options.map((option) => option.querySelector('.entry-avatar')!);
    expect(avatars.map((avatar) => avatar.textContent)).toEqual(['G', 'B', 'G']);
    expect(avatars[0]!.className).toMatch(/\bavatar--h[0-7]\b/u);
    expect(avatars[2]!.className).toBe(avatars[0]!.className);
    expect(avatars[0]).toHaveAttribute('aria-hidden', 'true');
    // No tags in rows.
    expect(within(options[0]!).queryByText('Arbeit')).not.toBeInTheDocument();
    expect(within(options[0]!).queryByText('Wichtig')).not.toBeInTheDocument();
    // The option is the one Tab stop and holds no control (ARIA forbids controls in an option):
    // check box and star are pointer shortcuts outside the accessibility tree.
    for (const option of options) {
      expect(option.querySelectorAll('input, button, [tabindex]')).toHaveLength(0);
      expect(within(option).queryByRole('checkbox')).toBeNull();
      expect(within(option).queryByRole('button')).toBeNull();
      expect(option.querySelector('.entry-row__select')).toHaveAttribute('aria-hidden', 'true');
      expect(option.querySelector('.favorite-toggle')).toHaveAttribute('aria-hidden', 'true');
    }
    expect(within(options[1]!).getByTitle('Aus Favoriten entfernen')).toHaveClass(
      'favorite-toggle',
      'is-on',
    );
  });

  it('nennt den Sicherheitszustand jeder Zeile mit dem deutschen Glossarbegriff', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.list).mockResolvedValue(
      (['critical', 'warning', 'info', 'good'] as const).map((securityState, index) => ({
        ...entrySummary,
        id: `entry-state-${String(index)}`,
        title: `Zustand ${securityState}`,
        securityState,
      })),
    );
    window.vaulta = api;
    render(<App />);

    for (const [title, label] of [
      ['Zustand critical', 'Kritisch'],
      ['Zustand warning', 'Warnung'],
    ] as const) {
      const row = await screen.findByRole('option', { name: new RegExp(`^${title}`, 'u') });
      expect(
        within(row).getByRole('img', { name: `Sicherheitszustand: ${label}` }),
      ).toBeInTheDocument();
    }
    // A row without anything to do, or with a mere Hinweis, shows no status at all: the icon is
    // kept for what needs action, so it does not sit on almost every row.
    for (const title of ['Zustand good', 'Zustand info']) {
      const row = await screen.findByRole('option', { name: new RegExp(`^${title}`, 'u') });
      expect(within(row).queryByRole('img', { name: /Sicherheitszustand/u })).toBeNull();
    }
    expect(screen.queryByRole('img', { name: /Sicherheitszustand: (good|critical)/u })).toBeNull();
  });

  it('zeigt den Sicherheitszustand im Detail mit eigenem Symbol, Kritisch nie mit Haken', async () => {
    for (const [securityState, label, icon] of [
      ['critical', 'Kritisch', 'lucide-octagon-x'],
      ['warning', 'Warnung', 'lucide-triangle-alert'],
      ['info', 'Hinweis', 'lucide-info'],
      ['good', 'Sicher', 'lucide-check'],
    ] as const) {
      const api = createApi(unlockedState);
      vi.mocked(api.entries.list).mockResolvedValue([{ ...entrySummary, securityState }]);
      window.vaulta = api;
      const { unmount } = render(<App />);
      const panel = await screen.findByLabelText('Details für GitHub');
      const bars = await within(panel).findByRole('img', { name: `Sicherheitszustand: ${label}` });
      const card = bars.closest('.security-card') as HTMLElement;
      expect(card).toHaveClass(`security-card--${securityState}`);
      const chip = card.querySelector('.security-chip') as HTMLElement;
      expect(chip).toHaveTextContent(label);
      expect(chip.querySelector('svg')).toHaveClass(icon);
      if (securityState !== 'good') expect(card.querySelector('.lucide-check')).toBeNull();
      unmount();
    }
  });

  it('zeigt Feldtypen in Vorlagen mit deutschen Bezeichnungen', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.templates.list).mockResolvedValue([
      {
        id: 'template-types',
        name: 'Typenvorlage',
        entryType: 'custom',
        fields: [
          { label: 'Adresse', type: 'url', secret: false, defaultValue: '' },
          { label: 'Anzahl', type: 'number', secret: false, defaultValue: '' },
          { label: 'Ablauf', type: 'date', secret: false, defaultValue: '' },
          { label: 'Aktiv', type: 'boolean', secret: false, defaultValue: false },
          { label: 'PIN', type: 'secret', secret: true, defaultValue: '' },
        ],
        createdAt: '2026-07-14T02:00:00.000Z',
        updatedAt: '2026-07-14T02:00:00.000Z',
      },
    ]);
    window.vaulta = api;
    render(<TemplatesView notify={vi.fn()} onUseTemplate={vi.fn()} />);

    const card = (await screen.findByRole('heading', { name: 'Typenvorlage' })).closest('article');
    expect(card).not.toBeNull();
    const typeLabels = within(card as HTMLElement)
      .getAllByRole('listitem')
      .map((item) => item.querySelector('small')?.textContent);
    expect(typeLabels).toEqual(['URL', 'Zahl', 'Datum', 'Ein/Aus', 'Geheimnis']);

    fireEvent.click(screen.getByRole('button', { name: 'Neue Vorlage' }));
    fireEvent.click(screen.getByRole('button', { name: 'Feld hinzufügen' }));
    const typeSelect = screen.getByLabelText('Typ');
    expect(
      within(typeSelect)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Text', 'Geheimnis', 'URL', 'Zahl', 'Datum', 'Ein/Aus']);
    fireEvent.change(typeSelect, { target: { value: 'number' } });
    expect(typeSelect).toHaveValue('number');
  });

  it('rendert boolesche Felder und sicheres Markdown korrekt', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.getDetail).mockResolvedValue({
      ...entryDetail,
      fields: [
        {
          path: 'custom.enabled',
          label: 'Aktiv',
          kind: 'boolean',
          secret: false,
          copyable: true,
          openable: false,
          value: 'true',
        },
        {
          path: 'data.markdown',
          label: 'Inhalt',
          kind: 'markdown',
          secret: false,
          copyable: true,
          openable: false,
          value: '# Geheime Überschrift\n[Vaulta Dokumentation](https://example.invalid/vaulta)',
        },
        {
          path: 'data.websites.0',
          label: 'Website',
          kind: 'url',
          secret: false,
          copyable: true,
          openable: true,
          value: 'https://example.invalid',
        },
      ],
    });
    window.vaulta = api;
    render(<App />);

    expect(await screen.findByText('Ja')).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Geheime Überschrift', level: 1 }),
    ).toBeInTheDocument();
    expect(screen.getByText('Vaulta Dokumentation').closest('a, button')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Website extern öffnen' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Website kopieren' })).toBeInTheDocument();
  });

  it('öffnet den sicheren Schnellzugriff und behandelt globale Tastaturkürzel konfliktfrei', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    const search = await screen.findByLabelText('Tresor durchsuchen');
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    expect(search).toHaveFocus();

    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const palette = await screen.findByRole('dialog', { name: 'Schnellzugriff' });
    const paletteSearch = within(palette).getByPlaceholderText('Eintrag oder Befehl suchen');
    expect(paletteSearch).toHaveFocus();
    expect(within(palette).queryByText('nicht-protokolliertes-geheimnis')).not.toBeInTheDocument();
    fireEvent.change(paletteSearch, { target: { value: 'Tastenkürzel' } });
    expect(within(palette).getByRole('option', { name: 'Tastenkürzel' })).toBeInTheDocument();
    fireEvent.keyDown(paletteSearch, { key: 'Enter' });

    const help = await screen.findByRole('dialog', { name: 'Tastenkürzel' });
    expect(within(help).getByText('Strg + S')).toBeInTheDocument();
    fireEvent.click(within(help).getByRole('button', { name: 'Verstanden' }));

    fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
    const editor = await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(within(editor).getByLabelText('Titel', { exact: true }), {
      target: { value: 'Shortcut-Eintrag' },
    });
    fireEvent.keyDown(window, { key: 's', ctrlKey: true });
    await waitFor(() => expect(api.entries.create).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Neuen Eintrag anlegen' }),
      ).not.toBeInTheDocument(),
    );

    fireEvent.keyDown(window, { key: 'n', ctrlKey: true });
    expect(
      await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' }),
    ).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Neuen Eintrag anlegen' }),
      ).not.toBeInTheDocument(),
    );

    fireEvent.keyDown(window, { key: 'l', ctrlKey: true });
    expect(api.system.lock).toHaveBeenCalledTimes(1);
  });

  it('wählt mit Strg und Umschalt mehrere Einträge und übergibt den Zieltresor exakt', async () => {
    const state: AppState = {
      ...unlockedState,
      vaults: [
        ...unlockedState.vaults,
        {
          id: 'vault-2',
          name: 'Arbeit',
          color: '#8b5cf6',
          entryCount: 0,
          deletedCount: 0,
          updatedAt: '2026-07-14T02:00:00.000Z',
        },
      ],
    };
    const api = createApi(state);
    const summaries = [
      { ...entrySummary, id: 'entry-1', title: 'Alpha', updatedAt: '2026-07-16T00:00:00.000Z' },
      { ...entrySummary, id: 'entry-2', title: 'Beta', updatedAt: '2026-07-15T00:00:00.000Z' },
      { ...entrySummary, id: 'entry-3', title: 'Gamma', updatedAt: '2026-07-14T00:00:00.000Z' },
    ];
    vi.mocked(api.entries.list).mockResolvedValue(summaries);
    window.vaulta = api;
    render(<App />);

    const entryList = await screen.findByLabelText('Eintragsliste');
    const options = await within(entryList).findAllByRole('option');
    fireEvent.click(options[0]!);
    fireEvent.click(options[1]!, { ctrlKey: true });
    fireEvent.click(options[2]!, { ctrlKey: true, shiftKey: true });

    const toolbar = await screen.findByLabelText('Batch-Aktionen');
    expect(within(toolbar).getByText('3 ausgewählt')).toBeInTheDocument();
    fireEvent.click(within(toolbar).getByRole('button', { name: 'Mehr' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'In Tresor kopieren …' }));
    let dialog = screen.getByRole('dialog', { name: 'In anderen Tresor kopieren' });
    fireEvent.keyDown(window, { key: 'f', ctrlKey: true });
    expect(screen.getByLabelText('Tresor durchsuchen')).not.toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'In anderen Tresor kopieren' }),
      ).not.toBeInTheDocument(),
    );
    expect(within(toolbar).getByText('3 ausgewählt')).toBeInTheDocument();

    fireEvent.click(within(toolbar).getByRole('button', { name: 'Mehr' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'In Tresor kopieren …' }));
    dialog = screen.getByRole('dialog', { name: 'In anderen Tresor kopieren' });
    expect(within(dialog).getByLabelText('Zieltresor')).toHaveValue('vault-2');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Kopieren' }));

    await waitFor(() =>
      expect(api.productivity.batch).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        entryIds: ['entry-1', 'entry-2', 'entry-3'],
        action: { type: 'copy-to-vault', targetVaultId: 'vault-2' },
      }),
    );
  });

  it('speichert Ansichten und verwaltet normalisierte Tags über die Productivity-API', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.productivity.listTags).mockResolvedValue([
      { name: 'Entwicklung', normalizedName: 'entwicklung', usageCount: 1 },
    ]);
    window.vaulta = api;
    render(<App />);

    await chooseView('Aktuelle Ansicht speichern');
    const saveDialog = screen.getByRole('dialog', { name: 'Aktuelle Ansicht speichern' });
    fireEvent.change(within(saveDialog).getByLabelText('Name der Ansicht'), {
      target: { value: 'Meine Arbeit' },
    });
    fireEvent.click(within(saveDialog).getByRole('button', { name: 'Ansicht speichern' }));
    await waitFor(() =>
      expect(api.productivity.saveSavedView).toHaveBeenCalledWith(
        expect.objectContaining({
          vaultId: 'vault-1',
          name: 'Meine Arbeit',
          filters: expect.objectContaining({ smartView: null, view: 'all' }),
        }),
      ),
    );

    await openTool('Tags verwalten');
    const tagDialog = await screen.findByRole('dialog', { name: 'Tags verwalten' });
    const name = within(tagDialog).getByLabelText('Tag Entwicklung umbenennen');
    fireEvent.change(name, { target: { value: 'Arbeit' } });
    fireEvent.click(within(tagDialog).getByRole('button', { name: 'Umbenennen' }));
    await waitFor(() =>
      expect(api.productivity.renameTag).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        tag: 'Entwicklung',
        name: 'Arbeit',
      }),
    );
  });

  it('öffnet einen Sicherheitsbefund im referenzierten Tresor', async () => {
    const secondVault = {
      id: 'vault-2',
      name: 'Arbeit',
      color: '#8b5cf6',
      entryCount: 1,
      deletedCount: 0,
      updatedAt: '2026-07-14T02:00:00.000Z',
    };
    const state = { ...unlockedState, vaults: [...unlockedState.vaults, secondVault] };
    const api = createApi(state);
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(state)
      .mockResolvedValue({ ...state, activeVaultId: secondVault.id });
    vi.mocked(api.security.scanCenter).mockResolvedValue({
      generatedAt: '2026-07-14T02:00:00.000Z',
      score: 82,
      cards: SECURITY_CENTER_CARD_IDS.map((id) => ({
        id,
        severity: id === 'credentials' ? ('warning' as const) : ('good' as const),
        findingCodes: id === 'credentials' ? (['credential-findings'] as const) : [],
        count: id === 'credentials' ? 1 : 0,
        calculatedAt: '2026-07-14T02:00:00.000Z',
        action: id === 'credentials' ? ('review-credentials' as const) : ('none' as const),
      })),
      entryFindings: [
        {
          id: 'finding-cross-vault',
          vaultId: secondVault.id,
          vaultName: secondVault.name,
          entryId: 'entry-work',
          entryTitle: 'Synthetischer Arbeitszugang',
          kind: 'old',
          severity: 'warning',
          title: 'Rotation im Arbeitstresor prüfen',
          recommendation: 'Prüfe das Änderungsdatum beim Dienst.',
        },
      ],
      networkUsed: false,
    });
    window.vaulta = api;
    render(<App />);

    await openSecurity();
    fireEvent.click(await screen.findByRole('button', { name: 'Alt/Rotation fällig, 1 Befund' }));
    fireEvent.click(
      await screen.findByRole('button', { name: /Rotation im Arbeitstresor prüfen/u }),
    );

    await waitFor(() => expect(api.vaults.select).toHaveBeenCalledWith(secondVault.id));
    expect(api.system.getState).toHaveBeenCalledTimes(2);
  });

  it('wählt die Importquelle im ersten Schritt neben der Dateiauswahl', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    await openTool('Importieren');
    // Step 1 holds the source and the file action together, before any notice.
    const step = screen.getByRole('region', { name: 'Quelle und Datei' });
    const source = within(step).getByRole('combobox', { name: 'Quelle' });
    expect(source).toHaveValue('bitwarden-json');
    fireEvent.change(source, { target: { value: 'chrome-csv' } });
    fireEvent.click(within(step).getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));

    await waitFor(() =>
      expect(api.transfer.previewImport).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        format: 'chrome-csv',
      }),
    );
  });

  it('bietet Proton Pass als ZIP- oder JSON-Export und als CSV-Export an', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    await openTool('Importieren');
    const step = screen.getByRole('region', { name: 'Quelle und Datei' });
    const source = within(step).getByRole('combobox', { name: 'Quelle' });
    expect(
      within(source).getByRole('option', { name: 'Proton Pass · ZIP- oder JSON-Export' }),
    ).toHaveValue('protonpass-json');
    expect(within(source).getByRole('option', { name: 'Proton Pass · CSV-Export' })).toHaveValue(
      'protonpass-csv',
    );
    fireEvent.change(source, { target: { value: 'protonpass-csv' } });
    fireEvent.click(within(step).getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));

    await waitFor(() =>
      expect(api.transfer.previewImport).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        format: 'protonpass-csv',
      }),
    );
  });

  it('uebergibt beim abgelegten Import nur den Preload-Token, nie einen Dateipfad', async () => {
    const api = createApi(unlockedState);
    let droppedImportListener: ((drop: { token: string }) => void) | undefined;
    vi.mocked(api.transfer.onDroppedImport).mockImplementation((listener) => {
      droppedImportListener = listener;
      return vi.fn();
    });
    const droppedPreview: ImportPreview = {
      token: '00000000-0000-4000-8000-000000000713',
      format: 'bitwarden-json',
      sourceName: 'synthetic-import.csv',
      candidates: [],
      errors: [],
      detectedColumns: [],
      mapping: null,
    };
    vi.mocked(api.transfer.previewDroppedImport).mockResolvedValue(droppedPreview);
    window.vaulta = api;
    render(<App />);

    await openTool('Importieren');
    await screen.findByRole('heading', { name: 'Daten importieren' });
    await waitFor(() => expect(droppedImportListener).toBeDefined());
    act(() => droppedImportListener?.({ token: '00000000-0000-4000-8000-000000000712' }));

    await waitFor(() => expect(api.transfer.previewDroppedImport).toHaveBeenCalledTimes(1));
    const input = vi.mocked(api.transfer.previewDroppedImport).mock.calls[0]?.[0];
    expect(input).toMatchObject({
      token: '00000000-0000-4000-8000-000000000712',
      vaultId: 'vault-1',
      format: 'bitwarden-json',
    });
    expect(JSON.stringify(input)).not.toContain('sourcePath');
    expect(
      await screen.findByRole('heading', { name: 'synthetic-import.csv' }),
    ).toBeInTheDocument();
  });

  it('nennt eine einzelne unlesbare Zeile der Importvorschau in der Einzahl', async () => {
    const api = createApi(unlockedState);
    let droppedImportListener: ((drop: { token: string }) => void) | undefined;
    vi.mocked(api.transfer.onDroppedImport).mockImplementation((listener) => {
      droppedImportListener = listener;
      return vi.fn();
    });
    vi.mocked(api.transfer.previewDroppedImport).mockResolvedValue({
      token: '00000000-0000-4000-8000-000000000714',
      format: 'bitwarden-json',
      sourceName: 'synthetic-import.csv',
      candidates: [],
      errors: [{ row: 4, message: 'Ungültiges Feld.' }],
      detectedColumns: [],
      mapping: null,
    });
    window.vaulta = api;
    render(<App />);

    await openTool('Importieren');
    await waitFor(() => expect(droppedImportListener).toBeDefined());
    act(() => droppedImportListener?.({ token: '00000000-0000-4000-8000-000000000712' }));

    expect(await screen.findByText('Eine Zeile wird nicht importiert')).toBeInTheDocument();
    expect(screen.getByText(/Zeile 4: Ungültiges Feld\./u)).toBeInTheDocument();
  });

  it('zählt in der Importvorschau Zeilen statt Fehlermeldungen', async () => {
    const api = createApi(unlockedState);
    let droppedImportListener: ((drop: { token: string }) => void) | undefined;
    vi.mocked(api.transfer.onDroppedImport).mockImplementation((listener) => {
      droppedImportListener = listener;
      return vi.fn();
    });
    vi.mocked(api.transfer.previewDroppedImport).mockResolvedValue({
      token: '00000000-0000-4000-8000-000000000715',
      format: 'generic-csv',
      sourceName: 'synthetic-import.csv',
      candidates: [],
      errors: [
        { row: 3, message: 'Eine CSV-Zeile konnte nicht eindeutig gelesen werden.' },
        { row: 3, message: 'Ungültiges Feld.' },
      ],
      detectedColumns: [],
      mapping: null,
    });
    window.vaulta = api;
    render(<App />);

    await openTool('Importieren');
    await waitFor(() => expect(droppedImportListener).toBeDefined());
    act(() => droppedImportListener?.({ token: '00000000-0000-4000-8000-000000000712' }));

    expect(await screen.findByText('Eine Zeile wird nicht importiert')).toBeInTheDocument();
    expect(screen.getByText(/Zeile 3: Ungültiges Feld\./u)).toBeInTheDocument();
  });

  it('warnt in der Importvorschau, solange keine Spalte dem Passwort zugeordnet ist', async () => {
    const api = createApi(unlockedState);
    const mapping: ImportMapping = {
      title: 'Titel',
      username: 'Benutzername',
      password: '',
      url: 'Webseite',
      note: '',
      folder: '',
      tags: '',
    };
    const preview: ImportPreview = {
      token: '00000000-0000-4000-8000-000000000717',
      format: 'generic-csv',
      sourceName: 'synthetischer-export.csv',
      candidates: [
        {
          sourceIndex: 0,
          title: 'Zugang Eins',
          username: 'synthetisch@example.test',
          website: 'https://example.test',
          type: 'credential',
          duplicateOf: null,
          warnings: ['Passwort fehlt.'],
          selected: true,
        },
      ],
      errors: [],
      detectedColumns: ['Titel', 'Benutzername', 'Geheimwort', 'Webseite'],
      mapping,
    };
    vi.mocked(api.transfer.previewImport).mockResolvedValue(preview);
    vi.mocked(api.transfer.remapImport).mockImplementation(async (input) => ({
      ...preview,
      mapping: input.mapping,
    }));
    window.vaulta = api;
    render(
      <ImportView
        vaultId="vault-1"
        notify={vi.fn()}
        onImported={vi.fn()}
        onOpenDuplicates={vi.fn()}
        onPackageImported={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));

    expect(await screen.findByText('Keine Spalte ist dem Passwort zugeordnet')).toBeInTheDocument();
    expect(screen.getByText(/Die Einträge würden ohne Passwort importiert\./u)).toBeInTheDocument();
    // The warning does not block an import of entries that really have no password.
    expect(screen.getByRole('button', { name: 'Auswahl verschlüsselt importieren' })).toBeEnabled();

    fireEvent.change(screen.getByRole('combobox', { name: 'Passwort' }), {
      target: { value: 'Geheimwort' },
    });
    // Only the applied mapping counts: the preview still shows entries without a password.
    expect(screen.getByText('Keine Spalte ist dem Passwort zugeordnet')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnung anwenden' }));

    await waitFor(() =>
      expect(
        screen.queryByText('Keine Spalte ist dem Passwort zugeordnet'),
      ).not.toBeInTheDocument(),
    );
    expect(api.transfer.remapImport).toHaveBeenCalledWith({
      token: preview.token,
      mapping: { ...mapping, password: 'Geheimwort' },
    });
  });

  it('warnt bei Formaten mit fester Struktur nicht vor einer leeren Passwort-Zuordnung', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.transfer.previewImport).mockResolvedValue({
      token: '00000000-0000-4000-8000-000000000718',
      format: 'bitwarden-json',
      sourceName: 'bitwarden.json',
      candidates: [
        {
          sourceIndex: 0,
          title: 'Zugang Eins',
          username: 'synthetisch@example.test',
          website: 'https://example.test',
          type: 'credential',
          duplicateOf: null,
          warnings: [],
          selected: true,
        },
      ],
      errors: [],
      detectedColumns: [],
      mapping: {
        title: 'name',
        username: 'username',
        password: '',
        url: 'url',
        note: 'notes',
        folder: 'folder',
        tags: 'tags',
      },
    });
    window.vaulta = api;
    render(
      <ImportView
        vaultId="vault-1"
        notify={vi.fn()}
        onImported={vi.fn()}
        onOpenDuplicates={vi.fn()}
        onPackageImported={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));

    await screen.findByRole('heading', { name: 'bitwarden.json' });
    expect(screen.queryByText('Keine Spalte ist dem Passwort zugeordnet')).not.toBeInTheDocument();
  });

  it('warnt weiter, wenn eine gespeicherte Zuordnung eine fehlende Passwort-Spalte nennt', async () => {
    const api = createApi(unlockedState);
    const mapping: ImportMapping = {
      title: 'Titel',
      username: 'Benutzername',
      password: '',
      url: '',
      note: '',
      folder: '',
      tags: '',
    };
    const preview: ImportPreview = {
      token: '00000000-0000-4000-8000-000000000719',
      format: 'generic-csv',
      sourceName: 'synthetischer-export.csv',
      candidates: [
        {
          sourceIndex: 0,
          title: 'Zugang Eins',
          username: 'synthetisch',
          website: '',
          type: 'credential',
          duplicateOf: null,
          warnings: ['Passwort fehlt.'],
          selected: true,
        },
      ],
      errors: [],
      detectedColumns: ['Titel', 'Benutzername', 'Geheimwort'],
      mapping,
    };
    vi.mocked(api.transfer.listMappingProfiles).mockResolvedValue([
      {
        id: 'profil-alte-bank',
        name: 'Alte Bank',
        mapping: { ...mapping, password: 'Kennwort' },
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    vi.mocked(api.transfer.previewImport).mockResolvedValue(preview);
    // Main leaves a column the file does not have unmapped (see import-localized-headers.test.ts).
    vi.mocked(api.transfer.remapImport).mockImplementation(async (input) => ({
      ...preview,
      mapping: {
        ...input.mapping,
        password: preview.detectedColumns.includes(input.mapping.password)
          ? input.mapping.password
          : '',
      },
    }));
    window.vaulta = api;
    render(
      <ImportView
        vaultId="vault-1"
        notify={vi.fn()}
        onImported={vi.fn()}
        onOpenDuplicates={vi.fn()}
        onPackageImported={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));
    expect(await screen.findByText('Keine Spalte ist dem Passwort zugeordnet')).toBeInTheDocument();

    const profiles = screen.getByRole('combobox', { name: 'Gespeicherte Zuordnung' });
    await within(profiles).findByRole('option', { name: 'Alte Bank' });
    fireEvent.change(profiles, { target: { value: 'profil-alte-bank' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnung anwenden' }));

    await waitFor(() =>
      expect(api.transfer.remapImport).toHaveBeenCalledWith({
        token: preview.token,
        mapping: { ...mapping, password: 'Kennwort' },
      }),
    );
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Zuordnung anwenden' })).toBeEnabled(),
    );
    expect(screen.getByText('Keine Spalte ist dem Passwort zugeordnet')).toBeInTheDocument();
  });

  it('zeigt nach dem Anwenden die Spalten, die Main zugeordnet hat', async () => {
    const api = createApi(unlockedState);
    const mapping: ImportMapping = {
      title: 'Titel',
      username: 'Benutzername',
      password: '',
      url: '',
      note: '',
      folder: '',
      tags: '',
    };
    const preview: ImportPreview = {
      token: '00000000-0000-4000-8000-000000000721',
      format: 'generic-csv',
      sourceName: 'synthetischer-export.csv',
      candidates: [
        {
          sourceIndex: 0,
          title: 'Zugang Eins',
          username: 'synthetisch',
          website: '',
          type: 'credential',
          duplicateOf: null,
          warnings: ['Passwort fehlt.'],
          selected: true,
        },
      ],
      errors: [],
      detectedColumns: ['Titel', 'Benutzername', 'Geheimwort'],
      mapping,
    };
    vi.mocked(api.transfer.listMappingProfiles).mockResolvedValue([
      {
        id: 'profil-kleinschrift',
        name: 'Kleinschrift',
        mapping: { ...mapping, title: 'titel', username: 'BENUTZERNAME', password: 'geheimwort' },
        updatedAt: '2026-01-01T00:00:00.000Z',
      },
    ]);
    vi.mocked(api.transfer.previewImport).mockResolvedValue(preview);
    // Main maps each field to the file's own spelling of the column (see
    // import-localized-headers.test.ts).
    const resolve = (value: string) =>
      preview.detectedColumns.find((column) => column.toLowerCase() === value.toLowerCase()) ?? '';
    vi.mocked(api.transfer.remapImport).mockImplementation(async (input) => ({
      ...preview,
      mapping: {
        title: resolve(input.mapping.title),
        username: resolve(input.mapping.username),
        password: resolve(input.mapping.password),
        url: resolve(input.mapping.url),
        note: resolve(input.mapping.note),
        folder: resolve(input.mapping.folder),
        tags: resolve(input.mapping.tags),
      },
    }));
    window.vaulta = api;
    render(
      <ImportView
        vaultId="vault-1"
        notify={vi.fn()}
        onImported={vi.fn()}
        onOpenDuplicates={vi.fn()}
        onPackageImported={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));

    const profiles = await screen.findByRole('combobox', { name: 'Gespeicherte Zuordnung' });
    await within(profiles).findByRole('option', { name: 'Kleinschrift' });
    fireEvent.change(profiles, { target: { value: 'profil-kleinschrift' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnung anwenden' }));

    await waitFor(() => expect(api.transfer.remapImport).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Zuordnung anwenden' })).toBeEnabled(),
    );
    expect(screen.getByRole('combobox', { name: 'Passwort' })).toHaveValue('Geheimwort');
    expect(screen.getByRole('combobox', { name: 'Titel' })).toHaveValue('Titel');
    expect(screen.getByRole('combobox', { name: 'Benutzername' })).toHaveValue('Benutzername');
    expect(screen.queryByText('Keine Spalte ist dem Passwort zugeordnet')).not.toBeInTheDocument();
  });

  it('sperrt die Zuordnung, solange Main sie anwendet', async () => {
    const api = createApi(unlockedState);
    const mapping: ImportMapping = {
      title: 'Titel',
      username: '',
      password: '',
      url: '',
      note: '',
      folder: '',
      tags: '',
    };
    const preview: ImportPreview = {
      token: '00000000-0000-4000-8000-000000000722',
      format: 'generic-csv',
      sourceName: 'synthetischer-export.csv',
      candidates: [],
      errors: [],
      detectedColumns: ['Titel', 'Benutzername', 'Geheimwort'],
      mapping,
    };
    vi.mocked(api.transfer.previewImport).mockResolvedValue(preview);
    let finishRemap: ((result: ImportPreview) => void) | undefined;
    vi.mocked(api.transfer.remapImport).mockImplementation(
      () =>
        new Promise<ImportPreview>((resolve) => {
          finishRemap = resolve;
        }),
    );
    window.vaulta = api;
    render(
      <ImportView
        vaultId="vault-1"
        notify={vi.fn()}
        onImported={vi.fn()}
        onOpenDuplicates={vi.fn()}
        onPackageImported={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));

    const password = await screen.findByRole('combobox', { name: 'Passwort' });
    fireEvent.change(password, { target: { value: 'Geheimwort' } });
    fireEvent.click(screen.getByRole('button', { name: 'Zuordnung anwenden' }));
    await waitFor(() => expect(api.transfer.remapImport).toHaveBeenCalled());

    // Main's answer replaces the mapping, so a change made meanwhile would be lost.
    expect(screen.getByRole('combobox', { name: 'Passwort' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Benutzername' })).toBeDisabled();
    expect(screen.getByRole('combobox', { name: 'Gespeicherte Zuordnung' })).toBeDisabled();

    finishRemap?.({ ...preview, mapping: { ...mapping, password: 'Geheimwort' } });
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Passwort' })).toBeEnabled());
    expect(screen.getByRole('combobox', { name: 'Passwort' })).toHaveValue('Geheimwort');
    expect(screen.getByRole('combobox', { name: 'Benutzername' })).toBeEnabled();
    expect(screen.getByRole('combobox', { name: 'Gespeicherte Zuordnung' })).toBeEnabled();
  });

  it('lässt Main auch die Spalten einer abgelegten Datei erkennen', async () => {
    const api = createApi(unlockedState);
    let droppedImportListener: ((drop: { token: string }) => void) | undefined;
    vi.mocked(api.transfer.onDroppedImport).mockImplementation((listener) => {
      droppedImportListener = listener;
      return vi.fn();
    });
    vi.mocked(api.transfer.previewImport).mockResolvedValue({
      token: '00000000-0000-4000-8000-000000000720',
      format: 'generic-csv',
      sourceName: 'erste-datei.csv',
      candidates: [],
      errors: [],
      detectedColumns: ['title', 'password'],
      mapping: {
        title: 'title',
        username: '',
        password: 'password',
        url: '',
        note: '',
        folder: '',
        tags: '',
      },
    });
    vi.mocked(api.transfer.previewDroppedImport).mockResolvedValue(null);
    window.vaulta = api;
    render(
      <ImportView
        vaultId="vault-1"
        notify={vi.fn()}
        onImported={vi.fn()}
        onOpenDuplicates={vi.fn()}
        onPackageImported={vi.fn()}
      />,
    );
    await waitFor(() => expect(droppedImportListener).toBeDefined());

    // A first drop and a drop after an earlier preview both leave the mapping to Main.
    act(() => droppedImportListener?.({ token: '00000000-0000-4000-8000-000000000721' }));
    await waitFor(() => expect(api.transfer.previewDroppedImport).toHaveBeenCalledTimes(1));
    fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));
    await screen.findByRole('heading', { name: 'erste-datei.csv' });
    fireEvent.click(screen.getByRole('button', { name: 'Andere Datei' }));
    act(() => droppedImportListener?.({ token: '00000000-0000-4000-8000-000000000722' }));
    await waitFor(() => expect(api.transfer.previewDroppedImport).toHaveBeenCalledTimes(2));

    for (const [input] of vi.mocked(api.transfer.previewDroppedImport).mock.calls) {
      expect(input).not.toHaveProperty('mapping');
    }
  });

  it('meldet eine abgelegte Datei, solange schon eine Importvorschau offen ist', async () => {
    const api = createApi(unlockedState);
    let droppedImportListener: ((drop: { token: string }) => void) | undefined;
    vi.mocked(api.transfer.onDroppedImport).mockImplementation((listener) => {
      droppedImportListener = listener;
      return vi.fn();
    });
    vi.mocked(api.transfer.previewDroppedImport).mockResolvedValue({
      token: '00000000-0000-4000-8000-000000000713',
      format: 'bitwarden-json',
      sourceName: 'synthetic-import.csv',
      candidates: [],
      errors: [],
      detectedColumns: [],
      mapping: null,
    });
    window.vaulta = api;
    render(<App />);

    await openTool('Importieren');
    await screen.findByRole('heading', { name: 'Daten importieren' });
    await waitFor(() => expect(droppedImportListener).toBeDefined());
    act(() => droppedImportListener?.({ token: '00000000-0000-4000-8000-000000000712' }));
    await screen.findByRole('heading', { name: 'synthetic-import.csv' });

    act(() => droppedImportListener?.({ token: '00000000-0000-4000-8000-000000000714' }));

    expect(await screen.findByText('Ein Import läuft bereits')).toBeInTheDocument();
    expect(api.transfer.previewDroppedImport).toHaveBeenCalledTimes(1);
  });

  it('oeffnet frisch importierte Eintraege beim direkten Wechsel zu Alle Eintraege', async () => {
    const api = createApi(unlockedState);
    const importedEntry: EntrySummary = {
      ...entrySummary,
      id: 'entry-imported-1',
      title: 'Synthetisch importierter Zugang',
      subtitle: 'import@example.test',
      favorite: false,
      tags: [],
      // Older than the existing entry: neither the first row on screen nor in main's order.
      updatedAt: '2020-01-01T00:00:00.000Z',
    };
    const importedDetail: EntryDetail = {
      ...entryDetail,
      id: importedEntry.id,
      title: importedEntry.title,
      favorite: false,
      tags: [],
    };
    const preview: ImportPreview = {
      token: '00000000-0000-4000-8000-000000000714',
      format: 'chrome-csv',
      sourceName: 'synthetischer-chrome-export.csv',
      candidates: [
        {
          sourceIndex: 0,
          title: importedEntry.title,
          username: importedEntry.subtitle,
          website: 'https://example.test',
          type: 'credential',
          duplicateOf: null,
          warnings: [],
          selected: true,
        },
      ],
      errors: [],
      detectedColumns: [],
      mapping: null,
    };
    let importCompleted = false;
    vi.mocked(api.transfer.previewImport).mockResolvedValue(preview);
    vi.mocked(api.transfer.executeImport).mockImplementation(async () => {
      importCompleted = true;
      return {
        imported: 1,
        skipped: 0,
        summary: { newEntries: 1, skippedEntries: 0, duplicates: 0, warnings: 0, invalidRows: 0 },
        entryIds: [importedEntry.id],
      };
    });
    vi.mocked(api.entries.list).mockImplementation(async () =>
      importCompleted ? [entrySummary, importedEntry] : [entrySummary],
    );
    vi.mocked(api.entries.getDetail).mockImplementation(async ({ entryId }) =>
      entryId === importedEntry.id ? importedDetail : entryDetail,
    );
    window.vaulta = api;
    render(<App />);

    await openTool('Importieren');
    fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));
    await screen.findByRole('heading', { name: preview.sourceName });
    fireEvent.click(screen.getByRole('button', { name: 'Auswahl verschlüsselt importieren' }));

    await waitFor(() => expect(api.transfer.executeImport).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('heading', { name: 'Daten importieren' })).toBeInTheDocument();
    await goTo('Alle Einträge');

    const entryList = await screen.findByLabelText('Eintragsliste');
    const importedOption = await within(entryList).findByRole('option', {
      name: /Synthetisch importierter Zugang/u,
    });
    await waitFor(() => expect(importedOption).toHaveAttribute('aria-current', 'true'));
    expect(
      await screen.findByRole('heading', { name: 'Synthetisch importierter Zugang' }),
    ).toBeInTheDocument();
    expect(api.entries.list).toHaveBeenLastCalledWith(
      expect.objectContaining({
        vaultId: 'vault-1',
        search: '',
        view: 'all',
        types: [],
        tags: [],
        folderId: null,
        security: [],
      }),
    );
  });

  it('prueft und importiert ein Tresor-Paket ueber den pfadlosen Renderer-Vertrag', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.transfer.previewVaultPackage).mockResolvedValue({
      token: '00000000-0000-4000-8000-000000000715',
      createdAt: '2026-08-09T10:00:00.000Z',
      vaultName: 'Anonymisierte Reise',
      color: '#2DD4BF',
      entryCount: 1,
      attachmentCount: 1,
      includesAttachments: true,
      nameConflict: false,
    });
    vi.mocked(api.transfer.importVaultPackage).mockResolvedValue({
      vaultId: '00000000-0000-4000-8000-000000000716',
      vaultName: 'Anonymisierte Kopie',
      entryCount: 1,
      attachmentCount: 1,
    });
    window.vaulta = api;
    render(<App />);

    await openTool('Importieren');
    expect(
      await screen.findByRole('heading', { name: 'Kryptris-Tresor-Paket importieren' }),
    ).toBeInTheDocument();
    const packagePasswordField = screen.getByText('Exportpasswort des Pakets').closest('label');
    const packagePassword = packagePasswordField?.querySelector<HTMLInputElement>('input');
    if (packagePassword === null || packagePassword === undefined) {
      throw new Error('Das Paketpasswortfeld fehlt.');
    }
    fireEvent.change(packagePassword, {
      target: { value: 'Synthetisches-Paketpasswort-715' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Paket auswählen und prüfen' }));

    await waitFor(() =>
      expect(api.transfer.previewVaultPackage).toHaveBeenCalledWith({
        exportPassword: 'Synthetisches-Paketpasswort-715',
      }),
    );
    expect(screen.getByText('Anonymisierte Reise')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Name des neuen Tresors'), {
      target: { value: 'Anonymisierte Kopie' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Als neuen Tresor importieren' }));

    await waitFor(() =>
      expect(api.transfer.importVaultPackage).toHaveBeenCalledWith({
        token: '00000000-0000-4000-8000-000000000715',
        exportPassword: 'Synthetisches-Paketpasswort-715',
        targetVaultName: 'Anonymisierte Kopie',
        allowNameConflict: false,
      }),
    );
    expect(JSON.stringify(vi.mocked(api.transfer.previewVaultPackage).mock.calls)).not.toContain(
      'packagePath',
    );
    expect(JSON.stringify(vi.mocked(api.transfer.importVaultPackage).mock.calls)).not.toContain(
      'packagePath',
    );
  });

  it('zeigt die Einstellungen in vier bedienbaren Tabs an', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    await openSettings();
    const tabs = screen.getByRole('tablist', { name: 'Einstellungsbereiche' });
    expect(
      within(tabs)
        .getAllByRole('tab')
        .map((tab) => tab.textContent),
    ).toEqual(['Sicherheit', 'Zwischenablage & Sichtschutz', 'Backups', 'Erweitert']);
    // The page template: underline tabs as on Sicherheit, no icon tile, no section or factor icons.
    expect(tabs).toHaveClass('page-tabs');
    expect(tabs).not.toHaveAttribute('aria-orientation', 'vertical');
    expect(tabs.querySelector('svg')).toBeNull();
    const page = tabs.closest<HTMLElement>('.settings-view')!;
    expect(page).toHaveClass('tool-page');
    expect(page.querySelector('.tool-view__icon')).toBeNull();
    expect(page.querySelector('.settings-section > header > svg')).toBeNull();
    expect(page.querySelector('.factor-list article > span')).toBeNull();
    const securityTab = within(tabs).getByRole('tab', { name: 'Sicherheit' });
    fireEvent.keyDown(securityTab, { key: 'ArrowRight' });
    const privacyTab = within(tabs).getByRole('tab', { name: 'Zwischenablage & Sichtschutz' });
    await waitFor(() => expect(privacyTab).toHaveFocus());
    expect(privacyTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tabpanel')).toHaveAttribute('aria-labelledby', 'settings-tab-privacy');

    fireEvent.keyDown(privacyTab, { key: 'End' });
    const advancedTab = within(tabs).getByRole('tab', { name: 'Erweitert' });
    await waitFor(() => expect(advancedTab).toHaveFocus());
    expect(advancedTab).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(advancedTab, { key: 'Home' });
    await waitFor(() => expect(securityTab).toHaveFocus());
    expect(securityTab).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(securityTab, { key: 'ArrowRight' });
    await waitFor(() => expect(privacyTab).toHaveFocus());

    fireEvent.click(screen.getByRole('checkbox', { name: /^Fokusmodus/u }));
    fireEvent.click(screen.getByRole('checkbox', { name: /^Reduzierte Bewegung/u }));
    fireEvent.click(advancedTab);
    fireEvent.click(screen.getByRole('checkbox', { name: /^An Ablaufdaten erinnern/u }));

    await waitFor(() =>
      expect(api.settings.update).toHaveBeenLastCalledWith({
        settings: {
          ...EXISTING_PROFILE_SETTINGS,
          focusMode: true,
          reducedMotion: true,
          localReminders: {
            ...EXISTING_PROFILE_SETTINGS.localReminders,
            expiry: true,
          },
        },
      }),
    );
    await waitFor(() =>
      expect(document.documentElement).toHaveAttribute('data-reduced-motion', 'true'),
    );
  });

  it('sperrt die Infobereich-Optionen mit Begründung, wenn kein Tray-Symbol existiert', async () => {
    const api = createApi({ ...unlockedState, trayAvailable: false });
    window.vaulta = api;
    render(<App />);

    await openSettings('Erweitert');

    for (const name of [
      /^Beim Minimieren in den Infobereich ausblenden/u,
      /^Beim Schließen in den Infobereich ausblenden/u,
    ]) {
      const option = await screen.findByRole('checkbox', { name });
      expect(option).toBeDisabled();
      expect(option.closest('label')).toHaveTextContent(/Nicht verfügbar: Kryptris konnte kein/u);
    }
    // Autostart needs no tray icon and stays usable.
    expect(screen.getByRole('checkbox', { name: /^Mit Windows starten/u })).toBeEnabled();
  });

  it('lässt die Infobereich-Optionen bedienbar, solange ein Tray-Symbol existiert', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    await openSettings('Erweitert');

    expect(
      await screen.findByRole('checkbox', { name: /^Beim Minimieren in den Infobereich/u }),
    ).toBeEnabled();
    expect(screen.queryByText(/Nicht verfügbar: Kryptris konnte kein/u)).not.toBeInTheDocument();
  });

  it('zeigt außerhalb von Windows keine Windows-Optionen in den Einstellungen', async () => {
    window.vaulta = createApi({ ...unlockedState, platform: 'linux' });
    render(<App />);

    await openSettings();
    const tabs = screen.getByRole('tablist', { name: 'Einstellungsbereiche' });
    for (const tab of within(tabs).getAllByRole('tab')) {
      fireEvent.click(tab);
      await waitFor(() => expect(tab).toHaveAttribute('aria-selected', 'true'));
      expect(screen.getByRole('tabpanel')).not.toHaveTextContent(/Windows/u);
    }
    // The options that work everywhere stay.
    expect(screen.queryByRole('heading', { name: 'Fenster & Windows-Start' })).toBeNull();
    expect(screen.getByRole('checkbox', { name: /^An Ablaufdaten erinnern/u })).toBeEnabled();
    fireEvent.click(within(tabs).getByRole('tab', { name: 'Sicherheit' }));
    expect(screen.getByRole('checkbox', { name: /^Beim Minimieren sperren/u })).toBeEnabled();
  });

  it('blendet Fokusmodus-Metadaten und Vorschau-Aktionen aus dem Renderbaum aus', async () => {
    const state: AppState = {
      ...unlockedState,
      settings: { ...EXISTING_PROFILE_SETTINGS, focusMode: true },
    };
    const api = createApi(state);
    vi.mocked(api.entries.getDetail).mockResolvedValue({
      ...entryDetail,
      tags: ['Entwicklung'],
      note: 'Synthetische lokale Vorschau',
      attachments: [
        {
          id: 'attachment-focus-1',
          name: 'synthetische-vorschau.txt',
          mediaType: 'text/plain',
          size: 12,
          sha256: 'a'.repeat(64),
          createdAt: '2026-08-09T10:00:00.000Z',
          previewable: true,
        },
      ],
    });
    window.vaulta = api;
    render(<App />);

    await screen.findByLabelText('Eintragsliste');
    await waitFor(() => expect(api.entries.getDetail).toHaveBeenCalled());

    expect(screen.getByText('Fokusmodus aktiv')).toBeInTheDocument();
    expect(screen.queryByText('lauri@example.de')).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /lauri@example\.de/u })).not.toBeInTheDocument();
    expect(screen.queryByText('Entwicklung')).not.toBeInTheDocument();
    expect(screen.queryByText('Synthetische lokale Vorschau')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'synthetische-vorschau.txt sicher ansehen' }),
    ).not.toBeInTheDocument();
  });

  it('zeigt die überspringbare Einführung nur für ein neues Profil und speichert ihren Abschluss', async () => {
    const state: AppState = {
      ...unlockedState,
      settings: { ...EXISTING_PROFILE_SETTINGS, onboardingCompleted: false },
    };
    const api = createApi(state);
    window.vaulta = api;
    render(<App />);

    const onboarding = await screen.findByRole('dialog', { name: 'Willkommen bei Kryptris' });
    expect(within(onboarding).getByText('Sichtschutz bewusst wählen')).toBeInTheDocument();
    expect(onboarding.textContent).toContain('Einstellungen › Zwischenablage & Sichtschutz');
    fireEvent.click(within(onboarding).getByRole('button', { name: 'Einführung überspringen' }));

    await waitFor(() =>
      expect(api.settings.update).toHaveBeenCalledWith({
        settings: { ...state.settings!, onboardingCompleted: true },
      }),
    );
    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Willkommen bei Kryptris' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('lässt die Einführung nach einem lokalen Speicherfehler geöffnet und erneut bedienbar', async () => {
    const state: AppState = {
      ...unlockedState,
      settings: { ...EXISTING_PROFILE_SETTINGS, onboardingCompleted: false },
    };
    const api = createApi(state);
    vi.mocked(api.settings.update).mockRejectedValueOnce(new Error('synthetischer Speicherfehler'));
    window.vaulta = api;
    render(<App />);

    const onboarding = await screen.findByRole('dialog', { name: 'Willkommen bei Kryptris' });
    const skip = within(onboarding).getByRole('button', { name: 'Einführung überspringen' });
    fireEvent.click(skip);

    await waitFor(() => expect(api.settings.update).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(skip).not.toBeDisabled());
    expect(screen.getByRole('dialog', { name: 'Willkommen bei Kryptris' })).toBeInTheDocument();
    expect(screen.getByText('Einführung konnte nicht abgeschlossen werden')).toBeInTheDocument();
  });

  it('schließt die Offcanvas-Navigation per Escape und stellt den Auslöserfokus wieder her', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    window.vaulta = createApi(unlockedState);
    render(<App />);

    const menu = await screen.findByRole('button', { name: 'Navigation öffnen' });
    const navigation = document.querySelector<HTMLElement>('aside.sidebar');
    expect(navigation).not.toBeNull();
    if (!navigation) throw new Error('Hauptnavigation fehlt');
    expect(navigation).toHaveAttribute('inert');
    fireEvent.click(menu);

    await waitFor(() => expect(navigation).not.toHaveAttribute('inert'));
    await waitFor(() =>
      expect(within(navigation).getByRole('button', { name: 'Alle Einträge' })).toHaveFocus(),
    );
    fireEvent.keyDown(window, { key: 'Escape' });

    await waitFor(() => expect(navigation).toHaveAttribute('inert'));
    await waitFor(() => expect(menu).toHaveFocus());
  });

  it('behält Liste, Sortierung, Scrollposition und offenen Filter, wenn die Offcanvas-Navigation auf- und zugeht', async () => {
    vi.stubGlobal('matchMedia', () => ({
      matches: true,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    const api = createApi(unlockedState);
    // Main lists by title. Entry 001 is the newest, the others get newer with their number, so
    // "Zuletzt geändert" shows 001, 120, 119, … and differs from the title order below row 1.
    const summaries: EntrySummary[] = Array.from({ length: 120 }, (_, index) => ({
      ...entrySummary,
      id: `synthetic-entry-${String(index + 1).padStart(3, '0')}`,
      title: `Synthetischer Eintrag ${String(index + 1).padStart(3, '0')}`,
      updatedAt: new Date(Date.UTC(2026, 0, index === 0 ? 200 : index + 1)).toISOString(),
    }));
    vi.mocked(api.entries.list).mockResolvedValue(summaries);
    vi.mocked(api.entries.getDetail).mockImplementation(async ({ entryId }) => ({
      ...entryDetail,
      id: entryId,
    }));
    window.vaulta = api;
    render(<App />);

    const entryList = await screen.findByRole('listbox', { name: 'Tresoreinträge' });
    expect(await within(entryList).findByText('Synthetischer Eintrag 120')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sortierung ändern' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: 'Titel A–Z' }));
    entryList.scrollTop = 30 * ENTRY_ROW_HEIGHT;
    fireEvent.scroll(entryList);
    await within(entryList).findByText('Synthetischer Eintrag 031');
    await openFilters();
    expect(screen.getByRole('dialog', { name: 'Filter' })).toBeInTheDocument();

    const expectUnchangedList = () => {
      expect(screen.getByRole('listbox', { name: 'Tresoreinträge' })).toBe(entryList);
      expect(entryList.scrollTop).toBe(30 * ENTRY_ROW_HEIGHT);
      // Row 31 of the title order; "Zuletzt geändert" would show entry 091 at this position.
      expect(
        within(entryList).getByText('Synthetischer Eintrag 031').closest('[role="option"]'),
      ).toHaveAttribute('aria-posinset', '31');
      expect(within(entryList).queryByText('Synthetischer Eintrag 091')).not.toBeInTheDocument();
      expect(screen.getByRole('dialog', { name: 'Filter' })).toBeInTheDocument();
    };
    const navigation = document.querySelector<HTMLElement>('aside.sidebar');
    if (!navigation) throw new Error('Hauptnavigation fehlt');
    const menu = screen.getByRole('button', { name: 'Navigation öffnen' });

    fireEvent.click(menu);
    await waitFor(() => expect(navigation).not.toHaveAttribute('inert'));
    expectUnchangedList();

    fireEvent.click(menu);
    await waitFor(() => expect(navigation).toHaveAttribute('inert'));
    expectUnchangedList();

    fireEvent.click(screen.getByRole('button', { name: 'Sortierung ändern' }));
    expect(screen.getByRole('menuitemradio', { name: 'Titel A–Z' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(api.entries.list).toHaveBeenCalledTimes(1);
  });

  it('navigiert den Tresorwähler per Pfeilen, Home und Ende und gibt Fokus zurück', async () => {
    const state: AppState = {
      ...unlockedState,
      vaults: [
        ...unlockedState.vaults,
        {
          id: 'vault-2',
          name: 'Arbeit',
          color: '#8b5cf6',
          entryCount: 0,
          deletedCount: 0,
          updatedAt: '2026-08-09T10:00:00.000Z',
        },
      ],
    };
    window.vaulta = createApi(state);
    render(<App />);

    const trigger = await screen.findByRole('button', { name: 'Aktiven Tresor wählen' });
    fireEvent.click(trigger);
    const picker = await screen.findByRole('listbox', { name: 'Verfügbare Tresore' });
    const privat = within(picker).getByRole('option', { name: /Privat/u });
    const arbeit = within(picker).getByRole('option', { name: /Arbeit/u });

    await waitFor(() => expect(privat).toHaveFocus());
    fireEvent.keyDown(privat, { key: 'End' });
    expect(arbeit).toHaveFocus();
    fireEvent.keyDown(arbeit, { key: 'Home' });
    expect(privat).toHaveFocus();
    fireEvent.keyDown(privat, { key: 'Escape' });

    await waitFor(() =>
      expect(screen.queryByRole('listbox', { name: 'Verfügbare Tresore' })).not.toBeInTheDocument(),
    );
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('öffnet die lokale Hilfe ohne externe Verweise und führt zum Sichtschutzbereich', async () => {
    window.vaulta = createApi(unlockedState);
    render(<App />);

    await openTool('Hilfe & Datenschutz');
    expect(await screen.findByRole('heading', { name: 'Hilfe & Datenschutz' })).toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Wiederherstellung' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Backups & Wiederherstellung' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Zusätzliche Faktoren' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: 'Klartext-Exporte sind riskant' }),
    ).toBeInTheDocument();

    const help = screen.getByRole('region', { name: 'Hilfe & Datenschutz' });
    // The offline promise is made once, here, and the texts name today's paths.
    expect(within(help).getByText('Offline-Zusage')).toBeInTheDocument();
    expect(within(help).queryByText('Ohne Verbindung')).not.toBeInTheDocument();
    for (const path of [
      'Sicherheit › Übersicht',
      'Einstellungen › Sicherheit',
      'Einstellungen › Zwischenablage & Sichtschutz',
      'Einstellungen › Backups',
      'Einstellungen › Erweitert',
      'Einstellungen › Sicherheit › Zugang & Faktoren',
      'Werkzeuge › Sichern & Exportieren › Backup',
      'Werkzeuge › Sichern & Exportieren › Export',
      'Werkzeuge › Aktivitätsprotokoll',
    ]) {
      expect(help.textContent).toContain(path);
    }
    expect(help.textContent).not.toMatch(/Windows & Sichtschutz/);

    const scrolled = scrollIntoViewSpy();
    fireEvent.click(screen.getByRole('button', { name: 'Wiederherstellung öffnen' }));
    expect(await screen.findByRole('tab', { name: 'Sicherheit' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    const factors = screen.getByRole('region', { name: 'Zugang & Faktoren' });
    await waitFor(() => expect(scrolled.mock.contexts).toContain(factors));

    await openTool('Hilfe & Datenschutz');
    fireEvent.click(screen.getByRole('button', { name: 'Sichtschutz öffnen' }));

    expect(
      await screen.findByRole('tab', { name: 'Zwischenablage & Sichtschutz' }),
    ).toHaveAttribute('aria-selected', 'true');
  });

  it('lädt das Detail nach dem Bearbeiten desselben ausgewählten Eintrags erneut', async () => {
    const api = createApi(unlockedState);
    const updatedTitle = 'GitHub aktualisiert';
    const updatedSummary: EntrySummary = { ...entrySummary, title: updatedTitle };
    const updatedDetail: EntryDetail = { ...entryDetail, title: updatedTitle };
    const editModel: VaultEntry = {
      id: entrySummary.id,
      vaultId: entrySummary.vaultId,
      title: entrySummary.title,
      folderId: entrySummary.folderId,
      tags: [...entrySummary.tags],
      favorite: entrySummary.favorite,
      note: entryDetail.note,
      customFields: [],
      attachments: [],
      data: {
        type: 'credential',
        value: {
          username: 'synthetisch@example.test',
          password: 'synthetisches-passwort',
          websites: [],
          appNames: [],
        },
      },
      lifecycle: structuredClone(entryDetail.lifecycle),
      createdAt: entryDetail.createdAt,
      updatedAt: entryDetail.updatedAt,
      secretChangedAt: entryDetail.updatedAt,
      lastUsedAt: null,
      deletedAt: null,
    };
    let saved = false;
    vi.mocked(api.entries.list).mockImplementation(async () => [
      saved ? updatedSummary : entrySummary,
    ]);
    vi.mocked(api.entries.getDetail).mockImplementation(async () =>
      saved ? updatedDetail : entryDetail,
    );
    vi.mocked(api.entries.getEditModel).mockResolvedValue(editModel);
    vi.mocked(api.entries.update).mockImplementation(async () => {
      saved = true;
      return updatedSummary;
    });
    window.vaulta = api;

    render(<App />);

    await screen.findByRole('heading', { name: entrySummary.title });
    fireEvent.click(screen.getByTestId('edit-entry-button'));
    const editor = await screen.findByRole('dialog', { name: 'Eintrag bearbeiten' });
    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: updatedTitle } });
    fireEvent.click(within(editor).getByRole('button', { name: 'Speichern' }));

    expect(await screen.findByRole('heading', { name: updatedTitle })).toBeInTheDocument();
    await waitFor(() =>
      expect(api.entries.update).toHaveBeenCalledWith(
        expect.objectContaining({
          vaultId: entrySummary.vaultId,
          entryId: entrySummary.id,
          entry: expect.objectContaining({ title: updatedTitle }),
        }),
      ),
    );
    expect(api.entries.getDetail).toHaveBeenCalledTimes(2);
  });

  it('verwirft ein verspätetes Detail nach einem Auswahlwechsel und mutiert nur den aktuellen Eintrag', async () => {
    const api = createApi(unlockedState);
    const secondSummary: EntrySummary = {
      ...entrySummary,
      id: 'entry-2',
      title: 'Zweiter synthetischer Eintrag',
      subtitle: 'zweiter@example.test',
      favorite: false,
    };
    const secondDetail: EntryDetail = {
      ...entryDetail,
      id: secondSummary.id,
      title: secondSummary.title,
      favorite: false,
    };
    const firstDetail = deferred<EntryDetail>();
    const secondDetailRequest = deferred<EntryDetail>();
    vi.mocked(api.entries.list).mockResolvedValue([entrySummary, secondSummary]);
    vi.mocked(api.entries.getDetail).mockImplementation(({ entryId }) =>
      entryId === entrySummary.id ? firstDetail.promise : secondDetailRequest.promise,
    );
    window.vaulta = api;

    render(<App />);

    await screen.findByRole('option', { name: new RegExp(entrySummary.title, 'u') });
    await waitFor(() =>
      expect(api.entries.getDetail).toHaveBeenCalledWith({
        vaultId: entrySummary.vaultId,
        entryId: entrySummary.id,
      }),
    );

    fireEvent.click(screen.getByRole('option', { name: new RegExp(secondSummary.title, 'u') }));
    await waitFor(() =>
      expect(api.entries.getDetail).toHaveBeenLastCalledWith({
        vaultId: secondSummary.vaultId,
        entryId: secondSummary.id,
      }),
    );

    await act(async () => {
      firstDetail.resolve(entryDetail);
      await Promise.resolve();
    });
    expect(screen.queryByRole('heading', { name: entryDetail.title })).not.toBeInTheDocument();

    await act(async () => {
      secondDetailRequest.resolve(secondDetail);
      await Promise.resolve();
    });
    const secondPanel = await screen.findByLabelText(`Details für ${secondDetail.title}`);
    await trashFromDetail(secondPanel);

    await waitFor(() =>
      expect(api.entries.moveToTrash).toHaveBeenCalledWith({
        vaultId: secondSummary.vaultId,
        entryId: secondSummary.id,
      }),
    );
  });

  it('virtualisiert 10.000 EintrÃ¤ge mit begrenztem DOM und tastaturbedienbarem Fenster', async () => {
    const state: AppState = {
      ...unlockedState,
      vaults: [{ ...unlockedState.vaults[0]!, entryCount: 10_000 }],
    };
    const api = createApi(state);
    const summaries: EntrySummary[] = Array.from({ length: 10_000 }, (_, index) => {
      const ordinal = String(index + 1).padStart(5, '0');
      return {
        ...entrySummary,
        id: `synthetic-entry-${ordinal}`,
        title: `Synthetischer Eintrag ${ordinal}`,
        subtitle: 'synthetisch@example.test',
        favorite: false,
        tags: [],
        updatedAt: '2026-07-14T02:00:00.000Z',
      };
    });
    vi.mocked(api.entries.list).mockResolvedValue(summaries);
    window.vaulta = api;

    render(<App />);
    await waitFor(() => expect(api.entries.list).toHaveBeenCalledTimes(1));

    const entryList = await screen.findByRole('listbox');
    const initialRows = await within(entryList).findAllByRole('option');
    expect(initialRows.length).toBeGreaterThan(0);
    expect(initialRows.length).toBeLessThan(40);

    initialRows[0]?.focus();
    fireEvent.keyDown(initialRows[0]!, { key: 'End' });
    const lastTitle = await within(entryList).findByText('Synthetischer Eintrag 10000');
    const lastRow = lastTitle.closest<HTMLElement>('[role="option"]');
    expect(lastRow).not.toBeNull();
    expect(lastRow).toHaveAttribute('aria-posinset', '10000');
    await waitFor(() => expect(lastRow).toHaveFocus());

    fireEvent.keyDown(lastRow!, { key: 'Home' });
    const firstTitle = await within(entryList).findByText('Synthetischer Eintrag 00001');
    const firstRow = firstTitle.closest<HTMLElement>('[role="option"]');
    expect(firstRow).not.toBeNull();
    await waitFor(() => expect(firstRow).toHaveFocus());
    expect(within(entryList).getAllByRole('option').length).toBeLessThan(40);
  });

  /** 300 rows that main and the list show in the same order. */
  const scrollableVault = (api: VaultaApi) => {
    const summaries: EntrySummary[] = Array.from({ length: 300 }, (_, index) => ({
      ...entrySummary,
      id: `synthetic-entry-${String(index + 1).padStart(3, '0')}`,
      title: `Synthetischer Eintrag ${String(index + 1).padStart(3, '0')}`,
      favorite: false,
      tags: [],
    }));
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      summaries.filter((entry) => entry.title.includes(query.search)),
    );
    vi.mocked(api.entries.getDetail).mockImplementation(async ({ entryId }) => ({
      ...entryDetail,
      id: entryId,
    }));
    return summaries;
  };
  /** The list of `scrollableVault`, scrolled to its 101st row. */
  const renderScrolledList = async (api: VaultaApi) => {
    window.vaulta = api;
    render(<App />);
    const entryList = await screen.findByRole('listbox');
    await within(entryList).findByText('Synthetischer Eintrag 001');
    await settle();
    entryList.scrollTop = 100 * ENTRY_ROW_HEIGHT;
    fireEvent.scroll(entryList);
    await within(entryList).findByText('Synthetischer Eintrag 101');
    expect(within(entryList).queryByText('Synthetischer Eintrag 001')).not.toBeInTheDocument();
    return entryList;
  };

  it('behält beim Aktualisieren einer gescrollten Liste das Listenelement, die Zeilen und die Position', async () => {
    const api = createApi({
      ...unlockedState,
      vaults: [{ ...unlockedState.vaults[0]!, entryCount: 300 }],
    });
    const summaries = scrollableVault(api);
    const entryList = await renderScrolledList(api);

    const answer = deferred<EntrySummary[]>();
    vi.mocked(api.entries.list).mockImplementationOnce(() => answer.promise);
    act(() => {
      main(api).vaultChanged();
    });
    await waitFor(() => expect(api.entries.list).toHaveBeenCalledTimes(2));

    // While main answers, nothing on screen gives way to a loading state.
    expect(screen.getByRole('listbox')).toBe(entryList);
    expect(entryList).toHaveAttribute('aria-busy', 'true');
    expect(entryList.scrollTop).toBe(100 * ENTRY_ROW_HEIGHT);
    expect(within(entryList).getByText('Synthetischer Eintrag 101')).toBeInTheDocument();
    expect(screen.queryByText('Einträge werden entschlüsselt …')).not.toBeInTheDocument();
    expect(screen.queryByText('Eintrag wird entschlüsselt …')).not.toBeInTheDocument();

    await act(async () => {
      answer.resolve(summaries);
      await Promise.resolve();
    });
    await settle();
    expect(screen.getByRole('listbox')).toBe(entryList);
    expect(entryList).toHaveAttribute('aria-busy', 'false');
    expect(entryList.scrollTop).toBe(100 * ENTRY_ROW_HEIGHT);
    expect(within(entryList).getByText('Synthetischer Eintrag 101')).toBeInTheDocument();
    expect(within(entryList).queryByText('Synthetischer Eintrag 001')).not.toBeInTheDocument();

    // The user's own "Aktualisieren" is such a refresh, too.
    await chooseDetailAction(await screen.findByLabelText(/^Details für/u), 'Aktualisieren');
    await waitFor(() => expect(api.entries.list).toHaveBeenCalledTimes(3));
    await settle();
    expect(screen.getByRole('listbox')).toBe(entryList);
    expect(entryList.scrollTop).toBe(100 * ENTRY_ROW_HEIGHT);
  });

  it('zeigt nach einer Werkzeugansicht den ausgewählten Eintrag weiter unten in der Liste wieder', async () => {
    const api = createApi({
      ...unlockedState,
      vaults: [{ ...unlockedState.vaults[0]!, entryCount: 300 }],
    });
    scrollableVault(api);
    await renderScrolledList(api);
    fireEvent.click(screen.getByRole('option', { name: /Synthetischer Eintrag 105/u }));
    await waitFor(() => expect(currentOption()).toEqual(['Synthetischer Eintrag 105']));
    await settle();

    await openSettings();
    await settle();
    expect(screen.queryByRole('listbox', { name: 'Tresoreinträge' })).toBeNull();
    await goTo('Alle Einträge');
    const returned = await screen.findByRole('listbox', { name: 'Tresoreinträge' });
    await settle();

    // Scrolled just far enough: the row is the last one of the 540 px viewport.
    expect(returned.scrollTop).toBe(105 * ENTRY_ROW_HEIGHT - 540);
    // The virtual window follows in the next animation frame, whose timing differs by platform.
    await waitFor(() => expect(currentOption()).toEqual(['Synthetischer Eintrag 105']));
  });

  it('beginnt nach einer geänderten Suche mit einer neuen Liste am Anfang', async () => {
    const api = createApi(unlockedState);
    scrollableVault(api);
    const entryList = await renderScrolledList(api);

    fireEvent.change(screen.getByLabelText('Tresor durchsuchen'), {
      target: { value: 'Synthetischer' },
    });
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'Synthetischer' }),
      ),
    );
    await waitFor(() => expect(screen.getByRole('listbox')).not.toBe(entryList));
    const searchedList = screen.getByRole('listbox');

    expect(searchedList.scrollTop).toBe(0);
    expect(await within(searchedList).findByText('Synthetischer Eintrag 001')).toBeInTheDocument();
    expect(within(searchedList).queryByText('Synthetischer Eintrag 101')).not.toBeInTheDocument();
  });

  it('rollt nur zu einer Zeile, die der Benutzer wählt, und nicht beim Auswählen aller Einträge', async () => {
    const api = createApi(unlockedState);
    scrollableVault(api);
    const entryList = await renderScrolledList(api);

    // The 101st row is cut off at the top. Picking it brings it into view.
    entryList.scrollTop = 100 * ENTRY_ROW_HEIGHT + ENTRY_ROW_HEIGHT / 2;
    fireEvent.scroll(entryList);
    fireEvent.click(within(entryList).getByText('Synthetischer Eintrag 101'));
    expect(entryList.scrollTop).toBe(100 * ENTRY_ROW_HEIGHT);
    await screen.findByRole('option', { name: /Synthetischer Eintrag 101/u, current: true });

    // Checking everything (Strg+A in the list) keeps the open entry. The list stays where it is.
    fireEvent.keyDown(screen.getByRole('option', { name: /Synthetischer Eintrag 101/u }), {
      key: 'a',
      ctrlKey: true,
    });
    expect(
      await within(screen.getByRole('region', { name: 'Batch-Aktionen' })).findByText(
        '300 ausgewählt',
      ),
    ).toBeInTheDocument();
    await settle();
    expect(entryList.scrollTop).toBe(100 * ENTRY_ROW_HEIGHT);
    expect(within(entryList).getByText('Synthetischer Eintrag 101')).toBeInTheDocument();
    expect(
      screen.getByRole('option', { name: /Synthetischer Eintrag 101/u, current: true }),
    ).toBeInTheDocument();
  });

  it('rollt einen aufzudeckenden Eintrag einmal je Aufforderung in den sichtbaren Bereich', async () => {
    const entries: EntrySummary[] = Array.from({ length: 300 }, (_, index) => ({
      ...entrySummary,
      id: `synthetic-entry-${String(index + 1).padStart(3, '0')}`,
      title: `Synthetischer Eintrag ${String(index + 1).padStart(3, '0')}`,
    }));
    const late: EntrySummary = { ...entrySummary, id: 'late-entry', title: 'Später Eintrag' };
    const onRevealed = vi.fn();
    const list = (rows: EntrySummary[], reveal: { entryId: string; token: number } | null) => (
      <EntryList
        section="all"
        title="Alle Einträge"
        viewMenu={null}
        entries={rows}
        sort="updated"
        primaryEntryId={null}
        selectedEntryIds={[]}
        filters={{ types: [], tags: [], folderId: null, security: [] }}
        search=""
        viewActive={false}
        loading={false}
        refreshing={false}
        error={null}
        reveal={reveal}
        knownFolders={[]}
        focusMode={false}
        onFiltersChange={vi.fn()}
        onSaveView={vi.fn()}
        onManageTags={vi.fn()}
        onSortChange={vi.fn()}
        onSelectionChange={vi.fn()}
        onNew={vi.fn()}
        onImport={vi.fn()}
        onClearSearch={vi.fn()}
        onRetry={vi.fn()}
        onRevealed={onRevealed}
        onToggleFavorite={vi.fn()}
      />
    );
    const view = render(list(entries, null));
    const entryList = screen.getByRole('listbox');
    expect(entryList.scrollTop).toBe(0);

    // The 200th row ends at 200 row pitches; the viewport of the test environment is 540 high.
    view.rerender(list(entries, { entryId: entries[199]!.id, token: 1 }));
    expect(entryList.scrollTop).toBe(200 * ENTRY_ROW_HEIGHT - 540);
    await within(entryList).findByText('Synthetischer Eintrag 200');

    // The user scrolls away. A refresh of the rows does not pull the list back.
    entryList.scrollTop = 0;
    fireEvent.scroll(entryList);
    view.rerender(list([...entries], { entryId: entries[199]!.id, token: 1 }));
    expect(entryList.scrollTop).toBe(0);

    view.rerender(list(entries, { entryId: entries[199]!.id, token: 2 }));
    expect(entryList.scrollTop).toBe(200 * ENTRY_ROW_HEIGHT - 540);

    // A row that is not listed yet is revealed as soon as it is.
    view.rerender(list(entries, { entryId: late.id, token: 3 }));
    expect(entryList.scrollTop).toBe(200 * ENTRY_ROW_HEIGHT - 540);
    view.rerender(list([...entries, late], { entryId: late.id, token: 3 }));
    expect(entryList.scrollTop).toBe(301 * ENTRY_ROW_HEIGHT - 540);
    await within(entryList).findByText('Später Eintrag');
    expect(onRevealed.mock.calls).toEqual([[1], [2], [3]]);
  });

  it('rollt bei sichtbarer Auswahlleiste jede Zeile über die Leiste', () => {
    const entries: EntrySummary[] = Array.from({ length: 300 }, (_, index) => ({
      ...entrySummary,
      id: `synthetic-entry-${String(index + 1).padStart(3, '0')}`,
      title: `Synthetischer Eintrag ${String(index + 1).padStart(3, '0')}`,
    }));
    const list = (reveal: { entryId: string; token: number } | null) => (
      <EntryList
        section="all"
        title="Alle Einträge"
        viewMenu={null}
        entries={entries}
        sort="updated"
        primaryEntryId={null}
        selectedEntryIds={[entries[0]!.id]}
        filters={{ types: [], tags: [], folderId: null, security: [] }}
        search=""
        viewActive={false}
        loading={false}
        refreshing={false}
        error={null}
        reveal={reveal}
        knownFolders={[]}
        focusMode={false}
        toolbar={<section aria-label="Batch-Aktionen" />}
        onFiltersChange={vi.fn()}
        onSaveView={vi.fn()}
        onManageTags={vi.fn()}
        onSortChange={vi.fn()}
        onSelectionChange={vi.fn()}
        onNew={vi.fn()}
        onImport={vi.fn()}
        onClearSearch={vi.fn()}
        onRetry={vi.fn()}
        onRevealed={vi.fn()}
        onToggleFavorite={vi.fn()}
      />
    );
    const view = render(list(null));
    const entryList = screen.getByRole('listbox');

    // The bar covers the lowest BATCH_BAR_INSET pixels of the 540 px viewport.
    view.rerender(list({ entryId: entries[199]!.id, token: 1 }));
    expect(entryList.scrollTop).toBe(200 * ENTRY_ROW_HEIGHT - (540 - BATCH_BAR_INSET));
    // The last row can be scrolled above the bar, and the list keeps that position.
    view.rerender(list({ entryId: entries[299]!.id, token: 2 }));
    expect(entryList.scrollTop).toBe(300 * ENTRY_ROW_HEIGHT + BATCH_BAR_INSET - 540);
    fireEvent.scroll(entryList);
    expect(entryList.scrollTop).toBe(300 * ENTRY_ROW_HEIGHT + BATCH_BAR_INSET - 540);
  });

  it('beginnt eine kürzere Liste nach einem Bereichswechsel am Anfang statt am Ende', async () => {
    const api = createApi(unlockedState);
    const summaries: EntrySummary[] = Array.from({ length: 120 }, (_, index) => ({
      ...entrySummary,
      id: `synthetic-entry-${String(index + 1).padStart(3, '0')}`,
      title: `Synthetischer Eintrag ${String(index + 1).padStart(3, '0')}`,
    }));
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      query.view === 'favorites' ? summaries.slice(0, 30) : summaries,
    );
    vi.mocked(api.entries.getDetail).mockImplementation(async ({ entryId }) => ({
      ...entryDetail,
      id: entryId,
    }));
    window.vaulta = api;

    render(<App />);
    const entryList = await screen.findByRole('listbox', { name: 'Tresoreinträge' });
    await within(entryList).findByText('Synthetischer Eintrag 001');
    entryList.scrollTop = 100 * ENTRY_ROW_HEIGHT;
    fireEvent.scroll(entryList);
    await within(entryList).findByText('Synthetischer Eintrag 101');

    await goTo('Favoriten');
    await waitFor(() =>
      expect(screen.getByRole('listbox', { name: 'Tresoreinträge' })).not.toBe(entryList),
    );
    const favorites = screen.getByRole('listbox', { name: 'Tresoreinträge' });
    await within(favorites).findByText('Synthetischer Eintrag 001');
    await settle();

    // 30 rows are shorter than the old scroll position. The new element starts at the top and
    // must stay there instead of being moved to its end.
    expect(favorites.scrollTop).toBe(0);
    expect(within(favorites).getByText('Synthetischer Eintrag 001')).toBeInTheDocument();
  });

  it('entprellt die Suche und verwirft eine verspÃ¤tete Antwort der vorherigen Abfrage', async () => {
    const api = createApi(unlockedState);
    const olderSearch = deferred<EntrySummary[]>();
    const currentSearch = deferred<EntrySummary[]>();
    vi.mocked(api.entries.list).mockImplementation((query) => {
      if (query.search === 'alt') return olderSearch.promise;
      if (query.search === 'neu') return currentSearch.promise;
      return Promise.resolve([entrySummary]);
    });
    window.vaulta = api;

    render(<App />);

    const search = await screen.findByLabelText('Tresor durchsuchen');
    await screen.findByRole('listbox');
    vi.mocked(api.entries.list).mockClear();
    vi.useFakeTimers();
    try {
      fireEvent.change(search, { target: { value: 'alt' } });
      await act(async () => {
        vi.advanceTimersByTime(199);
      });
      expect(api.entries.list).not.toHaveBeenCalled();

      await act(async () => {
        vi.advanceTimersByTime(1);
      });
      expect(api.entries.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'alt' }));

      fireEvent.change(search, { target: { value: 'neu' } });
      await act(async () => {
        olderSearch.resolve([{ ...entrySummary, title: 'Veraltetes Ergebnis' }]);
        await Promise.resolve();
      });
      expect(screen.queryByText('Veraltetes Ergebnis')).not.toBeInTheDocument();

      await act(async () => {
        vi.advanceTimersByTime(200);
      });
      expect(api.entries.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'neu' }));

      await act(async () => {
        currentSearch.resolve([{ ...entrySummary, title: 'Aktuelles Ergebnis' }]);
        await Promise.resolve();
      });
      expect(screen.getByText('Aktuelles Ergebnis')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('zeigt die von Main gemeldete Frist der automatischen Sperre', async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setInterval', 'clearInterval'],
      now: new Date('2026-07-14T10:00:00.000Z'),
    });
    try {
      const state: AppState = { ...unlockedState, autoLockAt: '2026-07-14T10:05:00.000Z' };
      const api = createApi(state);
      window.vaulta = api;

      render(<App />);

      const lock = await screen.findByRole('button', { name: /^Jetzt sperren/u });
      // findByRole can return before React ran the effects of the commit it saw, and the
      // countdown's interval is one of them. Without it the faked clock would tick nothing.
      await act(async () => {
        await Promise.resolve();
      });
      const label = (countdown: string) => `Jetzt sperren. Automatische Sperre in ${countdown}`;
      expect(lock).toHaveAccessibleName(label('05:00'));
      act(() => {
        vi.advanceTimersByTime(240_400);
      });
      expect(lock).toHaveAccessibleName(label('01:00'));

      // The user is active: main reports the moved deadline, the application state stays as it is.
      const callsBefore = countBridgeCalls(api);
      act(() => {
        main(api).emit('onAutoLockDeadlineChanged', { autoLockAt: '2026-07-14T10:08:00.400Z' });
      });
      expect(lock).toHaveAccessibleName(label('04:00'));
      expect(countBridgeCalls(api)).toBe(callsBefore);
      act(() => {
        vi.advanceTimersByTime(29_600);
      });
      expect(lock).toHaveAccessibleName(label('03:31'));

      // Anything but a date or null is not a deadline.
      act(() => {
        main(api).emit('onAutoLockDeadlineChanged', { autoLockAt: 'kein Datum' });
        main(api).emit('onAutoLockDeadlineChanged', { autoLockAt: 42 } as never);
        main(api).emit('onAutoLockDeadlineChanged', undefined as never);
      });
      expect(lock).toHaveAccessibleName(label('03:31'));

      // A later application state with another deadline wins, also between two ticks.
      act(() => {
        vi.advanceTimersByTime(400);
        main(api).emit('onStateChanged', { ...state, autoLockAt: '2026-07-14T10:09:30.400Z' });
      });
      expect(lock).toHaveAccessibleName(label('05:00'));
      act(() => {
        main(api).emit('onStateChanged', { ...state, autoLockAt: '2026-07-14T10:06:30.000Z' });
      });
      expect(lock).toHaveAccessibleName(label('02:00'));

      // No timer runs: nothing to count down.
      act(() => {
        main(api).emit('onAutoLockDeadlineChanged', { autoLockAt: null });
      });
      expect(lock).toHaveAccessibleName(label('00:00'));
    } finally {
      vi.useRealTimers();
    }
  });
  // Two vaults, so that the title bar has the vault picker, which shows the entry counts.
  const stateWithEntryCount = (entryCount: number): AppState => ({
    ...unlockedState,
    vaults: [
      { ...unlockedState.vaults[0]!, entryCount },
      { ...unlockedState.vaults[0]!, id: 'vault-2', name: 'Arbeit', entryCount: 0 },
    ],
  });
  /** Waits until the vault picker shows this entry count for the active vault 'Privat'. */
  const expectEntryCount = async (count: number) => {
    const trigger = await screen.findByRole('button', { name: 'Aktiven Tresor wählen' });
    if (trigger.getAttribute('aria-expanded') !== 'true') fireEvent.click(trigger);
    const options = await screen.findByRole('listbox', { name: 'Verfügbare Tresore' });
    expect(within(options).getByRole('option', { name: /^Privat/u })).toHaveTextContent(
      `${String(count)} ${count === 1 ? 'Eintrag' : 'Einträge'} · 0 im Papierkorb`,
    );
    fireEvent.click(trigger);
  };

  it('zeigt die Eintragszahl eines von Main gemeldeten Zustands an', async () => {
    const api = createApi(stateWithEntryCount(1));
    window.vaulta = api;
    render(<App />);
    await expectEntryCount(1);

    act(() => {
      main(api).emit('onStateChanged', stateWithEntryCount(301));
    });

    await expectEntryCount(301);
  });

  it('behält nach dem Speichern der Einstellungen den von Main gemeldeten Zustand', async () => {
    const api = createApi(stateWithEntryCount(1));
    const reply = deferred<VaultaSettings>();
    vi.mocked(api.settings.update).mockImplementation(() => reply.promise);
    window.vaulta = api;
    render(<App />);

    await openSettings();
    const option = await screen.findByRole('checkbox', { name: /^Beim Minimieren sperren/u });
    fireEvent.click(option);
    await waitFor(() => expect(api.settings.update).toHaveBeenCalled());

    // Main pushes its state before it answers, and it knows an entry the renderer's copy lacks.
    act(() => {
      main(api).emit('onStateChanged', stateWithEntryCount(301));
    });
    await expectEntryCount(301);
    await act(async () => {
      reply.resolve({ ...EXISTING_PROFILE_SETTINGS, lockOnMinimize: true });
      await Promise.resolve();
    });

    expect(await screen.findByText('Gespeichert')).toBeInTheDocument();
    expect(option).toBeChecked();
    await expectEntryCount(301);
  });

  it('behält nach der Wahl des Backup-Ordners den von Main gemeldeten Zustand', async () => {
    const api = createApi(stateWithEntryCount(1));
    const reply = deferred<VaultaSettings>();
    vi.mocked(api.backup.chooseFolder).mockResolvedValue('Sicherungen');
    vi.mocked(api.settings.update).mockImplementation(() => reply.promise);
    window.vaulta = api;
    render(<App />);

    await openSettings('Backups');
    fireEvent.click(await screen.findByRole('button', { name: 'Ordner wählen' }));
    // Saved as soon as the folder dialog returns, without a further step.
    await waitFor(() =>
      expect(api.settings.update).toHaveBeenCalledWith({
        settings: { ...EXISTING_PROFILE_SETTINGS, backupFolder: 'Sicherungen' },
      }),
    );

    act(() => {
      main(api).emit('onStateChanged', stateWithEntryCount(301));
    });
    await act(async () => {
      reply.resolve({ ...EXISTING_PROFILE_SETTINGS, backupFolder: 'Sicherungen' });
      await Promise.resolve();
    });

    expect(await screen.findByText('Sicherungen')).toBeInTheDocument();
    await expectEntryCount(301);
  });

  it('ändert keinen Backup-Ordner, wenn die Ordnerwahl abgebrochen wird', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.backup.chooseFolder).mockResolvedValue(null);
    window.vaulta = api;
    render(<App />);

    await openSettings('Backups');
    fireEvent.click(await screen.findByRole('button', { name: 'Ordner wählen' }));
    await waitFor(() => expect(api.backup.chooseFolder).toHaveBeenCalledTimes(1));
    expect(screen.getByText('Noch kein Ordner gewählt')).toBeInTheDocument();
    expect(api.settings.update).not.toHaveBeenCalled();
  });

  it('fasst die Backup-Einstellungen im Backup-Tab nur zusammen und verweist auf die Einstellungen', async () => {
    const api = createApi({
      ...unlockedState,
      settings: { ...EXISTING_PROFILE_SETTINGS, backupFolder: 'D:\\Sicherungen' },
    });
    window.vaulta = api;
    render(<App />);

    await openTool('Sichern & Exportieren', 'Backup');
    expect(await screen.findByText('D:\\Sicherungen')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ordner wählen' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'In den Einstellungen ändern' }));

    expect(await screen.findByRole('tab', { name: 'Backups' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(screen.getByRole('button', { name: 'Ordner wählen' })).toBeInTheDocument();
    expect(api.backup.chooseFolder).not.toHaveBeenCalled();
    expect(api.settings.update).not.toHaveBeenCalled();
  });

  it('verwirft einen abgefragten Zustand, den ein gemeldeter Zustand überholt hat', async () => {
    const lockedState: AppState = {
      ...unlockedState,
      locked: true,
      activeVaultId: null,
      vaults: [],
      settings: null,
      autoLockAt: null,
    };
    const api = createApi(lockedState);
    const pulled = deferred<AppState>();
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(lockedState)
      .mockImplementation(() => pulled.promise);
    window.vaulta = api;
    render(<App />);

    fireEvent.change(await screen.findByLabelText('Master-Passwort'), {
      target: { value: 'sehr-langes-master-passwort' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Kryptris entsperren' }));
    await waitFor(() => expect(api.system.getState).toHaveBeenCalledTimes(2));

    // The pull is on the way; main pushes a state that already contains a later change.
    act(() => {
      main(api).emit('onStateChanged', stateWithEntryCount(5));
    });
    await expectEntryCount(5);
    await act(async () => {
      pulled.resolve(stateWithEntryCount(7));
      await Promise.resolve();
    });

    // The unlock flow reports success after its pull was answered.
    expect(await screen.findByText('Tresor entsperrt')).toBeInTheDocument();
    await expectEntryCount(5);
  });

  it('behält nach der Sperrmeldung keine Tresordaten im Anwendungszustand', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    const { result } = renderHook(() => useVaultaState());
    await waitFor(() => expect(result.current.state?.vaults).toHaveLength(1));
    const pulled = deferred<AppState>();
    vi.mocked(api.system.getState).mockImplementation(() => pulled.promise);
    let refreshed: Promise<void> = Promise.resolve();
    act(() => {
      refreshed = result.current.refreshState();
    });

    // Main's own locked state has not arrived yet.
    act(() => {
      main(api).emit('onLocked');
    });

    const scrubbed: AppState = {
      ...unlockedState,
      locked: true,
      activeVaultId: null,
      vaults: [],
      settings: null,
      autoLockAt: null,
    };
    expect(result.current.state).toEqual(scrubbed);
    expect(JSON.stringify(result.current.state)).not.toContain('Privat');

    // Neither a snapshot requested before the lock nor a late settings reply brings data back.
    await act(async () => {
      pulled.resolve(unlockedState);
      await refreshed;
      result.current.patchSettings(EXISTING_PROFILE_SETTINGS);
    });
    expect(result.current.state).toEqual(scrubbed);
  });

  it('entfernt beim Sperren alle Meldungen', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Passwort kopieren' }));
    expect(await screen.findByText('Passwort kopiert')).toBeInTheDocument();

    act(() => {
      main(api).emit('onLocked');
    });

    expect(screen.queryByText('Passwort kopiert')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Master-Passwort')).toBeInTheDocument();
  });

  it('öffnet das Fehlerprotokoll und bestätigt es an Ort und Stelle', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.system.openErrorLog)
      .mockResolvedValueOnce({ empty: false })
      .mockResolvedValueOnce({ empty: true })
      .mockRejectedValueOnce(
        mainError('Der Ordner konnte nicht geöffnet werden.', 'Versuche es erneut.'),
      );
    window.vaulta = api;
    render(<App />);

    await openSettings();
    fireEvent.click(await screen.findByRole('tab', { name: 'Erweitert' }));
    expect(await screen.findByRole('heading', { name: 'Fehlerprotokoll' })).toBeInTheDocument();
    // The first section of the tab, so the button is in view without scrolling.
    expect(
      within(screen.getByRole('tabpanel'))
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent)[0],
    ).toBe('Fehlerprotokoll');
    expect(
      screen.getByText(/Technische Fehler ohne Inhalte .* wird nie gesendet\./u),
    ).toBeInTheDocument();
    const open = screen.getByRole('button', { name: 'Protokoll öffnen' });

    fireEvent.click(open);
    expect(await screen.findByText('Ordner geöffnet')).toBeInTheDocument();
    fireEvent.click(open);
    expect(await screen.findByText('Das Protokoll ist leer.')).toBeInTheDocument();
    expect(screen.queryByText('Ordner geöffnet')).not.toBeInTheDocument();
    fireEvent.click(open);
    const failure = await screen.findByRole('alert');
    expect(failure).toHaveTextContent('Protokoll konnte nicht geöffnet werden');
    expect(failure).toHaveTextContent('Der Ordner konnte nicht geöffnet werden.');
    expect(failure).toHaveTextContent('Versuche es erneut.');
    expect(api.system.openErrorLog).toHaveBeenCalledTimes(3);
  });

  const secondVault: VaultSummary = {
    id: 'vault-2',
    name: 'Arbeit',
    color: '#8b5cf6',
    entryCount: 0,
    deletedCount: 0,
    updatedAt: '2026-08-09T10:00:00.000Z',
  };
  const twoVaults: AppState = { ...unlockedState, vaults: [...unlockedState.vaults, secondVault] };
  const bankFolder: Folder = {
    id: 'folder-bank',
    name: 'Bank',
    color: '#25d2c8',
    createdAt: '2026-07-14T02:00:00.000Z',
  };
  const bankView: SavedView = {
    id: 'saved-view-bank',
    vaultId: 'vault-1',
    name: 'Bankansicht',
    filters: {
      search: '',
      view: 'all',
      types: [],
      tags: [],
      folderId: bankFolder.id,
      security: [],
      smartView: null,
    },
    order: 0,
    createdAt: '2026-07-14T02:00:00.000Z',
    updatedAt: '2026-07-14T02:00:00.000Z',
    invalidReferences: { folder: false, tags: [] },
  };
  const reportWithoutTwoFactor = (entries: number): SecurityReport => ({
    generatedAt: '2026-07-14T02:00:00.000Z',
    score: 80,
    counts: { good: 0, info: entries, warning: 0, critical: 0 },
    findings: Array.from({ length: entries }, (_unused, index) => ({
      id: `finding-${String(index)}`,
      entryId: `entry-${String(index + 1)}`,
      entryTitle: 'Synthetischer Eintrag',
      kind: 'two-factor-missing' as const,
      severity: 'info' as const,
      title: 'Zwei-Faktor-Schutz nicht markiert',
      recommendation: 'Prüfe den Schutz beim Dienst.',
    })),
    networkUsed: false,
  });
  /** What the four resources of the workspace have asked main so far. */
  const vaultDataCalls = (api: VaultaApi) => ({
    folders: vi.mocked(api.vaults.listFolders).mock.calls.length,
    tags: vi.mocked(api.productivity.listTags).mock.calls.length,
    savedViews: vi.mocked(api.productivity.listSavedViews).mock.calls.length,
    overview: vi.mocked(api.security.scan).mock.calls.length,
  });
  /** Lets answers that are on their way arrive and React finish the commits they cause. */
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  /** The workspace is on screen and everything it asks at mount has been answered. */
  const renderSettledWorkspace = async (api: VaultaApi) => {
    window.vaulta = api;
    render(<App />);
    await screen.findByRole('heading', { name: 'GitHub' });
    // The lifecycle check has answered.
    await expectViewCount('Ohne Zwei-Faktor-Schutz', 0);
    await settle();
  };

  it('zählt Einträge mit Handlungsbedarf am Sicherheit-Eintrag der Navigation statt in einem Banner über der Liste', async () => {
    const api = createApi(unlockedState);
    const finding = (
      entryId: string,
      kind: SecurityReport['findings'][number]['kind'],
      severity: SecurityReport['findings'][number]['severity'],
    ): SecurityReport['findings'][number] => ({
      id: `${entryId}-${kind}`,
      entryId,
      entryTitle: 'Synthetischer Eintrag',
      kind,
      severity,
      title: 'Befund',
      recommendation: 'Prüfen.',
    });
    const report = (findings: SecurityReport['findings']): SecurityReport => ({
      ...reportWithoutTwoFactor(0),
      findings,
    });
    const first = deferred<SecurityReport>();
    vi.mocked(api.security.scan).mockImplementationOnce(() => first.promise);
    window.vaulta = api;
    render(<App />);
    await screen.findByRole('heading', { name: 'GitHub' });
    await settle();

    // No answer yet: no badge, and no number in the Ansicht menu.
    await expectSecurityBadge(0);
    await expectViewCount('Rotation fällig', null);
    await act(async () => {
      first.resolve(
        report([
          finding('entry-1', 'rotation-due', 'warning'),
          finding('entry-1', 'expiry-reminder-due', 'warning'),
          finding('entry-2', 'rotation-due', 'warning'),
          finding('entry-3', 'two-factor-missing', 'info'),
        ]),
      );
      await Promise.resolve();
    });
    // Two entries, not three findings; the info finding does not count.
    await expectSecurityBadge(2);
    expect(document.querySelector('.nav-item__badge--critical')).toBeNull();
    await expectViewCount('Rotation fällig', 2);
    await expectViewCount('Ohne Zwei-Faktor-Schutz', 1);
    // Nothing sits between the list header and the rows.
    const list = screen.getByRole('region', { name: 'Eintragsliste' });
    expect(within(list).queryByText(/Lebenszyklus im Blick/u)).toBeNull();
    expect(within(list).queryByRole('button', { name: /^Ohne 2FA/u })).toBeNull();

    // The badge follows a change on any page, also while the list is not on screen.
    await openSettings();
    vi.mocked(api.security.scan).mockResolvedValue(
      report([
        finding('entry-2', 'rotation-due', 'warning'),
        finding('entry-4', 'rotation-due', 'critical'),
      ]),
    );
    act(() => {
      main(api).vaultChanged();
    });
    await expectSecurityBadge(2);
    await waitFor(() =>
      expect(document.querySelector('.nav-item__badge--critical')).not.toBeNull(),
    );

    vi.mocked(api.security.scan).mockResolvedValue(
      report([finding('entry-3', 'two-factor-missing', 'info')]),
    );
    act(() => {
      main(api).vaultChanged();
    });
    await waitFor(() => expect(api.security.scan).toHaveBeenCalledTimes(3));
    await expectSecurityBadge(0);
  });

  it('nennt einen einzelnen Eintrag mit Handlungsbedarf in der Einzahl', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.security.scan).mockResolvedValue({
      ...reportWithoutTwoFactor(0),
      findings: [
        {
          id: 'finding-rotation',
          entryId: 'entry-1',
          entryTitle: 'Synthetischer Eintrag',
          kind: 'rotation-due',
          severity: 'warning',
          title: 'Rotation fällig',
          recommendation: 'Passwort wechseln.',
        },
      ],
    });
    window.vaulta = api;
    render(<App />);
    await expectSecurityBadge(1);
    await openSecurity();
    expect(
      screen.getByRole('button', {
        name: 'Sicherheit, 1 Eintrag mit Handlungsbedarf',
      }),
    ).toHaveAttribute('aria-current', 'page');
  });

  it('blendet die Zahl am Sicherheit-Eintrag aus, wenn ein späterer Check fehlschlägt', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.security.scan).mockResolvedValue({
      ...reportWithoutTwoFactor(0),
      findings: [
        {
          id: 'finding-rotation',
          entryId: 'entry-1',
          entryTitle: 'Synthetischer Eintrag',
          kind: 'rotation-due',
          severity: 'warning',
          title: 'Rotation fällig',
          recommendation: 'Passwort wechseln.',
        },
      ],
    });
    window.vaulta = api;
    render(<App />);
    await expectSecurityBadge(1);

    // The older answer stays in memory, but a number without a current check would be stale.
    vi.mocked(api.security.scan).mockRejectedValue(mainError('Der Check ist fehlgeschlagen.'));
    act(() => {
      main(api).vaultChanged();
    });
    await waitFor(() => expect(api.security.scan).toHaveBeenCalledTimes(2));
    await expectSecurityBadge(0);
  });

  it('meldet den Sicherheitscheck weder nach dem Entsperren noch nach einem Tresorwechsel als Erfolg', async () => {
    const api = createApi(twoVaults);
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(twoVaults)
      .mockResolvedValue({ ...twoVaults, activeVaultId: secondVault.id });
    vi.mocked(api.security.scan).mockImplementation(async (vaultId) =>
      reportWithoutTwoFactor(vaultId === secondVault.id ? 2 : 1),
    );
    window.vaulta = api;
    render(<App />);

    // The number is on screen, so the report has arrived.
    await expectViewCount('Ohne Zwei-Faktor-Schutz', 1);
    expect(screen.queryByText('Lokaler Sicherheitscheck abgeschlossen')).not.toBeInTheDocument();
    expect(api.security.scan).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Aktiven Tresor wählen' }));
    fireEvent.click(await screen.findByRole('option', { name: /Arbeit/u }));

    await expectViewCount('Ohne Zwei-Faktor-Schutz', 2);
    expect(screen.queryByText('Lokaler Sicherheitscheck abgeschlossen')).not.toBeInTheDocument();
    expect(api.security.scan).toHaveBeenLastCalledWith(secondVault.id);
  });

  it('aktualisiert die Lebenszyklus-Übersicht nach einer Änderungsmeldung', async () => {
    const api = createApi(unlockedState);
    let withoutTwoFactor = 3;
    vi.mocked(api.security.scan).mockImplementation(async () =>
      reportWithoutTwoFactor(withoutTwoFactor),
    );
    window.vaulta = api;
    render(<App />);
    await expectViewCount('Ohne Zwei-Faktor-Schutz', 3);

    // Any commit main announces: an edit, a background sweep, a new UTC day.
    withoutTwoFactor = 2;
    act(() => {
      main(api).vaultChanged();
    });

    await expectViewCount('Ohne Zwei-Faktor-Schutz', 2);
    expect(api.security.scan).toHaveBeenCalledTimes(2);
    // Settled on the new answer: no request is still on its way.
    await settle();
    expect(api.security.scan).toHaveBeenCalledTimes(2);
  });

  it('zeigt ein beim Speichern neu vergebenes Tag in der Tag-Verwaltung', async () => {
    const api = createApi(unlockedState);
    const editModel: VaultEntry = {
      id: entrySummary.id,
      vaultId: entrySummary.vaultId,
      title: entrySummary.title,
      folderId: entrySummary.folderId,
      tags: [...entrySummary.tags],
      favorite: entrySummary.favorite,
      note: entryDetail.note,
      customFields: [],
      attachments: [],
      data: {
        type: 'credential',
        value: {
          username: 'synthetisch@example.test',
          password: 'synthetisches-passwort',
          websites: [],
          appNames: [],
        },
      },
      lifecycle: structuredClone(entryDetail.lifecycle),
      createdAt: entryDetail.createdAt,
      updatedAt: entryDetail.updatedAt,
      secretChangedAt: entryDetail.updatedAt,
      lastUsedAt: null,
      deletedAt: null,
    };
    let saved = false;
    vi.mocked(api.entries.getEditModel).mockResolvedValue(editModel);
    vi.mocked(api.entries.update).mockImplementation(async () => {
      saved = true;
      return entrySummary;
    });
    vi.mocked(api.productivity.listTags).mockImplementation(async () =>
      saved
        ? [
            { name: 'Entwicklung', normalizedName: 'entwicklung', usageCount: 1 },
            { name: 'Ganz-Neu', normalizedName: 'ganz-neu', usageCount: 1 },
          ]
        : [{ name: 'Entwicklung', normalizedName: 'entwicklung', usageCount: 1 }],
    );
    await renderSettledWorkspace(api);

    fireEvent.click(screen.getByTestId('edit-entry-button'));
    const editor = await screen.findByRole('dialog', { name: 'Eintrag bearbeiten' });
    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'GitHub neu' } });
    fireEvent.click(within(editor).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(api.entries.update).toHaveBeenCalled());
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Eintrag bearbeiten' })).not.toBeInTheDocument(),
    );

    await openTool('Tags verwalten');
    const tagDialog = await screen.findByRole('dialog', { name: 'Tags verwalten' });
    expect(await within(tagDialog).findByLabelText('Tag Ganz-Neu umbenennen')).toBeInTheDocument();
  });

  it('lädt nach einer Meldung über geänderte Ansichten nur die gespeicherten Ansichten neu', async () => {
    const api = createApi(unlockedState);
    await renderSettledWorkspace(api);
    expect(await savedViewNames()).toEqual([]);
    const before = vaultDataCalls(api);

    vi.mocked(api.productivity.listSavedViews).mockResolvedValue([bankView]);
    act(() => {
      main(api).vaultChanged('vault-1', 'views');
    });

    await waitFor(() => expect(vaultDataCalls(api).savedViews).toBe(before.savedViews + 1));
    await settle();
    expect(await savedViewNames()).toEqual(['Bankansicht']);
    expect(vaultDataCalls(api)).toEqual({ ...before, savedViews: before.savedViews + 1 });
  });

  it('verliert beim zweimaligen Verschieben einer Ansicht die erste Verschiebung nicht, solange die Ansichten nachgeladen werden', async () => {
    const api = createApi(unlockedState);
    const named = (name: string, order: number): SavedView => ({
      ...bankView,
      id: `saved-view-${name}`,
      name,
      order,
    });
    let stored = [named('A', 0), named('B', 1), named('C', 2)];
    vi.mocked(api.productivity.listSavedViews).mockResolvedValue(stored);
    vi.mocked(api.productivity.reorderSavedViews).mockImplementation(async ({ orderedIds }) => {
      stored = orderedIds.map((id, order) => ({
        ...stored.find((view) => view.id === id)!,
        order,
      }));
      return stored;
    });
    await renderSettledWorkspace(api);
    // The views asked for after each move have not arrived yet.
    vi.mocked(api.productivity.listSavedViews).mockImplementation(
      () => deferred<SavedView[]>().promise,
    );

    await chooseView('Gespeicherte Ansichten verwalten');
    const manager = await screen.findByRole('dialog', { name: 'Gespeicherte Ansichten verwalten' });
    const moveDown = (name: string) =>
      within(manager)
        .getByLabelText(`Name von ${name}`)
        .closest('.saved-view-manager__row')!
        .querySelector<HTMLButtonElement>('button[aria-label="Nach unten"]')!;
    fireEvent.click(moveDown('A'));
    await waitFor(() => expect(api.productivity.reorderSavedViews).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(moveDown('A')).toBeEnabled());
    fireEvent.click(moveDown('A'));
    await waitFor(() => expect(api.productivity.reorderSavedViews).toHaveBeenCalledTimes(2));
    await settle();

    expect(stored.map((view) => view.name)).toEqual(['B', 'C', 'A']);
    expect(
      within(manager)
        .getAllByLabelText(/^Name von /u)
        .map((input) => (input as HTMLInputElement).value),
    ).toEqual(['B', 'C', 'A']);
  });

  it('lädt nach einer Meldung nur über Einträge Liste, Eintrag und Übersicht, aber nicht Ordner, Tags und Ansichten neu', async () => {
    const api = createApi(unlockedState);
    await renderSettledWorkspace(api);
    const before = vaultDataCalls(api);
    const lists = vi.mocked(api.entries.list).mock.calls.length;
    const details = vi.mocked(api.entries.getDetail).mock.calls.length;

    act(() => {
      main(api).vaultChanged('vault-1', 'entries');
    });
    await waitFor(() => expect(vaultDataCalls(api).overview).toBe(before.overview + 1));
    await settle();

    expect(vi.mocked(api.entries.list).mock.calls.length).toBe(lists + 1);
    expect(vi.mocked(api.entries.getDetail).mock.calls.length).toBe(details + 1);
    expect(vaultDataCalls(api)).toEqual({ ...before, overview: before.overview + 1 });
  });

  it('warnt beim Anwenden einer Ansicht, deren Ordner inzwischen gelöscht wurde', async () => {
    const api = createApi(unlockedState);
    let folderDeleted = false;
    vi.mocked(api.vaults.listFolders).mockImplementation(async () =>
      folderDeleted ? [] : [bankFolder],
    );
    vi.mocked(api.vaults.deleteFolder).mockImplementation(async () => {
      folderDeleted = true;
    });
    // Main marks the reference as invalid when the views are listed again.
    vi.mocked(api.productivity.listSavedViews).mockImplementation(async () => [
      { ...bankView, invalidReferences: { folder: folderDeleted, tags: [] } },
    ]);
    await renderSettledWorkspace(api);

    await openTool('Ordner verwalten');
    const folderDialog = await screen.findByRole('dialog', { name: 'Ordner verwalten' });
    fireEvent.click(within(folderDialog).getByRole('button', { name: 'Bank löschen' }));
    expect(await screen.findByText('Ordner gelöscht')).toBeInTheDocument();
    // The folder list follows the commit as well.
    expect(await within(folderDialog).findByText('Noch keine Ordner')).toBeInTheDocument();
    await settle();

    await chooseView('Bankansicht');

    expect(
      await screen.findByText('Ansicht enthält nicht mehr verfügbare Filter'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ folderId: null }),
      ),
    );
  });

  it('fragt nach einer Nutzungsmeldung nichts ab', async () => {
    const api = createApi(unlockedState);
    await renderSettledWorkspace(api);
    const calls = countBridgeCalls(api);

    act(() => {
      main(api).vaultChanged('vault-1', 'usage');
    });
    await settle();
    expect(countBridgeCalls(api)).toBe(calls);

    // The same event as a content change is answered.
    act(() => {
      main(api).vaultChanged('vault-1', 'content');
    });
    await waitFor(() => expect(countBridgeCalls(api)).toBeGreaterThan(calls));
  });

  it('fragt nach einer Meldung für einen anderen Tresor nichts für den aktiven ab', async () => {
    const api = createApi(twoVaults);
    await renderSettledWorkspace(api);
    const calls = countBridgeCalls(api);
    const before = vaultDataCalls(api);

    act(() => {
      main(api).vaultChanged(secondVault.id, 'content');
    });
    await settle();
    expect(countBridgeCalls(api)).toBe(calls);

    // The active vault's own change asks for each of the four once.
    act(() => {
      main(api).vaultChanged('vault-1', 'content');
    });
    await settle();
    expect(vaultDataCalls(api)).toEqual({
      folders: before.folders + 1,
      tags: before.tags + 1,
      savedViews: before.savedViews + 1,
      overview: before.overview + 1,
    });
    expect(api.vaults.listFolders).toHaveBeenLastCalledWith('vault-1');
  });

  it('fragt nach einem gemeldeten Zustand mit unverändertem aktivem Tresor nichts ab', async () => {
    const api = createApi(stateWithEntryCount(1));
    await renderSettledWorkspace(api);
    const calls = countBridgeCalls(api);

    act(() => {
      main(api).emit('onStateChanged', stateWithEntryCount(301));
    });
    await settle();

    await expectEntryCount(301);
    expect(countBridgeCalls(api)).toBe(calls);
  });

  it('fragt nach einer Sperre mit laufendem Sicherheitscheck nichts mehr ab und meldet keinen Fehler', async () => {
    const api = createApi(unlockedState);
    const scan = deferred<SecurityReport>();
    vi.mocked(api.security.scan).mockImplementation(() => scan.promise);
    window.vaulta = api;
    render(<App />);
    await screen.findByRole('heading', { name: 'GitHub' });
    await waitFor(() => expect(api.security.scan).toHaveBeenCalled());
    await settle();
    const calls = countBridgeCalls(api);

    // Main sends the lock event first and then rejects what the lock interrupted.
    await act(async () => {
      main(api).emit('onLocked');
      scan.reject(new Error('Vaulta wurde während des Vorgangs gesperrt.'));
      await Promise.resolve();
    });
    // An event that names the ended session's vault, whoever sent it.
    act(() => {
      main(api).vaultChanged('vault-1', 'content');
    });
    await settle();

    expect(screen.getByLabelText('Master-Passwort')).toBeInTheDocument();
    expect(countBridgeCalls(api)).toBe(calls);
    expect(screen.queryByText('Sicherheit konnte nicht geprüft werden')).not.toBeInTheDocument();
  });

  it('lädt im StrictMode Ordner, Tags, Ansichten und Übersicht, ohne dass etwas hängen bleibt', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.vaults.listFolders).mockResolvedValue([bankFolder]);
    vi.mocked(api.productivity.listTags).mockResolvedValue([
      { name: 'Entwicklung', normalizedName: 'entwicklung', usageCount: 1 },
    ]);
    vi.mocked(api.productivity.listSavedViews).mockResolvedValue([bankView]);
    vi.mocked(api.security.scan).mockResolvedValue(reportWithoutTwoFactor(1));
    window.vaulta = api;
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );

    await expectViewCount('Ohne Zwei-Faktor-Schutz', 1);
    // Exactly one check per mount generation answered: nothing is left loading.
    expect(api.security.scan).toHaveBeenCalled();
    await waitFor(async () => expect(await savedViewNames()).toEqual(['Bankansicht']));
    await manageInList('Ordner verwalten');
    const folderDialog = await screen.findByRole('dialog', { name: 'Ordner verwalten' });
    expect(await within(folderDialog).findByText('Bank')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(folderDialog).not.toBeInTheDocument());
    await manageInList('Tags verwalten');
    const tagDialog = await screen.findByRole('dialog', { name: 'Tags verwalten' });
    expect(
      await within(tagDialog).findByLabelText('Tag Entwicklung umbenennen'),
    ).toBeInTheDocument();

    // A change is still followed after the doubled mount: nothing was left disposed.
    vi.mocked(api.security.scan).mockResolvedValue(reportWithoutTwoFactor(0));
    act(() => {
      main(api).vaultChanged();
    });
    await expectViewCount('Ohne Zwei-Faktor-Schutz', 0);
  });

  it('behält nach einem fehlgeschlagenen Aktualisieren die bisherigen Werte und meldet den Fehler einmal', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.vaults.listFolders).mockResolvedValue([bankFolder]);
    window.vaulta = api;
    const notify = vi.fn();
    const { result } = renderHook(() =>
      useVaultData({
        vaultId: 'vault-1',
        query: null,
        searchPending: false,
        detailEntryId: null,
        overviewVisible: true,
        notify,
      }),
    );
    await waitFor(() => expect(result.current.folders).toEqual([bankFolder]));
    await waitFor(() => expect(result.current.overviewLoading).toBe(false));

    vi.mocked(api.vaults.listFolders).mockRejectedValue(mainError('Lesefehler'));
    act(() => {
      main(api).vaultChanged();
    });
    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith('error', 'Ordner konnten nicht geladen werden', {
        message: 'Lesefehler',
        action: null,
        code: 'INTERNAL',
      }),
    );
    await settle();

    expect(notify).toHaveBeenCalledTimes(1);
    expect(api.vaults.listFolders).toHaveBeenCalledTimes(2);
    expect(result.current.folders).toEqual([bankFolder]);
  });

  it('verwirft beim Sperren, was der Arbeitsbereich aus dem Tresor geladen hat', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.vaults.listFolders).mockResolvedValue([bankFolder]);
    vi.mocked(api.productivity.listTags).mockResolvedValue([
      { name: 'Entwicklung', normalizedName: 'entwicklung', usageCount: 1 },
    ]);
    vi.mocked(api.productivity.listSavedViews).mockResolvedValue([bankView]);
    window.vaulta = api;
    const notify = vi.fn();
    // Without the App around it the hook stays mounted across the lock.
    const query: EntryListQuery = {
      vaultId: 'vault-1',
      search: '',
      view: 'all',
      types: [],
      tags: [],
      folderId: null,
      security: [],
      smartView: null,
    };
    const { result } = renderHook(() =>
      useVaultData({
        vaultId: 'vault-1',
        query,
        searchPending: false,
        detailEntryId: 'entry-1',
        overviewVisible: true,
        notify,
      }),
    );
    await waitFor(() => expect(result.current.savedViews).toEqual([bankView]));
    await waitFor(() => expect(result.current.overview).not.toBeNull());
    await waitFor(() => expect(result.current.entries).toEqual([entrySummary]));
    await waitFor(() => expect(result.current.detail).toEqual(entryDetail));
    await settle();
    const calls = countBridgeCalls(api);

    act(() => {
      main(api).emit('onLocked');
    });

    expect(result.current).toMatchObject({
      entries: [],
      entriesVersion: null,
      detail: null,
      folders: [],
      tags: [],
      savedViews: [],
      overview: null,
      overviewLoading: true,
    });
    act(() => {
      main(api).vaultChanged();
    });
    await settle();
    expect(countBridgeCalls(api)).toBe(calls);
    expect(notify).not.toHaveBeenCalled();
  });

  const allEntries: EntryListQuery = {
    vaultId: 'vault-1',
    search: '',
    view: 'all',
    types: [],
    tags: [],
    folderId: null,
    security: [],
    smartView: null,
  };
  /** The hook alone, settled, with a list on screen; `rerender` changes the query. */
  const renderSettledVaultData = async (api: VaultaApi) => {
    window.vaulta = api;
    const notify = vi.fn();
    const hook = renderHook(
      ({ query }: { query: EntryListQuery }) =>
        useVaultData({
          vaultId: 'vault-1',
          query,
          searchPending: false,
          detailEntryId: null,
          overviewVisible: true,
          notify,
        }),
      { initialProps: { query: allEntries } },
    );
    await waitFor(() => expect(hook.result.current.entries).toEqual([entrySummary]));
    await waitFor(() => expect(hook.result.current.overview).not.toBeNull());
    await settle();
    return hook;
  };

  it('hält gemeldete Änderungen zurück, bis der Handler die Ansicht geändert hat, und fragt dann einmal', async () => {
    const api = createApi(unlockedState);
    const { result } = await renderSettledVaultData(api);
    const calls = countBridgeCalls(api);

    const release = result.current.holdRefresh();
    act(() => {
      main(api).vaultChanged();
      main(api).vaultChanged();
    });
    await settle();
    expect(countBridgeCalls(api)).toBe(calls);

    act(() => release());
    await settle();
    expect(api.entries.list).toHaveBeenCalledTimes(2);
    expect(vaultDataCalls(api)).toEqual({ folders: 2, tags: 2, savedViews: 2, overview: 2 });
    // Released once: a second call changes nothing, and later changes are followed at once.
    act(() => release());
    act(() => {
      main(api).vaultChanged();
    });
    await settle();
    expect(api.entries.list).toHaveBeenCalledTimes(3);
  });

  it('fragt eine geänderte Abfrage sofort ab, auch während Änderungsmeldungen zurückgehalten werden', async () => {
    const api = createApi(unlockedState);
    const { result, rerender } = await renderSettledVaultData(api);

    const release = result.current.holdRefresh();
    act(() => {
      main(api).vaultChanged();
    });
    rerender({ query: { ...allEntries, search: 'Git' } });
    await settle();

    expect(vi.mocked(api.entries.list).mock.calls.map(([query]) => query.search)).toEqual([
      '',
      'Git',
    ]);
    expect(vaultDataCalls(api)).toEqual({ folders: 1, tags: 1, savedViews: 1, overview: 1 });
    act(() => release());
    await settle();
    expect(vi.mocked(api.entries.list).mock.calls.map(([query]) => query.search)).toEqual([
      '',
      'Git',
      'Git',
    ]);
  });

  it('gibt zurückgehaltene Änderungsmeldungen erst frei, wenn kein Handler sie mehr zurückhält', async () => {
    const api = createApi(unlockedState);
    const { result } = await renderSettledVaultData(api);
    const calls = countBridgeCalls(api);

    const releaseFirst = result.current.holdRefresh();
    const releaseSecond = result.current.holdRefresh();
    act(() => {
      main(api).vaultChanged();
    });
    act(() => {
      releaseFirst();
      // Not a second release: the other handler is still at work.
      releaseFirst();
    });
    await settle();
    expect(countBridgeCalls(api)).toBe(calls);

    act(() => releaseSecond());
    await settle();
    expect(api.entries.list).toHaveBeenCalledTimes(2);
  });

  it('behält das entschlüsselte Detail nicht, solange kein Eintrag geöffnet ist', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.getDetail).mockResolvedValue({
      ...entryDetail,
      note: 'Notiz im Klartext',
    });
    window.vaulta = api;
    const open: { detailEntryId: string | null; query: EntryListQuery | null } = {
      detailEntryId: entryDetail.id,
      query: allEntries,
    };
    const hook = renderHook(
      ({ detailEntryId, query }: typeof open) =>
        useVaultData({
          vaultId: 'vault-1',
          query,
          searchPending: false,
          detailEntryId,
          overviewVisible: false,
          notify: vi.fn(),
        }),
      { initialProps: open },
    );
    await waitFor(() => expect(hook.result.current.detail?.note).toBe('Notiz im Klartext'));
    await settle();

    // A tool view: no entry is open, and the decrypted detail is dropped.
    hook.rerender({ detailEntryId: null, query: null });
    await settle();
    hook.rerender(open);
    expect(hook.result.current.detail).toBeNull();
    expect(hook.result.current.detailLoading).toBe(true);
    await waitFor(() => expect(hook.result.current.detail?.note).toBe('Notiz im Klartext'));
    expect(api.entries.getDetail).toHaveBeenCalledTimes(2);
  });

  it('zeigt einen Fehler des geöffneten Eintrags erst, wenn die Liste geantwortet hat', async () => {
    const api = createApi(unlockedState);
    const listed = deferred<EntrySummary[]>();
    vi.mocked(api.entries.list).mockImplementation(() => listed.promise);
    vi.mocked(api.entries.getDetail).mockRejectedValue(
      mainError('Eintrag wurde nicht gefunden.', null, 'NOT_FOUND'),
    );
    window.vaulta = api;
    const { result } = renderHook(() =>
      useVaultData({
        vaultId: 'vault-1',
        query: allEntries,
        searchPending: false,
        detailEntryId: entryDetail.id,
        overviewVisible: false,
        notify: vi.fn(),
      }),
    );
    await waitFor(() => expect(api.entries.getDetail).toHaveBeenCalledTimes(1));
    await settle();
    // The entry may have left the vault: the list answer moves the selection before an error shows.
    expect(result.current.detailError).toBeNull();

    await act(async () => {
      listed.resolve([entrySummary]);
      await Promise.resolve();
    });
    await settle();
    expect(result.current.detailError?.message).toBe('Eintrag wurde nicht gefunden.');
  });

  // Main lists by title: Alpha, Beta, Gamma. "Zuletzt geändert" shows Beta, Gamma, Alpha.
  const alpha: EntrySummary = {
    ...entrySummary,
    id: 'entry-a',
    title: 'Alpha',
    updatedAt: '2026-07-10T00:00:00.000Z',
  };
  const beta: EntrySummary = {
    ...entrySummary,
    id: 'entry-b',
    title: 'Beta',
    updatedAt: '2026-07-12T00:00:00.000Z',
  };
  const gamma: EntrySummary = {
    ...entrySummary,
    id: 'entry-c',
    title: 'Gamma',
    updatedAt: '2026-07-11T00:00:00.000Z',
  };
  /** Answers list and detail from entries a test can change as a commit in main would. */
  const fakeVault = (api: VaultaApi, entries: EntrySummary[]) => {
    const vault = {
      entries,
      remove: (entry: EntrySummary) => {
        vault.entries = vault.entries.filter((candidate) => candidate.id !== entry.id);
      },
    };
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      vault.entries.filter(
        (entry) =>
          entry.title.includes(query.search) &&
          (query.view === 'trash') === (entry.deletedAt !== null) &&
          (query.view !== 'favorites' || entry.favorite) &&
          (query.view !== 'recent' || entry.lastUsedAt !== null) &&
          query.tags.every((tag) => entry.tags.includes(tag)) &&
          (query.folderId === null || entry.folderId === query.folderId),
      ),
    );
    vi.mocked(api.entries.getDetail).mockImplementation(async ({ entryId }) => {
      const entry = vault.entries.find((candidate) => candidate.id === entryId);
      if (!entry) throw new Error('Eintrag wurde nicht gefunden.');
      return {
        ...entryDetail,
        id: entry.id,
        title: entry.title,
        favorite: entry.favorite,
        deletedAt: entry.deletedAt,
      };
    });
    return vault;
  };
  const detailRequests = (api: VaultaApi) =>
    vi.mocked(api.entries.getDetail).mock.calls.map(([input]) => input.entryId);
  const currentOption = () =>
    screen
      .getAllByRole('option')
      .filter((option) => option.getAttribute('aria-current') === 'true')
      .map((option) => within(option).getByRole('strong').textContent);

  /** Picks a row as a user would, whatever was selected before. */
  const pickEntry = async (title: string) => {
    fireEvent.click(await screen.findByRole('option', { name: new RegExp(title, 'u') }));
    return screen.findByLabelText(`Details für ${title}`);
  };

  const shownTitles = () =>
    within(screen.getByRole('listbox', { name: 'Tresoreinträge' }))
      .getAllByRole('option')
      .map((option) => within(option).getByRole('strong').textContent);
  const chooseSort = (label: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Sortierung ändern' }));
    fireEvent.click(screen.getByRole('menuitemradio', { name: label }));
  };
  const sortMenu = () => {
    fireEvent.click(screen.getByRole('button', { name: 'Sortierung ändern' }));
    const items = screen.getAllByRole('menuitemradio');
    const checked = items.find((item) => item.getAttribute('aria-checked') === 'true');
    const result = {
      labels: items.map((item) => item.textContent),
      checked: checked?.textContent ?? null,
    };
    fireEvent.click(screen.getByRole('button', { name: 'Sortierung ändern' }));
    return result;
  };
  // Used last: Alpha, then Gamma, then Beta. "Zuletzt geändert" shows the opposite order.
  const used = (entry: EntrySummary, lastUsedAt: string): EntrySummary => ({
    ...entry,
    lastUsedAt,
  });

  it('ordnet „Zuletzt verwendet“ nach der letzten Nutzung und hebt einen kopierten Eintrag ausgewählt nach oben', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [
      used(alpha, '2026-07-15T00:00:00.000Z'),
      used(beta, '2026-07-13T00:00:00.000Z'),
      used(gamma, '2026-07-14T00:00:00.000Z'),
      { ...entrySummary, id: 'entry-d', title: 'Delta', updatedAt: '2026-07-16T00:00:00.000Z' },
    ]);
    vi.mocked(api.entries.copy).mockImplementation(async ({ entryId }) => {
      vault.entries = vault.entries.map((entry) =>
        entry.id === entryId ? { ...entry, lastUsedAt: '2026-07-20T00:00:00.000Z' } : entry,
      );
    });
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Delta');
    await settle();

    await chooseView('Zuletzt verwendet');
    await waitFor(() => expect(shownTitles()).toEqual(['Alpha', 'Gamma', 'Beta']));
    expect(sortMenu()).toEqual({
      labels: ['Zuletzt verwendet', 'Zuletzt geändert', 'Titel A–Z', 'Sicherheitszustand'],
      checked: 'Zuletzt verwendet',
    });
    const panel = await pickEntry('Beta');
    await settle();

    fireEvent.click(within(panel).getByRole('button', { name: 'Passwort kopieren' }));

    await waitFor(() => expect(shownTitles()).toEqual(['Beta', 'Alpha', 'Gamma']));
    await settle();
    expect(currentOption()).toEqual(['Beta']);
    expect(screen.getByLabelText('Details für Beta')).toBeInTheDocument();
  });

  it('schließt das Sortiermenü mit Escape und beim Klick daneben, ohne die Auswahl zu verlieren', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();

    const trigger = screen.getByRole('button', { name: 'Sortierung ändern' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const menu = screen.getByRole('menu', { name: 'Sortierung ändern' });
    expect(within(menu).getByRole('menuitemradio', { name: 'Zuletzt geändert' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
    expect(screen.queryByRole('menu', { name: 'Sortierung ändern' })).toBeNull();
    expect(trigger).toHaveFocus();
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    // Escape closed only the menu: the open entry stays.
    expect(screen.getByLabelText('Details für Beta')).toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole('menu', { name: 'Sortierung ändern' })).toBeInTheDocument();
    fireEvent.pointerDown(screen.getByRole('listbox', { name: 'Tresoreinträge' }));
    expect(screen.queryByRole('menu', { name: 'Sortierung ändern' })).toBeNull();
    expect(shownTitles()).toEqual(['Beta', 'Gamma', 'Alpha']);
  });

  it('wählt im Typ-Menü mehrere Typen zugleich und benennt die Auswahl', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();

    const trigger = screen.getByRole('button', { name: 'Typ: Alle Typen' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    // With no type chosen a narrow window shows only the icon, so the name is also the tooltip.
    expect(trigger).toHaveClass('list-type-button--all');
    expect(trigger).toHaveAttribute('title', 'Typ: Alle Typen');
    fireEvent.click(trigger);
    const menu = screen.getByRole('menu', { name: 'Typ: Alle Typen' });
    expect(within(menu).getAllByRole('menuitemcheckbox')).toHaveLength(9);
    fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: 'Zugangsdaten' }));
    // A checkbox item keeps the menu open for the next type.
    fireEvent.click(within(menu).getByRole('menuitemcheckbox', { name: 'WLAN' }));
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'Zugangsdaten' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(within(menu).getByRole('menuitemcheckbox', { name: 'WLAN' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(within(menu).getByRole('menuitemradio', { name: 'Alle Typen' })).toHaveAttribute(
      'aria-checked',
      'false',
    );
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ types: ['credential', 'wifi'] }),
      ),
    );
    fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
    expect(screen.getByRole('button', { name: 'Typ: 2 Typen' })).toHaveFocus();
    // A chosen type keeps its visible label.
    expect(screen.getByRole('button', { name: 'Typ: 2 Typen' })).not.toHaveClass(
      'list-type-button--all',
    );

    await setTypes('WLAN');
    expect(screen.getByRole('button', { name: 'Typ: WLAN' })).toBeInTheDocument();
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ types: ['wifi'] }),
      ),
    );
    await setTypes();
    expect(screen.getByRole('button', { name: 'Typ: Alle Typen' })).toBeInTheDocument();
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(expect.objectContaining({ types: [] })),
    );
  });

  it('zeigt die Filter in einem Popover mit Zurücksetzen und Ansicht speichern statt Anwenden', async () => {
    const api = createApi(unlockedState);
    fakeVault(
      api,
      [alpha, beta, gamma].map((entry) => ({ ...entry, tags: ['Privat'] })),
    );
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();

    const trigger = screen.getByRole('button', { name: 'Einträge filtern' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'dialog');
    const popover = await openFilters();
    expect(trigger).toHaveAttribute('aria-controls', popover.id);
    // Rendered in a portal, not inside the list panel.
    expect(screen.getByRole('region', { name: 'Eintragsliste' })).not.toContainElement(popover);
    expect(within(popover).queryByRole('button', { name: 'Anwenden' })).toBeNull();
    expect(within(popover).queryByRole('button', { name: 'Zugangsdaten' })).toBeNull();

    fireEvent.click(within(popover).getByRole('button', { name: 'Privat' }));
    fireEvent.click(within(popover).getByRole('button', { name: 'Kritisch' }));
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ security: ['critical'], tags: ['Privat'] }),
      ),
    );
    expect(trigger).toHaveTextContent('2');
    fireEvent.click(within(popover).getByRole('button', { name: 'Zurücksetzen' }));
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ security: [], tags: [] }),
      ),
    );
    expect(trigger.querySelector('.icon-button__badge')).toBeNull();

    // Escape closes it and gives the focus back to its button.
    fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull();
    expect(trigger).toHaveFocus();
    expect(screen.getByLabelText('Details für Beta')).toBeInTheDocument();

    fireEvent.click(
      within(await openFilters()).getByRole('button', { name: 'Ansicht speichern …' }),
    );
    expect(screen.queryByRole('dialog', { name: 'Filter' })).toBeNull();
    expect(
      await screen.findByRole('dialog', { name: 'Aktuelle Ansicht speichern' }),
    ).toBeInTheDocument();
  });

  it('zeigt aktive Filter als Chips, die einzeln oder alle zusammen entfernt werden', async () => {
    const api = createApi(unlockedState);
    fakeVault(
      api,
      [alpha, beta, gamma].map((entry) => ({ ...entry, tags: ['Privat'] })),
    );
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();
    expect(screen.queryByRole('group', { name: 'Aktive Filter' })).toBeNull();

    await setTypes('Zugangsdaten', 'WLAN');
    const popover = await openFilters();
    fireEvent.click(within(popover).getByRole('button', { name: 'Privat' }));
    fireEvent.click(within(popover).getByRole('button', { name: 'Kritisch' }));
    fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
    const chips = screen.getByRole('group', { name: 'Aktive Filter' });
    expect(
      within(chips)
        .getAllByRole('button')
        .map((chip) => chip.getAttribute('aria-label') ?? chip.textContent),
    ).toEqual([
      'Filter Zugangsdaten entfernen',
      'Filter WLAN entfernen',
      'Filter Kritisch entfernen',
      'Filter #Privat entfernen',
      'Alle zurücksetzen',
    ]);

    fireEvent.click(within(chips).getByRole('button', { name: 'Filter WLAN entfernen' }));
    fireEvent.click(within(chips).getByRole('button', { name: 'Filter #Privat entfernen' }));
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ types: ['credential'], security: ['critical'], tags: [] }),
      ),
    );
    expect(screen.getByRole('button', { name: 'Typ: Zugangsdaten' })).toBeInTheDocument();

    fireEvent.click(within(chips).getByRole('button', { name: 'Alle zurücksetzen' }));
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ types: [], security: [], tags: [], folderId: null }),
      ),
    );
    expect(screen.queryByRole('group', { name: 'Aktive Filter' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Typ: Alle Typen' })).toBeInTheDocument();
  });

  it('bedient das Ansicht-Menü am Listentitel mit der Tastatur', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();

    const trigger = screen.getByRole('button', { name: 'Ansicht: Alle Einträge' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    trigger.focus();
    fireEvent.keyDown(trigger, { key: 'ArrowDown' });
    const menu = screen.getByRole('menu', { name: 'Ansicht: Alle Einträge' });
    // Opens on the current view.
    expect(within(menu).getByRole('menuitemradio', { name: 'Alle Einträge' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? document, { key: 'ArrowDown' });
    expect(within(menu).getByRole('menuitemradio', { name: 'Zuletzt verwendet' })).toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? document, { key: 'End' });
    expect(
      within(menu).getByRole('menuitem', { name: 'Gespeicherte Ansichten verwalten …' }),
    ).toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();

    fireEvent.keyDown(trigger, { key: 'ArrowUp' });
    expect(
      within(screen.getByRole('menu')).getByRole('menuitem', {
        name: 'Gespeicherte Ansichten verwalten …',
      }),
    ).toHaveFocus();
    fireEvent.keyDown(document.activeElement ?? document, { key: 'ArrowUp' });
    fireEvent.click(document.activeElement as HTMLElement);
    expect(await screen.findByRole('dialog', { name: 'Aktuelle Ansicht speichern' })).toBeVisible();
  });

  it('wählt im Ansicht-Menü genau eine intelligente Ansicht und benennt die Liste danach', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();
    const checkedViews = () => {
      fireEvent.click(screen.getByRole('button', { name: /^Ansicht:/u }));
      const checked = within(screen.getByRole('menu'))
        .getAllByRole('menuitemradio')
        .filter((item) => item.getAttribute('aria-checked') === 'true')
        .map((item) => item.textContent);
      fireEvent.keyDown(document.activeElement ?? document, { key: 'Escape' });
      return checked;
    };

    await chooseView('Ohne Ordner');
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: 'all', smartView: 'without-folder' }),
      ),
    );
    expect(screen.getByRole('button', { name: 'Ansicht: Ohne Ordner' })).toBeInTheDocument();
    expect(checkedViews()).toEqual(['Ohne Ordner']);

    await chooseView('Mit Anhängen');
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ smartView: 'with-attachments' }),
      ),
    );
    expect(checkedViews()).toEqual(['Mit Anhängen']);

    await chooseView('Alle Einträge');
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: 'all', smartView: null }),
      ),
    );
    expect(screen.getByRole('button', { name: 'Ansicht: Alle Einträge' })).toBeInTheDocument();
    expect(checkedViews()).toEqual(['Alle Einträge']);
  });

  it('zeigt „Zuletzt verwendet“ aus dem Ansicht-Menü als eigene Liste, die eine Nutzung neu ordnet', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [
      used(alpha, '2026-07-15T00:00:00.000Z'),
      used(beta, '2026-07-13T00:00:00.000Z'),
      used(gamma, '2026-07-14T00:00:00.000Z'),
    ]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();

    await chooseView('Zuletzt verwendet');
    await waitFor(() => expect(shownTitles()).toEqual(['Alpha', 'Gamma', 'Beta']));
    expect(api.entries.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ view: 'recent', smartView: null }),
    );
    expect(screen.getByRole('button', { name: 'Ansicht: Zuletzt verwendet' })).toBeInTheDocument();
    expect(sortMenu().checked).toBe('Zuletzt verwendet');

    // Beta was used elsewhere (a copy from the tray): main reports usage only.
    vault.entries = vault.entries.map((entry) =>
      entry.id === beta.id ? { ...entry, lastUsedAt: '2026-07-20T00:00:00.000Z' } : entry,
    );
    act(() => {
      main(api).vaultChanged('vault-1', 'usage');
    });
    await waitFor(() => expect(shownTitles()).toEqual(['Beta', 'Alpha', 'Gamma']));
    expect(api.entries.list).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'recent' }));
  });

  it('nimmt eine Auswahl aus dem Papierkorb mit „Rückgängig“ genau so zurück, wie sie gelöscht wurde', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma]);
    vi.mocked(api.productivity.batch).mockImplementation(async ({ entryIds, action }) => {
      if (action.type === 'trash')
        vault.entries = vault.entries.filter((entry) => !entryIds.includes(entry.id));
      if (action.type === 'restore') vault.entries = [alpha, beta, gamma];
      return { affected: entryIds.length, entryIds };
    });
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();

    fireEvent.click(screen.getByRole('option', { name: /Beta/u }));
    fireEvent.click(screen.getByRole('option', { name: /Alpha/u }), { ctrlKey: true });
    const bar = await screen.findByRole('region', { name: 'Batch-Aktionen' });
    expect(await within(bar).findByText('2 ausgewählt')).toBeInTheDocument();
    fireEvent.click(within(bar).getByRole('button', { name: 'In Papierkorb' }));
    const toast = (await screen.findByText('2 Einträge in den Papierkorb verschoben')).closest(
      '.toast',
    ) as HTMLElement;
    const trashCall = vi.mocked(api.productivity.batch).mock.calls[0]![0];
    expect(trashCall.action).toEqual({ type: 'trash' });
    await waitFor(() => expect(shownTitles()).toEqual(['Gamma']));
    await settle();
    // What is checked now does not change what the undo restores.
    fireEvent.click(screen.getByTitle('Gamma auswählen'));

    fireEvent.click(within(toast).getByRole('button', { name: 'Rückgängig' }));
    await waitFor(() => expect(api.productivity.batch).toHaveBeenCalledTimes(2));
    expect(vi.mocked(api.productivity.batch).mock.calls[1]![0]).toEqual({
      vaultId: 'vault-1',
      entryIds: trashCall.entryIds,
      action: { type: 'restore' },
    });
    expect(api.entries.restore).not.toHaveBeenCalled();
    await waitFor(() => expect(shownTitles()).toHaveLength(3));
    await settle();
    // The restored entries are shown and checked again.
    expect(
      within(screen.getByRole('listbox', { name: 'Tresoreinträge' }))
        .getAllByRole('option', { selected: true })
        .map((option) => within(option).getByRole('strong').textContent)
        .sort(),
    ).toEqual(['Alpha', 'Beta']);
    await waitFor(() =>
      expect(screen.queryByText('2 Einträge in den Papierkorb verschoben')).toBeNull(),
    );
  });

  it('wählt alle Einträge mit Strg+A in der Liste oder „Alle auswählen“ in der Auswahlleiste', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();
    const header = screen.getByRole('region', { name: 'Eintragsliste' }).querySelector('header')!;
    expect(within(header).queryByRole('button', { name: /auswählen/u })).toBeNull();

    fireEvent.click(screen.getByRole('option', { name: /Beta/u }));
    fireEvent.click(screen.getByRole('option', { name: /Alpha/u }), { ctrlKey: true });
    const batch = await screen.findByRole('region', { name: 'Batch-Aktionen' });
    expect(await within(batch).findByText('2 ausgewählt')).toBeInTheDocument();
    fireEvent.click(within(batch).getByRole('button', { name: 'Mehr' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Alle auswählen' }));
    expect(await within(batch).findByText('3 ausgewählt')).toBeInTheDocument();
    fireEvent.click(within(batch).getByRole('button', { name: 'Mehr' }));
    expect(screen.getByRole('menuitem', { name: 'Alle auswählen' })).toBeDisabled();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(within(batch).getByText('3 ausgewählt')).toBeInTheDocument();

    fireEvent.click(within(batch).getByRole('button', { name: 'Auswahl aufheben' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Batch-Aktionen' })).toBeNull(),
    );
    // Unchecking keeps the open entry open.
    expect(currentOption()).toEqual(['Beta']);
    await pickEntry('Gamma');
    fireEvent.keyDown(screen.getByRole('option', { name: /Gamma/u }), { key: 'a', ctrlKey: true });
    expect(
      await within(screen.getByRole('region', { name: 'Batch-Aktionen' })).findByText(
        '3 ausgewählt',
      ),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole('listbox', { name: 'Tresoreinträge' }))
        .getAllByRole('option')
        .map((option) => option.getAttribute('aria-selected')),
    ).toEqual(['true', 'true', 'true']);
    // Checking everything keeps the open entry open.
    expect(currentOption()).toEqual(['Gamma']);
    expect(screen.getByLabelText('Details für Gamma')).toBeInTheDocument();
  });

  it('legt die Auswahlleiste über das Listenende, ohne die Liste zu verschieben', async () => {
    const api = createApi({
      ...unlockedState,
      vaults: [
        ...unlockedState.vaults,
        {
          id: 'vault-2',
          name: 'Arbeit',
          color: '#8b5cf6',
          entryCount: 0,
          deletedCount: 0,
          updatedAt: '2026-07-14T02:00:00.000Z',
        },
      ],
    });
    vi.mocked(api.vaults.listFolders).mockResolvedValue([bankFolder]);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();
    const listbox = screen.getByRole('listbox', { name: 'Tresoreinträge' });
    const spacer = listbox.firstElementChild as HTMLElement;
    expect(spacer.style.height).toBe(`${String(3 * ENTRY_ROW_HEIGHT)}px`);

    fireEvent.click(within(listbox).getByTitle('Gamma auswählen'));
    const bar = await screen.findByRole('region', { name: 'Batch-Aktionen' });
    expect(within(bar).getByText('1 ausgewählt')).toBeInTheDocument();
    expect(
      within(bar)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['In Ordner …', 'Tags …', 'In Papierkorb', 'Mehr', 'Auswahl aufheben']);
    // The bar follows the list (and its tab order) and the list leaves room below its last row.
    expect(listbox.compareDocumentPosition(bar) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(spacer.style.height).toBe(`${String(3 * ENTRY_ROW_HEIGHT + BATCH_BAR_INSET)}px`);

    fireEvent.click(within(bar).getByRole('button', { name: 'Mehr' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Favorisieren',
      'Favorit entfernen',
      'Tags entfernen',
      'In Tresor kopieren …',
      'In Tresor verschieben …',
      'Alle auswählen',
    ]);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

    fireEvent.click(within(bar).getByRole('button', { name: 'In Ordner …' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Ohne Ordner',
      'Bank',
    ]);
    fireEvent.click(screen.getByRole('menuitem', { name: 'Bank' }));
    await waitFor(() =>
      expect(api.productivity.batch).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        entryIds: ['entry-c'],
        action: { type: 'folder-set', folderId: 'folder-bank' },
      }),
    );

    fireEvent.click(within(bar).getByRole('button', { name: 'Tags …' }));
    expect(screen.getByRole('dialog', { name: 'Tags hinzufügen' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Tags hinzufügen' })).toBeNull(),
    );

    fireEvent.click(within(bar).getByRole('button', { name: 'Auswahl aufheben' }));
    await waitFor(() =>
      expect(screen.queryByRole('region', { name: 'Batch-Aktionen' })).toBeNull(),
    );
    expect(spacer.style.height).toBe(`${String(3 * ENTRY_ROW_HEIGHT)}px`);
  });

  it('bietet in der Auswahlleiste des Papierkorbs Wiederherstellen und bestätigtes Löschen an', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma].map(trashed));
    window.vaulta = api;
    render(<App />);
    await goTo('Papierkorb');
    const listbox = await screen.findByRole('listbox', { name: 'Tresoreinträge' });
    fireEvent.click(await within(listbox).findByTitle('Alpha auswählen'));
    const bar = await screen.findByRole('region', { name: 'Batch-Aktionen' });
    expect(
      within(bar)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label')),
    ).toEqual(['Wiederherstellen', 'Endgültig löschen', 'Mehr', 'Auswahl aufheben']);
    fireEvent.click(within(bar).getByRole('button', { name: 'Mehr' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Alle auswählen',
    ]);
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });

    fireEvent.click(within(bar).getByRole('button', { name: 'Endgültig löschen' }));
    const dialog = screen.getByRole('dialog', { name: 'Auswahl endgültig löschen' });
    expect(within(dialog).getByRole('button', { name: 'Endgültig löschen' })).toBeDisabled();
    expect(api.productivity.batch).not.toHaveBeenCalled();
  });

  it('hält das Filter-Popover bei 1080 × 680 im Fenster', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();
    const size = { width: window.innerWidth, height: window.innerHeight };
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1080 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 680 });
    const trigger = screen.getByRole('button', { name: 'Einträge filtern' });
    // The button at the right end of a list header near the right window edge.
    vi.spyOn(trigger, 'getBoundingClientRect').mockReturnValue(
      DOMRect.fromRect({ x: 1040, y: 120, width: 32, height: 32 }),
    );
    const width = vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(320);
    const height = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(900);
    try {
      const popover = await openFilters();
      const left = Number.parseFloat(popover.style.left);
      const top = Number.parseFloat(popover.style.top);
      expect(left).toBeGreaterThanOrEqual(8);
      expect(left + 320).toBeLessThanOrEqual(1080 - 8);
      expect(top).toBeGreaterThanOrEqual(8);
      expect(top + Number.parseFloat(popover.style.maxHeight)).toBeLessThanOrEqual(680 - 8);
    } finally {
      width.mockRestore();
      height.mockRestore();
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: size.width });
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: size.height });
    }
  });

  it('behält die Sortierung der anderen Listen, wenn in „Zuletzt verwendet“ anders sortiert wird', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [
      used(alpha, '2026-07-15T00:00:00.000Z'),
      used(beta, '2026-07-13T00:00:00.000Z'),
      used(gamma, '2026-07-14T00:00:00.000Z'),
    ]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();
    expect(shownTitles()).toEqual(['Beta', 'Gamma', 'Alpha']);
    chooseSort('Titel A–Z');
    expect(shownTitles()).toEqual(['Alpha', 'Beta', 'Gamma']);

    await chooseView('Zuletzt verwendet');
    await waitFor(() => expect(shownTitles()).toEqual(['Alpha', 'Gamma', 'Beta']));
    chooseSort('Zuletzt geändert');
    expect(shownTitles()).toEqual(['Beta', 'Gamma', 'Alpha']);

    await goTo('Alle Einträge');
    await waitFor(() => expect(shownTitles()).toEqual(['Alpha', 'Beta', 'Gamma']));
    expect(sortMenu()).toEqual({
      labels: ['Zuletzt geändert', 'Titel A–Z', 'Sicherheitszustand'],
      checked: 'Titel A–Z',
    });

    await chooseView('Zuletzt verwendet');
    await waitFor(() => expect(shownTitles()).toEqual(['Beta', 'Gamma', 'Alpha']));
    expect(sortMenu().checked).toBe('Zuletzt geändert');
  });

  it('wählt nach dem Entsperren den ersten angezeigten Eintrag und lässt die Liste am Anfang', async () => {
    const api = createApi(unlockedState);
    // Main lists by title, 001 first. 120 was changed last and is the first row on screen.
    const vault = fakeVault(
      api,
      Array.from({ length: 120 }, (_unused, index) => ({
        ...entrySummary,
        id: `synthetic-entry-${String(index + 1).padStart(3, '0')}`,
        title: `Synthetischer Eintrag ${String(index + 1).padStart(3, '0')}`,
        updatedAt: new Date(Date.UTC(2026, 0, index + 1)).toISOString(),
      })),
    );
    window.vaulta = api;
    render(<App />);

    expect(
      await screen.findByLabelText('Details für Synthetischer Eintrag 120'),
    ).toBeInTheDocument();
    await settle();

    const entryList = screen.getByRole('listbox', { name: 'Tresoreinträge' });
    const first = within(entryList)
      .getByText('Synthetischer Eintrag 120')
      .closest('[role="option"]');
    expect(first).toHaveAttribute('aria-posinset', '1');
    expect(first).toHaveAttribute('aria-current', 'true');
    // Opened, not checked: no row is checked and the batch bar stays away.
    expect(within(entryList).queryAllByRole('option', { selected: true })).toEqual([]);
    expect(screen.queryByRole('region', { name: 'Batch-Aktionen' })).toBeNull();
    expect(entryList.scrollTop).toBe(0);
    expect(detailRequests(api)).toEqual([vault.entries[119]!.id]);
  });

  it.each([
    ['vor', false],
    ['nach', true],
  ])(
    'wählt nach dem Löschen den angezeigten Nachbarn und fragt nur dessen Detail ab (Meldung %s der Antwort)',
    async (_order, announceAfterReply) => {
      const api = createApi(unlockedState);
      main(api).announceAfterReply = announceAfterReply;
      const vault = fakeVault(api, [alpha, beta, gamma]);
      vi.mocked(api.entries.moveToTrash).mockImplementation(async () => vault.remove(beta));
      window.vaulta = api;
      render(<App />);

      const panel = await pickEntry('Beta');
      await settle();
      vi.mocked(api.entries.list).mockClear();
      vi.mocked(api.entries.getDetail).mockClear();
      await trashFromDetail(panel);

      // Gamma follows Beta on screen; Alpha is the first entry of main's order.
      expect(await screen.findByLabelText('Details für Gamma')).toBeInTheDocument();
      await settle();
      expect(screen.queryByRole('option', { name: /Beta/u })).not.toBeInTheDocument();
      expect(currentOption()).toEqual(['Gamma']);
      expect(api.entries.list).toHaveBeenCalledTimes(1);
      expect(detailRequests(api)).toEqual([gamma.id]);
      expect(screen.queryByText('Eintrag konnte nicht geöffnet werden')).not.toBeInTheDocument();
    },
  );

  it('öffnet „Weitere Aktionen“ per Tastatur und gibt den Fokus mit Escape zurück, ohne etwas zu löschen', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);

    const panel = await pickEntry('Beta');
    await settle();
    const trigger = within(panel).getByRole('button', { name: 'Weitere Aktionen' });
    expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
    expect(trigger).toHaveAttribute('title', 'Weitere Aktionen');
    trigger.focus();
    // Enter reaches the button as a click.
    fireEvent.click(trigger);
    const menu = screen.getByRole('menu', { name: 'Weitere Aktionen' });
    expect(within(menu).getByRole('menuitem', { name: 'In Ordner verschieben …' })).toHaveFocus();
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent),
    ).toEqual(['In Ordner verschieben …', 'Aktualisieren', 'In Papierkorb verschieben']);
    expect(api.entries.moveToTrash).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(trigger).toHaveFocus();
    expect(api.entries.moveToTrash).not.toHaveBeenCalled();
  });

  it('nimmt einen aus dem Detail gelöschten Eintrag mit „Rückgängig“ zurück und wählt ihn wieder', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma]);
    vi.mocked(api.entries.moveToTrash).mockImplementation(async () => vault.remove(beta));
    vi.mocked(api.entries.restore).mockImplementation(async () => {
      vault.entries = [alpha, beta, gamma];
    });
    window.vaulta = api;
    render(<App />);

    const panel = await pickEntry('Beta');
    await settle();
    await trashFromDetail(panel);
    expect(await screen.findByLabelText('Details für Gamma')).toBeInTheDocument();
    expect(api.entries.moveToTrash).toHaveBeenCalledTimes(1);
    expect(api.entries.moveToTrash).toHaveBeenCalledWith({ vaultId: 'vault-1', entryId: beta.id });
    const toast = (await screen.findByText('„Beta“ in den Papierkorb verschoben')).closest(
      '.toast',
    ) as HTMLElement;
    await settle();

    fireEvent.click(within(toast).getByRole('button', { name: 'Rückgängig' }));
    expect(await screen.findByLabelText('Details für Beta')).toBeInTheDocument();
    await settle();
    expect(api.entries.restore).toHaveBeenCalledTimes(1);
    expect(api.entries.restore).toHaveBeenCalledWith({ vaultId: 'vault-1', entryId: beta.id });
    expect(api.productivity.batch).not.toHaveBeenCalled();
    expect(currentOption()).toEqual(['Beta']);
    expect(screen.queryByText('„Beta“ in den Papierkorb verschoben')).toBeNull();
    // The toast and its button are gone: the keyboard focus is on the restored row.
    const listbox = screen.getByRole('listbox', { name: 'Tresoreinträge' });
    await waitFor(() =>
      expect(within(listbox).getByRole('option', { name: /^Beta/u })).toHaveFocus(),
    );
  });

  it('setzt den Fokus nach Enter im Schnellzugriff auf die Zeile des geöffneten Eintrags', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);

    const listbox = await screen.findByRole('listbox', { name: 'Tresoreinträge' });
    await settle();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    const switcher = await screen.findByRole('dialog', { name: 'Schnellzugriff' });
    const input = within(switcher).getByPlaceholderText('Eintrag oder Befehl suchen');
    fireEvent.change(input, { target: { value: 'Gamma' } });
    await within(switcher).findByRole('option', { name: /^Gamma/u });
    fireEvent.keyDown(input, { key: 'Enter' });

    expect(await screen.findByLabelText('Details für Gamma')).toBeInTheDocument();
    await waitFor(() =>
      expect(within(listbox).getByRole('option', { name: /^Gamma/u })).toHaveFocus(),
    );
  });

  it('meldet ein fehlgeschlagenes „Rückgängig“ als Fehler und lässt die Meldung stehen', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma]);
    vi.mocked(api.entries.moveToTrash).mockImplementation(async () => vault.remove(beta));
    vi.mocked(api.entries.restore).mockRejectedValue(
      mainError('Der Eintrag wurde nicht gefunden.', null, 'NOT_FOUND'),
    );
    window.vaulta = api;
    render(<App />);

    const panel = await pickEntry('Beta');
    await settle();
    await trashFromDetail(panel);
    const toast = (await screen.findByText('„Beta“ in den Papierkorb verschoben')).closest(
      '.toast',
    ) as HTMLElement;
    fireEvent.click(within(toast).getByRole('button', { name: 'Rückgängig' }));

    const error = (await screen.findByText('Wiederherstellung fehlgeschlagen')).closest(
      '.toast',
    ) as HTMLElement;
    expect(error).toHaveClass('toast--error');
    expect(error).toHaveTextContent('Der Eintrag wurde nicht gefunden.');
    expect(api.entries.restore).toHaveBeenCalledTimes(1);
    // The undo can be tried again; nothing was selected in its name.
    await waitFor(() =>
      expect(within(toast).getByRole('button', { name: 'Rückgängig' })).toBeEnabled(),
    );
    expect(currentOption()).toEqual(['Gamma']);
  });

  it('verschiebt den geöffneten Eintrag über „Weitere Aktionen“ in einen Ordner', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    vi.mocked(api.vaults.listFolders).mockResolvedValue([
      { id: 'folder-1', name: 'Arbeit', color: '#25d2c8', createdAt: '2026-07-14T02:00:00.000Z' },
    ]);
    window.vaulta = api;
    render(<App />);

    const panel = await pickEntry('Beta');
    await settle();
    await chooseDetailAction(panel, 'In Ordner verschieben …');
    const dialog = await screen.findByRole('dialog', { name: 'In Ordner verschieben' });
    const select = within(dialog).getByLabelText('Ordner');
    expect(select).toHaveValue('');
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Ohne Ordner', 'Arbeit']);
    fireEvent.change(select, { target: { value: 'folder-1' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Verschieben' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'In Ordner verschieben' })).toBeNull(),
    );
    expect(api.productivity.batch).toHaveBeenCalledTimes(1);
    expect(api.productivity.batch).toHaveBeenCalledWith({
      vaultId: 'vault-1',
      entryIds: [beta.id],
      action: { type: 'folder-set', folderId: 'folder-1' },
    });
    expect(api.entries.moveToTrash).not.toHaveBeenCalled();
  });

  it('bietet das Kopieren in einen anderen Tresor nur mit mehr als einem Tresor an', async () => {
    const api = createApi({
      ...unlockedState,
      vaults: [
        unlockedState.vaults[0]!,
        { ...unlockedState.vaults[0]!, id: 'vault-2', name: 'Arbeit' },
      ],
    });
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);

    const panel = await pickEntry('Beta');
    await settle();
    await chooseDetailAction(panel, 'In anderen Tresor kopieren …');
    const dialog = await screen.findByRole('dialog', { name: 'In anderen Tresor kopieren' });
    expect(within(dialog).getByLabelText('Zieltresor')).toHaveValue('vault-2');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Kopieren' }));

    await waitFor(() =>
      expect(api.productivity.batch).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        entryIds: [beta.id],
        action: { type: 'copy-to-vault', targetVaultId: 'vault-2' },
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'In anderen Tresor kopieren' })).toBeNull(),
    );
  });

  it('wählt nach dem Löschen eines mittleren Eintrags den Nachbarn auf dem Bildschirm, nicht den in der Reihenfolge von Main', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma]);
    vi.mocked(api.entries.moveToTrash).mockImplementation(async () => vault.remove(gamma));
    window.vaulta = api;
    render(<App />);

    // On screen: Beta, Gamma, Alpha. In main's order Gamma is last and Beta precedes it.
    const panel = await pickEntry('Gamma');
    await settle();
    await trashFromDetail(panel);

    expect(await screen.findByLabelText('Details für Alpha')).toBeInTheDocument();
    await settle();
    expect(currentOption()).toEqual(['Alpha']);
  });

  it('entfernt einen gelöschten Eintrag aus der Liste, auch wenn inzwischen ein anderer ausgewählt wurde', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma]);
    const trash = deferred<undefined>();
    vi.mocked(api.entries.moveToTrash).mockImplementation(() => trash.promise);
    window.vaulta = api;
    render(<App />);

    const panel = await pickEntry('Beta');
    await trashFromDetail(panel);
    await waitFor(() => expect(api.entries.moveToTrash).toHaveBeenCalled());
    // The user moves on while main is still working.
    fireEvent.click(screen.getByRole('option', { name: /Alpha/u }));
    await screen.findByLabelText('Details für Alpha');

    await act(async () => {
      vault.remove(beta);
      trash.resolve(undefined);
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(screen.queryByRole('option', { name: /Beta/u })).not.toBeInTheDocument(),
    );
    await settle();
    expect(screen.getByLabelText('Details für Alpha')).toBeInTheDocument();
    expect(currentOption()).toEqual(['Alpha']);
  });

  it('aktualisiert nach einer Änderung mit der aktuellen Suche statt mit der von vorher', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma]);
    const trash = deferred<undefined>();
    vi.mocked(api.entries.moveToTrash).mockImplementation(() => trash.promise);
    window.vaulta = api;
    render(<App />);

    const panel = await pickEntry('Beta');
    await trashFromDetail(panel);
    // "a" matches Alpha, Beta and Gamma, so the entry in the trash call stays selected.
    fireEvent.change(screen.getByLabelText('Tresor durchsuchen'), { target: { value: 'a' } });
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'a' })),
    );
    await settle();
    vi.mocked(api.entries.list).mockClear();

    await act(async () => {
      vault.remove(beta);
      trash.resolve(undefined);
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(screen.queryByRole('option', { name: /Beta/u })).not.toBeInTheDocument(),
    );
    await settle();
    expect(vi.mocked(api.entries.list).mock.calls.map(([query]) => query.search)).toEqual(['a']);
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  it('nimmt einen Eintrag aus den Favoriten, sobald sein Stern entfernt wurde, und wählt den angezeigten Nachbarn', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma]);
    vi.mocked(api.entries.toggleFavorite).mockImplementation(async ({ entryId }) => {
      vault.entries = vault.entries.map((entry) =>
        entry.id === entryId ? { ...entry, favorite: false } : entry,
      );
      return false;
    });
    window.vaulta = api;
    render(<App />);

    await goTo('Favoriten');
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: 'favorites' }),
      ),
    );
    await pickEntry('Beta');
    const row = screen.getByRole('option', { name: /Beta/u });
    fireEvent.click(within(row).getByTitle('Aus Favoriten entfernen'));

    expect(await screen.findByLabelText('Details für Gamma')).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: /Beta/u })).not.toBeInTheDocument();
    expect(currentOption()).toEqual(['Gamma']);
  });

  it('markiert den gesetzten Favoritenstern als eigenen Schalter', async () => {
    window.vaulta = createApi(unlockedState);
    render(<App />);
    const panel = await pickEntry('GitHub');
    const row = screen.getByRole('option', { name: /GitHub/u });

    for (const star of [
      within(row).getByTitle('Aus Favoriten entfernen'),
      within(panel).getByRole('button', { name: 'Aus Favoriten entfernen' }),
    ]) {
      expect(star).toHaveClass('favorite-toggle', 'is-on');
      expect(star).not.toHaveClass('is-active');
    }
  });

  it('zeigt den bestätigten Stern sofort, bevor die Liste neu geantwortet hat', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma]);
    vi.mocked(api.entries.toggleFavorite).mockImplementation(async ({ entryId }) => {
      vault.entries = vault.entries.map((entry) =>
        entry.id === entryId ? { ...entry, favorite: false } : entry,
      );
      return false;
    });
    window.vaulta = api;
    render(<App />);
    const panel = await pickEntry('Beta');
    await settle();

    // The answers the change event asks for stay out until the test lets them through.
    const listed = deferred<EntrySummary[]>();
    const answered = vi.mocked(api.entries.list).getMockImplementation();
    vi.mocked(api.entries.list).mockImplementation(async (query) => {
      await listed.promise;
      return answered!(query);
    });
    const row = screen.getByRole('option', { name: /Beta/u });
    fireEvent.click(within(row).getByTitle('Aus Favoriten entfernen'));

    expect(await within(row).findByTitle('Zu Favoriten hinzufügen')).toBeInTheDocument();
    expect(
      within(panel).getByRole('button', { name: 'Zu Favoriten hinzufügen' }),
    ).toBeInTheDocument();
    expect(api.entries.list).toHaveBeenCalled();

    await act(async () => {
      listed.resolve([]);
      await Promise.resolve();
    });
    await settle();
    expect(
      within(screen.getByRole('option', { name: /Beta/u })).getByTitle('Zu Favoriten hinzufügen'),
    ).toBeInTheDocument();
    expect(
      within(screen.getByLabelText('Details für Beta')).getByRole('button', {
        name: 'Zu Favoriten hinzufügen',
      }),
    ).toBeInTheDocument();
  });

  /** Main flips the stored star and answers with the new value. */
  const flippingVault = (api: VaultaApi) => {
    const vault = fakeVault(api, [alpha, beta, gamma]);
    vi.mocked(api.entries.toggleFavorite).mockImplementation(async ({ entryId }) => {
      let next = false;
      vault.entries = vault.entries.map((entry) => {
        if (entry.id !== entryId) return entry;
        next = !entry.favorite;
        return { ...entry, favorite: next };
      });
      return next;
    });
    return vault;
  };
  const holdLists = (api: VaultaApi) => {
    const gate = deferred<void>();
    const answered = vi.mocked(api.entries.list).getMockImplementation()!;
    vi.mocked(api.entries.list).mockImplementation(async (query) => {
      await gate.promise;
      return answered(query);
    });
    return gate;
  };
  const rowStar = (title: string) =>
    screen
      .getByRole('option', { name: new RegExp(title, 'u') })
      .querySelector('.favorite-toggle')
      ?.getAttribute('title');
  const panelStar = (title: string) =>
    within(screen.getByLabelText(`Details für ${title}`))
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label'))
      .find((label) => label?.includes('Favoriten'));

  it('behält den bestätigten Stern eines Eintrags, wenn danach ein zweiter Stern bestätigt wird', async () => {
    const api = createApi(unlockedState);
    const vault = flippingVault(api);
    window.vaulta = api;
    render(<App />);
    await pickEntry('Beta');
    await settle();
    const gate = holdLists(api);

    fireEvent.click(
      within(screen.getByRole('option', { name: /Beta/u })).getByTitle('Aus Favoriten entfernen'),
    );
    await settle();
    expect(rowStar('Beta')).toBe('Zu Favoriten hinzufügen');
    expect(panelStar('Beta')).toBe('Zu Favoriten hinzufügen');

    fireEvent.click(
      within(screen.getByRole('option', { name: /Gamma/u })).getByTitle('Aus Favoriten entfernen'),
    );
    await settle();
    // Main stores false for both.
    expect(vault.entries.find((e) => e.id === beta.id)?.favorite).toBe(false);
    expect(vault.entries.find((e) => e.id === gamma.id)?.favorite).toBe(false);
    expect(rowStar('Gamma')).toBe('Zu Favoriten hinzufügen');
    const shown = { row: rowStar('Beta'), panel: panelStar('Beta') };
    gate.resolve();
    await settle();
    await settle();
    expect(shown).toEqual({ row: 'Zu Favoriten hinzufügen', panel: 'Zu Favoriten hinzufügen' });
  });

  it('behält den bestätigten Stern, wenn die neu gefragte Liste scheitert', async () => {
    const api = createApi(unlockedState);
    const vault = flippingVault(api);
    window.vaulta = api;
    render(<App />);
    await pickEntry('Beta');
    await settle();
    const gate = deferred<void>();
    const answered = vi.mocked(api.entries.list).getMockImplementation()!;
    let failed = false;
    vi.mocked(api.entries.list).mockImplementation(async (query) => {
      if (!failed) {
        failed = true;
        await gate.promise;
        throw new Error('Der Tresor ist gerade nicht lesbar.');
      }
      return answered(query);
    });
    fireEvent.click(
      within(screen.getByRole('option', { name: /Beta/u })).getByTitle('Aus Favoriten entfernen'),
    );
    await settle();
    expect(rowStar('Beta')).toBe('Zu Favoriten hinzufügen');
    gate.resolve();
    await settle();
    await settle();
    expect(vault.entries.find((e) => e.id === beta.id)?.favorite).toBe(false);
    expect(screen.getByText('Einträge konnten nicht geladen werden')).toBeInTheDocument();
    expect({ row: rowStar('Beta'), panel: panelStar('Beta') }).toEqual({
      row: 'Zu Favoriten hinzufügen',
      panel: 'Zu Favoriten hinzufügen',
    });
  });

  it('fragt wegen des bestätigten Sterns nicht noch einmal nach dem TOTP-Code', async () => {
    const api = createApi(unlockedState);
    flippingVault(api);
    const detailOf = vi.mocked(api.entries.getDetail).getMockImplementation()!;
    vi.mocked(api.entries.getDetail).mockImplementation(async (input) => ({
      ...(await detailOf(input)),
      totpConfigured: true,
    }));
    window.vaulta = api;
    render(<App />);
    await pickEntry('Beta');
    await settle();
    const gate = holdLists(api);
    const before = vi.mocked(api.totp.getCode).mock.calls.length;
    fireEvent.click(
      within(screen.getByRole('option', { name: /Beta/u })).getByTitle('Aus Favoriten entfernen'),
    );
    await settle();
    const afterReply = vi.mocked(api.totp.getCode).mock.calls.length - before;
    gate.resolve();
    await settle();
    await settle();
    const total = vi.mocked(api.totp.getCode).mock.calls.length - before;
    expect({ afterReply, total }).toEqual({ afterReply: 0, total: 1 });
  });

  it('zeigt auch den zweiten Stern sofort, wenn die Liste zwischen Klick und Antwort ankommt', async () => {
    const api = createApi(unlockedState);
    const vault = flippingVault(api);
    window.vaulta = api;
    render(<App />);
    await pickEntry('Beta');
    await settle();
    const gate1 = holdLists(api);
    const flip = vi.mocked(api.entries.toggleFavorite).getMockImplementation()!;
    fireEvent.click(
      within(screen.getByRole('option', { name: /Beta/u })).getByTitle('Aus Favoriten entfernen'),
    );
    await settle();
    expect(rowStar('Beta')).toBe('Zu Favoriten hinzufügen');
    // Main's reply to the second click is held.
    const reply2 = deferred<void>();
    vi.mocked(api.entries.toggleFavorite).mockImplementation(async (input) => {
      await reply2.promise;
      return flip(input);
    });
    fireEvent.click(
      within(screen.getByRole('option', { name: /Beta/u })).getByTitle('Zu Favoriten hinzufügen'),
    );
    // The list for the first change is answered now, and accepted.
    const gate2 = holdLists(api);
    gate1.resolve();
    await settle();
    await settle();
    reply2.resolve();
    await settle();
    expect(vault.entries.find((e) => e.id === beta.id)?.favorite).toBe(true);
    const shown = { row: rowStar('Beta'), panel: panelStar('Beta') };
    gate2.resolve();
    await settle();
    await settle();
    expect({ row: rowStar('Beta'), panel: panelStar('Beta') }).toEqual({
      row: 'Aus Favoriten entfernen',
      panel: 'Aus Favoriten entfernen',
    });
    expect(shown).toEqual({ row: 'Aus Favoriten entfernen', panel: 'Aus Favoriten entfernen' });
  });

  it('zeigt den bestätigten Stern auch über eine Liste, die vor dem Schreiben gelesen wurde und mit der Antwort ankommt', async () => {
    const api = createApi(unlockedState);
    const vault = flippingVault(api);
    window.vaulta = api;
    render(<App />);
    await pickEntry('Beta');
    await settle();
    // Lists are read when asked and delivered when the test lets them through.
    const gates: Array<ReturnType<typeof deferred<void>>> = [];
    const answered = vi.mocked(api.entries.list).getMockImplementation()!;
    vi.mocked(api.entries.list).mockImplementation(async (query) => {
      const snapshot = await answered(query);
      const gate = deferred<void>();
      gates.push(gate);
      await gate.promise;
      return snapshot;
    });
    const clickRowStar = (title: string) =>
      fireEvent.click(
        screen
          .getByRole('option', { name: new RegExp(title, 'u') })
          .querySelector('.favorite-toggle')!,
      );
    // First change: Alpha. Its list is read now, before Gamma's write, and held.
    clickRowStar('Alpha');
    await settle();
    expect(gates).toHaveLength(1);
    // Second change: Gamma, with main's reply held.
    const flip = vi.mocked(api.entries.toggleFavorite).getMockImplementation()!;
    const replyGamma = deferred<void>();
    vi.mocked(api.entries.toggleFavorite).mockImplementation(async (input) => {
      await replyGamma.promise;
      return flip(input);
    });
    clickRowStar('Gamma');
    await settle();
    // The list read before Gamma's write and Gamma's reply arrive before React renders.
    await act(async () => {
      gates[0]!.resolve();
      replyGamma.resolve();
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await settle();
    expect(vault.entries.find((entry) => entry.id === gamma.id)?.favorite).toBe(false);
    const shown = { gamma: rowStar('Gamma'), alpha: rowStar('Alpha') };
    for (const gate of gates) gate.resolve();
    await settle();
    await settle();
    for (const gate of gates) gate.resolve();
    await settle();

    expect({ shown, after: rowStar('Gamma') }).toEqual({
      shown: { gamma: 'Zu Favoriten hinzufügen', alpha: 'Zu Favoriten hinzufügen' },
      after: 'Zu Favoriten hinzufügen',
    });
  });

  const trashed = (entry: EntrySummary): EntrySummary => ({
    ...entry,
    deletedAt: '2026-07-13T00:00:00.000Z',
  });
  /** The trash with Beta, Gamma and Alpha on screen and the confirmation to purge Beta open. */
  const openPurgeConfirmation = async (api: VaultaApi) => {
    window.vaulta = api;
    render(<App />);
    await goTo('Papierkorb');
    const panel = await pickEntry('Beta');
    await settle();
    fireEvent.click(within(panel).getByTestId('purge-entry-button'));
    return screen.getByRole('dialog', { name: 'Eintrag endgültig löschen?' });
  };

  it('wählt nach dem endgültigen Löschen den angezeigten Nachbarn, ohne den gelöschten Eintrag noch einmal abzufragen', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma].map(trashed));
    vi.mocked(api.entries.purge).mockImplementation(async () => vault.remove(beta));
    const dialog = await openPurgeConfirmation(api);
    vi.mocked(api.entries.getDetail).mockClear();

    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'Master-Bestätigung!123' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Endgültig löschen' }));

    expect(await screen.findByLabelText('Details für Gamma')).toBeInTheDocument();
    await settle();
    expect(api.entries.purge).toHaveBeenCalledWith({
      vaultId: 'vault-1',
      entryId: beta.id,
      masterPassword: 'Master-Bestätigung!123',
    });
    // Main no longer knows Beta: asking for it again would fail.
    expect(detailRequests(api)).toEqual([gamma.id]);
    expect(screen.queryByText('Eintrag konnte nicht geöffnet werden')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('dialog', { name: 'Eintrag endgültig löschen?' }),
    ).not.toBeInTheDocument();
  });

  it('schließt die Löschbestätigung, wenn ihr Eintrag die Liste ohne Zutun verlässt', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma].map(trashed));
    await openPurgeConfirmation(api);

    // The retention sweep purges Beta in the background while the confirmation is open.
    act(() => {
      vault.remove(beta);
      main(api).vaultChanged();
    });

    // Gamma is selected now. The confirmation that was opened for Beta must not act on it.
    expect(await screen.findByLabelText('Details für Gamma')).toBeInTheDocument();
    await settle();
    expect(
      screen.queryByRole('dialog', { name: 'Eintrag endgültig löschen?' }),
    ).not.toBeInTheDocument();
    expect(api.entries.purge).not.toHaveBeenCalled();
  });

  it('bleibt nach einem zweiten Klick auf dieselbe intelligente Ansicht nicht im Ladezustand', async () => {
    const api = createApi(unlockedState);
    await renderSettledWorkspace(api);
    const answer = deferred<EntrySummary[]>();
    vi.mocked(api.entries.list).mockClear();
    vi.mocked(api.entries.list).mockImplementation(() => answer.promise);

    await chooseView('Ohne Zwei-Faktor-Schutz');
    await screen.findByText('Einträge werden entschlüsselt …');
    await chooseView('Ohne Zwei-Faktor-Schutz');
    await act(async () => {
      answer.resolve([entrySummary]);
      await Promise.resolve();
    });

    expect(await screen.findByRole('option', { name: /GitHub/u })).toBeInTheDocument();
    expect(screen.queryByText('Einträge werden entschlüsselt …')).not.toBeInTheDocument();
    expect(api.entries.list).toHaveBeenCalledTimes(1);
  });

  it('bleibt nach einem neuen Anhang und einem Auswahlwechsel nicht im Ladezustand des Details', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    const added = deferred<AttachmentMetadata | null>();
    vi.mocked(api.attachments.add).mockImplementation(() => added.promise);
    window.vaulta = api;
    render(<App />);

    const panel = await pickEntry('Beta');
    fireEvent.click(within(panel).getByRole('button', { name: 'Anhang hinzufügen' }));
    await waitFor(() => expect(api.attachments.add).toHaveBeenCalled());
    fireEvent.click(screen.getByRole('option', { name: /Alpha/u }));
    await screen.findByLabelText('Details für Alpha');
    vi.mocked(api.entries.getDetail).mockClear();

    await act(async () => {
      added.resolve({
        id: 'attachment-1',
        name: 'datei.txt',
        mediaType: 'text/plain',
        size: 1,
        sha256: '00',
        createdAt: '2026-07-14T02:00:00.000Z',
        previewable: false,
      });
      await Promise.resolve();
    });

    // The open entry is asked again once the list has answered, and it is the one on screen.
    await waitFor(() => expect(detailRequests(api)).toEqual([alpha.id]));
    await settle();
    expect(screen.getByLabelText('Details für Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Eintrag wird entschlüsselt …')).not.toBeInTheDocument();
  });

  it('fragt weder beim Öffnen der Einstellungen noch bei der Rückkehr die Eintragsliste ab', async () => {
    const api = createApi(unlockedState);
    await renderSettledWorkspace(api);
    vi.mocked(api.entries.list).mockClear();
    vi.mocked(api.entries.getDetail).mockClear();
    vi.mocked(api.security.scan).mockClear();

    await openSettings();
    await screen.findByRole('heading', { name: 'Einstellungen' });
    await settle();
    expect(api.entries.list).not.toHaveBeenCalled();
    expect(api.entries.getDetail).not.toHaveBeenCalled();

    // Nothing changed meanwhile: the rows are still the current ones. The open entry was not
    // kept decrypted while no entry was on screen, so it is asked for again.
    await goTo('Alle Einträge');
    expect(await screen.findByLabelText('Details für GitHub')).toBeInTheDocument();
    await settle();
    expect(currentOption()).toEqual(['GitHub']);
    expect(api.entries.list).not.toHaveBeenCalled();
    expect(api.entries.getDetail).toHaveBeenCalledTimes(1);

    // A change that main announced while the list was not on screen is fetched on return.
    await openSettings();
    await screen.findByRole('heading', { name: 'Einstellungen' });
    vi.mocked(api.entries.getDetail).mockClear();
    act(() => {
      main(api).vaultChanged();
    });
    await settle();
    // Neither the list nor the open entry is on screen. The lifecycle check feeds the Sicherheit
    // badge of the navigation, which is: it alone follows the change, once.
    expect(api.entries.list).not.toHaveBeenCalled();
    expect(api.entries.getDetail).not.toHaveBeenCalled();
    expect(api.security.scan).toHaveBeenCalledTimes(1);
    await goTo('Alle Einträge');
    await waitFor(() => expect(api.entries.list).toHaveBeenCalledTimes(1));
  });

  it('lädt die Liste nach einer Nutzungsmeldung nur in „Zuletzt verwendet“ neu', async () => {
    const api = createApi(unlockedState);
    await renderSettledWorkspace(api);
    vi.mocked(api.entries.list).mockClear();

    act(() => {
      main(api).vaultChanged('vault-1', 'usage');
    });
    await settle();
    expect(api.entries.list).not.toHaveBeenCalled();

    await chooseView('Zuletzt verwendet');
    await waitFor(() => expect(api.entries.list).toHaveBeenCalledTimes(1));
    await screen.findByRole('option', { name: /GitHub/u });
    await settle();
    const calls = countBridgeCalls(api);

    act(() => {
      main(api).vaultChanged('vault-1', 'usage');
    });
    await settle();
    expect(api.entries.list).toHaveBeenCalledTimes(2);
    expect(api.entries.list).toHaveBeenLastCalledWith(expect.objectContaining({ view: 'recent' }));
    // The list and nothing else.
    expect(countBridgeCalls(api)).toBe(calls + 1);
  });

  it('beantwortet zehn Änderungsmeldungen in Folge mit zwei Listenabfragen', async () => {
    const api = createApi(unlockedState);
    await renderSettledWorkspace(api);
    const first = deferred<EntrySummary[]>();
    vi.mocked(api.entries.list).mockClear();
    vi.mocked(api.entries.list).mockImplementationOnce(() => first.promise);
    vi.mocked(api.entries.getDetail).mockClear();

    for (let event = 0; event < 10; event += 1) {
      act(() => {
        main(api).vaultChanged();
      });
    }
    await settle();
    // One request is on its way; its answer is older than the last event.
    expect(api.entries.list).toHaveBeenCalledTimes(1);
    expect(api.entries.getDetail).not.toHaveBeenCalled();

    await act(async () => {
      first.resolve([{ ...entrySummary, title: 'Veralteter Stand' }]);
      await Promise.resolve();
    });
    await settle();

    expect(api.entries.list).toHaveBeenCalledTimes(2);
    expect(screen.queryByText('Veralteter Stand')).not.toBeInTheDocument();
    expect(screen.getByRole('option', { name: /GitHub/u })).toBeInTheDocument();
    expect(api.entries.getDetail).toHaveBeenCalledTimes(1);
  });

  it('fragt nach einer Sperre mit laufender Listenabfrage nichts mehr ab und meldet keinen Fehler', async () => {
    const api = createApi(unlockedState);
    await renderSettledWorkspace(api);
    const pending = deferred<EntrySummary[]>();
    vi.mocked(api.entries.list).mockImplementation(() => pending.promise);
    act(() => {
      main(api).vaultChanged();
    });
    await waitFor(() => expect(api.entries.list).toHaveBeenCalledTimes(2));
    await settle();
    const calls = countBridgeCalls(api);

    // Main sends the lock event first and then rejects what the lock interrupted.
    await act(async () => {
      main(api).emit('onLocked');
      pending.reject(new Error('Vaulta wurde während des Vorgangs gesperrt.'));
      await Promise.resolve();
    });
    expect(await screen.findByLabelText('Master-Passwort')).toBeInTheDocument();
    // Main does not announce changes of an ended session; the renderer would not follow one.
    act(() => {
      main(api).vaultChanged();
    });
    await settle();

    expect(countBridgeCalls(api)).toBe(calls);
    expect(screen.queryByText('Einträge konnten nicht geladen werden')).not.toBeInTheDocument();
    // No entry list stays. The language picker of the lock screen is a combobox with options of
    // its own (ADR 0013), so the check is on the list, not on any option.
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('lädt im StrictMode Liste und Detail, ohne dass etwas hängen bleibt', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(
      <StrictMode>
        <App />
      </StrictMode>,
    );

    expect(await screen.findByLabelText('Details für Beta')).toBeInTheDocument();
    await settle();
    expect(currentOption()).toEqual(['Beta']);
    expect(screen.queryByText('Einträge werden entschlüsselt …')).not.toBeInTheDocument();
    expect(screen.queryByText('Eintrag wird entschlüsselt …')).not.toBeInTheDocument();

    // The doubled mount left a working refresh path: a change is still followed.
    act(() => {
      vault.remove(beta);
      main(api).vaultChanged();
    });
    expect(await screen.findByLabelText('Details für Gamma')).toBeInTheDocument();
    await settle();
    expect(screen.queryByRole('option', { name: /Beta/u })).not.toBeInTheDocument();
    expect(screen.queryByText('Einträge werden entschlüsselt …')).not.toBeInTheDocument();
  });

  const unreadable = () => mainError('Der Tresor ist gerade nicht lesbar.');

  it('behält die Zeilen, wenn das Aktualisieren scheitert, und lädt sie auf Wunsch erneut', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();
    const entryList = screen.getByRole('listbox', { name: 'Tresoreinträge' });
    const panel = screen.getByLabelText('Eintragsliste');

    vi.mocked(api.entries.list).mockRejectedValueOnce(unreadable());
    act(() => {
      vault.remove(gamma);
      main(api).vaultChanged();
    });

    expect(
      await within(panel).findByText('Einträge konnten nicht geladen werden'),
    ).toBeInTheDocument();
    await settle();
    expect(within(panel).getByText(/Der Tresor ist gerade nicht lesbar\./u)).toBeInTheDocument();
    // The rows that could not be replaced stay, and so does the open entry.
    expect(screen.getByRole('listbox', { name: 'Tresoreinträge' })).toBe(entryList);
    expect(screen.getAllByRole('option')).toHaveLength(3);
    expect(screen.getByLabelText('Details für Beta')).toBeInTheDocument();
    expect(document.querySelector('.toast')).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: 'Erneut versuchen' }));

    await waitFor(() =>
      expect(screen.queryByRole('option', { name: /Gamma/u })).not.toBeInTheDocument(),
    );
    expect(screen.queryByText('Einträge konnten nicht geladen werden')).not.toBeInTheDocument();
    expect(screen.getByRole('listbox', { name: 'Tresoreinträge' })).toBe(entryList);
    expect(screen.getAllByRole('option')).toHaveLength(2);
  });

  /** Every title of an empty list: vault, section, view, filters and search. */
  const EMPTY_LIST_TITLE =
    /^(Noch keine|Noch nichts|Keine Einträge|Keine Treffer|Papierkorb ist leer)/u;

  it('zeigt eine Liste, die nicht geladen werden konnte, als Fehler und nicht als leeren Tresor', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();
    const panel = screen.getByLabelText('Eintragsliste');
    expect(panel.querySelector('.entry-count')).toHaveTextContent('3');

    vi.mocked(api.entries.list).mockRejectedValueOnce(unreadable());
    await goTo('Favoriten');

    expect(
      await within(panel).findByText('Einträge konnten nicht geladen werden'),
    ).toBeInTheDocument();
    await settle();
    expect(within(panel).getByText(/Der Tresor ist gerade nicht lesbar\./u)).toBeInTheDocument();
    // Nothing says that the vault (or the section) is empty, and nothing offers to fill it.
    expect(within(panel).queryByText(EMPTY_LIST_TITLE)).not.toBeInTheDocument();
    expect(screen.queryByText(/Lege deinen ersten/u)).not.toBeInTheDocument();
    expect(
      within(panel).queryByRole('button', { name: 'Ersten Eintrag anlegen' }),
    ).not.toBeInTheDocument();
    expect(panel.querySelector('.entry-count')).toBeNull();
    expect(screen.queryByText('Einträge werden entschlüsselt …')).not.toBeInTheDocument();
    expect(document.querySelector('.toast')).toBeNull();
    expect(screen.getByLabelText('Details für Beta')).toBeInTheDocument();

    // The retry is a load, not an empty list either.
    const answer = deferred<EntrySummary[]>();
    vi.mocked(api.entries.list).mockImplementationOnce(() => answer.promise);
    fireEvent.click(within(panel).getByRole('button', { name: 'Erneut versuchen' }));
    expect(await within(panel).findByText('Einträge werden entschlüsselt …')).toBeInTheDocument();
    expect(screen.queryByText('Einträge konnten nicht geladen werden')).not.toBeInTheDocument();
    expect(within(panel).queryByText(EMPTY_LIST_TITLE)).not.toBeInTheDocument();

    await act(async () => {
      answer.resolve(vault.entries);
      await Promise.resolve();
    });
    expect(await screen.findByRole('option', { name: /Alpha/u })).toBeInTheDocument();
    expect(panel.querySelector('.entry-count')).toHaveTextContent('3');
    expect(currentOption()).toEqual(['Beta']);
  });

  it('zeigt einen Eintrag, der nicht geöffnet werden konnte, als Fehler im Detailbereich und öffnet ihn auf Wunsch', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();

    vi.mocked(api.entries.getDetail).mockRejectedValueOnce(unreadable());
    fireEvent.click(screen.getByRole('option', { name: /Alpha/u }));

    expect(await screen.findByText('Eintrag konnte nicht geöffnet werden')).toBeInTheDocument();
    await settle();
    expect(screen.getByText(/Der Tresor ist gerade nicht lesbar\./u)).toBeInTheDocument();
    expect(screen.queryByText('Eintrag wird entschlüsselt …')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Details für Beta')).not.toBeInTheDocument();
    expect(document.querySelector('.toast')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Erneut versuchen' }));

    expect(await screen.findByLabelText('Details für Alpha')).toBeInTheDocument();
    expect(screen.queryByText('Eintrag konnte nicht geöffnet werden')).not.toBeInTheDocument();
  });

  it('behält den geöffneten Eintrag, wenn sein Aktualisieren scheitert', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    const detailPanel = await screen.findByLabelText('Details für Beta');
    await settle();

    vi.mocked(api.entries.getDetail).mockRejectedValueOnce(unreadable());
    act(() => {
      main(api).vaultChanged();
    });

    expect(
      await within(detailPanel).findByText('Eintrag konnte nicht geöffnet werden'),
    ).toBeInTheDocument();
    await settle();
    expect(screen.getByLabelText('Details für Beta')).toBe(detailPanel);
    expect(within(detailPanel).getByRole('heading', { name: 'Beta' })).toBeInTheDocument();
    expect(document.querySelector('.toast')).toBeNull();

    fireEvent.click(within(detailPanel).getByRole('button', { name: 'Erneut versuchen' }));

    await waitFor(() =>
      expect(screen.queryByText('Eintrag konnte nicht geöffnet werden')).not.toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Details für Beta')).toBe(detailPanel);
  });

  it('zeigt ein Geheimnis, das erst nach dem Öffnen eines anderen Eintrags eintrifft, nicht in diesem', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    const betaSecret = deferred<string>();
    vi.mocked(api.entries.reveal).mockImplementation(async ({ entryId }) =>
      entryId === beta.id ? betaSecret.promise : 'passwort-von-gamma',
    );
    window.vaulta = api;
    render(<App />);
    const betaPanel = await pickEntry('Beta');
    await settle();
    fireEvent.click(within(betaPanel).getByRole('button', { name: 'Passwort anzeigen' }));
    await waitFor(() => expect(api.entries.reveal).toHaveBeenCalledTimes(1));

    const gammaPanel = await pickEntry('Gamma');
    await settle();
    await act(async () => {
      betaSecret.resolve('passwort-von-beta');
      await Promise.resolve();
    });
    await settle();

    expect(within(gammaPanel).queryByText('passwort-von-beta')).toBeNull();
    expect(within(gammaPanel).getByLabelText('Maskierter Wert')).toBeInTheDocument();
    // Gamma's own secret is still revealed on request.
    fireEvent.click(within(gammaPanel).getByRole('button', { name: 'Passwort anzeigen' }));
    expect(await within(gammaPanel).findByText('passwort-von-gamma')).toBeInTheDocument();
  });

  /** What main's edit model of a listed entry looks like. */
  const editModelOf = (entry: EntrySummary): VaultEntry => ({
    id: entry.id,
    vaultId: entry.vaultId,
    title: entry.title,
    folderId: entry.folderId,
    tags: [...entry.tags],
    favorite: entry.favorite,
    note: entryDetail.note,
    customFields: [],
    attachments: [],
    data: {
      type: 'credential',
      value: {
        username: 'synthetisch@example.test',
        password: 'geheim',
        websites: [],
        appNames: [],
      },
    },
    lifecycle: structuredClone(entryDetail.lifecycle),
    createdAt: entry.updatedAt,
    updatedAt: entry.updatedAt,
    secretChangedAt: entry.updatedAt,
    lastUsedAt: null,
    deletedAt: null,
  });
  /** Main's side of create and update on a fake vault: the written entry is the newest. */
  const writableVault = (api: VaultaApi, entries: EntrySummary[]) => {
    const vault = fakeVault(api, entries);
    vi.mocked(api.entries.getEditModel).mockImplementation(async ({ entryId }) =>
      editModelOf(vault.entries.find((entry) => entry.id === entryId)!),
    );
    vi.mocked(api.entries.update).mockImplementation(async ({ entryId, entry }) => {
      const previous = vault.entries.find((candidate) => candidate.id === entryId)!;
      const saved = { ...previous, title: entry.title, updatedAt: '2026-07-20T00:00:00.000Z' };
      vault.entries = vault.entries.map((candidate) =>
        candidate.id === entryId ? saved : candidate,
      );
      return saved;
    });
    vi.mocked(api.entries.create).mockImplementation(async ({ vaultId, entry }) => {
      const saved: EntrySummary = {
        ...entrySummary,
        id: 'entry-new',
        vaultId,
        title: entry.title,
        favorite: false,
        tags: [...entry.tags],
        updatedAt: '2026-07-20T00:00:00.000Z',
      };
      vault.entries = [...vault.entries, saved];
      return saved;
    });
    return vault;
  };
  const typeSearch = async (api: VaultaApi, value: string) => {
    fireEvent.change(screen.getByLabelText('Tresor durchsuchen'), { target: { value } });
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: value })),
    );
    await settle();
  };
  const createEntry = async (title: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Neuer Eintrag' }));
    const editor = await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: title } });
    fireEvent.click(within(editor).getByRole('button', { name: 'Speichern' }));
  };
  const editOpenEntry = async (change: (editor: HTMLElement) => void) => {
    const title = screen
      .getByLabelText(/^Details für /u)
      .getAttribute('aria-label')!
      .replace('Details für ', '');
    fireEvent.click(screen.getByTestId('edit-entry-button'));
    const editor = await screen.findByRole('dialog', { name: 'Eintrag bearbeiten' });
    // The editor mounts with the edit model: its first frame already holds the entry.
    expect(within(editor).getByLabelText('Titel')).toHaveValue(title);
    change(editor);
    fireEvent.click(within(editor).getByRole('button', { name: 'Speichern' }));
  };
  const listQueries = (api: VaultaApi) =>
    vi.mocked(api.entries.list).mock.calls.map(([query]) => query);

  it('verbirgt ein angezeigtes Passwort wieder, wenn der Eintrag mit einem neuen gespeichert wurde', async () => {
    const api = createApi(unlockedState);
    const vault = writableVault(api, [alpha, beta, gamma]);
    const detailOf = vi.mocked(api.entries.getDetail).getMockImplementation()!;
    vi.mocked(api.entries.getDetail).mockImplementation(async (input) => ({
      ...(await detailOf(input)),
      updatedAt: vault.entries.find((entry) => entry.id === input.entryId)!.updatedAt,
    }));
    let password = 'altes-passwort';
    vi.mocked(api.entries.reveal).mockImplementation(async () => password);
    const update = vi.mocked(api.entries.update).getMockImplementation()!;
    vi.mocked(api.entries.update).mockImplementation(async (input) => {
      const value = input.entry.data.type === 'credential' ? input.entry.data.value : null;
      password = value?.password ?? password;
      return update(input);
    });
    window.vaulta = api;
    render(<App />);
    const panel = await pickEntry('Beta');
    await settle();
    fireEvent.click(within(panel).getByRole('button', { name: 'Passwort anzeigen' }));
    expect(await within(panel).findByText('altes-passwort')).toBeInTheDocument();
    // Revealed secrets use the monospace secret style.
    expect(within(panel).getByText('altes-passwort')).toHaveClass('secret-value');

    await editOpenEntry((editor) => {
      fireEvent.change(within(editor).getByLabelText('Passwort', { exact: true }), {
        target: { value: 'neues-passwort' },
      });
    });
    await waitFor(() => expect(api.entries.update).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(within(panel).getByLabelText('Maskierter Wert')).toBeInTheDocument(),
    );
    await settle();

    expect(screen.getByLabelText('Details für Beta')).toBe(panel);
    expect(within(panel).queryByText('altes-passwort')).toBeNull();
    fireEvent.click(within(panel).getByRole('button', { name: 'Passwort anzeigen' }));
    expect(await within(panel).findByText('neues-passwort')).toBeInTheDocument();
  });

  it('trennt den geöffneten Eintrag von den angehakten Einträgen', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();
    const listbox = screen.getByRole('listbox', { name: 'Tresoreinträge' });
    const checked = () =>
      within(listbox)
        .getAllByRole('option')
        .filter((option) => option.getAttribute('aria-selected') === 'true')
        .map((option) => within(option).getByRole('strong').textContent);
    const batchBar = () => screen.queryByRole('region', { name: 'Batch-Aktionen' });

    // A plain click opens the row and checks nothing.
    await pickEntry('Alpha');
    await settle();
    expect(currentOption()).toEqual(['Alpha']);
    expect(checked()).toEqual([]);
    expect(batchBar()).toBeNull();

    // The checkbox checks a row without opening it.
    fireEvent.click(within(listbox).getByTitle('Gamma auswählen'));
    expect(await within(batchBar()!).findByText('1 ausgewählt')).toBeInTheDocument();
    await settle();
    expect(screen.getByLabelText('Details für Alpha')).toBeInTheDocument();
    expect(currentOption()).toEqual(['Alpha']);
    expect(checked()).toEqual(['Gamma']);

    // Space checks the focused row; Enter opens it and keeps the checks.
    fireEvent.keyDown(screen.getByRole('option', { name: /Beta/u }), { key: ' ' });
    expect(await within(batchBar()!).findByText('2 ausgewählt')).toBeInTheDocument();
    expect(currentOption()).toEqual(['Alpha']);
    fireEvent.keyDown(screen.getByRole('option', { name: /Gamma/u }), { key: 'Enter' });
    expect(await screen.findByLabelText('Details für Gamma')).toBeInTheDocument();
    expect(checked()).toEqual(['Beta', 'Gamma']);

    // Escape unchecks first and keeps the open entry, then closes it.
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(batchBar()).toBeNull());
    expect(checked()).toEqual([]);
    expect(screen.getByLabelText('Details für Gamma')).toBeInTheDocument();
    expect(currentOption()).toEqual(['Gamma']);
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(currentOption()).toEqual([]));
    expect(screen.queryByLabelText('Details für Gamma')).toBeNull();

    // Strg+click on a list without checks checks the open row too; the open row stays open.
    await pickEntry('Beta');
    fireEvent.click(screen.getByRole('option', { name: /Alpha/u }), { ctrlKey: true });
    expect(await within(batchBar()!).findByText('2 ausgewählt')).toBeInTheDocument();
    expect(checked()).toEqual(['Beta', 'Alpha']);
    expect(currentOption()).toEqual(['Beta']);
    expect(screen.getByLabelText('Details für Beta')).toBeInTheDocument();
  });

  it('lässt einen gespeicherten Eintrag geöffnet, aber nicht angehakt', async () => {
    const api = createApi(unlockedState);
    writableVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await pickEntry('Gamma');
    await settle();

    await editOpenEntry((editor) => {
      fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Gamma neu' } });
    });
    expect(await screen.findByLabelText('Details für Gamma neu')).toBeInTheDocument();
    await settle();

    expect(currentOption()).toEqual(['Gamma neu']);
    expect(
      screen
        .getAllByRole('option')
        .filter((option) => option.getAttribute('aria-selected') === 'true'),
    ).toEqual([]);
    expect(screen.queryByRole('region', { name: 'Batch-Aktionen' })).toBeNull();
  });

  it('nennt bei einer Suche ohne Treffer den Suchbegriff und öffnet nach dem Zurücksetzen den vorherigen Eintrag', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await pickEntry('Gamma');
    await settle();
    const panel = screen.getByLabelText('Eintragsliste');

    await typeSearch(api, 'xyz');
    expect(
      within(panel).getByRole('heading', { name: 'Keine Treffer für „xyz“' }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Lege deinen ersten/u)).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Ersten Eintrag anlegen' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Filter entfernen' })).toBeNull();
    // Nothing to choose from: the detail does not ask for a choice.
    expect(screen.queryByText('Eintrag auswählen')).toBeNull();
    expect(screen.queryByLabelText('Details für Gamma')).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: 'Suche zurücksetzen' }));
    expect(screen.getByLabelText('Tresor durchsuchen')).toHaveValue('');
    expect(await screen.findByLabelText('Details für Gamma')).toBeInTheDocument();
    await settle();
    expect(currentOption()).toEqual(['Gamma']);
  });

  it('zeigt für Filter, Ansichten, Bereiche und den leeren Tresor je einen eigenen leeren Zustand', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    const listed = vi.mocked(api.entries.list).getMockImplementation()!;
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      query.types.length > 0 || (query.smartView ?? null) !== null || query.view === 'favorites'
        ? []
        : listed(query),
    );
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await settle();
    const panel = screen.getByLabelText('Eintragsliste');
    const emptyState = () => {
      const state = panel.querySelector('.empty-state') as HTMLElement;
      return {
        title: within(state).getByRole('heading').textContent,
        description: state.querySelector('p')?.textContent,
        buttons: within(state)
          .queryAllByRole('button')
          .map((button) => button.textContent),
      };
    };

    // Filters only.
    await setTypes('WLAN');
    await waitFor(() =>
      expect(emptyState()).toEqual({
        title: 'Keine Einträge für diese Filter',
        description: 'Entferne Filter, um wieder mehr Einträge zu sehen.',
        buttons: ['Filter entfernen'],
      }),
    );
    // A search under filters offers both ways out.
    await typeSearch(api, 'xyz');
    expect(emptyState().buttons).toEqual(['Suche zurücksetzen', 'Filter entfernen']);
    fireEvent.click(within(panel).getByRole('button', { name: 'Filter entfernen' }));
    await waitFor(() => expect(emptyState().title).toBe('Keine Treffer für „xyz“'));
    expect(emptyState().buttons).toEqual(['Suche zurücksetzen']);
    fireEvent.click(within(panel).getByRole('button', { name: 'Suche zurücksetzen' }));
    expect(await screen.findByRole('option', { name: /Alpha/u })).toBeInTheDocument();

    // An intelligent view.
    await chooseView('Ohne Zwei-Faktor-Schutz');
    await waitFor(() =>
      expect(emptyState()).toEqual({
        title: 'Keine Einträge in dieser Ansicht',
        description: 'Einträge, die zu dieser Ansicht passen, erscheinen hier.',
        buttons: [],
      }),
    );

    // The sections.
    await goTo('Favoriten');
    await waitFor(() =>
      expect(emptyState()).toEqual({
        title: 'Noch keine Favoriten',
        description: 'Markiere Einträge mit dem Stern, um sie hier zu sehen.',
        buttons: [],
      }),
    );
    await chooseView('Zuletzt verwendet');
    await waitFor(() => expect(emptyState().title).toBe('Noch nichts verwendet'));
    await goTo('Papierkorb');
    await waitFor(() =>
      expect(emptyState()).toEqual({
        title: 'Papierkorb ist leer',
        description: 'Gelöschte Einträge erscheinen hier und können wiederhergestellt werden.',
        buttons: [],
      }),
    );
    expect(screen.queryByText('Eintrag auswählen')).toBeNull();
  });

  it('bietet im leeren Tresor das Anlegen und den Import an, ohne eine Auswahl zu verlangen', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, []);
    window.vaulta = api;
    render(<App />);
    const panel = await screen.findByLabelText('Eintragsliste');
    expect(
      await within(panel).findByRole('heading', { name: 'Noch keine Einträge' }),
    ).toBeInTheDocument();
    const create = within(panel).getByRole('button', { name: 'Ersten Eintrag anlegen' });
    expect(create).toHaveClass('button--primary');
    expect(within(panel).getByRole('button', { name: 'Importieren' })).not.toHaveClass(
      'button--primary',
    );
    expect(screen.queryByText('Eintrag auswählen')).toBeNull();

    fireEvent.click(within(panel).getByRole('button', { name: 'Importieren' }));
    expect(await screen.findByRole('heading', { name: 'Daten importieren' })).toBeInTheDocument();
  });

  it('zeigt beim Laden der Liste Ladezeilen, aber weder Anzahl noch „Eintrag auswählen“', async () => {
    const api = createApi(unlockedState);
    const answer = deferred<EntrySummary[]>();
    vi.mocked(api.entries.list).mockImplementation(() => answer.promise);
    vi.mocked(api.entries.getDetail).mockImplementation(async ({ entryId }) => ({
      ...entryDetail,
      id: entryId,
      title: [alpha, beta, gamma].find((entry) => entry.id === entryId)!.title,
    }));
    window.vaulta = api;
    render(<App />);
    const panel = await screen.findByLabelText('Eintragsliste');
    expect(
      await within(panel).findByRole('status', { name: 'Einträge werden entschlüsselt …' }),
    ).toBeInTheDocument();
    expect(panel.querySelector('.entry-count')).toBeNull();
    expect(screen.queryByText('Eintrag auswählen')).toBeNull();
    // The skeleton rows follow after a short delay.
    await waitFor(() => expect(panel.querySelectorAll('.skeleton-row').length).toBeGreaterThan(0));
    expect(panel.querySelector('.entry-count')).toBeNull();
    expect(screen.queryByText('Eintrag auswählen')).toBeNull();

    await act(async () => {
      answer.resolve([alpha, beta, gamma]);
      await Promise.resolve();
    });
    expect(await screen.findByLabelText(/^Details für /u)).toBeInTheDocument();
    expect(panel.querySelector('.entry-count')).toHaveTextContent('3');
    // Loaded, with rows and nothing open: now the detail asks for a choice.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(await screen.findByText('Eintrag auswählen')).toBeInTheDocument();
  });

  it('zeigt einen unter einer Suche angelegten Eintrag, indem es nur die Suche leert', async () => {
    const api = createApi(unlockedState);
    writableVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await typeSearch(api, 'Al');
    vi.mocked(api.entries.getDetail).mockClear();

    await createEntry('Neues Konto');

    expect(await screen.findByLabelText('Details für Neues Konto')).toBeInTheDocument();
    await waitFor(() => expect(currentOption()).toEqual(['Neues Konto']));
    await settle();
    expect(screen.getByLabelText('Tresor durchsuchen')).toHaveValue('');
    expect(listQueries(api).at(-1)).toMatchObject({ search: '', view: 'all', tags: [] });
    expect(detailRequests(api)).toEqual(['entry-new']);
  });

  /** "Ohne 2FA" in main: an entry saved with the 2FA status "Aktiv" leaves it. */
  const twoFactorQueue = (api: VaultaApi) => {
    const withTwoFactor = new Set<string>();
    const list = vi.mocked(api.entries.list).getMockImplementation()!;
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      (await list(query)).filter(
        (entry) => query.smartView !== 'without-two-factor' || !withTwoFactor.has(entry.id),
      ),
    );
    const update = vi.mocked(api.entries.update).getMockImplementation()!;
    vi.mocked(api.entries.update).mockImplementation(async (input) => {
      if (input.entry.lifecycle?.twoFactorStatus === 'active') withTwoFactor.add(input.entryId);
      return update(input);
    });
    const create = vi.mocked(api.entries.create).getMockImplementation()!;
    vi.mocked(api.entries.create).mockImplementation(async (input) => {
      const saved = await create(input);
      if (input.entry.lifecycle?.twoFactorStatus === 'active') withTwoFactor.add(saved.id);
      return saved;
    });
  };
  const markTwoFactorActive = (editor: HTMLElement) => {
    openEditorSection(editor, 'Lebenszyklus & Rotation');
    fireEvent.change(within(editor).getByLabelText(/^Lokal bestätigter Zwei-Faktor-Status/u), {
      target: { value: 'active' },
    });
  };
  const openWithoutTwoFactor = async (api: VaultaApi) => {
    await chooseView('Ohne Zwei-Faktor-Schutz');
    await waitFor(() =>
      expect(listQueries(api).at(-1)).toMatchObject({ smartView: 'without-two-factor' }),
    );
    await settle();
  };

  it.each([
    ['vor', false],
    ['nach', true],
  ])(
    'bleibt nach einer Bearbeitung, die „Ohne 2FA“ verlässt, in der Ansicht, behält die Suche und wählt den nächsten Eintrag (Meldung %s der Antwort)',
    async (_order, announceAfterReply) => {
      const api = createApi(unlockedState);
      main(api).announceAfterReply = announceAfterReply;
      writableVault(api, [alpha, beta, gamma]);
      twoFactorQueue(api);
      window.vaulta = api;
      render(<App />);
      await screen.findByLabelText('Details für Beta');
      await openWithoutTwoFactor(api);
      await typeSearch(api, 'a');
      // On screen: Beta, Gamma, Alpha.
      await pickEntry('Gamma');
      await settle();

      await editOpenEntry(markTwoFactorActive);

      expect(await screen.findByLabelText('Details für Alpha')).toBeInTheDocument();
      await settle();
      expect(currentOption()).toEqual(['Alpha']);
      // Gamma left the queue; without "Ohne 2FA" it would be listed again.
      expect(shownTitles()).toEqual(['Beta', 'Alpha']);
      expect(screen.getByLabelText('Tresor durchsuchen')).toHaveValue('a');
    },
  );

  it('wählt nach dem letzten Eintrag, der „Ohne 2FA“ verlässt, den davor angezeigten', async () => {
    const api = createApi(unlockedState);
    writableVault(api, [alpha, beta, gamma]);
    twoFactorQueue(api);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await openWithoutTwoFactor(api);
    // On screen: Beta, Gamma, Alpha. Alpha is the last row.
    await pickEntry('Alpha');
    await settle();

    await editOpenEntry(markTwoFactorActive);

    expect(await screen.findByLabelText('Details für Gamma')).toBeInTheDocument();
    await settle();
    expect(currentOption()).toEqual(['Gamma']);
    expect(shownTitles()).toEqual(['Beta', 'Gamma']);
    expect(listQueries(api).at(-1)).toMatchObject({ smartView: 'without-two-factor' });
  });

  it('leert nach einer Bearbeitung, die in „Ohne 2FA“ bleibt, nur die Suche, die den Eintrag ausblendet', async () => {
    const api = createApi(unlockedState);
    writableVault(api, [alpha, beta, gamma]);
    twoFactorQueue(api);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await openWithoutTwoFactor(api);
    await typeSearch(api, 'Gam');
    await pickEntry('Gamma');
    await settle();

    await editOpenEntry((editor) =>
      fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Delta' } }),
    );

    expect(await screen.findByLabelText('Details für Delta')).toBeInTheDocument();
    await waitFor(() => expect(currentOption()).toEqual(['Delta']));
    await settle();
    expect(screen.getByLabelText('Tresor durchsuchen')).toHaveValue('');
    expect(listQueries(api).at(-1)).toMatchObject({
      search: '',
      smartView: 'without-two-factor',
    });
  });

  it('zeigt einen in „Ohne 2FA“ angelegten Eintrag mit 2FA, indem es die Ansicht verlässt', async () => {
    const api = createApi(unlockedState);
    writableVault(api, [alpha, beta, gamma]);
    twoFactorQueue(api);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await openWithoutTwoFactor(api);

    fireEvent.click(screen.getByRole('button', { name: 'Neuer Eintrag' }));
    const editor = await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Neues Konto' } });
    markTwoFactorActive(editor);
    fireEvent.click(within(editor).getByRole('button', { name: 'Speichern' }));

    expect(await screen.findByLabelText('Details für Neues Konto')).toBeInTheDocument();
    await waitFor(() => expect(currentOption()).toEqual(['Neues Konto']));
    await settle();
    expect(listQueries(api).at(-1)).toMatchObject({ smartView: null });
  });

  it.each([
    ['vor', false],
    ['nach', true],
  ])(
    'fragt nach einer Bearbeitung, die aus der Suche fällt, nur das Detail des gespeicherten Eintrags ab (Meldung %s der Antwort)',
    async (_order, announceAfterReply) => {
      const api = createApi(unlockedState);
      main(api).announceAfterReply = announceAfterReply;
      writableVault(api, [alpha, beta, gamma]);
      window.vaulta = api;
      render(<App />);
      await screen.findByLabelText('Details für Beta');
      await typeSearch(api, 'a');
      await pickEntry('Beta');
      await settle();
      vi.mocked(api.entries.getDetail).mockClear();

      await editOpenEntry((editor) =>
        fireEvent.change(within(editor).getByLabelText('Titel'), {
          target: { value: 'Zebrino' },
        }),
      );

      expect(await screen.findByLabelText('Details für Zebrino')).toBeInTheDocument();
      await waitFor(() => expect(currentOption()).toEqual(['Zebrino']));
      await settle();
      expect(screen.getByLabelText('Tresor durchsuchen')).toHaveValue('');
      expect(new Set(detailRequests(api))).toEqual(new Set([beta.id]));
    },
  );

  it('fragt nach einer Meldung, die vor der Antwort auf das Speichern eintrifft, kein anderes Detail ab', async () => {
    const api = createApi(unlockedState);
    const vault = writableVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await typeSearch(api, 'a');
    await pickEntry('Beta');
    await settle();
    const reply = deferred<EntrySummary>();
    const write = vi.mocked(api.entries.update).getMockImplementation()!;
    vi.mocked(api.entries.update).mockImplementation(async (input) => {
      const saved = await write(input);
      return reply.promise.then(() => saved);
    });
    vi.mocked(api.entries.getDetail).mockClear();
    vi.mocked(api.entries.list).mockClear();

    await editOpenEntry((editor) =>
      fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Zebrino' } }),
    );
    await waitFor(() => expect(vault.entries.map((entry) => entry.title)).toContain('Zebrino'));
    // Main's announcement arrives in a task of its own, while the reply is still on its way.
    act(() => {
      main(api).vaultChanged();
    });
    await settle();
    expect(api.entries.list).not.toHaveBeenCalled();

    await act(async () => {
      reply.resolve(beta);
      await Promise.resolve();
    });
    expect(await screen.findByLabelText('Details für Zebrino')).toBeInTheDocument();
    await settle();
    expect(screen.getByLabelText('Tresor durchsuchen')).toHaveValue('');
    expect(new Set(detailRequests(api))).toEqual(new Set([beta.id]));
  });

  it('behält die Suche, wenn der bearbeitete Eintrag ihr weiter entspricht, und fragt die Liste einmal ab', async () => {
    const api = createApi(unlockedState);
    writableVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für Beta');
    await typeSearch(api, 'a');
    await pickEntry('Beta');
    await settle();
    vi.mocked(api.entries.list).mockClear();
    vi.mocked(api.entries.getDetail).mockClear();

    await editOpenEntry((editor) => {
      openEditorSection(editor, 'Notiz');
      fireEvent.change(within(editor).getByLabelText('Notiz'), {
        target: { value: 'Nur die Notiz ist neu.' },
      });
    });

    await waitFor(() => expect(api.entries.update).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Eintrag bearbeiten' })).not.toBeInTheDocument(),
    );
    await settle();
    expect(screen.getByLabelText('Tresor durchsuchen')).toHaveValue('a');
    expect(listQueries(api)).toEqual([expect.objectContaining({ search: 'a' })]);
    expect(detailRequests(api)).toEqual([beta.id]);
    expect(currentOption()).toEqual(['Beta']);
  });

  it('bleibt nach dem Bearbeiten eines Favoriten in den Favoriten', async () => {
    const api = createApi(unlockedState);
    writableVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await goTo('Favoriten');
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: 'favorites' }),
      ),
    );
    await pickEntry('Beta');
    await settle();

    await editOpenEntry((editor) =>
      fireEvent.change(within(editor).getByLabelText('Titel'), {
        target: { value: 'Beta neu' },
      }),
    );

    expect(await screen.findByLabelText('Details für Beta neu')).toBeInTheDocument();
    await settle();
    expect(listQueries(api).at(-1)).toMatchObject({ view: 'favorites' });
    expect(currentOption()).toEqual(['Beta neu']);
  });

  const privateBankView: SavedView = {
    ...bankView,
    id: 'saved-view-private-bank',
    name: 'Private Banken',
    filters: { ...bankView.filters, search: 'Bank', tags: ['Privat'], folderId: null },
  };
  const privateBank = (entry: EntrySummary): EntrySummary => ({
    ...entry,
    title: `${entry.title} Bank`,
    tags: ['Privat'],
  });
  /** Alpha Bank, Beta Bank and Gamma Bank under the saved view "Private Banken". */
  const renderPrivateBanks = async (api: VaultaApi) => {
    const vault = writableVault(api, [alpha, beta, gamma].map(privateBank));
    vi.mocked(api.productivity.listSavedViews).mockResolvedValue([privateBankView]);
    window.vaulta = api;
    render(<App />);
    await chooseView('Private Banken');
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ search: 'Bank', tags: ['Privat'] }),
      ),
    );
    await screen.findByLabelText('Details für Beta Bank');
    await settle();
    return vault;
  };
  /** A query that applies one constraint of "Private Banken" alone. */
  const isProbe = (query: EntryListQuery) =>
    (query.search === 'Bank' && query.tags.length === 0) ||
    (query.search === '' && query.tags.length === 1);

  it('leert unter Tag-Filter und Suche nur, was den neuen Eintrag verbirgt', async () => {
    const api = createApi(unlockedState);
    const vault = await renderPrivateBanks(api);
    vi.mocked(api.entries.list).mockClear();

    // Tagged "Privat" like the view, but without "Bank" in the title.
    fireEvent.click(screen.getByRole('button', { name: 'Neuer Eintrag' }));
    const editor = await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Neues Konto' } });
    vi.mocked(api.entries.create).mockImplementationOnce(async ({ vaultId, entry }) => {
      const saved: EntrySummary = {
        ...entrySummary,
        id: 'entry-new',
        vaultId,
        title: entry.title,
        tags: ['Privat'],
        updatedAt: '2026-07-20T00:00:00.000Z',
      };
      vault.entries = [...vault.entries, saved];
      return saved;
    });
    fireEvent.click(within(editor).getByRole('button', { name: 'Speichern' }));

    expect(await screen.findByLabelText('Details für Neues Konto')).toBeInTheDocument();
    await waitFor(() => expect(currentOption()).toEqual(['Neues Konto']));
    await settle();
    expect(screen.getByLabelText('Tresor durchsuchen')).toHaveValue('');
    // The answer after the save misses it, one question per constraint, then the cleared view.
    expect(listQueries(api).map(({ search, tags }) => ({ search, tags }))).toEqual([
      { search: 'Bank', tags: ['Privat'] },
      { search: 'Bank', tags: [] },
      { search: '', tags: ['Privat'] },
      { search: '', tags: ['Privat'] },
    ]);
    expect(screen.getByRole('button', { name: 'Einträge filtern' })).toHaveTextContent('1');
  });

  it('lässt eine Suche, die der Benutzer während der Rückfragen eingibt, stehen', async () => {
    const api = createApi(unlockedState);
    const vault = await renderPrivateBanks(api);
    const probes = deferred<EntrySummary[]>();
    const answer = vi.mocked(api.entries.list).getMockImplementation()!;
    vi.mocked(api.entries.list).mockImplementation((query) =>
      isProbe(query) ? probes.promise : answer(query),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Neuer Eintrag' }));
    const editor = await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Neues Konto' } });
    vi.mocked(api.entries.create).mockImplementationOnce(async ({ vaultId, entry }) => {
      const saved: EntrySummary = {
        ...entrySummary,
        id: 'entry-new',
        vaultId,
        title: entry.title,
        tags: ['Privat'],
        updatedAt: '2026-07-20T00:00:00.000Z',
      };
      vault.entries = [...vault.entries, saved];
      return saved;
    });
    fireEvent.click(within(editor).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(listQueries(api).filter(isProbe)).toHaveLength(2));

    await typeSearch(api, 'Neu');
    await act(async () => {
      probes.resolve([]);
      await Promise.resolve();
    });
    await settle();

    expect(screen.getByLabelText('Tresor durchsuchen')).toHaveValue('Neu');
    expect(listQueries(api).at(-1)).toMatchObject({ search: 'Neu', tags: ['Privat'] });
    expect(screen.getByRole('button', { name: 'Einträge filtern' })).toHaveTextContent('1');
  });

  it('meldet einmal, wenn die Rückfragen scheitern, und lässt Ansicht und Auswahl stehen', async () => {
    const api = createApi(unlockedState);
    const vault = await renderPrivateBanks(api);
    const answer = vi.mocked(api.entries.list).getMockImplementation()!;
    vi.mocked(api.entries.list).mockImplementation((query) =>
      isProbe(query)
        ? Promise.reject(new Error('Der Tresor ist gerade nicht lesbar.'))
        : answer(query),
    );

    fireEvent.click(screen.getByRole('button', { name: 'Neuer Eintrag' }));
    const editor = await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Neues Konto' } });
    vi.mocked(api.entries.create).mockImplementationOnce(async ({ vaultId, entry }) => {
      const saved: EntrySummary = {
        ...entrySummary,
        id: 'entry-new',
        vaultId,
        title: entry.title,
        tags: ['Privat'],
        updatedAt: '2026-07-20T00:00:00.000Z',
      };
      vault.entries = [...vault.entries, saved];
      return saved;
    });
    fireEvent.click(within(editor).getByRole('button', { name: 'Speichern' }));
    await waitFor(() => expect(listQueries(api).filter(isProbe)).toHaveLength(2));
    await settle();
    await settle();

    expect(screen.getAllByText('Eintrag ist in dieser Ansicht ausgeblendet')).toHaveLength(1);
    expect(screen.getByLabelText('Tresor durchsuchen')).toHaveValue('Bank');
    expect(screen.getByRole('button', { name: 'Einträge filtern' })).toHaveTextContent('1');
    // The saved entry stays open although the view hides it; nothing else is picked for it.
    expect(screen.getByLabelText('Details für Neues Konto')).toBeInTheDocument();
    expect(currentOption()).toEqual([]);
  });

  it('rollt einen gespeicherten Eintrag einmal in den sichtbaren Bereich und nach einer Werkzeugansicht nicht noch einmal', async () => {
    const api = createApi(unlockedState);
    const vault = writableVault(
      api,
      Array.from({ length: 120 }, (_unused, index) => ({
        ...entrySummary,
        id: `synthetic-entry-${String(index + 1).padStart(3, '0')}`,
        title: `Synthetischer Eintrag ${String(index + 1).padStart(3, '0')}`,
        favorite: false,
        tags: [],
        updatedAt: new Date(Date.UTC(2026, 0, 200 - index)).toISOString(),
      })),
    );
    vi.mocked(api.entries.create).mockImplementation(async ({ vaultId, entry }) => {
      // Older than every other row: the last row under "Zuletzt geändert".
      const saved: EntrySummary = {
        ...entrySummary,
        id: 'entry-new',
        vaultId,
        title: entry.title,
        favorite: false,
        tags: [],
        updatedAt: '2020-01-01T00:00:00.000Z',
      };
      vault.entries = [...vault.entries, saved];
      return saved;
    });
    window.vaulta = api;
    render(<App />);
    const entryList = await screen.findByRole('listbox', { name: 'Tresoreinträge' });
    await within(entryList).findByText('Synthetischer Eintrag 001');
    await settle();

    await createEntry('Ganz alter Eintrag');
    expect(await screen.findByLabelText('Details für Ganz alter Eintrag')).toBeInTheDocument();
    await waitFor(() => expect(entryList.scrollTop).toBe(121 * ENTRY_ROW_HEIGHT - 540));
    expect(await within(entryList).findByText('Ganz alter Eintrag')).toBeInTheDocument();

    // The user goes back to the top and opens the first row, then visits a tool view.
    act(() => {
      entryList.scrollTop = 0;
      fireEvent.scroll(entryList);
    });
    await pickEntry('Synthetischer Eintrag 001');
    await settle();
    await openSettings();
    await settle();
    expect(screen.queryByRole('listbox', { name: 'Tresoreinträge' })).toBeNull();
    await goTo('Alle Einträge');
    const returned = await screen.findByRole('listbox', { name: 'Tresoreinträge' });
    await within(returned).findByText('Synthetischer Eintrag 001');
    await settle();

    expect(returned.scrollTop).toBe(0);
    expect(currentOption()).toEqual(['Synthetischer Eintrag 001']);
  });

  it('lässt einen Eintrag ausgewählt, den der Benutzer wählt, während der gespeicherte noch aufgedeckt wird', async () => {
    const api = createApi(unlockedState);
    writableVault(api, [alpha, beta, gamma]);
    window.vaulta = api;
    render(<App />);
    await pickEntry('Beta');
    await settle();
    // The list answer that would show the new entry is held while the user picks Alpha.
    const answer = vi.mocked(api.entries.list).getMockImplementation()!;
    const listed = deferred<undefined>();
    let holdNext = true;
    vi.mocked(api.entries.list).mockImplementation(async (query) => {
      if (holdNext) {
        holdNext = false;
        await listed.promise;
      }
      return answer(query);
    });

    await createEntry('Neues Konto');
    await waitFor(() => expect(holdNext).toBe(false));
    await settle();
    await pickEntry('Alpha');
    await act(async () => {
      listed.resolve(undefined);
      await Promise.resolve();
    });
    await settle();

    expect(screen.getByRole('option', { name: /Neues Konto/u })).toBeInTheDocument();
    expect(currentOption()).toEqual(['Alpha']);
    expect(screen.getByLabelText('Details für Alpha')).toBeInTheDocument();
  });

  it('öffnet einen Berichtseintrag dieses Tresors, den die Suche verbirgt, und leert nur die Suche', async () => {
    const api = createApi(unlockedState);
    fakeVault(api, [alpha, beta, gamma]);
    const report = await api.reports.generate();
    vi.mocked(api.reports.generate).mockResolvedValue({ ...report, oldestEntries: [alpha] });
    window.vaulta = api;
    render(<App />);
    await pickEntry('Beta');
    await typeSearch(api, 'Gam');

    await openSecurity('Bericht');
    fireEvent.click(await screen.findByRole('button', { name: /^Alpha/u }));

    expect(await screen.findByLabelText('Details für Alpha')).toBeInTheDocument();
    await settle();
    expect(currentOption()).toEqual(['Alpha']);
    expect(screen.getByLabelText('Tresor durchsuchen')).toHaveValue('');
    expect(listQueries(api).at(-1)).toMatchObject({ search: '', view: 'all' });
  });

  it('erstellt den lokalen Bericht beim Öffnen genau einmal', async () => {
    const api = createApi(unlockedState);
    await renderSettledWorkspace(api);
    vi.mocked(api.reports.generate).mockClear();

    await openSecurity('Bericht');
    await waitFor(() => expect(api.reports.generate).toHaveBeenCalled());
    await settle();
    await settle();

    expect(api.reports.generate).toHaveBeenCalledTimes(1);
  });

  it('öffnet einen Berichtseintrag eines anderen Tresors in diesem Tresor', async () => {
    const api = createApi(twoVaults);
    // The first row of the other vault, on screen and in main's order: not the one to open.
    const firstWorkEntry: EntrySummary = {
      ...entrySummary,
      id: 'entry-work-first',
      vaultId: secondVault.id,
      title: 'Erster Arbeitseintrag',
      updatedAt: '2026-07-20T00:00:00.000Z',
    };
    const workEntry: EntrySummary = {
      ...entrySummary,
      id: 'entry-work',
      vaultId: secondVault.id,
      title: 'Arbeitszugang',
    };
    let activeVaultId = 'vault-1';
    vi.mocked(api.vaults.select).mockImplementation(async (vaultId) => {
      activeVaultId = vaultId;
    });
    vi.mocked(api.system.getState).mockImplementation(async () => ({
      ...twoVaults,
      activeVaultId,
    }));
    vi.mocked(api.entries.list).mockImplementation(async ({ vaultId }) =>
      vaultId === secondVault.id ? [firstWorkEntry, workEntry] : [entrySummary],
    );
    vi.mocked(api.entries.getDetail).mockImplementation(async ({ vaultId, entryId }) => {
      const work = [firstWorkEntry, workEntry].find((entry) => entry.id === entryId);
      if (vaultId === secondVault.id && work !== undefined) {
        return { ...entryDetail, id: work.id, vaultId, title: work.title };
      }
      if (vaultId === 'vault-1' && entryId === entrySummary.id) return entryDetail;
      throw new Error('Eintrag wurde nicht gefunden.');
    });
    const report = await api.reports.generate();
    vi.mocked(api.reports.generate).mockResolvedValue({ ...report, oldestEntries: [workEntry] });
    window.vaulta = api;
    render(<App />);

    await openSecurity('Bericht');
    fireEvent.click(await screen.findByRole('button', { name: /Arbeitszugang/u }));

    expect(await screen.findByLabelText('Details für Arbeitszugang')).toBeInTheDocument();
    await settle();
    expect(api.vaults.select).toHaveBeenCalledWith(secondVault.id);
    expect(
      within(screen.getByRole('button', { name: 'Aktiven Tresor wählen' })).getByText('Arbeit'),
    ).toBeInTheDocument();
    expect(currentOption()).toEqual(['Arbeitszugang']);
    expect(vi.mocked(api.entries.getDetail).mock.calls.map(([input]) => input)).not.toContainEqual({
      vaultId: 'vault-1',
      entryId: workEntry.id,
    });
    expect(api.entries.getDetail).not.toHaveBeenCalledWith(
      expect.objectContaining({ entryId: firstWorkEntry.id }),
    );
  });

  const privateView: SavedView = {
    ...bankView,
    id: 'saved-view-private',
    name: 'Privates',
    filters: { ...bankView.filters, tags: ['Privat'], folderId: null },
  };
  /** Alpha, Beta and Gamma tagged "Privat" under the saved view "Privates", Beta open. */
  const renderPrivateEntries = async (api: VaultaApi) => {
    const vault = fakeVault(
      api,
      [alpha, beta, gamma].map((entry) => ({ ...entry, tags: ['Privat'] })),
    );
    vi.mocked(api.productivity.listSavedViews).mockResolvedValue([privateView]);
    vi.mocked(api.productivity.listTags).mockImplementation(async () =>
      [...new Set(vault.entries.flatMap((entry) => entry.tags))].map((name) => ({
        name,
        normalizedName: name.toLowerCase(),
        usageCount: vault.entries.filter((entry) => entry.tags.includes(name)).length,
      })),
    );
    window.vaulta = api;
    render(<App />);
    await chooseView('Privates');
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ tags: ['Privat'] }),
      ),
    );
    await pickEntry('Beta');
    await settle();
    return vault;
  };
  const retag = (vault: { entries: EntrySummary[] }, from: string, to: string | null) => {
    vault.entries = vault.entries.map((entry) => ({
      ...entry,
      tags: entry.tags.flatMap((tag) => (tag === from ? (to === null ? [] : [to]) : [tag])),
    }));
    return vault.entries.length;
  };
  const listedTitles = () =>
    within(screen.getByRole('listbox', { name: 'Tresoreinträge' }))
      .getAllByRole('option')
      .map((option) => within(option).getByRole('strong').textContent);
  const filterBadge = () =>
    screen.getByRole('button', { name: 'Einträge filtern' }).querySelector('.icon-button__badge');

  it.each([
    ['vor', false],
    ['nach', true],
  ])(
    'folgt mit dem Filter einem umbenannten Tag und behält die Auswahl (Meldung %s der Antwort)',
    async (_order, announceAfterReply) => {
      const api = createApi(unlockedState);
      main(api).announceAfterReply = announceAfterReply;
      const vault = await renderPrivateEntries(api);
      vi.mocked(api.productivity.renameTag).mockImplementation(async ({ tag, name }) =>
        retag(vault, tag, name),
      );
      vi.mocked(api.entries.list).mockClear();

      await manageInList('Tags verwalten');
      const tagDialog = await screen.findByRole('dialog', { name: 'Tags verwalten' });
      fireEvent.change(within(tagDialog).getByLabelText('Tag Privat umbenennen'), {
        target: { value: 'Persönlich' },
      });
      fireEvent.click(within(tagDialog).getByRole('button', { name: 'Umbenennen' }));

      await waitFor(() =>
        expect(api.entries.list).toHaveBeenLastCalledWith(
          expect.objectContaining({ tags: ['Persönlich'] }),
        ),
      );
      await settle();
      // No request carries the old name once the rename was sent.
      expect(new Set(listQueries(api).map((query) => query.tags.join()))).toEqual(
        new Set(['Persönlich']),
      );
      expect(filterBadge()).toHaveTextContent('1');
      expect(listedTitles()).toEqual(['Beta', 'Gamma', 'Alpha']);
      expect(currentOption()).toEqual(['Beta']);
      expect(screen.getByLabelText('Details für Beta')).toBeInTheDocument();
    },
  );

  it('fragt nach dem Umbenennen nie mit dem alten Namen, auch wenn die Meldung vor der Antwort eintrifft', async () => {
    const api = createApi(unlockedState);
    const vault = await renderPrivateEntries(api);
    const reply = deferred<number>();
    vi.mocked(api.productivity.renameTag).mockImplementation(async ({ tag, name }) => {
      const affected = retag(vault, tag, name);
      return reply.promise.then(() => affected);
    });
    vi.mocked(api.entries.list).mockClear();

    await manageInList('Tags verwalten');
    const tagDialog = await screen.findByRole('dialog', { name: 'Tags verwalten' });
    fireEvent.change(within(tagDialog).getByLabelText('Tag Privat umbenennen'), {
      target: { value: 'Persönlich' },
    });
    fireEvent.click(within(tagDialog).getByRole('button', { name: 'Umbenennen' }));
    await waitFor(() => expect(api.productivity.renameTag).toHaveBeenCalled());
    // Main's announcement arrives in a task of its own, while the reply is still on its way.
    act(() => {
      main(api).vaultChanged();
    });
    await settle();
    expect(api.entries.list).not.toHaveBeenCalled();

    await act(async () => {
      reply.resolve(0);
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ tags: ['Persönlich'] }),
      ),
    );
    await settle();
    expect(new Set(listQueries(api).map((query) => query.tags.join()))).toEqual(
      new Set(['Persönlich']),
    );
    expect(currentOption()).toEqual(['Beta']);
  });

  it('lässt den Filter eines gelöschten Tags fallen', async () => {
    const api = createApi(unlockedState);
    const vault = await renderPrivateEntries(api);
    vi.mocked(api.productivity.deleteTag).mockImplementation(async ({ tag }) =>
      retag(vault, tag, null),
    );
    vi.mocked(api.entries.list).mockClear();

    await manageInList('Tags verwalten');
    const tagDialog = await screen.findByRole('dialog', { name: 'Tags verwalten' });
    fireEvent.click(within(tagDialog).getByRole('button', { name: 'Privat löschen' }));

    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(expect.objectContaining({ tags: [] })),
    );
    await settle();
    expect(listQueries(api).map((query) => query.tags)).toEqual([[]]);
    expect(filterBadge()).toBeNull();
    expect(currentOption()).toEqual(['Beta']);
  });

  it('lässt den Filter eines gelöschten Ordners fallen', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(
      api,
      [alpha, beta, gamma].map((entry) => ({ ...entry, folderId: bankFolder.id })),
    );
    let folders = [bankFolder];
    vi.mocked(api.vaults.listFolders).mockImplementation(async () => folders);
    vi.mocked(api.vaults.deleteFolder).mockImplementation(async () => {
      folders = [];
      vault.entries = vault.entries.map((entry) => ({ ...entry, folderId: null }));
    });
    vi.mocked(api.productivity.listSavedViews).mockResolvedValue([bankView]);
    window.vaulta = api;
    render(<App />);
    await chooseView('Bankansicht');
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ folderId: bankFolder.id }),
      ),
    );
    await pickEntry('Beta');
    await settle();
    expect(filterBadge()).toHaveTextContent('1');
    vi.mocked(api.entries.list).mockClear();

    await manageInList('Ordner verwalten');
    const folderDialog = await screen.findByRole('dialog', { name: 'Ordner verwalten' });
    fireEvent.click(within(folderDialog).getByRole('button', { name: 'Bank löschen' }));

    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ folderId: null }),
      ),
    );
    await settle();
    expect(listQueries(api).map((query) => query.folderId)).toEqual([null]);
    expect(filterBadge()).toBeNull();
    expect(listedTitles()).toEqual(['Beta', 'Gamma', 'Alpha']);
    expect(currentOption()).toEqual(['Beta']);
  });

  it('fragt nach dem Löschen eines gefilterten Tags nie mit diesem Tag, auch wenn die Meldung vor der Antwort eintrifft', async () => {
    const api = createApi(unlockedState);
    const vault = await renderPrivateEntries(api);
    const reply = deferred<number>();
    vi.mocked(api.productivity.deleteTag).mockImplementation(async ({ tag }) => {
      const affected = retag(vault, tag, null);
      return reply.promise.then(() => affected);
    });
    vi.mocked(api.entries.list).mockClear();

    await manageInList('Tags verwalten');
    const tagDialog = await screen.findByRole('dialog', { name: 'Tags verwalten' });
    fireEvent.click(within(tagDialog).getByRole('button', { name: 'Privat löschen' }));
    await waitFor(() => expect(api.productivity.deleteTag).toHaveBeenCalled());
    // Main's announcement arrives in a task of its own, while the reply is still on its way.
    act(() => {
      main(api).vaultChanged();
    });
    await settle();
    await act(async () => {
      reply.resolve(0);
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(expect.objectContaining({ tags: [] })),
    );
    await settle();
    expect(listQueries(api).map((query) => query.tags)).not.toContainEqual(['Privat']);
    expect(currentOption()).toEqual(['Beta']);
  });

  it('fragt nach dem Löschen eines gefilterten Ordners nie mit diesem Ordner, auch wenn die Meldung vor der Antwort eintrifft', async () => {
    const api = createApi(unlockedState);
    const vault = fakeVault(
      api,
      [alpha, beta, gamma].map((entry) => ({ ...entry, folderId: bankFolder.id })),
    );
    let folders = [bankFolder];
    vi.mocked(api.vaults.listFolders).mockImplementation(async () => folders);
    const reply = deferred<undefined>();
    vi.mocked(api.vaults.deleteFolder).mockImplementation(async () => {
      folders = [];
      vault.entries = vault.entries.map((entry) => ({ ...entry, folderId: null }));
      return reply.promise;
    });
    vi.mocked(api.productivity.listSavedViews).mockResolvedValue([bankView]);
    window.vaulta = api;
    render(<App />);
    await chooseView('Bankansicht');
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ folderId: bankFolder.id }),
      ),
    );
    await pickEntry('Beta');
    await settle();
    vi.mocked(api.entries.list).mockClear();

    await manageInList('Ordner verwalten');
    const folderDialog = await screen.findByRole('dialog', { name: 'Ordner verwalten' });
    fireEvent.click(within(folderDialog).getByRole('button', { name: 'Bank löschen' }));
    await waitFor(() => expect(api.vaults.deleteFolder).toHaveBeenCalled());
    act(() => {
      main(api).vaultChanged();
    });
    await settle();
    await act(async () => {
      reply.resolve(undefined);
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ folderId: null }),
      ),
    );
    await settle();
    expect(listQueries(api).map((query) => query.folderId)).not.toContain(bankFolder.id);
    expect(currentOption()).toEqual(['Beta']);
  });

  it('folgt mit dem Filter einem zusammengeführten Tag und fragt nie mit dem alten', async () => {
    const api = createApi(unlockedState);
    const vault = await renderPrivateEntries(api);
    // A second tag to merge into.
    vault.entries = vault.entries.map((entry) =>
      entry.id === alpha.id ? { ...entry, tags: ['Privat', 'Familie'] } : entry,
    );
    act(() => {
      main(api).vaultChanged();
    });
    await settle();
    const reply = deferred<number>();
    vi.mocked(api.productivity.mergeTags).mockImplementation(async ({ sourceTags, targetName }) => {
      vault.entries = vault.entries.map((entry) => ({
        ...entry,
        tags: [...new Set(entry.tags.map((tag) => (sourceTags.includes(tag) ? targetName : tag)))],
      }));
      return reply.promise.then(() => vault.entries.length);
    });
    vi.mocked(api.entries.list).mockClear();

    await manageInList('Tags verwalten');
    const tagDialog = await screen.findByRole('dialog', { name: 'Tags verwalten' });
    fireEvent.change(within(tagDialog).getByLabelText('Quell-Tag'), {
      target: { value: 'privat' },
    });
    fireEvent.change(within(tagDialog).getByLabelText('Ziel-Tag'), {
      target: { value: 'familie' },
    });
    fireEvent.click(within(tagDialog).getByRole('button', { name: 'Zusammenführen' }));
    await waitFor(() =>
      expect(api.productivity.mergeTags).toHaveBeenCalledWith(
        expect.objectContaining({ sourceTags: ['Privat'], targetName: 'Familie' }),
      ),
    );
    act(() => {
      main(api).vaultChanged();
    });
    await settle();
    await act(async () => {
      reply.resolve(0);
      await Promise.resolve();
    });

    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ tags: ['Familie'] }),
      ),
    );
    await settle();
    expect(listQueries(api).map((query) => query.tags)).not.toContainEqual(['Privat']);
    expect(filterBadge()).toHaveTextContent('1');
    expect(currentOption()).toEqual(['Beta']);
  });

  it('nimmt beim Tresorwechsel weder Ordner, Tags noch Einträge des alten Tresors mit', async () => {
    const api = createApi(twoVaults);
    const privateEntries = [alpha, beta, gamma].map((entry) => ({
      ...entry,
      tags: ['Privat'],
      folderId: bankFolder.id,
    }));
    const workEntries = [
      { ...entrySummary, id: 'entry-work-1', vaultId: secondVault.id, title: 'Arbeit Eins' },
      { ...entrySummary, id: 'entry-work-2', vaultId: secondVault.id, title: 'Arbeit Zwei' },
    ];
    let activeVaultId = 'vault-1';
    vi.mocked(api.vaults.select).mockImplementation(async (vaultId) => {
      activeVaultId = vaultId;
    });
    vi.mocked(api.system.getState).mockImplementation(async () => ({
      ...twoVaults,
      activeVaultId,
    }));
    vi.mocked(api.vaults.listFolders).mockImplementation(async (vaultId) =>
      vaultId === 'vault-1' ? [bankFolder] : [],
    );
    vi.mocked(api.productivity.listSavedViews).mockImplementation(async (vaultId) =>
      vaultId === 'vault-1'
        ? [{ ...bankView, filters: { ...bankView.filters, tags: ['Privat'] } }]
        : [],
    );
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      (query.vaultId === 'vault-1' ? privateEntries : workEntries).filter(
        (entry) =>
          query.tags.every((tag) => entry.tags.includes(tag)) &&
          (query.folderId === null || entry.folderId === query.folderId),
      ),
    );
    vi.mocked(api.entries.getDetail).mockImplementation(async ({ vaultId, entryId }) => {
      const entry = (vaultId === 'vault-1' ? privateEntries : workEntries).find(
        (candidate) => candidate.id === entryId,
      );
      if (!entry) throw new Error('Eintrag wurde nicht gefunden.');
      return { ...entryDetail, id: entry.id, vaultId, title: entry.title };
    });
    window.vaulta = api;
    render(<App />);
    await chooseView('Bankansicht');
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ folderId: bankFolder.id, tags: ['Privat'] }),
      ),
    );
    await pickEntry('Beta');
    await settle();
    vi.mocked(api.entries.list).mockClear();
    vi.mocked(api.entries.getDetail).mockClear();

    fireEvent.click(screen.getByRole('button', { name: 'Aktiven Tresor wählen' }));
    fireEvent.click(await screen.findByRole('option', { name: /Arbeit/u }));

    expect(await screen.findByLabelText('Details für Arbeit Eins')).toBeInTheDocument();
    await settle();
    expect(
      listQueries(api).map(({ vaultId, folderId, tags }) => ({ vaultId, folderId, tags })),
    ).toEqual([{ vaultId: secondVault.id, folderId: null, tags: [] }]);
    expect(vi.mocked(api.entries.getDetail).mock.calls.map(([input]) => input)).toEqual([
      { vaultId: secondVault.id, entryId: 'entry-work-1' },
    ]);
    expect(filterBadge()).toBeNull();
    expect(listedTitles()).toEqual(['Arbeit Eins', 'Arbeit Zwei']);
  });

  /** Vault 1 holds Alpha, Beta and Gamma, vault 2 two work entries; picking a vault selects it. */
  const switchableVaults = (api: VaultaApi) => {
    const workEntries = [
      { ...entrySummary, id: 'entry-work-1', vaultId: secondVault.id, title: 'Arbeit Eins' },
      { ...entrySummary, id: 'entry-work-2', vaultId: secondVault.id, title: 'Arbeit Zwei' },
    ];
    let activeVaultId = 'vault-1';
    vi.mocked(api.vaults.select).mockImplementation(async (vaultId) => {
      activeVaultId = vaultId;
    });
    vi.mocked(api.system.getState).mockImplementation(async () => ({
      ...twoVaults,
      activeVaultId,
    }));
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      query.vaultId === 'vault-1' ? [alpha, beta, gamma] : workEntries,
    );
    vi.mocked(api.entries.getDetail).mockImplementation(async ({ vaultId, entryId }) => {
      const entry = [alpha, beta, gamma, ...workEntries].find(
        (candidate) => candidate.id === entryId && candidate.vaultId === vaultId,
      );
      if (!entry) throw new Error('Eintrag wurde nicht gefunden.');
      return { ...entryDetail, id: entry.id, vaultId, title: entry.title };
    });
    return workEntries;
  };
  const pickVault = async (api: VaultaApi, name: RegExp, vaultId: string) => {
    fireEvent.click(screen.getByRole('button', { name: 'Aktiven Tresor wählen' }));
    fireEvent.click(await screen.findByRole('option', { name }));
    await waitFor(() => expect(api.vaults.select).toHaveBeenLastCalledWith(vaultId));
    await settle();
  };

  it('wählt nach einem Tresorwechsel hin und zurück aus einer Werkzeugansicht den ersten angezeigten Eintrag', async () => {
    const api = createApi(twoVaults);
    switchableVaults(api);
    window.vaulta = api;
    render(<App />);
    expect(await screen.findByLabelText('Details für Beta')).toBeInTheDocument();
    await settle();

    await openSettings();
    await settle();
    await pickVault(api, /Arbeit/u, secondVault.id);
    await pickVault(api, /Privat/u, 'vault-1');
    await goTo('Alle Einträge');

    expect(await screen.findByLabelText('Details für Beta')).toBeInTheDocument();
    await settle();
    expect(currentOption()).toEqual(['Beta']);
  });

  it('wählt nach einem Tresorwechsel hin und zurück, bevor der andere Tresor antwortet, den ersten angezeigten Eintrag', async () => {
    const api = createApi(twoVaults);
    switchableVaults(api);
    const answer = vi.mocked(api.entries.list).getMockImplementation()!;
    const workList = deferred<EntrySummary[]>();
    vi.mocked(api.entries.list).mockImplementation((query) =>
      query.vaultId === secondVault.id ? workList.promise : answer(query),
    );
    window.vaulta = api;
    render(<App />);
    expect(await screen.findByLabelText('Details für Beta')).toBeInTheDocument();
    await settle();

    await pickVault(api, /Arbeit/u, secondVault.id);
    await pickVault(api, /Privat/u, 'vault-1');
    await act(async () => {
      workList.resolve([]);
      await Promise.resolve();
    });

    expect(await screen.findByLabelText('Details für Beta')).toBeInTheDocument();
    await settle();
    expect(currentOption()).toEqual(['Beta']);
  });

  it('hebt beim Tresorwechsel die intelligente Ansicht des alten Tresors auf', async () => {
    const api = createApi(twoVaults);
    switchableVaults(api);
    window.vaulta = api;
    render(<App />);
    expect(await screen.findByLabelText('Details für Beta')).toBeInTheDocument();
    await chooseView('Ohne Zwei-Faktor-Schutz');
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ smartView: 'without-two-factor' }),
      ),
    );
    await settle();

    await pickVault(api, /Arbeit/u, secondVault.id);

    expect(await screen.findByLabelText('Details für Arbeit Eins')).toBeInTheDocument();
    await settle();
    expect(listQueries(api).at(-1)).toMatchObject({ vaultId: secondVault.id, smartView: null });
  });

  it('bleibt in der Ansicht, die der Benutzer während des Tresorwechsels zum Öffnen eines Berichtseintrags gewählt hat', async () => {
    const api = createApi(twoVaults);
    const [, workEntry] = switchableVaults(api);
    const select = vi.mocked(api.vaults.select).getMockImplementation()!;
    const selected = deferred<undefined>();
    vi.mocked(api.vaults.select).mockImplementation(async (vaultId) => {
      await selected.promise;
      return select(vaultId);
    });
    const report = await api.reports.generate();
    vi.mocked(api.reports.generate).mockResolvedValue({ ...report, oldestEntries: [workEntry!] });
    window.vaulta = api;
    render(<App />);
    expect(await screen.findByLabelText('Details für Beta')).toBeInTheDocument();
    await openSecurity('Bericht');
    fireEvent.click(await screen.findByRole('button', { name: /^Arbeit Zwei/u }));
    await waitFor(() => expect(api.vaults.select).toHaveBeenCalledWith(secondVault.id));

    // The user changes their mind while the vault is being switched.
    await openSettings();
    await settle();
    await act(async () => {
      selected.resolve(undefined);
      await Promise.resolve();
    });
    await waitFor(() =>
      expect(
        within(screen.getByRole('button', { name: 'Aktiven Tresor wählen' })).getByText('Arbeit'),
      ).toBeInTheDocument(),
    );
    await settle();

    expect(screen.queryByRole('listbox', { name: 'Tresoreinträge' })).toBeNull();
    expect(api.entries.list).not.toHaveBeenCalledWith(
      expect.objectContaining({ vaultId: secondVault.id }),
    );
  });
});

describe('Fehler sichtbar machen', () => {
  /** Lets answers that are on their way arrive and React finish the commits they cause. */
  const settle = () =>
    act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

  it('zeigt eine Hintergrundwarnung von main mit Handlungshinweis, bis sie geschlossen wird', async () => {
    vi.useFakeTimers();
    try {
      const api = createApi(unlockedState);
      window.vaulta = api;
      render(<App />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });

      act(() => {
        main(api).emit('onBackgroundWarning', {
          message: 'Das automatische Backup ist fehlgeschlagen.',
          action: 'Prüfe Zielordner und freien Speicherplatz.',
        });
      });
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });

      const shown = screen.getByText('Hintergrundaktion fehlgeschlagen').closest('.toast');
      expect(shown).toHaveAttribute('role', 'alert');
      expect(shown).toHaveTextContent('Das automatische Backup ist fehlgeschlagen.');
      expect(shown).toHaveTextContent(
        'Was du tun kannst: Prüfe Zielordner und freien Speicherplatz.',
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it('zeigt einen ruhigen Hinweis von main mit eigenem Titel schon vor dem Entsperren', async () => {
    const api = createApi({ ...unlockedState, locked: true });
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Master-Passwort');

    act(() => {
      main(api).emit('onBackgroundWarning', {
        title: 'Älterer Datenordner gefunden',
        tone: 'info',
        message: 'Unter %APPDATA%\\Vaulta liegt noch ein älterer Datenordner.',
        action: null,
      });
    });

    const shown = (await screen.findByText('Älterer Datenordner gefunden')).closest('.toast');
    expect(shown).toHaveClass('toast--info');
    expect(shown).toHaveTextContent('Unter %APPDATA%\\Vaulta liegt noch ein älterer Datenordner.');
    expect(screen.queryByText('Hintergrundaktion fehlgeschlagen')).toBeNull();
    expect(shown?.querySelector('.toast__action')).toBeNull();

    // Shown once only: it stays until the user closes it, also past the 6 s of other hints,
    // and a later short hint makes room before it does.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      act(() => {
        vi.advanceTimersByTime(60_000);
      });
      expect(screen.getByText('Älterer Datenordner gefunden')).toBeInTheDocument();
      act(() => {
        main(api).emit('onClipboardCleared');
        main(api).emit('onBackgroundWarning', { message: 'Erste Warnung.', action: null });
        main(api).emit('onBackgroundWarning', { message: 'Zweite Warnung.', action: null });
      });
    } finally {
      vi.useRealTimers();
    }
    expect(screen.getByText('Älterer Datenordner gefunden')).toBeInTheDocument();
    expect(screen.queryByText('Zwischenablage geleert')).toBeNull();
    expect(screen.getByText('Zweite Warnung.')).toBeInTheDocument();
  });

  it('zeigt eine zweimal gemeldete Hintergrundwarnung nur einmal', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    await screen.findByRole('button', { name: 'Neuer Eintrag' });
    const warning = {
      message: 'Das automatische Backup ist fehlgeschlagen.',
      action: 'Prüfe Zielordner und freien Speicherplatz.',
    };
    act(() => {
      main(api).emit('onBackgroundWarning', warning);
      main(api).emit('onBackgroundWarning', warning);
    });
    await screen.findByText('Hintergrundaktion fehlgeschlagen');
    act(() => {
      main(api).emit('onBackgroundWarning', warning);
    });
    await waitFor(() =>
      expect(screen.getAllByText('Hintergrundaktion fehlgeschlagen')).toHaveLength(1),
    );
    expect(document.querySelectorAll('.toast--warning')).toHaveLength(1);
  });

  it('zeigt Meldung und Handlungshinweis von main in der Fehlermeldung', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.moveToTrash).mockRejectedValue(
      mainError(
        'Die Datei ist gesperrt.',
        'Warte einen Moment und versuche es erneut.',
        'CONFLICT',
      ),
    );
    window.vaulta = api;
    render(<App />);
    await trashFromDetail(await screen.findByLabelText(/^Details für/u));

    const toast = await screen.findByText('Eintrag konnte nicht gelöscht werden');
    const shown = toast.closest('.toast');
    expect(shown).toHaveTextContent('Die Datei ist gesperrt.');
    expect(shown).toHaveTextContent(
      'Was du tun kannst: Warte einen Moment und versuche es erneut.',
    );
  });

  it('zeigt ein falsches Master-Passwort in der reservierten Zeile und wählt das Feld aus', async () => {
    const api = createApi({ ...unlockedState, locked: true });
    vi.mocked(api.auth.unlock).mockRejectedValue(
      mainError('Das Master-Passwort ist falsch.', null, 'AUTH_FAILED'),
    );
    window.vaulta = api;
    render(<App />);
    const field = await screen.findByLabelText('Master-Passwort', { exact: true });
    const form = field.closest('form')!;
    // The line is there before any message, so that a message does not move the buttons.
    const line = form.querySelector('.auth-error-line');
    expect(line).toBeEmptyDOMElement();

    fireEvent.change(field, { target: { value: 'falsches Passwort' } });
    fireEvent.click(screen.getByRole('button', { name: 'Kryptris entsperren' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Das Master-Passwort ist falsch.');
    expect(line).toContainElement(alert);
    expect(form.querySelector('.notice')).toBeNull();
    await waitFor(() => expect(field).toHaveFocus());
    const input = field as HTMLInputElement;
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 'falsches Passwort'.length]);
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription('Das Master-Passwort ist falsch.');
    expect(field.closest('.field')).toHaveClass('field--error');

    // The danger border ends with the next input.
    fireEvent.change(field, { target: { value: 'neuer Versuch' } });
    expect(field).not.toHaveAttribute('aria-invalid');
    expect(field.closest('.field')).not.toHaveClass('field--error');
  });

  it('zeigt den Handlungshinweis auch in einer Fehlermeldung im Dialog', async () => {
    const lockedState = { ...unlockedState, locked: true };
    const api = createApi(lockedState);
    vi.mocked(api.auth.unlock).mockRejectedValue(
      mainError(
        'Die Schlüsselableitung konnte nicht ausgeführt werden.',
        'Schließe speicherintensive Programme und versuche es erneut.',
      ),
    );
    window.vaulta = api;
    render(<App />);
    fireEvent.change(await screen.findByLabelText('Master-Passwort', { exact: true }), {
      target: { value: 'irgendein langes Passwort' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Kryptris entsperren' }));

    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent('Die Schlüsselableitung konnte nicht ausgeführt werden.');
    expect(notice).toHaveTextContent(
      'Was du tun kannst: Schließe speicherintensive Programme und versuche es erneut.',
    );
  });

  it('zeigt den Text einer fremden Fehlermeldung nicht', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.moveToTrash).mockRejectedValue(
      new TypeError("Cannot read properties of null (reading 'value')"),
    );
    window.vaulta = api;
    render(<App />);
    await trashFromDetail(await screen.findByLabelText(/^Details für/u));

    const toast = (await screen.findByText('Eintrag konnte nicht gelöscht werden')).closest(
      '.toast',
    );
    expect(toast).toHaveTextContent('Die Aktion konnte nicht abgeschlossen werden.');
    expect(toast).not.toHaveTextContent('Cannot read');
  });

  it('lässt eine Fehlermeldung stehen, bis sie geschlossen wird, und meldet sie als Alarm', async () => {
    vi.useFakeTimers();
    try {
      const api = createApi(unlockedState);
      vi.mocked(api.entries.copy).mockRejectedValue(mainError('Die Zwischenablage ist belegt.'));
      window.vaulta = api;
      render(<App />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      fireEvent.click(screen.getByRole('button', { name: 'Passwort kopieren' }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5_000);
      });

      const toast = screen.getByText('Kopieren fehlgeschlagen').closest('.toast');
      expect(toast).toHaveAttribute('role', 'alert');
      expect(toast).toHaveTextContent('Die Zwischenablage ist belegt.');
      fireEvent.click(
        within(toast as HTMLElement).getByRole('button', { name: 'Meldung schließen' }),
      );
      expect(screen.queryByText('Kopieren fehlgeschlagen')).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('verdrängt die älteste Erfolgsmeldung, auch wenn ein Fehler älter ist', () => {
    window.vaulta = createApi(unlockedState);
    const { result } = renderHook(() => useToasts());
    act(() => {
      result.current.notify('error', 'Fehler 1');
      result.current.notify('success', 'Erfolg 1');
      result.current.notify('success', 'Erfolg 2');
      result.current.notify('info', 'Neu');
    });
    // At most three toasts.
    expect(result.current.messages.map((message) => message.title)).toEqual([
      'Fehler 1',
      'Erfolg 2',
      'Neu',
    ]);
  });

  it('nimmt Erfolgsmeldungen nach 4 s weg und verdrängt zuerst sie, nie still einen Fehler', () => {
    vi.useFakeTimers();
    try {
      window.vaulta = createApi(unlockedState);
      const { result } = renderHook(() => useToasts());
      act(() => {
        result.current.notify('success', 'Gespeichert');
        result.current.notify('error', 'Fehler 1');
        result.current.notify('warning', 'Warnung 2');
        result.current.notify('error', 'Fehler 3');
      });
      // The success went first; the errors and the warning are kept.
      expect(result.current.messages.map((message) => message.title)).toEqual([
        'Fehler 1',
        'Warnung 2',
        'Fehler 3',
      ]);
      act(() => {
        result.current.notify('error', 'Fehler 4');
      });
      // Only errors and warnings on screen: the oldest one makes room.
      expect(result.current.messages.map((message) => message.title)).toEqual([
        'Warnung 2',
        'Fehler 3',
        'Fehler 4',
      ]);
      act(() => {
        result.current.dismiss(result.current.messages[0]!.id);
        result.current.notify('success', 'Kopiert');
      });
      act(() => {
        vi.advanceTimersByTime(3_999);
      });
      expect(result.current.messages.map((message) => message.title)).toContain('Kopiert');
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(result.current.messages.map((message) => message.title)).toEqual([
        'Fehler 3',
        'Fehler 4',
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('lässt Hinweise 6 s und Meldungen mit Aktion 8 s stehen, Warnungen und Fehler bis zum Schließen', () => {
    vi.useFakeTimers();
    try {
      window.vaulta = createApi(unlockedState);
      const { result } = renderHook(() => useToasts());
      const titles = () => result.current.messages.map((message) => message.title);
      act(() => {
        result.current.notify('info', 'Hinweis');
        result.current.notify('success', 'Gelöscht', undefined, {
          action: { label: 'Rückgängig', run: () => undefined },
        });
        result.current.notify('warning', 'Warnung');
      });
      act(() => {
        vi.advanceTimersByTime(5_999);
      });
      expect(titles()).toEqual(['Hinweis', 'Gelöscht', 'Warnung']);
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(titles()).toEqual(['Gelöscht', 'Warnung']);
      act(() => {
        vi.advanceTimersByTime(1_999);
      });
      expect(titles()).toEqual(['Gelöscht', 'Warnung']);
      act(() => {
        vi.advanceTimersByTime(1);
        result.current.notify('error', 'Fehler');
      });
      expect(titles()).toEqual(['Warnung', 'Fehler']);
      act(() => {
        vi.advanceTimersByTime(600_000);
      });
      expect(titles()).toEqual(['Warnung', 'Fehler']);
    } finally {
      vi.useRealTimers();
    }
  });

  it('zeigt dieselbe Meldung nur einmal, solange sie sichtbar ist', () => {
    window.vaulta = createApi(unlockedState);
    const { result } = renderHook(() => useToasts());
    act(() => {
      result.current.notify(
        'warning',
        'Hintergrundaktion fehlgeschlagen',
        'Backup fehlgeschlagen.',
      );
      result.current.notify(
        'warning',
        'Hintergrundaktion fehlgeschlagen',
        'Backup fehlgeschlagen.',
      );
      // Another detail or kind is another message.
      result.current.notify(
        'warning',
        'Hintergrundaktion fehlgeschlagen',
        'Export fehlgeschlagen.',
      );
      result.current.notify('error', 'Hintergrundaktion fehlgeschlagen', 'Backup fehlgeschlagen.');
    });
    expect(result.current.messages.map((message) => [message.kind, message.message])).toEqual([
      ['warning', 'Backup fehlgeschlagen.'],
      ['warning', 'Export fehlgeschlagen.'],
      ['error', 'Backup fehlgeschlagen.'],
    ]);
    act(() => {
      result.current.dismiss(result.current.messages[0]!.id);
      result.current.notify(
        'warning',
        'Hintergrundaktion fehlgeschlagen',
        'Backup fehlgeschlagen.',
      );
    });
    // Once closed, the same message can come again.
    expect(result.current.messages).toHaveLength(3);
  });

  it('behält zwei gleich lautende Meldungen, deren Aktionen Verschiedenes rückgängig machen', () => {
    window.vaulta = createApi(unlockedState);
    const { result } = renderHook(() => useToasts());
    const first = vi.fn();
    const second = vi.fn();
    act(() => {
      result.current.notify('success', '„Konto“ in den Papierkorb verschoben', undefined, {
        action: { label: 'Rückgängig', run: first },
      });
      result.current.notify('success', '„Konto“ in den Papierkorb verschoben', undefined, {
        action: { label: 'Rückgängig', run: first },
      });
      result.current.notify('success', '„Konto“ in den Papierkorb verschoben', undefined, {
        action: { label: 'Rückgängig', run: second },
      });
    });
    // The same action twice is one message; another entry's undo keeps its own.
    expect(result.current.messages.map((message) => message.actionButton?.run)).toEqual([
      first,
      second,
    ]);
  });

  it('hält die Zeit an, solange eine Meldung gehalten wird, und leert alles beim Sperren', () => {
    vi.useFakeTimers();
    try {
      const api = createApi(unlockedState);
      window.vaulta = api;
      const { result } = renderHook(() => useToasts());
      act(() => {
        result.current.notify('success', 'Gespeichert');
      });
      act(() => {
        vi.advanceTimersByTime(3_000);
        result.current.hold(true);
      });
      act(() => {
        result.current.notify('info', 'Hinweis');
        vi.advanceTimersByTime(60_000);
      });
      expect(result.current.messages.map((message) => message.title)).toEqual([
        'Gespeichert',
        'Hinweis',
      ]);
      act(() => {
        result.current.hold(false);
        vi.advanceTimersByTime(999);
      });
      expect(result.current.messages.map((message) => message.title)).toEqual([
        'Gespeichert',
        'Hinweis',
      ]);
      act(() => {
        vi.advanceTimersByTime(1);
      });
      expect(result.current.messages.map((message) => message.title)).toEqual(['Hinweis']);

      act(() => {
        main(api).emit('onLocked');
      });
      expect(result.current.messages).toEqual([]);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('zeigt einen abgebrochenen Sicherheitsschlüssel beim Entsperren auf Deutsch', async () => {
    const lockedState = { ...unlockedState, locked: true };
    const api = createApi(lockedState);
    vi.mocked(api.auth.unlock).mockResolvedValue({
      status: 'security-key-required',
      securityKeyOptions: { options: { challenge: 'AA', allowCredentials: [] }, prfSalt: 'AA' },
      challengeId: 'challenge-1',
    });
    vi.stubGlobal('PublicKeyCredential', function PublicKeyCredential() {});
    Object.defineProperty(navigator, 'credentials', {
      configurable: true,
      value: {
        get: () =>
          Promise.reject(
            new DOMException(
              'The operation either timed out or was not allowed. See: https://www.w3.org/TR/webauthn-2/#sctn-privacy-considerations-client.',
              'NotAllowedError',
            ),
          ),
      },
    });
    try {
      window.vaulta = api;
      render(<App />);
      fireEvent.change(await screen.findByLabelText('Master-Passwort', { exact: true }), {
        target: { value: 'irgendein langes Passwort' },
      });
      fireEvent.click(screen.getByRole('button', { name: 'Kryptris entsperren' }));
      await waitFor(() => expect(api.auth.cancelSecurityKey).toHaveBeenCalled());

      const notice = await screen.findByRole('alert');
      expect(notice).toHaveTextContent(
        'Die Anfrage an den Sicherheitsschlüssel wurde abgebrochen oder ist abgelaufen.',
      );
      expect(document.body).not.toHaveTextContent(/not allowed|timed out/u);
    } finally {
      Reflect.deleteProperty(navigator, 'credentials');
    }
  });

  it('zeigt bei einer gescheiterten Sicherung den Grund und den Hinweis von main', async () => {
    const api = createApi({
      ...unlockedState,
      settings: { ...EXISTING_PROFILE_SETTINGS, backupFolder: 'D:\\Backup' },
    });
    vi.mocked(api.backup.create).mockRejectedValue(
      mainError(
        'Auf dem Datenträger ist kein Speicherplatz mehr frei.',
        'Gib Speicherplatz frei und versuche es erneut.',
      ),
    );
    window.vaulta = api;
    render(<App />);
    await openTool('Sichern & Exportieren', 'Backup');
    fireEvent.click(await screen.findByRole('button', { name: 'Backup jetzt erstellen' }));

    const toast = (await screen.findByText('Backup fehlgeschlagen')).closest('.toast');
    expect(toast).toHaveTextContent('Auf dem Datenträger ist kein Speicherplatz mehr frei.');
    expect(toast).toHaveTextContent(
      'Was du tun kannst: Gib Speicherplatz frei und versuche es erneut.',
    );
  });

  it('zeigt einen nicht ladbaren Backup-Status als Fehler und nicht als ewiges Laden', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.backup.getHealth).mockRejectedValue(
      mainError('Das Backup-Ziel ist nicht lesbar.', 'Wähle einen anderen Ordner.'),
    );
    window.vaulta = api;
    render(<App />);
    await openTool('Sichern & Exportieren', 'Backup');
    await waitFor(() => expect(api.backup.getHealth).toHaveBeenCalled());

    const card = (await screen.findByRole('heading', { name: 'Backup-Status' })).closest(
      'section',
    ) as HTMLElement;
    await waitFor(() =>
      expect(within(card).getByRole('alert')).toHaveTextContent(
        'Das Backup-Ziel ist nicht lesbar.',
      ),
    );
    expect(within(card).getByRole('alert')).toHaveTextContent(
      'Was du tun kannst: Wähle einen anderen Ordner.',
    );
    expect(within(card).queryByText('Backup-Status wird lokal geladen.')).toBeNull();
  });

  it('zeigt bei einem gescheiterten Probelauf die Meldung von main', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.backup.dryRun).mockRejectedValue(
      mainError('Das Master-Passwort ist falsch.', null, 'AUTH_FAILED'),
    );
    window.vaulta = api;
    render(<App />);
    await openTool('Sichern & Exportieren', 'Backup');
    fireEvent.click(await screen.findByRole('button', { name: 'Probelauf starten' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.change(
      within(dialog).getByLabelText('Master-Passwort des Backups für den Probelauf'),
      {
        target: { value: 'Backup-Passwort' },
      },
    );
    fireEvent.click(
      within(dialog).getByRole('button', { name: 'Backup auswählen und probeweise prüfen' }),
    );

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Das Master-Passwort ist falsch.',
    );
  });

  it('zeigt ein falsches Passwort beim endgültigen Löschen im Dialog', async () => {
    const api = createApi(unlockedState);
    const gone = { ...entrySummary, deletedAt: '2026-07-13T00:00:00.000Z' };
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      query.view === 'trash' ? [gone] : [],
    );
    vi.mocked(api.entries.getDetail).mockResolvedValue({
      ...entryDetail,
      deletedAt: gone.deletedAt,
    });
    const purged = deferred<void>();
    vi.mocked(api.entries.purge).mockImplementation(() => purged.promise);
    window.vaulta = api;
    render(<App />);
    await goTo('Papierkorb');
    fireEvent.click(await screen.findByRole('option', { name: /GitHub/u }));
    const panel = await screen.findByLabelText('Details für GitHub');
    await settle();
    // Only the final confirmation carries the danger fill; the entry point stays a danger text button.
    expect(within(panel).getByTestId('purge-entry-button')).toHaveClass('button--danger-ghost');
    fireEvent.click(within(panel).getByTestId('purge-entry-button'));
    const dialog = screen.getByRole('dialog', { name: 'Eintrag endgültig löschen?' });
    expect(within(dialog).getByRole('button', { name: 'Endgültig löschen' })).toHaveClass(
      'button--danger',
    );
    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'falsches Passwort' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Endgültig löschen' }));
    await waitFor(() => expect(api.entries.purge).toHaveBeenCalledTimes(1));
    // Busy while main checks: a second submit is not possible.
    expect(within(dialog).getByRole('button', { name: 'Endgültig löschen' })).toBeDisabled();

    await act(async () => {
      purged.reject(mainError('Das Master-Passwort ist falsch.', null, 'AUTH_FAILED'));
      await Promise.resolve();
    });
    await settle();

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Das Master-Passwort ist falsch.',
    );
    expect(screen.getByRole('dialog', { name: 'Eintrag endgültig löschen?' })).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Master-Passwort')).toHaveValue('');
    expect(api.entries.purge).toHaveBeenCalledTimes(1);
  });

  it('meldet ein gescheitertes Sperren über Knopf, Seitenleiste und Strg+L', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.system.lock).mockRejectedValue(
      mainError('Kryptris ist gerade beschäftigt.', 'Versuche es erneut.'),
    );
    window.vaulta = api;
    render(<App />);
    await screen.findByRole('heading', { name: 'GitHub' });
    const lockFailures = () => screen.queryAllByText('Kryptris konnte nicht gesperrt werden');

    // The same failure is shown once while visible; each path reports it again once closed.
    const closeFailure = () =>
      fireEvent.click(
        within(lockFailures()[0]!.closest('.toast') as HTMLElement).getByRole('button', {
          name: 'Meldung schließen',
        }),
      );

    fireEvent.click(screen.getByRole('button', { name: 'Kryptris sperren' }));
    await waitFor(() => expect(lockFailures()).toHaveLength(1));
    expect(lockFailures()[0]!.closest('.toast')).toHaveTextContent(
      'Was du tun kannst: Versuche es erneut.',
    );
    closeFailure();
    expect(lockFailures()).toHaveLength(0);
    const sidebarLock = screen
      .getAllByRole('button')
      .find((button) => (button.getAttribute('aria-label') ?? '').startsWith('Jetzt sperren'));
    fireEvent.click(sidebarLock!);
    await waitFor(() => expect(lockFailures()).toHaveLength(1));
    expect(api.system.lock).toHaveBeenCalledTimes(2);
    closeFailure();
    fireEvent.keyDown(window, { key: 'l', ctrlKey: true });
    await waitFor(() => expect(lockFailures()).toHaveLength(1));

    expect(api.system.lock).toHaveBeenCalledTimes(3);
  });

  it('meldet eine gescheiterte Fenster- oder Zwischenablage-Aktion', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.window.close).mockRejectedValue(mainError('Das Fenster antwortet nicht.'));
    vi.mocked(api.system.clearClipboard).mockRejectedValue(
      mainError('Die Zwischenablage ist belegt.'),
    );
    window.vaulta = api;
    render(<App />);
    await screen.findByRole('heading', { name: 'GitHub' });

    fireEvent.click(screen.getByRole('button', { name: 'Kryptris schließen' }));
    expect(
      (await screen.findByText('Kryptris konnte nicht geschlossen werden')).closest('.toast'),
    ).toHaveTextContent('Das Fenster antwortet nicht.');

    await openSettings();
    fireEvent.click(await screen.findByRole('tab', { name: /Zwischenablage/u }));
    fireEvent.click(await screen.findByRole('button', { name: 'Jetzt leeren' }));
    expect(
      (await screen.findByText('Zwischenablage konnte nicht geleert werden')).closest('.toast'),
    ).toHaveTextContent('Die Zwischenablage ist belegt.');
  });

  const secondVault: VaultSummary = {
    id: 'vault-2',
    name: 'Arbeit',
    color: '#8b5cf6',
    entryCount: 0,
    deletedCount: 0,
    updatedAt: '2026-07-14T02:00:00.000Z',
  };
  const titles = (kind: string) =>
    Array.from(document.querySelectorAll(`.toast--${kind} strong`)).map(
      (title) => title.textContent,
    );

  it('meldet ein entferntes TOTP als Erfolg, auch wenn die Anzeige danach nicht lädt', async () => {
    const api = createApi({
      ...unlockedState,
      factorStatus: { ...unlockedState.factorStatus, totpEnabled: true },
    });
    vi.mocked(api.factors.removeTotp).mockImplementation(async () => {
      vi.mocked(api.factors.status).mockRejectedValue(mainError('Der Status ist nicht lesbar.'));
    });
    window.vaulta = api;
    render(<App />);
    await openSettings('Sicherheit');
    const remove = await screen.findByRole('button', { name: 'Entfernen' });
    // The danger fill is kept for the confirmation in the dialog.
    expect(remove).toHaveClass('button--danger-ghost');
    fireEvent.click(remove);
    const dialog = screen.getByRole('dialog', { name: 'TOTP-Zugangssperre entfernen?' });
    expect(within(dialog).getByRole('button', { name: 'TOTP entfernen' })).toHaveClass(
      'button--danger',
    );
    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'Master-Passwort' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'TOTP entfernen' }));

    await waitFor(() =>
      expect(titles('warning')).toContain('Anzeige konnte nicht aktualisiert werden'),
    );
    expect(titles('success')).toContain('TOTP entfernt');
    expect(titles('error')).toEqual([]);
    expect(screen.queryByRole('dialog', { name: 'TOTP-Zugangssperre entfernen?' })).toBeNull();
  });

  it('meldet einen gelöschten Tresor als Erfolg, auch wenn der neue Stand nicht lädt', async () => {
    const api = createApi({ ...unlockedState, vaults: [...unlockedState.vaults, secondVault] });
    vi.mocked(api.vaults.delete).mockImplementation(async () => {
      vi.mocked(api.system.getState).mockRejectedValue(mainError('Der Stand ist nicht lesbar.'));
    });
    window.vaulta = api;
    render(<App />);
    await openTool('Tresore verwalten');
    fireEvent.click(await screen.findByRole('button', { name: 'Arbeit löschen' }));
    const dialog = screen.getByRole('dialog', { name: 'Tresor endgültig löschen?' });
    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'Master-Passwort' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Tresor endgültig löschen' }));

    await waitFor(() =>
      expect(titles('warning')).toContain('Anzeige konnte nicht aktualisiert werden'),
    );
    expect(titles('success')).toContain('Tresor gelöscht');
    expect(titles('error')).toEqual([]);
  });

  it('wechselt den Tresor ohne Fehlermeldung, wenn nur das Nachladen des Stands scheitert', async () => {
    const api = createApi({ ...unlockedState, vaults: [...unlockedState.vaults, secondVault] });
    vi.mocked(api.vaults.select).mockImplementation(async () => {
      vi.mocked(api.system.getState).mockRejectedValue(mainError('Der Stand ist nicht lesbar.'));
    });
    window.vaulta = api;
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Aktiven Tresor wählen' }));
    fireEvent.click(await screen.findByRole('option', { name: /Arbeit/u }));

    await waitFor(() =>
      expect(titles('warning')).toContain('Anzeige konnte nicht aktualisiert werden'),
    );
    expect(api.vaults.select).toHaveBeenCalledWith('vault-2');
    expect(titles('error')).toEqual([]);
  });
});

describe('Eingaben, deren Wert ein State-Updater übernimmt', () => {
  /** Changes in one batch: React runs every updater after the first only while it renders. */
  const inOneBatch = (...changes: (() => void)[]) =>
    act(() => {
      for (const change of changes) change();
    });
  const typeThree = (field: HTMLElement) =>
    inOneBatch(
      ...['A', 'Ab', 'Abc'].map((value) => () => fireEvent.change(field, { target: { value } })),
    );
  const view = (id: string, name: string, order: number): SavedView => ({
    id,
    vaultId: 'vault-1',
    name,
    filters: {
      search: '',
      view: 'all',
      types: [],
      tags: [],
      folderId: null,
      security: [],
      smartView: null,
    },
    order,
    createdAt: '2026-07-14T02:00:00.000Z',
    updatedAt: '2026-07-14T02:00:00.000Z',
    invalidReferences: { folder: false, tags: [] },
  });

  it('bleibt beim Ändern der Generatoroptionen sichtbar', async () => {
    window.vaulta = createApi(unlockedState);
    render(<SecretGenerator open notify={vi.fn()} onClose={vi.fn()} onUse={vi.fn()} />);
    const symbols = await screen.findByRole('checkbox', { name: 'Sonderzeichen' });
    inOneBatch(
      () => fireEvent.click(symbols),
      () => fireEvent.click(screen.getByRole('checkbox', { name: 'Zahlen' })),
    );
    const length = screen.getByRole('slider');
    inOneBatch(
      () => fireEvent.change(length, { target: { value: '40' } }),
      () => fireEvent.change(length, { target: { value: '41' } }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Erweitert' }));
    typeThree(screen.getByLabelText('Zeichen ausschließen'));

    expect(screen.getByRole('checkbox', { name: 'Sonderzeichen' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Zahlen' })).not.toBeChecked();
    expect(screen.getByText('Länge: 41')).toBeInTheDocument();
    expect(screen.getByLabelText('Zeichen ausschließen')).toHaveValue('Abc');
  });

  it('bleibt beim Abwählen von Zeilen der Importvorschau sichtbar', async () => {
    const api = createApi(unlockedState);
    const candidate = (sourceIndex: number, title: string) => ({
      sourceIndex,
      title,
      username: 'synthetisch@example.test',
      website: 'https://example.test',
      type: 'credential' as const,
      duplicateOf: null,
      warnings: [],
      selected: true,
    });
    vi.mocked(api.transfer.previewImport).mockResolvedValue({
      token: '00000000-0000-4000-8000-000000000716',
      format: 'chrome-csv',
      sourceName: 'synthetischer-export.csv',
      candidates: [candidate(0, 'Zugang Eins'), candidate(1, 'Zugang Zwei')],
      errors: [],
      detectedColumns: [],
      mapping: null,
    });
    window.vaulta = api;
    render(
      <ImportView
        vaultId="vault-1"
        notify={vi.fn()}
        onImported={vi.fn()}
        onOpenDuplicates={vi.fn()}
        onPackageImported={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));
    const first = await screen.findByRole('checkbox', { name: /^Zugang Eins/u });
    inOneBatch(
      () => fireEvent.click(first),
      () => fireEvent.click(screen.getByRole('checkbox', { name: /^Zugang Zwei/u })),
    );

    expect(screen.getByRole('checkbox', { name: /^Zugang Eins/u })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: /^Zugang Zwei/u })).not.toBeChecked();
  });

  it('bleibt beim Tippen eines Vorlagennamens sichtbar', async () => {
    window.vaulta = createApi(unlockedState);
    render(<TemplatesView notify={vi.fn()} onUseTemplate={vi.fn()} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Neue Vorlage' }));
    typeThree(screen.getByLabelText('Vorlagenname'));

    expect(screen.getByLabelText('Vorlagenname')).toHaveValue('Abc');
  });

  it('bleibt beim Umbenennen eines Tags und einer gespeicherten Ansicht sichtbar', () => {
    const resolved = vi.fn(async () => undefined);
    render(
      <>
        <TagManager
          open
          tags={[{ name: 'Privat', normalizedName: 'privat', usageCount: 2 }]}
          onClose={vi.fn()}
          onRename={resolved}
          onMerge={resolved}
          onDelete={resolved}
        />
        <SavedViewManager
          open
          views={[view('view-a', 'Ansicht A', 0)]}
          onClose={vi.fn()}
          onRename={resolved}
          onReorder={resolved}
          onDelete={resolved}
        />
      </>,
    );
    typeThree(screen.getByLabelText('Tag Privat umbenennen'));
    typeThree(screen.getByLabelText('Name von Ansicht A'));

    expect(screen.getByLabelText('Tag Privat umbenennen')).toHaveValue('Abc');
    expect(screen.getByLabelText('Name von Ansicht A')).toHaveValue('Abc');
  });

  it('bleibt beim Ändern von Sperrzeit und Zwischenablagedauer sichtbar', () => {
    window.vaulta = createApi(unlockedState);
    render(
      <SettingsView
        state={unlockedState}
        notify={vi.fn()}
        onRefreshState={vi.fn(async () => undefined)}
        onSettingsSaved={vi.fn()}
      />,
    );
    const autoLock = screen.getByLabelText('Sperren nach Inaktivität');
    inOneBatch(
      () => fireEvent.change(autoLock, { target: { value: '60' } }),
      () => fireEvent.change(autoLock, { target: { value: '300' } }),
    );
    // 300 again counts as weaker than the 60 on its way to main: it waits for the password.
    expect(screen.getByLabelText('Sperren nach Inaktivität')).toHaveValue('60');
    expect(
      screen.getByRole('dialog', { name: 'Sicherheitseinstellungen abschwächen?' }),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Abbrechen' }));

    fireEvent.click(screen.getByRole('tab', { name: 'Zwischenablage & Sichtschutz' }));
    const clearAfter = screen.getByRole('slider');
    inOneBatch(
      () => fireEvent.change(clearAfter, { target: { value: '45' } }),
      () => fireEvent.change(clearAfter, { target: { value: '50' } }),
    );
    expect(screen.getByText('Zwischenablage nach 50 Sekunden leeren')).toBeInTheDocument();
  });
});

describe('Anzeigefehler', () => {
  const FALLBACK = 'Diese Ansicht konnte nicht angezeigt werden.';

  beforeEach(() => {
    // React reports every caught render error on the console; the tests provoke them on purpose.
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('zeigt bei einem Fehler in einer Werkzeugansicht nur dort einen Hinweis, der Rest bleibt bedienbar', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.audit.list)
      .mockResolvedValueOnce([
        {
          id: 'audit-1',
          occurredAt: 'kein-datum',
          type: 'unlocked',
          vaultId: null,
          entryId: null,
          summary: 'Synthetisches Ereignis',
        },
      ])
      .mockResolvedValue([]);
    window.vaulta = api;
    render(<App />);

    await openTool('Aktivitätsprotokoll');
    expect(await screen.findByRole('heading', { name: FALLBACK })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kryptris sperren' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Ansicht neu laden' }));
    expect(await screen.findByText('Keine Ereignisse')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: FALLBACK })).not.toBeInTheDocument();

    await goTo('Alle Einträge');
    expect(await screen.findByRole('heading', { name: 'GitHub' })).toBeInTheDocument();
  });

  it('zeigt bei einem Fehler in der Detailansicht den Hinweis dort, die Liste bleibt sichtbar', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.getDetail).mockResolvedValue({
      ...entryDetail,
      createdAt: 'kein-datum',
      updatedAt: 'kein-datum',
    });
    window.vaulta = api;
    render(<App />);

    expect(await screen.findByRole('heading', { name: FALLBACK })).toBeInTheDocument();
    expect(screen.getByLabelText('Tresor durchsuchen')).toBeInTheDocument();
    expect(
      within(screen.getByLabelText('Eintragsliste')).getByRole('option', { name: /GitHub/u }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Sperren' }));
    await waitFor(() => expect(api.system.lock).toHaveBeenCalledTimes(1));
  });

  it('zeigt bei einem Fehler im Editor einen schließbaren Dialog statt eines leeren Fensters', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.getEditModel).mockResolvedValue({
      id: entrySummary.id,
      vaultId: entrySummary.vaultId,
      title: entrySummary.title,
      folderId: null,
      tags: [],
      favorite: false,
      note: '',
      customFields: [],
      attachments: [],
      // Not what main sends: the editor cannot render it.
      data: { type: 'credential', value: null as never },
      lifecycle: structuredClone(entryDetail.lifecycle),
      createdAt: entryDetail.createdAt,
      updatedAt: entryDetail.updatedAt,
      secretChangedAt: entryDetail.updatedAt,
      lastUsedAt: null,
      deletedAt: null,
    });
    window.vaulta = api;
    render(<App />);

    await screen.findByRole('heading', { name: entrySummary.title });
    fireEvent.click(screen.getByTestId('edit-entry-button'));
    const dialog = await screen.findByRole('dialog', { name: 'Anzeigefehler' });
    expect(within(dialog).getByRole('heading', { name: FALLBACK })).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Dialog schließen' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: entrySummary.title })).toBeInTheDocument();
  });

  it('ersetzt bei einem Fehler außerhalb jeder Ansicht das Fenster mit Fenstersteuerung und Sperren', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    let broken = true;
    function Broken() {
      if (broken) throw new Error('synthetischer Anzeigefehler');
      return <p>Wieder angezeigt</p>;
    }
    render(
      <ErrorBoundary variant="window">
        <Broken />
      </ErrorBoundary>,
    );

    expect(screen.getByRole('heading', { name: FALLBACK })).toBeInTheDocument();
    expect(screen.queryByText(/synthetischer Anzeigefehler/u)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Minimieren' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kryptris schließen' })).toBeInTheDocument();

    broken = false;
    fireEvent.click(screen.getByRole('button', { name: 'Sperren' }));
    expect(await screen.findByText('Wieder angezeigt')).toBeInTheDocument();
    expect(api.system.lock).toHaveBeenCalledTimes(1);
  });

  it('zeigt eine gescheiterte Sperre im Fensterhinweis selbst', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.system.lock).mockRejectedValue(
      mainError('Kryptris konnte die Aktion nicht abschließen.', 'Versuche es erneut.'),
    );
    window.vaulta = api;
    function Broken(): never {
      throw new Error('synthetischer Anzeigefehler');
    }
    render(
      <ErrorBoundary variant="window">
        <Broken />
      </ErrorBoundary>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Sperren' }));
    expect(await screen.findByText('Kryptris konnte nicht gesperrt werden')).toBeInTheDocument();
    expect(screen.getByText('Kryptris konnte die Aktion nicht abschließen.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: FALLBACK })).toBeInTheDocument();
  });
});

describe('Beschädigte oder fehlende Dateien', () => {
  const damagedVault: VaultSummary = {
    id: 'vault-damaged',
    name: 'Tresor nicht lesbar',
    color: '#64748b',
    entryCount: 0,
    deletedCount: 0,
    updatedAt: '1970-01-01T00:00:00.000Z',
    unavailable: 'damaged',
  };
  const restoreAction =
    'Stelle den Tresor aus einem geprüften Backup wieder her oder öffne die Integritätsprüfung unter „Sicherheit“.';

  it('zeigt einen nicht lesbaren Tresor im Tresorwähler gesperrt mit dem Ausweg', async () => {
    const api = createApi({ ...unlockedState, vaults: [...unlockedState.vaults, damagedVault] });
    window.vaulta = api;
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: 'Aktiven Tresor wählen' }));
    const picker = await screen.findByRole('dialog', { name: 'Tresor wechseln' });
    expect(within(picker).getByText('1 verfügbar')).toBeInTheDocument();
    const option = within(picker).getByRole('option', { name: /Tresor nicht lesbar/u });
    expect(option).toBeDisabled();
    expect(option).toHaveTextContent(`Dieser Tresor ist beschädigt. ${restoreAction}`);
    fireEvent.click(option);
    expect(api.vaults.select).not.toHaveBeenCalled();
  });

  it('zeigt einen fehlenden Tresor in der Tresorverwaltung ohne Bearbeiten und Löschen', async () => {
    const missingVault: VaultSummary = { ...damagedVault, unavailable: 'missing' };
    const api = createApi({ ...unlockedState, vaults: [...unlockedState.vaults, missingVault] });
    window.vaulta = api;
    render(<App />);

    await openTool('Tresore verwalten');
    expect(
      await screen.findByText(`Die Datei dieses Tresors fehlt. ${restoreAction}`),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Tresor nicht lesbar bearbeiten' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Tresor nicht lesbar löschen' })).toBeDisabled();
    // The last vault that can be opened is kept.
    expect(screen.getByRole('button', { name: 'Privat löschen' })).toBeDisabled();
  });

  it('bietet beim Entsperren die Wiederherstellung an und hebt sie bei beschädigten Daten hervor', async () => {
    const lockedState = { ...unlockedState, locked: true };
    const api = createApi(lockedState);
    vi.mocked(api.auth.unlock).mockRejectedValue(
      mainError('Das lokale Profil ist beschädigt.', null, 'CORRUPT_DATA'),
    );
    vi.mocked(api.backup.restore).mockResolvedValue(lockedState);
    window.vaulta = api;
    render(<App />);

    const restore = await screen.findByRole('button', { name: 'Backup wiederherstellen' });
    expect(restore).toHaveClass('button--ghost');
    fireEvent.change(screen.getByLabelText('Master-Passwort', { exact: true }), {
      target: { value: 'irgendein langes Passwort' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Kryptris entsperren' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Das lokale Profil ist beschädigt.');
    expect(restore).toHaveClass('button--secondary');

    fireEvent.click(restore);
    const dialog = await screen.findByRole('dialog', {
      name: 'Verschlüsseltes Backup wiederherstellen',
    });
    fireEvent.change(within(dialog).getByLabelText('Master-Passwort des Backups'), {
      target: { value: 'Passwort des Backups' },
    });
    fireEvent.submit(within(dialog).getByLabelText('Master-Passwort des Backups').closest('form')!);
    await waitFor(() =>
      expect(api.backup.restore).toHaveBeenCalledWith({
        credential: { type: 'master', value: 'Passwort des Backups' },
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.queryByText('Das lokale Profil ist beschädigt.')).not.toBeInTheDocument();
  });

  it('zeigt bei einem beschädigten Profil nur die Wiederherstellung und danach die Anmeldung', async () => {
    const lockedState: AppState = { ...unlockedState, locked: true, settings: null, vaults: [] };
    const api = createApi({ ...lockedState, profileDamaged: 'profile' });
    vi.mocked(api.backup.restore).mockResolvedValue(lockedState);
    window.vaulta = api;
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Das lokale Profil ist beschädigt.' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Kryptris hat nichts gelöscht oder überschrieben/u),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText('Master-Passwort', { exact: true })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Profil sicher einrichten' }),
    ).not.toBeInTheDocument();
    const card = screen.getByRole('heading', { name: 'Das lokale Profil ist beschädigt.' })
      .parentElement as HTMLElement;
    expect(
      within(card)
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Backup wiederherstellen']);

    fireEvent.click(within(card).getByRole('button', { name: 'Backup wiederherstellen' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Verschlüsseltes Backup wiederherstellen',
    });
    const credential = within(dialog).getByLabelText('Master-Passwort des Backups');
    fireEvent.change(credential, { target: { value: 'Passwort des Backups' } });
    fireEvent.submit(credential.closest('form') as HTMLFormElement);

    expect(await screen.findByRole('button', { name: 'Kryptris entsperren' })).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Das lokale Profil ist beschädigt.' }),
    ).not.toBeInTheDocument();
  });

  it('nennt auf dem Sperrbildschirm eine zurückgenommene Wiederherstellung', async () => {
    const lockedState: AppState = { ...unlockedState, locked: true, settings: null, vaults: [] };
    window.vaulta = createApi({ ...lockedState, restoreRolledBack: true });
    render(<App />);

    expect(await screen.findByRole('button', { name: 'Kryptris entsperren' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Die letzte Wiederherstellung wurde zurückgenommen, weil die wiederhergestellten Daten nicht vollständig geprüft werden konnten.',
    );
  });

  it('nennt eine nicht abschließbare Dateiänderung beim Start', async () => {
    const api = createApi({
      ...unlockedState,
      locked: true,
      settings: null,
      vaults: [],
      profileDamaged: 'interrupted-change',
    });
    window.vaulta = api;
    render(<App />);

    // The heading names the problem; there is no eyebrow above it any more.
    expect(
      await screen.findByRole('heading', {
        name: 'Eine unterbrochene Dateiänderung lässt sich nicht abschließen.',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Unterbrochene Dateiänderung')).toBeNull();
    expect(screen.getByRole('button', { name: 'Backup wiederherstellen' })).toBeInTheDocument();
  });

  it('zeigt ein beschädigtes Aktivitätsprotokoll als Hinweis in der Ansicht', async () => {
    const api = createApi(unlockedState);
    const auditAction = 'Stelle das Aktivitätsprotokoll aus einem geprüften Backup wieder her.';
    vi.mocked(api.audit.list).mockRejectedValue(
      mainError('Das Aktivitätsprotokoll ist beschädigt.', auditAction, 'CORRUPT_DATA'),
    );
    window.vaulta = api;
    render(<App />);

    await openTool('Aktivitätsprotokoll');
    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent('Protokoll konnte nicht geladen werden');
    expect(notice).toHaveTextContent('Das Aktivitätsprotokoll ist beschädigt.');
    expect(notice).toHaveTextContent(auditAction);
    expect(screen.queryByText('Keine Ereignisse')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Weitere laden' })).not.toBeInTheDocument();
  });
});

describe('Ohne Hänger bei großen Listen und Takten', () => {
  it('zeigt das Aktivitätsprotokoll als kompakte Liste und lädt in Schritten von 100 nach', async () => {
    const api = createApi(unlockedState);
    const auditEvent = (index: number) => ({
      id: `audit-${String(index)}`,
      occurredAt: '2026-07-14T02:00:00.000Z',
      type: 'unlocked' as const,
      vaultId: null,
      entryId: null,
      summary: `Synthetisches Ereignis ${String(index)}`,
    });
    vi.mocked(api.audit.list)
      .mockResolvedValueOnce(Array.from({ length: 100 }, (_, index) => auditEvent(index)))
      .mockResolvedValueOnce([auditEvent(100)]);
    window.vaulta = api;
    render(<App />);

    await openTool('Aktivitätsprotokoll');
    const list = await screen.findByRole('list', { name: 'Ereignisse' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(100);
    // One row: what happened, the summary and the time, which the row names in machine form.
    const [first] = within(list).getAllByRole('listitem');
    expect(first).toHaveTextContent('Entsperrt');
    expect(first).toHaveTextContent('Synthetisches Ereignis 0');
    expect(first!.querySelector('time')).toHaveAttribute('dateTime', '2026-07-14T02:00:00.000Z');

    fireEvent.click(screen.getByRole('button', { name: 'Weitere laden' }));
    await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(101));
    expect(api.audit.list).toHaveBeenLastCalledWith({ offset: 100, limit: 100 });
    expect(screen.queryByRole('button', { name: 'Weitere laden' })).not.toBeInTheDocument();
  });

  it('zeigt eine große Importvorschau in Schritten und wählt trotzdem alle Zeilen aus', async () => {
    const api = createApi(unlockedState);
    const candidates = Array.from({ length: 450 }, (_, sourceIndex) => ({
      sourceIndex,
      title: `Zugang ${String(sourceIndex).padStart(3, '0')}`,
      username: 'synthetisch@example.test',
      website: 'https://example.test',
      type: 'credential' as const,
      duplicateOf: null,
      warnings: [],
      selected: sourceIndex % 2 === 0,
    }));
    vi.mocked(api.transfer.previewImport).mockResolvedValue({
      token: '00000000-0000-4000-8000-000000000717',
      format: 'chrome-csv',
      sourceName: 'grosser-export.csv',
      candidates,
      errors: [],
      detectedColumns: [],
      mapping: null,
    });
    window.vaulta = api;
    render(
      <ImportView
        vaultId="vault-1"
        notify={vi.fn()}
        onImported={vi.fn()}
        onOpenDuplicates={vi.fn()}
        onPackageImported={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));
    await screen.findByRole('heading', { name: 'grosser-export.csv' });
    const rowBoxes = () => screen.getAllByRole('checkbox', { name: /^Zugang \d{3}/u });

    expect(rowBoxes()).toHaveLength(200);
    expect(screen.getByText('225 von 450 ausgewählt')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Alle auswählen' }));
    expect(screen.getByText('450 von 450 ausgewählt')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /^Zugang 001/u }));

    fireEvent.click(screen.getByRole('button', { name: 'Weitere 200 Zeilen anzeigen' }));
    expect(rowBoxes()).toHaveLength(400);
    fireEvent.click(screen.getByRole('button', { name: 'Weitere 50 Zeilen anzeigen' }));
    expect(rowBoxes()).toHaveLength(450);
    expect(screen.queryByRole('button', { name: /^Weitere/u })).not.toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: /^Zugang 449/u })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: /^Zugang 001/u })).not.toBeChecked();

    fireEvent.click(screen.getByRole('button', { name: 'Auswahl verschlüsselt importieren' }));
    await waitFor(() => expect(api.transfer.executeImport).toHaveBeenCalledTimes(1));
    expect(vi.mocked(api.transfer.executeImport).mock.calls[0]?.[0].selectedRows).toEqual(
      candidates.map((candidate) => candidate.sourceIndex).filter((index) => index !== 1),
    );
  });

  it('rendert jede Sekunde nur den Countdown, nicht die ganze Seitenleiste', async () => {
    vi.useFakeTimers({
      toFake: ['Date', 'setInterval', 'clearInterval'],
      now: new Date('2026-07-14T10:00:00.000Z'),
    });
    try {
      window.vaulta = createApi(unlockedState);
      // The sidebar reads the name of every folder once per render.
      let sidebarRenders = 0;
      const folder: Folder = {
        id: 'folder-1',
        get name() {
          sidebarRenders += 1;
          return 'Arbeit';
        },
        color: '#25d2c8',
        createdAt: '2026-07-14T02:00:00.000Z',
      };
      render(
        <Sidebar
          state={{ ...unlockedState, autoLockAt: '2026-07-14T10:05:00.000Z' }}
          section="all"
          folders={[folder]}
          activeFolderId={null}
          loadFailures={[]}
          onRetryLoad={vi.fn()}
          onSectionChange={vi.fn()}
          onFolderSelect={vi.fn()}
          onManageFolders={vi.fn()}
          onLock={vi.fn()}
        />,
      );
      const lock = screen.getByRole('button', { name: /^Jetzt sperren/u });
      await act(async () => {
        await Promise.resolve();
      });
      const rendersBefore = sidebarRenders;
      act(() => {
        vi.advanceTimersByTime(3_000);
      });

      expect(lock).toHaveAccessibleName('Jetzt sperren. Automatische Sperre in 04:57');
      expect(screen.getByText('Sperrt in 4:57')).toBeInTheDocument();
      expect(sidebarRenders).toBeGreaterThan(0);
      expect(sidebarRenders).toBe(rendersBefore);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Ein Fehler sieht nie wie Daten aus', () => {
  it('zeigt eine fehlgeschlagene Fälligkeitsprüfung nicht als „0 Rotation fällig“', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.security.scan).mockRejectedValueOnce(
      mainError('Die Prüfung ist fehlgeschlagen.'),
    );
    window.vaulta = api;
    render(<App />);
    await waitFor(() => expect(api.security.scan).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole('button', { name: /^Ansicht:/u }));
    const menu = screen.getByRole('menu');
    expect(
      await within(menu).findByText('Fälligkeiten konnten nicht geprüft werden.'),
    ).toBeInTheDocument();

    // No count at all rather than a zero; no badge either.
    expect(menu.textContent).not.toMatch(/Rotation fällig\s*0/u);
    expect(
      within(menu).getByRole('menuitemradio', { name: 'Rotation fällig' }),
    ).toBeInTheDocument();
    expect(
      within(menu).getByRole('menuitemradio', { name: 'Ohne Zwei-Faktor-Schutz' }),
    ).toBeInTheDocument();
    await expectSecurityBadge(0);

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Erneut versuchen' }));
    await expectViewCount('Ohne Zwei-Faktor-Schutz', 0);
    await expectViewCount('Rotation fällig', 0);
    expect(
      screen.queryByText('Fälligkeiten konnten nicht geprüft werden.'),
    ).not.toBeInTheDocument();
    expect(api.security.scan).toHaveBeenCalledTimes(2);
  });

  it('meldet nicht ladbare Ordner, Tags und Ansichten einmal und zeigt sie in der Seitenleiste', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.vaults.listFolders).mockRejectedValue(mainError('Ordner nicht lesbar.'));
    vi.mocked(api.productivity.listTags).mockRejectedValue(mainError('Tags nicht lesbar.'));
    vi.mocked(api.productivity.listSavedViews).mockRejectedValue(
      mainError('Ansichten nicht lesbar.'),
    );
    window.vaulta = api;
    render(<App />);
    const notice = await screen.findByText(
      /Ordner, Tags und Ansichten konnten nicht geladen werden\./u,
    );
    // No empty state stands in for what could not be loaded.
    expect(screen.queryByText('Noch keine Ordner')).not.toBeInTheDocument();
    const failureToasts = () =>
      Array.from(document.querySelectorAll('.toast')).filter((toast) =>
        (toast.textContent ?? '').includes('nicht geladen'),
      );
    await waitFor(() => expect(failureToasts()).toHaveLength(3));
    for (const close of screen.getAllByRole('button', { name: 'Meldung schließen' })) {
      fireEvent.click(close);
    }

    // Every later change asks again; the same failure is not toasted a second time.
    act(() => {
      main(api).vaultChanged();
    });
    await waitFor(() => expect(api.vaults.listFolders).toHaveBeenCalledTimes(2));
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(failureToasts()).toHaveLength(0);
    expect(notice).toBeInTheDocument();

    vi.mocked(api.vaults.listFolders).mockResolvedValue([]);
    vi.mocked(api.productivity.listTags).mockResolvedValue([]);
    vi.mocked(api.productivity.listSavedViews).mockResolvedValue([]);
    fireEvent.click(within(notice).getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText('Noch keine Ordner')).toBeInTheDocument();
    expect(screen.queryByText(/konnten nicht geladen werden/u)).not.toBeInTheDocument();

    // A new failure after a success is reported again.
    vi.mocked(api.vaults.listFolders).mockRejectedValue(mainError('Ordner nicht lesbar.'));
    act(() => {
      main(api).vaultChanged();
    });
    expect(await screen.findByText(/Ordner konnten nicht geladen werden\./u)).toBeInTheDocument();
    await waitFor(() => expect(failureToasts()).toHaveLength(1));
  });

  it('zeigt nicht ladbare Vorlagen als Fehler mit erneutem Versuch statt „Noch keine Vorlagen“', async () => {
    const api = createApi(unlockedState);
    const list = deferred<never>();
    vi.mocked(api.templates.list).mockImplementationOnce(() => list.promise);
    window.vaulta = api;
    render(<TemplatesView notify={vi.fn()} onUseTemplate={vi.fn()} />);
    // Nothing has been read yet: that is not an empty list either.
    expect(screen.queryByText('Noch keine Vorlagen')).not.toBeInTheDocument();

    await act(async () => {
      list.reject(mainError('Die gespeicherten Vorlagen sind beschädigt.'));
      await Promise.resolve();
    });
    const notice = await screen.findByRole('alert');
    expect(notice).toHaveTextContent('Vorlagen konnten nicht geladen werden');
    expect(notice).toHaveTextContent('Die gespeicherten Vorlagen sind beschädigt.');
    expect(screen.queryByText('Noch keine Vorlagen')).not.toBeInTheDocument();

    fireEvent.click(within(notice).getByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByText('Noch keine Vorlagen')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('bietet beim nicht ladbaren Protokoll und Backup-Status einen erneuten Versuch an', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.audit.list).mockRejectedValueOnce(mainError('Das Protokoll ist gesperrt.'));
    vi.mocked(api.backup.getHealth).mockRejectedValueOnce(mainError('Das Ziel ist gesperrt.'));
    window.vaulta = api;
    render(<App />);

    await openTool('Aktivitätsprotokoll');
    const auditNotice = (await screen.findByText('Das Protokoll ist gesperrt.')).closest('.notice');
    fireEvent.click(
      within(auditNotice as HTMLElement).getByRole('button', { name: 'Erneut versuchen' }),
    );
    expect(await screen.findByText('Keine Ereignisse')).toBeInTheDocument();
    expect(screen.queryByText('Das Protokoll ist gesperrt.')).not.toBeInTheDocument();

    await openTool('Sichern & Exportieren', 'Backup');
    const healthNotice = (await screen.findAllByText('Das Ziel ist gesperrt.'))
      .map((element) => element.closest('.notice'))
      .find((element) => element !== null);
    fireEvent.click(
      within(healthNotice as HTMLElement).getByRole('button', { name: 'Erneut versuchen' }),
    );
    await waitFor(() => expect(api.backup.getHealth).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(healthNotice).not.toBeInTheDocument());
  });

  it('zeigt nicht ladbare gespeicherte Feldzuordnungen als Fehler bei der Zuordnung', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.transfer.listMappingProfiles).mockRejectedValueOnce(
      mainError('Die Zuordnungen sind beschädigt.'),
    );
    vi.mocked(api.transfer.previewImport).mockResolvedValue({
      token: '00000000-0000-4000-8000-000000000717',
      format: 'generic-csv',
      sourceName: 'synthetischer-export.csv',
      candidates: [],
      errors: [],
      detectedColumns: ['name', 'login'],
      mapping: {
        title: 'name',
        username: 'login',
        password: '',
        url: '',
        note: '',
        folder: '',
        tags: '',
      },
    });
    window.vaulta = api;
    const notify = vi.fn();
    render(
      <ImportView
        vaultId="vault-1"
        notify={notify}
        onImported={vi.fn()}
        onOpenDuplicates={vi.fn()}
        onPackageImported={vi.fn()}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));
    const notice = (await screen.findByText('Die Zuordnungen sind beschädigt.')).closest('.notice');
    expect(notice).toHaveTextContent('Gespeicherte Zuordnungen konnten nicht geladen werden');

    fireEvent.click(
      within(notice as HTMLElement).getByRole('button', { name: 'Erneut versuchen' }),
    );
    await waitFor(() => expect(notice).not.toBeInTheDocument());
    expect(api.transfer.listMappingProfiles).toHaveBeenCalledTimes(2);
  });

  it('zeigt einen TOTP-Code, der nicht erzeugt werden kann, als Fehler und fragt ohne TOTP nicht', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    const { unmount } = render(<App />);
    expect(await screen.findByRole('heading', { name: 'GitHub' })).toBeInTheDocument();
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    // No TOTP stored: no code is asked for, and nothing is missing.
    expect(api.totp.getCode).not.toHaveBeenCalled();
    unmount();

    const configured = createApi(unlockedState);
    vi.mocked(configured.entries.getDetail).mockResolvedValue({
      ...entryDetail,
      totpConfigured: true,
    });
    vi.mocked(configured.totp.getCode).mockRejectedValueOnce(
      mainError('Kryptris konnte die Aktion nicht abschließen.'),
    );
    window.vaulta = configured;
    render(<App />);
    const notice = (
      await screen.findByText('Kryptris konnte die Aktion nicht abschließen.')
    ).closest('.notice');
    expect(notice).toHaveTextContent('TOTP-Code konnte nicht erzeugt werden');

    vi.mocked(configured.totp.getCode).mockResolvedValue({
      code: '123456',
      period: 30,
      remainingSeconds: 20,
    });
    fireEvent.click(
      within(notice as HTMLElement).getByRole('button', { name: 'Erneut versuchen' }),
    );
    expect(await screen.findByText('TOTP-Code')).toBeInTheDocument();
    expect(screen.queryByText('TOTP-Code konnte nicht erzeugt werden')).not.toBeInTheDocument();
    expect(await screen.findByText('123 456')).toHaveClass('secret-value');
  });

  it('zeigt nach dem Sperren keinen Anhangsnamen aus einer späten Antwort', async () => {
    const api = createApi(unlockedState);
    const added = deferred<AttachmentMetadata | null>();
    vi.mocked(api.attachments.add).mockImplementation(() => added.promise);
    window.vaulta = api;
    render(<App />);
    fireEvent.click(await screen.findByRole('button', { name: 'Anhang hinzufügen' }));
    await waitFor(() => expect(api.attachments.add).toHaveBeenCalled());

    act(() => {
      main(api).emit('onLocked');
    });
    await act(async () => {
      added.resolve({
        id: 'attachment-1',
        name: 'kontoauszug-geheim.pdf',
        mediaType: 'application/pdf',
        size: 1,
        sha256: '00',
        createdAt: '2026-07-14T02:00:00.000Z',
        previewable: false,
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(await screen.findByLabelText('Master-Passwort')).toBeInTheDocument();
    expect(document.body.textContent).not.toContain('kontoauszug-geheim.pdf');
    expect(document.querySelectorAll('.toast')).toHaveLength(0);
  });
});

describe('Passwortgenerator: jeder Wert frisch', () => {
  const GENERATOR_TITLE = 'Passwort- und Passphrasengenerator';

  function sequentialGenerator(api: VaultaApi) {
    let count = 0;
    vi.mocked(api.generator.generate).mockImplementation(async () => {
      count += 1;
      return {
        value: `Generiert-${String(count)}-xyz`,
        score: 4,
        label: 'Sehr stark',
        crackTime: 'Jahrhunderte',
      };
    });
    return api.generator.generate;
  }

  it('bietet beim erneuten Öffnen in einer neuen Bearbeitung nie den zuvor übernommenen Wert an', async () => {
    const api = createApi(unlockedState);
    const generate = sequentialGenerator(api);
    window.vaulta = api;
    const props = {
      vaultId: 'vault-1',
      initialType: 'credential' as const,
      knownFolders: [],
      notify: vi.fn(),
      holdRefresh: () => () => undefined,
      onClose: vi.fn(),
      onSaved: vi.fn(),
    };
    const { unmount } = render(<EntryEditor {...props} />);

    fireEvent.click(screen.getByRole('button', { name: 'Generieren' }));
    expect(await screen.findByText('Generiert-1-xyz')).toBeInTheDocument();
    const take = screen.getByRole('button', { name: 'Übernehmen' });
    await waitFor(() => expect(take).toBeEnabled());
    fireEvent.click(take);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: GENERATOR_TITLE })).toBeNull());

    // The workspace mounts a fresh editor for the next entry.
    unmount();
    render(<EntryEditor {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Generieren' }));
    const dialog = await screen.findByRole('dialog', { name: GENERATOR_TITLE });

    expect(within(dialog).queryByText('Generiert-1-xyz')).toBeNull();
    expect(await within(dialog).findByText('Generiert-2-xyz')).toBeInTheDocument();
    expect(generate).toHaveBeenCalledTimes(2);
    expect(within(dialog).queryByText('Generiert-1-xyz')).toBeNull();
  });

  it('zeigt nach Schließen und erneutem Öffnen im selben Editor nie den alten Wert', async () => {
    const api = createApi(unlockedState);
    const generate = sequentialGenerator(api);
    window.vaulta = api;
    const props = { notify: vi.fn(), onClose: vi.fn(), onUse: vi.fn() };
    const { rerender } = render(<SecretGenerator open {...props} />);
    expect(await screen.findByText('Generiert-1-xyz')).toBeInTheDocument();

    rerender(<SecretGenerator open={false} {...props} />);
    rerender(<SecretGenerator open {...props} />);

    // Before the new value arrives the old one is gone, not offered again.
    expect(screen.queryByText('Generiert-1-xyz')).toBeNull();
    expect(await screen.findByText('Generiert-2-xyz')).toBeInTheDocument();
    expect(generate).toHaveBeenCalledTimes(2);
  });

  it('erzeugt nach einer geänderten Option einen passenden Wert und sperrt bis dahin die Übernahme', async () => {
    const api = createApi(unlockedState);
    const generate = sequentialGenerator(api);
    window.vaulta = api;
    const onUse = vi.fn();
    render(<SecretGenerator open notify={vi.fn()} onClose={vi.fn()} onUse={onUse} />);
    expect(await screen.findByText('Generiert-1-xyz')).toBeInTheDocument();
    const take = screen.getByRole('button', { name: 'Übernehmen' });
    await waitFor(() => expect(take).toBeEnabled());

    fireEvent.click(screen.getByRole('checkbox', { name: 'Sonderzeichen' }));
    expect(take).toBeDisabled();
    fireEvent.click(take);
    expect(onUse).not.toHaveBeenCalled();

    expect(await screen.findByText('Generiert-2-xyz')).toBeInTheDocument();
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate).toHaveBeenLastCalledWith(expect.objectContaining({ symbols: false }));
    await waitFor(() => expect(take).toBeEnabled());
    fireEvent.click(take);
    expect(onUse).toHaveBeenCalledWith('Generiert-2-xyz');
  });

  it('erzeugt mit dem Regler Passwörter bis 256 Zeichen', async () => {
    const api = createApi(unlockedState);
    const generate = sequentialGenerator(api);
    window.vaulta = api;
    render(<SecretGenerator open notify={vi.fn()} onClose={vi.fn()} onUse={vi.fn()} />);
    expect(await screen.findByText('Generiert-1-xyz')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('slider'), { target: { value: '256' } });

    expect(screen.getByText('Länge: 256')).toBeInTheDocument();
    expect(await screen.findByText('Generiert-2-xyz')).toBeInTheDocument();
    expect(generate).toHaveBeenLastCalledWith(expect.objectContaining({ length: 256 }));
  });

  it('fasst schnell aufeinanderfolgende Optionsänderungen zu einer Neuerzeugung zusammen', async () => {
    const api = createApi(unlockedState);
    const generate = sequentialGenerator(api);
    window.vaulta = api;
    render(<SecretGenerator open notify={vi.fn()} onClose={vi.fn()} onUse={vi.fn()} />);
    expect(await screen.findByText('Generiert-1-xyz')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Sonderzeichen' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Zahlen' }));

    expect(await screen.findByText('Generiert-2-xyz')).toBeInTheDocument();
    expect(generate).toHaveBeenCalledTimes(2);
    expect(generate).toHaveBeenLastCalledWith(
      expect.objectContaining({ symbols: false, numbers: false }),
    );
  });
});

describe('Passwortgenerator: kurze Standardansicht', () => {
  it('zeigt Wert, Art, Länge und vier Zeichenklassen, den Rest unter „Erweitert“ und die Übernahme in der Fußzeile', async () => {
    window.vaulta = createApi(unlockedState);
    const onClose = vi.fn();
    render(<SecretGenerator open notify={vi.fn()} onClose={onClose} onUse={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Passwort- und Passphrasengenerator' });

    expect(within(dialog).getByRole('slider')).toHaveValue('20');
    expect(within(dialog).getByRole('slider')).toHaveAttribute('min', '8');
    expect(within(dialog).getByRole('slider')).toHaveAttribute('max', '256');
    expect(
      within(dialog)
        .getAllByRole('checkbox')
        .map((box) => box.getAttribute('aria-label')),
    ).toEqual(['Großbuchstaben', 'Kleinbuchstaben', 'Zahlen', 'Sonderzeichen']);
    expect(within(dialog).getByText('A–Z')).toBeInTheDocument();
    expect(within(dialog).getByText('0–9')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Neu erzeugen' })).toBeInTheDocument();
    expect(within(dialog).queryByLabelText('Zeichen ausschließen')).toBeNull();
    const footer = dialog.querySelector('.modal__footer')!;
    expect(
      within(footer as HTMLElement).getByRole('button', { name: 'Übernehmen' }),
    ).toBeInTheDocument();

    const advanced = within(dialog).getByRole('button', { name: 'Erweitert' });
    expect(advanced).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(advanced);
    expect(
      within(dialog).getByRole('checkbox', { name: 'Ähnliche Zeichen vermeiden' }),
    ).toBeChecked();
    expect(within(dialog).getByLabelText('Zwingend enthalten')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Min. Symbole')).toBeInTheDocument();

    fireEvent.click(within(footer as HTMLElement).getByRole('button', { name: 'Abbrechen' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('begrenzt jede Option auf die Grenzen, die auch Main annimmt', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<SecretGenerator open notify={vi.fn()} onClose={vi.fn()} onUse={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Passwort- und Passphrasengenerator' });
    await waitFor(() => expect(api.generator.generate).toHaveBeenCalledTimes(1));
    const schema = IPC_REQUEST_SCHEMAS[IPC_CHANNELS.generatorGenerate];
    expect(schema?.safeParse(vi.mocked(api.generator.generate).mock.calls[0]?.[0]).success).toBe(
      true,
    );

    fireEvent.click(within(dialog).getByRole('button', { name: 'Erweitert' }));
    expect(within(dialog).getByLabelText('Zeichen ausschließen')).toHaveAttribute(
      'maxLength',
      '256',
    );
    expect(within(dialog).getByLabelText('Zwingend enthalten')).toHaveAttribute('maxLength', '256');
    const minimum = within(dialog).getByLabelText('Min. Symbole');
    expect(minimum).toHaveAttribute('max', '20');
    fireEvent.change(minimum, { target: { value: '25' } });
    expect(minimum).toHaveValue(20);
    await waitFor(() =>
      expect(api.generator.generate).toHaveBeenLastCalledWith(
        expect.objectContaining({ minimumSymbols: 20 }),
      ),
    );
    fireEvent.change(minimum, { target: { value: '-3' } });
    expect(minimum).toHaveValue(0);
    await waitFor(() =>
      expect(api.generator.generate).toHaveBeenLastCalledWith(
        expect.objectContaining({ minimumSymbols: 0 }),
      ),
    );

    fireEvent.click(within(dialog).getByRole('button', { name: 'Passphrase' }));
    expect(within(dialog).getByRole('slider')).toHaveAttribute('min', '3');
    expect(within(dialog).getByRole('slider')).toHaveAttribute('max', '12');
    expect(within(dialog).getByLabelText('Trennzeichen')).toHaveAttribute('maxLength', '4');
  });

  it('setzt beim Abwählen einer Zeichengruppe ihre Mindestanzahl auf 0, die Main sonst ablehnt', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<SecretGenerator open notify={vi.fn()} onClose={vi.fn()} onUse={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Passwort- und Passphrasengenerator' });
    await waitFor(() => expect(api.generator.generate).toHaveBeenCalledTimes(1));
    expect(api.generator.generate).toHaveBeenLastCalledWith(
      expect.objectContaining({ symbols: true, minimumSymbols: 1 }),
    );

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Sonderzeichen' }));
    await waitFor(() =>
      expect(api.generator.generate).toHaveBeenLastCalledWith(
        expect.objectContaining({ symbols: false, minimumSymbols: 0, minimumNumbers: 1 }),
      ),
    );

    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Sonderzeichen' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Erweitert' }));
    expect(within(dialog).getByLabelText('Min. Symbole')).toHaveValue(0);
    await waitFor(() =>
      expect(api.generator.generate).toHaveBeenLastCalledWith(
        expect.objectContaining({ symbols: true, minimumSymbols: 0 }),
      ),
    );
  });

  it('übernimmt den Wert ins Passwortfeld des Editors und setzt den Fokus dorthin', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.generator.generate).mockResolvedValue({
      value: 'Generiert-xyz',
      score: 4,
      label: 'Sehr stark',
      crackTime: 'Jahrhunderte',
    });
    window.vaulta = api;
    const props = {
      vaultId: 'vault-1',
      initialType: 'credential' as const,
      knownFolders: [],
      notify: vi.fn(),
      holdRefresh: () => () => undefined,
      onClose: vi.fn(),
      onSaved: vi.fn(),
    };
    render(<EntryEditor {...props} />);
    fireEvent.click(screen.getByRole('button', { name: 'Generieren' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Passwort- und Passphrasengenerator',
    });
    const take = within(dialog).getByRole('button', { name: 'Übernehmen' });
    await waitFor(() => expect(take).toBeEnabled());
    fireEvent.click(take);

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Passwort- und Passphrasengenerator' }),
      ).toBeNull(),
    );
    const password = screen.getByLabelText('Passwort');
    expect(password).toHaveValue('Generiert-xyz');
    expect(password).toHaveFocus();
    expect(props.onClose).not.toHaveBeenCalled();
  });
});

describe('Dialogebenen: ein Escape schließt eine Ebene', () => {
  const editorProps = () => ({
    vaultId: 'vault-1',
    initialType: 'credential' as const,
    knownFolders: [],
    notify: vi.fn(),
    holdRefresh: () => () => undefined,
    onClose: vi.fn(),
    onSaved: vi.fn(),
  });

  it('schließt mit einem Escape im Generator nur den Generator, nicht den Editor', async () => {
    window.vaulta = createApi(unlockedState);
    const props = editorProps();
    render(<EntryEditor {...props} />);
    const generatorButton = screen.getByRole('button', { name: 'Generieren' });
    generatorButton.focus();
    fireEvent.click(generatorButton);
    await screen.findByRole('dialog', { name: 'Passwort- und Passphrasengenerator' });

    fireEvent.keyDown(document, { key: 'Escape' });

    await waitFor(() =>
      expect(
        screen.queryByRole('dialog', { name: 'Passwort- und Passphrasengenerator' }),
      ).toBeNull(),
    );
    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' })).toBeInTheDocument();
    expect(generatorButton).toHaveFocus();
  });

  it('schließt in „Tresore verwalten“ mit einem Escape nur die Löschrückfrage', async () => {
    const secondVault: VaultSummary = {
      id: 'vault-2',
      name: 'Arbeit',
      color: '#8b5cf6',
      entryCount: 0,
      deletedCount: 0,
      updatedAt: '2026-07-14T02:00:00.000Z',
    };
    window.vaulta = createApi({
      ...unlockedState,
      vaults: [...unlockedState.vaults, secondVault],
    });
    render(<App />);
    await openTool('Tresore verwalten');
    const deleteButton = await screen.findByRole('button', { name: 'Arbeit löschen' });
    // The open vault is a neutral fact, not a success state in the brand colour.
    expect(screen.getByText('Geöffnet')).not.toHaveClass('status-pill--good');
    deleteButton.focus();
    fireEvent.click(deleteButton);
    expect(screen.getByRole('dialog', { name: 'Tresor endgültig löschen?' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });

    expect(screen.queryByRole('dialog', { name: 'Tresor endgültig löschen?' })).toBeNull();
    expect(screen.getByRole('dialog', { name: 'Tresore verwalten' })).toBeInTheDocument();
    expect(deleteButton).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Tresore verwalten' })).toBeNull();
  });

  it('fokussiert im neuen Eintrag den Titel und gibt den Fokus nach dem Schließen zurück', async () => {
    window.vaulta = createApi(unlockedState);
    render(<App />);
    const newEntry = (await screen.findAllByRole('button', { name: 'Neuer Eintrag' }))[0]!;
    newEntry.focus();
    fireEvent.click(newEntry);
    const editor = await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    expect(within(editor).getByLabelText('Titel')).toHaveFocus();

    // The dimmed background never closes the editor.
    fireEvent.mouseDown(editor.parentElement!);
    expect(screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' })).toBeInTheDocument();

    fireEvent.click(within(editor).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Neuen Eintrag anlegen' })).toBeNull(),
    );
    expect(newEntry).toHaveFocus();
  });
});

describe('Eintragseditor', () => {
  const githubEditModel = (): VaultEntry => ({
    id: entrySummary.id,
    vaultId: entrySummary.vaultId,
    title: entrySummary.title,
    folderId: null,
    tags: [],
    favorite: false,
    note: '',
    customFields: [],
    attachments: [],
    data: {
      type: 'credential',
      value: {
        username: 'synthetisch@example.test',
        password: 'synthetisches-passwort',
        websites: [],
        appNames: [],
      },
    },
    lifecycle: structuredClone(entryDetail.lifecycle),
    createdAt: entryDetail.createdAt,
    updatedAt: entryDetail.updatedAt,
    secretChangedAt: entryDetail.updatedAt,
    lastUsedAt: null,
    deletedAt: null,
  });

  const editorProps = () => ({
    vaultId: 'vault-1',
    initialType: 'credential' as const,
    knownFolders: [],
    notify: vi.fn(),
    holdRefresh: () => () => undefined,
    onClose: vi.fn(),
    onSaved: vi.fn(),
  });
  const closeRoutes: [string, (editor: HTMLElement) => void][] = [
    ['Escape', () => fireEvent.keyDown(document, { key: 'Escape' })],
    [
      'Schließen-Knopf',
      (editor) => fireEvent.click(within(editor).getByRole('button', { name: 'Dialog schließen' })),
    ],
    [
      'Abbrechen',
      (editor) => fireEvent.click(within(editor).getByRole('button', { name: 'Abbrechen' })),
    ],
  ];

  it.each(closeRoutes)('schließt ohne Eingabe per %s sofort', (_route, close) => {
    window.vaulta = createApi(unlockedState);
    const props = editorProps();
    render(<EntryEditor {...props} />);
    close(screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' }));

    expect(props.onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog', { name: 'Änderungen verwerfen?' })).toBeNull();
  });

  it.each(closeRoutes)(
    'fragt mit Eingabe per %s nach und behält mit „Weiter bearbeiten“ alle Werte',
    async (_route, close) => {
      window.vaulta = createApi(unlockedState);
      const props = editorProps();
      render(<EntryEditor {...props} />);
      const editor = screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' });
      const title = within(editor).getByLabelText('Titel');
      fireEvent.change(title, { target: { value: 'Entwurf' } });
      fireEvent.change(within(editor).getByLabelText('Benutzername oder E-Mail'), {
        target: { value: 'ich@example.test' },
      });
      close(editor);

      const confirm = await screen.findByRole('dialog', { name: 'Änderungen verwerfen?' });
      expect(confirm).toHaveAccessibleDescription('Deine Eingaben werden nicht gespeichert.');
      const keepEditing = within(confirm).getByRole('button', { name: 'Weiter bearbeiten' });
      expect(keepEditing).toHaveFocus();
      expect(within(confirm).getByRole('button', { name: 'Verwerfen' })).toHaveClass(
        'button--danger',
      );
      expect(props.onClose).not.toHaveBeenCalled();

      fireEvent.click(keepEditing);
      expect(screen.queryByRole('dialog', { name: 'Änderungen verwerfen?' })).toBeNull();
      expect(props.onClose).not.toHaveBeenCalled();
      expect(within(editor).getByLabelText('Titel')).toHaveValue('Entwurf');
      expect(within(editor).getByLabelText('Benutzername oder E-Mail')).toHaveValue(
        'ich@example.test',
      );
    },
  );

  it('schließt mit Escape in der Rückfrage nur die Rückfrage und verwirft erst mit „Verwerfen“', async () => {
    window.vaulta = createApi(unlockedState);
    const props = editorProps();
    render(<EntryEditor {...props} />);
    const title = screen.getByLabelText('Titel');
    fireEvent.change(title, { target: { value: 'Entwurf' } });
    fireEvent.keyDown(document, { key: 'Escape' });
    await screen.findByRole('dialog', { name: 'Änderungen verwerfen?' });

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Änderungen verwerfen?' })).toBeNull();
    expect(props.onClose).not.toHaveBeenCalled();
    expect(title).toHaveValue('Entwurf');
    expect(title).toHaveFocus();

    fireEvent.keyDown(document, { key: 'Escape' });
    const confirm = await screen.findByRole('dialog', { name: 'Änderungen verwerfen?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Verwerfen' }));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('schließt über den abgedunkelten Hintergrund nie, mit und ohne Eingabe', () => {
    window.vaulta = createApi(unlockedState);
    const props = editorProps();
    render(<EntryEditor {...props} />);
    const editor = screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.mouseDown(editor.parentElement!);
    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Entwurf' } });
    fireEvent.mouseDown(editor.parentElement!);

    expect(props.onClose).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog', { name: 'Änderungen verwerfen?' })).toBeNull();
    expect(within(editor).getByLabelText('Titel')).toHaveValue('Entwurf');
  });

  it('gibt den Fokus nach „Verwerfen“ an den Knopf zurück, der den Editor geöffnet hat', async () => {
    window.vaulta = createApi(unlockedState);
    render(<App />);
    const newEntry = (await screen.findAllByRole('button', { name: 'Neuer Eintrag' }))[0]!;
    newEntry.focus();
    fireEvent.click(newEntry);
    const editor = await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Entwurf' } });
    fireEvent.click(within(editor).getByRole('button', { name: 'Abbrechen' }));
    const confirm = await screen.findByRole('dialog', { name: 'Änderungen verwerfen?' });
    fireEvent.click(within(confirm).getByRole('button', { name: 'Verwerfen' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(newEntry).toHaveFocus();
  });

  it('verwirft beim Sperren die Eingaben ohne Rückfrage', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    fireEvent.click((await screen.findAllByRole('button', { name: 'Neuer Eintrag' }))[0]!);
    const editor = await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Entwurf' } });

    act(() => {
      main(api).emit('onLocked');
    });

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Neuen Eintrag anlegen' })).toBeNull(),
    );
    expect(screen.queryByRole('dialog', { name: 'Änderungen verwerfen?' })).toBeNull();
    expect(screen.queryByDisplayValue('Entwurf')).toBeNull();
    expect(api.entries.create).not.toHaveBeenCalled();
  });

  it('zeigt einen Speicherfehler in der festen Fußzeile neben „Speichern“ und fokussiert ihn', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.create).mockRejectedValue(
      mainError('Der Tresor konnte nicht geschrieben werden.', 'Versuche es erneut.'),
    );
    window.vaulta = api;
    const props = editorProps();
    render(<EntryEditor {...props} />);
    const editor = screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    const save = within(editor).getByRole('button', { name: 'Speichern' });
    expect(save.closest('.modal__footer')).not.toBeNull();

    fireEvent.click(save);
    const missingTitle = await within(editor).findByRole('alert');
    expect(missingTitle).toHaveTextContent('Gib dem Eintrag einen Titel.');
    expect(missingTitle.closest('.modal__footer')).toBe(save.closest('.modal__footer'));
    await waitFor(() => expect(missingTitle.parentElement).toHaveFocus());

    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Entwurf' } });
    fireEvent.click(save);
    await waitFor(() =>
      expect(within(editor).getByRole('alert')).toHaveTextContent(
        'Der Tresor konnte nicht geschrieben werden.',
      ),
    );
    const failure = within(editor).getByRole('alert');
    expect(failure.closest('.modal__body')).toBeNull();
    expect(failure.closest('.modal__footer')).not.toBeNull();
    await waitFor(() => expect(failure.parentElement).toHaveFocus());
    expect(props.onSaved).not.toHaveBeenCalled();
  });

  /** The labels of the fields the editor shows outside its closed sections, in order. */
  const shownFields = (editor: HTMLElement) =>
    [...editor.querySelectorAll<HTMLElement>('input, select, textarea')]
      .filter((field) => field.closest('.disclosure') === null)
      .map(
        (field) =>
          field.getAttribute('aria-label') ?? field.closest('label')?.firstChild?.textContent,
      );
  const sectionToggles = (editor: HTMLElement) =>
    [...editor.querySelectorAll<HTMLElement>('.disclosure__toggle')].map((toggle) => [
      toggle.textContent,
      toggle.getAttribute('aria-expanded'),
    ]);

  it('zeigt im neuen Login nur die ersten Felder und den Rest in geschlossenen Abschnitten', () => {
    window.vaulta = createApi(unlockedState);
    render(<EntryEditor {...editorProps()} />);
    const editor = screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' });

    expect(shownFields(editor)).toEqual([
      'Typ',
      'Titel',
      'Benutzername oder E-Mail',
      'Passwort',
      'Webseite',
      'Ordner',
    ]);
    expect(within(editor).getByLabelText('Typ')).toHaveValue('credential');
    expect(within(editor).getByLabelText('Titel')).toHaveFocus();
    expect(sectionToggles(editor)).toEqual([
      ['Zwei-Faktor (TOTP)', 'false'],
      ['Tags & Favorit', 'false'],
      ['Notiz', 'false'],
      ['Weitere Angaben', 'false'],
      ['Eigene Felder (0)', 'false'],
      ['Lebenszyklus & Rotation', 'false'],
    ]);

    const notes = within(editor).getByRole('button', { name: 'Notiz' });
    fireEvent.click(notes);
    expect(notes).toHaveAttribute('aria-expanded', 'true');
    expect(within(editor).getByLabelText('Notiz')).toBeInTheDocument();
    fireEvent.click(notes);
    expect(within(editor).queryByLabelText('Notiz')).toBeNull();
  });

  it.each([
    [
      'credit-card',
      [
        'Typ',
        'Titel',
        'Karteninhaber',
        'Kartennummer',
        'Ablaufmonat',
        'Ablaufjahr',
        'CVC/CVV',
        'Ordner',
      ],
    ],
    ['identity', ['Typ', 'Titel', 'Vorname', 'Nachname', 'E-Mail-Adressen', 'Telefonnummern']],
    ['wifi', ['Typ', 'Titel', 'SSID', 'WLAN-Passwort', 'Sicherheitsart']],
    ['software-license', ['Typ', 'Titel', 'Produkt', 'Lizenzschlüssel', 'Lizenziert für']],
    ['ssh-key', ['Typ', 'Titel', 'Host', 'Benutzername', 'Privater Schlüssel', 'Passphrase']],
    ['file', ['Typ', 'Titel', 'Beschreibung']],
    ['custom', ['Typ', 'Titel', 'Beschreibung']],
    ['secure-note', ['Typ', 'Titel', 'Inhalt', 'Ordner']],
  ])('zeigt für den Typ %s die festgelegten ersten Felder', (type, fields) => {
    window.vaulta = createApi(unlockedState);
    const props = editorProps();
    render(<EntryEditor {...props} />);
    const editor = screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(within(editor).getByLabelText('Typ'), { target: { value: type } });

    expect(shownFields(editor)).toEqual(fields);
    const toggles = sectionToggles(editor);
    // Sonstige opens its own fields at once; a secure note is its own text, without "Notiz".
    expect(toggles.find(([name]) => name === 'Eigene Felder (0)')?.[1]).toBe(
      type === 'custom' ? 'true' : 'false',
    );
    expect(toggles.some(([name]) => name === 'Notiz')).toBe(type !== 'secure-note');
    fireEvent.change(within(editor).getByLabelText('Typ'), { target: { value: 'credential' } });
    expect(within(editor).getByRole('button', { name: 'Eigene Felder (0)' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    // Choosing a type is no input: the editor still closes without asking.
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('öffnet beim Bearbeiten die Abschnitte mit Daten, mehr als zehn eigene Felder erst auf Wunsch', () => {
    window.vaulta = createApi(unlockedState);
    const initial = createEmptyEntry('credential');
    initial.title = 'GitHub';
    initial.note = 'Wiederherstellung über das Büro.';
    initial.customFields = Array.from({ length: 11 }, (_, order) => ({
      ...newCustomField(order),
      label: `Feld ${String(order + 1)}`,
    }));
    render(<EntryEditor {...editorProps()} entryId="entry-1" initial={initial} />);
    const editor = screen.getByRole('dialog', { name: 'Eintrag bearbeiten' });

    expect(within(editor).queryByLabelText('Typ')).toBeNull();
    expect(sectionToggles(editor)).toEqual([
      ['Zwei-Faktor (TOTP)', 'false'],
      ['Tags & Favorit', 'false'],
      ['Notiz', 'true'],
      ['Weitere Angaben', 'false'],
      ['Eigene Felder (11)', 'false'],
      ['Lebenszyklus & Rotation', 'false'],
    ]);
    expect(within(editor).getByLabelText('Notiz')).toHaveValue('Wiederherstellung über das Büro.');
    expect(within(editor).queryByDisplayValue('Feld 1')).toBeNull();

    fireEvent.click(within(editor).getByRole('button', { name: 'Eigene Felder (11)' }));
    expect(within(editor).getAllByLabelText('Bezeichnung')).toHaveLength(11);
  });

  it('nimmt weitere Webseiten in eigenen Feldern auf und speichert nur die ausgefüllten', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<EntryEditor {...editorProps()} />);
    const editor = screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    fireEvent.change(within(editor).getByLabelText('Titel'), { target: { value: 'Konto' } });
    fireEvent.change(within(editor).getByLabelText('Webseite'), {
      target: { value: ' https://a.example ' },
    });
    fireEvent.click(within(editor).getByRole('button', { name: 'Weitere Webseite' }));
    fireEvent.click(within(editor).getByRole('button', { name: 'Weitere Webseite' }));
    fireEvent.change(within(editor).getByLabelText('Webseite 3'), {
      target: { value: 'https://c.example' },
    });
    expect(within(editor).getByLabelText('Webseite 2')).toHaveValue('');
    fireEvent.click(within(editor).getByRole('button', { name: 'Speichern' }));

    await waitFor(() => expect(api.entries.create).toHaveBeenCalledTimes(1));
    const saved = vi.mocked(api.entries.create).mock.calls[0]![0].entry;
    expect(saved.data).toMatchObject({
      type: 'credential',
      value: { websites: ['https://a.example', 'https://c.example'] },
    });
  });

  it('zeigt die Stärke eines eingegebenen Passworts und ein sichtbares Passwort in Festbreitenschrift', () => {
    window.vaulta = createApi(unlockedState);
    render(<EntryEditor {...editorProps()} />);
    const editor = screen.getByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    const password = within(editor).getByLabelText('Passwort');
    expect(within(editor).queryByLabelText(/^Passwortstärke/u)).toBeNull();

    fireEvent.change(password, { target: { value: 'Kurz1' } });
    // A meter, so assistive technology announces the strength (aria-label alone is not allowed
    // on a role-less div).
    expect(within(editor).getByRole('meter', { name: 'Passwortstärke 2 von 4' })).toHaveAttribute(
      'aria-valuenow',
      '2',
    );
    expect(password).not.toHaveClass('secret-value');
    fireEvent.click(within(editor).getAllByRole('button', { name: 'Wert anzeigen' })[0]!);
    expect(password).toHaveAttribute('type', 'text');
    expect(password).toHaveClass('secret-value');
  });

  it('zeigt schon im ersten Bild des neuen Eintrags nichts vom zuvor bearbeiteten', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.getEditModel).mockResolvedValue(githubEditModel());
    window.vaulta = api;
    render(<App />);
    await screen.findByRole('heading', { name: entrySummary.title });
    fireEvent.click(screen.getByTestId('edit-entry-button'));
    const edit = await screen.findByRole('dialog', { name: 'Eintrag bearbeiten' });
    await waitFor(() =>
      expect(within(edit).getByLabelText('Titel')).toHaveValue(entrySummary.title),
    );
    fireEvent.click(within(edit).getByRole('button', { name: 'Abbrechen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // Every value the editor's fields ever held, from the first frame of the next opening on.
    const shown: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.oldValue) shown.push(record.oldValue);
        for (const node of record.addedNodes) {
          if (node instanceof Element) {
            node
              .querySelectorAll('input, textarea')
              .forEach((field) => shown.push((field as HTMLInputElement).value));
          }
        }
      }
    });
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['value'],
      attributeOldValue: true,
    });
    fireEvent.click(screen.getAllByRole('button', { name: 'Neuer Eintrag' })[0]!);
    const created = await screen.findByRole('dialog', { name: 'Neuen Eintrag anlegen' });
    observer.disconnect();

    expect(within(created).getByLabelText('Titel')).toHaveValue('');
    expect(shown).not.toContain(entrySummary.title);
    expect(shown).not.toContain('synthetisch@example.test');
  });
});

describe('Rahmenlose Bildschirme: Fenstersteuerung ohne Arbeitsbereich', () => {
  const expectWindowBar = () => {
    const controls = screen.getByLabelText('Fenstersteuerung');
    expect(controls.closest('.drag-region')).not.toBeNull();
    expect(within(controls).getByRole('button', { name: 'Minimieren' })).toBeInTheDocument();
    expect(
      within(controls).getByRole('button', { name: 'Maximieren oder wiederherstellen' }),
    ).toBeInTheDocument();
    expect(
      within(controls).getByRole('button', { name: 'Kryptris schließen' }),
    ).toBeInTheDocument();
  };

  it('zeigt sie beim Startfehler und meldet ein gescheitertes Schließen', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.system.getState).mockRejectedValue(mainError('Die Profildatei ist gesperrt.'));
    vi.mocked(api.window.close).mockRejectedValue(mainError('Das Fenster antwortet nicht.'));
    window.vaulta = api;
    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Kryptris konnte nicht gestartet werden' }),
    ).toBeInTheDocument();
    expectWindowBar();
    fireEvent.click(screen.getByRole('button', { name: 'Kryptris schließen' }));
    expect(
      (await screen.findByText('Kryptris konnte nicht geschlossen werden')).closest('.toast'),
    ).toHaveTextContent('Das Fenster antwortet nicht.');
  });

  it('zeigt sie, solange Kryptris lädt', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.system.getState).mockReturnValue(new Promise(() => undefined));
    window.vaulta = api;
    render(<App />);

    expect(await screen.findByText('Kryptris wird geladen …')).toBeInTheDocument();
    expectWindowBar();
    fireEvent.click(screen.getByRole('button', { name: 'Minimieren' }));
    await waitFor(() => expect(api.window.minimize).toHaveBeenCalledTimes(1));
  });

  it('zeigt sie ohne Tresor und bietet dort Sperren an', async () => {
    const api = createApi({ ...unlockedState, activeVaultId: null, vaults: [] });
    window.vaulta = api;
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Noch kein Tresor' })).toBeInTheDocument();
    expectWindowBar();
    fireEvent.click(screen.getByRole('button', { name: 'Sperren' }));
    await waitFor(() => expect(api.system.lock).toHaveBeenCalledTimes(1));
  });
});

describe('Titelleiste', () => {
  const searchField = () => screen.getByLabelText('Tresor durchsuchen');

  it('leert die Suche mit Escape, behält den Fokus und lässt den Eintrag offen', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    const panel = await screen.findByLabelText('Details für GitHub');

    const search = searchField();
    expect(search).toHaveAttribute('placeholder', 'Suchen');
    search.focus();
    fireEvent.change(search, { target: { value: 'Git' } });
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'Git' })),
    );

    fireEvent.keyDown(search, { key: 'Escape' });
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(expect.objectContaining({ search: '' })),
    );
    expect(screen.getByLabelText('Details für GitHub')).toBe(panel);

    // The second Escape leaves the empty search for the open row of the list; the entry stays open.
    fireEvent.keyDown(search, { key: 'Escape' });
    const row = within(screen.getByLabelText('Eintragsliste')).getByRole('option', {
      name: /GitHub/u,
    });
    await waitFor(() => expect(row).toHaveFocus());
    expect(screen.getByLabelText('Details für GitHub')).toBe(panel);
  });

  it('leert die Suche mit „Suche leeren“ und lässt den Fokus im Feld', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für GitHub');

    const search = searchField();
    fireEvent.change(search, { target: { value: 'Bank' } });
    fireEvent.click(screen.getByRole('button', { name: 'Suche leeren' }));
    expect(search).toHaveValue('');
    expect(search).toHaveFocus();
  });

  it('zeigt die Tresorauswahl erst ab zwei Tresoren und Einstellungen nur in der Navigation', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für GitHub');

    const titleBar = document.querySelector<HTMLElement>('header.topbar')!;
    expect(within(titleBar).queryByRole('button', { name: 'Aktiven Tresor wählen' })).toBeNull();
    expect(within(titleBar).queryByRole('button', { name: /Einstellungen/u })).toBeNull();
    expect(within(titleBar).getByRole('button', { name: 'Kryptris sperren' })).toBeEnabled();
    await goTo('Einstellungen');
    expect(await screen.findByRole('heading', { name: 'Einstellungen' })).toBeInTheDocument();
  });
});

describe('Sicherheit: eine Seite mit Tabs', () => {
  const DUPLICATES: DuplicateScanDto = {
    activeEntryCount: 2,
    truncated: false,
    candidates: [
      {
        left: {
          vaultId: 'vault-1',
          entryId: 'entry-1',
          updatedAt: '2026-07-14T02:00:00.000Z',
          title: 'Portal links',
          subtitle: 'person@example.invalid',
        },
        right: {
          vaultId: 'vault-1',
          entryId: 'entry-2',
          updatedAt: '2026-07-14T02:00:00.000Z',
          title: 'Portal rechts',
          subtitle: 'person@example.invalid',
        },
        type: 'credential',
        confidence: 'likely',
        reasons: ['title'],
      },
    ],
  };
  const tab = (name: string) =>
    within(screen.getByRole('tablist', { name: 'Sicherheit' })).getByRole('tab', {
      name: new RegExp(`^${name}(,|$)`, 'u'),
    });

  it('behält Prüfergebnisse beim Wechsel zwischen den Tabs', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.quality.scanDuplicates).mockResolvedValue(DUPLICATES);
    window.vaulta = api;
    render(<App />);

    await openSecurity();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sicherheit' }),
    ).toBeInTheDocument();
    expect(tab('Übersicht')).toHaveAttribute('aria-selected', 'true');
    await waitFor(() => expect(api.security.scanCenter).toHaveBeenCalledTimes(1));

    await openSecurity('Dubletten');
    fireEvent.click(await screen.findByRole('button', { name: 'Dubletten prüfen' }));
    expect(await screen.findByText('Portal links')).toBeInTheDocument();
    // The count reaches the tab after the panel has shown the answer.
    await waitFor(() => expect(tab('Dubletten')).toHaveAccessibleName('Dubletten, 1 Treffer'));

    await openSecurity('Bericht');
    expect(tab('Bericht')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText('Portal links')).not.toBeVisible();
    await openSecurity('Übersicht');
    await openSecurity('Dubletten');

    // The check and the overview were each asked once; their answers are still on screen.
    expect(screen.getByText('Portal links')).toBeVisible();
    expect(api.quality.scanDuplicates).toHaveBeenCalledTimes(1);
    expect(api.security.scanCenter).toHaveBeenCalledTimes(1);
  });

  it('nennt im Bericht den Stand im Satz der Seite statt in einem Offline-Hinweis', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    await openSecurity('Bericht');
    expect(
      await screen.findByText(
        `Kennzahlen über alle Tresore, Stand ${formatDate('2026-07-14T02:00:00.000Z')}.`,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Offline bestätigt')).not.toBeInTheDocument();
    // A figure keeps its whole label; there is no icon tile next to it.
    expect(screen.getByText('Im Papierkorb').closest('.metric-card')).not.toBeNull();
    expect(document.querySelector('.metric-card > span')).toBeNull();
  });

  it('führt die Kartenaktionen zu Datenqualität, Backup und Einstellungen', async () => {
    const api = createApi(unlockedState);
    const actions: Partial<Record<SecurityCenterCardId, SecurityCenterAction>> = {
      'data-quality': 'review-data-quality',
      backup: 'open-backups',
      factors: 'open-factor-settings',
      kdf: 'change-master-password',
    };
    vi.mocked(api.security.scanCenter).mockResolvedValue({
      generatedAt: '2026-07-14T02:00:00.000Z',
      score: 60,
      cards: SECURITY_CENTER_CARD_IDS.map((id) => ({
        id,
        severity: actions[id] === undefined ? ('good' as const) : ('warning' as const),
        findingCodes: [],
        count: actions[id] === undefined ? 0 : 1,
        calculatedAt: '2026-07-14T02:00:00.000Z',
        action: actions[id] ?? ('none' as const),
      })),
      entryFindings: [],
      networkUsed: false,
    });
    window.vaulta = api;
    render(<App />);

    await openSecurity();
    fireEvent.click(await screen.findByRole('button', { name: 'Datenqualität öffnen' }));
    expect(tab('Datenqualität')).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Datenqualität prüfen' })).toBeVisible();

    await openSecurity();
    fireEvent.click(await screen.findByRole('button', { name: 'Backups öffnen' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sichern & Exportieren' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('tab', { name: 'Backup' })).toHaveAttribute('aria-selected', 'true');

    await openSecurity();
    const scrolled = scrollIntoViewSpy();
    fireEvent.click(await screen.findByRole('button', { name: 'Faktoren verwalten' }));
    expect(await screen.findByRole('tab', { name: 'Sicherheit' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await waitFor(() =>
      expect(scrolled.mock.contexts).toContain(
        screen.getByRole('region', { name: 'Zugang & Faktoren' }),
      ),
    );

    await openSecurity();
    fireEvent.click(await screen.findByRole('button', { name: 'Master-Passwort ändern' }));
    expect(await screen.findByRole('tab', { name: 'Sicherheit' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });

  it('öffnet die Sicherheit aus „Details anzeigen“ eines Eintrags', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    const panel = await screen.findByLabelText('Details für GitHub');

    fireEvent.click(within(panel).getByRole('button', { name: 'Details anzeigen' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sicherheit' }),
    ).toBeInTheDocument();
    expect(tab('Übersicht')).toHaveAttribute('aria-selected', 'true');
  });

  it('öffnet nach einem Import mit Dubletten den Tab Dubletten', async () => {
    const api = createApi(unlockedState);
    const preview: ImportPreview = {
      token: '00000000-0000-4000-8000-000000000715',
      format: 'chrome-csv',
      sourceName: 'synthetischer-chrome-export.csv',
      candidates: [
        {
          sourceIndex: 0,
          title: 'GitHub',
          username: 'octo',
          website: 'https://github.com',
          type: 'credential',
          duplicateOf: 'entry-1',
          warnings: [],
          selected: true,
        },
      ],
      errors: [],
      detectedColumns: [],
      mapping: null,
    };
    vi.mocked(api.transfer.previewImport).mockResolvedValue(preview);
    vi.mocked(api.transfer.executeImport).mockResolvedValue({
      imported: 1,
      skipped: 0,
      summary: { newEntries: 1, skippedEntries: 0, duplicates: 1, warnings: 0, invalidRows: 0 },
      entryIds: ['entry-imported'],
    });
    window.vaulta = api;
    render(<App />);

    await openTool('Importieren');
    fireEvent.click(screen.getByRole('button', { name: 'Datei auswählen und lokal prüfen' }));
    await screen.findByRole('heading', { name: preview.sourceName });
    fireEvent.click(screen.getByRole('button', { name: 'Auswahl verschlüsselt importieren' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Dubletten prüfen' }));

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sicherheit' }),
    ).toBeInTheDocument();
    expect(tab('Dubletten')).toHaveAttribute('aria-selected', 'true');
  });
});

describe('Sichern & Exportieren: eine Seite mit Tabs', () => {
  it('zeigt Backup, Export und Tresor-Paket als Tabs und behält Eingaben beim Wechsel', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);

    await openTool('Sichern & Exportieren', 'Backup');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Sichern & Exportieren' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Backup jetzt erstellen' })).toBeVisible();

    await openTool('Sichern & Exportieren', 'Export');
    expect(screen.getByRole('tab', { name: 'Export' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('button', { name: 'Exportziel wählen' })).toBeVisible();
    // The package has its own tab now; Export no longer shows it.
    expect(
      screen.queryByRole('heading', { name: 'Einzelnen Tresor als Paket exportieren' }),
    ).toBeNull();

    await openTool('Sichern & Exportieren', 'Tresor-Paket');
    const packageForm = await screen.findByRole('form', {
      name: 'Einzelnen Tresor als Paket exportieren',
    });
    // The first of the two fields; its label goes on with the hint.
    const [password] = within(packageForm).getAllByLabelText(/^Exportpasswort/u);
    fireEvent.change(password!, { target: { value: 'nur-ein-testwert' } });

    // Backup and back: what was typed in the package form is still there.
    fireEvent.click(screen.getByRole('tab', { name: 'Backup' }));
    expect(packageForm).not.toBeVisible();
    fireEvent.click(screen.getByRole('tab', { name: 'Tresor-Paket' }));
    expect(within(packageForm).getAllByLabelText(/^Exportpasswort/u)[0]).toHaveValue(
      'nur-ein-testwert',
    );
  });
});

describe('Werkzeuge', () => {
  it('zeigt auf keiner Werkzeugseite Überzeilen oder Offline-Slogans, die Offline-Zusage nur in der Hilfe', async () => {
    window.vaulta = createApi(unlockedState);
    render(<App />);
    await screen.findByLabelText('Details für GitHub');

    const slogan =
      /offline|ohne verbindung|kein netzwerk|keine daten (werden )?übertragen|welle \d|lokaler vorsorgewert|assistent mit vorschau/iu;
    const pages: [string, () => Promise<void>][] = [
      ['Sicherheit', () => openSecurity('Übersicht')],
      ['Sicherheit', () => openSecurity('Dubletten')],
      ['Sicherheit', () => openSecurity('Datenqualität')],
      ['Sicherheit', () => openSecurity('Bericht')],
      ['Werkzeuge', () => goTo('Werkzeuge')],
      ['Daten importieren', () => openTool('Importieren')],
      ['Sichern & Exportieren', () => openTool('Sichern & Exportieren')],
      ['Aktivitätsprotokoll', () => openTool('Aktivitätsprotokoll')],
      ['Eigene Vorlagen', () => openTool('Eigene Vorlagen')],
      ['Hilfe & Datenschutz', () => openTool('Hilfe & Datenschutz')],
    ];
    for (const [title, open] of pages) {
      await open();
      const heading = await screen.findByRole('heading', { level: 1, name: title });
      const host = heading.closest<HTMLElement>('.tool-host')!;
      expect(host.querySelector('.eyebrow, .tool-view__icon')).toBeNull();
      // Live announcements for screen readers are not page copy.
      const visible = host.cloneNode(true) as HTMLElement;
      visible.querySelectorAll('[aria-live]').forEach((live) => live.remove());
      const text = visible.textContent ?? '';
      if (title === 'Hilfe & Datenschutz') {
        expect(text.match(new RegExp(slogan.source, 'giu'))).toEqual(['Offline']);
      } else {
        expect(text).not.toMatch(slogan);
      }
    }
  });

  it('öffnet ein Werkzeug oben auf seiner Seite, nicht beim Versatz der Werkzeugseite', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für GitHub');

    await goTo('Werkzeuge');
    const page = await screen.findByRole('region', { name: 'Werkzeuge' });
    // jsdom does not scroll: the host records the offsets it is given.
    const host = page.closest<HTMLElement>('.tool-host')!;
    let scrollTop = 0;
    Object.defineProperty(host, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value: number) => {
        scrollTop = value;
      },
    });
    host.scrollTop = 420;

    fireEvent.click(within(page).getByRole('button', { name: 'Aktivitätsprotokoll' }));
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Aktivitätsprotokoll' }),
    ).toBeInTheDocument();
    expect(scrollTop).toBe(0);
  });

  it('zeigt jedes Werkzeug als Karte und öffnet Dialoge über der Seite', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für GitHub');

    await goTo('Werkzeuge');
    const page = await screen.findByRole('region', { name: 'Werkzeuge' });
    expect(
      within(page)
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(['Daten', 'Ordnung', 'Protokoll & Hilfe']);
    expect(
      within(page)
        .getAllByRole('heading', { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual([
      'Importieren',
      'Sichern & Exportieren',
      'Tresore verwalten',
      'Ordner verwalten',
      'Tags verwalten',
      'Gespeicherte Ansichten',
      'Eigene Vorlagen',
      'Aktivitätsprotokoll',
      'Hilfe & Datenschutz',
      'Über Kryptris',
    ]);
    const navigation = document.querySelector<HTMLElement>('aside.sidebar')!;
    expect(within(navigation).getByRole('button', { name: 'Werkzeuge' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    // A dialog opens over the page; closing it leaves the page where it was.
    const tags = within(page).getByRole('button', { name: 'Tags verwalten' });
    tags.focus();
    fireEvent.click(tags);
    await screen.findByRole('dialog', { name: 'Tags verwalten' });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.getByRole('region', { name: 'Werkzeuge' })).toBe(page);
    await waitFor(() => expect(tags).toHaveFocus());

    fireEvent.click(
      within(page).getByRole('button', { name: 'Hilfe & Datenschutz: Tastenkürzel' }),
    );
    expect(await screen.findByRole('dialog', { name: 'Tastenkürzel' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // A tool page keeps Werkzeuge marked in the navigation.
    fireEvent.click(within(page).getByRole('button', { name: 'Importieren' }));
    expect(await screen.findByRole('heading', { name: 'Daten importieren' })).toBeInTheDocument();
    expect(within(navigation).getByRole('button', { name: 'Werkzeuge' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

describe('Seitenleiste', () => {
  const bank: Folder = {
    id: 'folder-bank',
    name: 'Bank',
    color: '#25d2c8',
    createdAt: '2026-07-14T02:00:00.000Z',
  };
  const navigation = () => document.querySelector<HTMLElement>('aside.sidebar')!;

  it('zeigt oben vier Bereiche, Ordner eingeklappt und unten Werkzeuge, Einstellungen und Sperre', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.vaults.listFolders).mockResolvedValue([bank]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für GitHub');

    const items = within(navigation())
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? button.textContent);
    expect(items).toEqual([
      'Alle Einträge',
      'Favoriten',
      'Sicherheit',
      'Papierkorb',
      'Ordner',
      'Ordner anlegen',
      'Ordner verwalten',
      'Werkzeuge',
      'Einstellungen',
      expect.stringMatching(/^Jetzt sperren\. Automatische Sperre in 0\d:\d\d$/u),
    ]);
    expect(within(navigation()).getByRole('button', { name: 'Ordner' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    expect(within(navigation()).getByText(/^Sperrt in \d:\d\d$/u)).toBeInTheDocument();
    expect(within(navigation()).getByRole('button', { name: 'Alle Einträge' })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });

  it('zeigt mit einem Ordner nur dessen Einträge, ohne weitere Filter', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.vaults.listFolders).mockResolvedValue([bank]);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für GitHub');
    await setTypes('Zugangsdaten');

    fireEvent.click(within(navigation()).getByRole('button', { name: 'Ordner' }));
    const row = await within(navigation()).findByRole('button', { name: 'Bank' });
    fireEvent.click(row);

    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ view: 'all', folderId: bank.id, types: [], tags: [] }),
      ),
    );
    expect(row).toHaveAttribute('aria-current', 'page');
    expect(within(navigation()).getByRole('button', { name: 'Alle Einträge' })).not.toHaveAttribute(
      'aria-current',
    );
    expect(screen.getByRole('button', { name: /^Ansicht: Bank/u })).toBeInTheDocument();

    fireEvent.click(within(navigation()).getByRole('button', { name: 'Alle Einträge' }));
    await waitFor(() =>
      expect(api.entries.list).toHaveBeenLastCalledWith(
        expect.objectContaining({ folderId: null }),
      ),
    );
    expect(row).not.toHaveAttribute('aria-current');
  });

  it('öffnet die Ordnerverwaltung mit „+“ gleich mit dem Formular für einen neuen Ordner', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für GitHub');

    fireEvent.click(within(navigation()).getByRole('button', { name: 'Ordner anlegen' }));
    const dialog = await screen.findByRole('dialog', { name: 'Ordner verwalten' });
    expect(within(dialog).getByLabelText('Ordnername')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    fireEvent.click(within(navigation()).getByRole('button', { name: 'Ordner verwalten' }));
    const manager = await screen.findByRole('dialog', { name: 'Ordner verwalten' });
    expect(within(manager).queryByLabelText('Ordnername')).toBeNull();
  });

  it('markiert Sicherheit auf jedem ihrer Tabs und warnt in der letzten Minute vor der Sperre', async () => {
    const api = createApi({
      ...unlockedState,
      autoLockAt: new Date(Date.now() + 45_000).toISOString(),
    });
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Details für GitHub');

    for (const tab of ['Dubletten', 'Datenqualität', 'Bericht'] as const) {
      await openSecurity(tab);
      expect(within(navigation()).getByRole('button', { name: 'Sicherheit' })).toHaveAttribute(
        'aria-current',
        'page',
      );
    }
    const lock = within(navigation()).getByRole('button', { name: /^Jetzt sperren/u });
    expect(lock).toHaveClass('auto-lock--soon');
    fireEvent.click(lock);
    await waitFor(() => expect(api.system.lock).toHaveBeenCalledTimes(1));
  });
});
