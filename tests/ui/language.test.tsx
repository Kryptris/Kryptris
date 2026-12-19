// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- mocks answer like main (async); vi.mocked(api.group.method) reads mocks, not methods. */
/** ADR 0013: the language of the interface, with LANGUAGE_CHOICE_AVAILABLE mocked on and off. */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../src/renderer/App';
import { AuditView, BackupView } from '../../src/renderer/components/BackupAuditViews';
import { TemplatesView } from '../../src/renderer/components/ReportsTemplatesViews';
import { SettingsView } from '../../src/renderer/components/SettingsView';
import { applyLanguage } from '../../src/renderer/i18n';
import type * as FeaturesModule from '../../src/shared/features.generated';
import { catalogue, getLanguage } from '../../src/shared/i18n';
import type { AppState } from '../../src/shared/models';
import { createApi, deferred, mainError, unlockedState } from './helpers/api';

const features = vi.hoisted(() => ({ languageChoice: true }));
vi.mock('../../src/shared/features.generated', async (importOriginal) => {
  const actual = await importOriginal<typeof FeaturesModule>();
  return {
    ...actual,
    // A getter: the mocked module is evaluated once, the cases switch the flag.
    get LANGUAGE_CHOICE_AVAILABLE() {
      return features.languageChoice;
    },
  };
});

const PICKER = 'Sprache / Language';
const setupState: AppState = {
  ...unlockedState,
  hasProfile: false,
  locked: true,
  activeVaultId: null,
  vaults: [],
  settings: null,
  autoLockAt: null,
};
const lockedState: AppState = { ...setupState, hasProfile: true };

beforeEach(() => {
  features.languageChoice = true;
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  document.documentElement.lang = 'de';
});

/** The vault-name field of the setup screen, whose label follows the language as well. */
function vaultNameField(): Promise<HTMLInputElement> {
  return screen.findByRole<HTMLInputElement>('textbox', {
    name: /^(?:Name des ersten Tresors|Name of the first vault)$/u,
  });
}

describe('Sprache beim Start', () => {
  it('fragt die Sprache vor dem Zustand ab und setzt sie für die ganze Seite', async () => {
    const api = createApi(setupState);
    const order: string[] = [];
    vi.mocked(api.system.getLanguage).mockImplementation(async () => {
      order.push('getLanguage');
      return 'en';
    });
    vi.mocked(api.system.getState).mockImplementation(async () => {
      order.push('getState');
      return setupState;
    });
    window.vaulta = api;

    render(<App />);

    expect(await vaultNameField()).toHaveValue('Private');
    expect(order).toEqual(['getLanguage', 'getState']);
    expect(document.documentElement.lang).toBe('en');
    expect(getLanguage()).toBe('en');
    expect(screen.getByRole('combobox', { name: PICKER })).toHaveValue('en');
  });

  it('zeigt einen Startfehler und das Laden schon in der gewählten Sprache', async () => {
    const api = createApi(setupState);
    vi.mocked(api.system.getLanguage).mockResolvedValue('en');
    const failure = deferred<AppState>();
    vi.mocked(api.system.getState).mockReturnValue(failure.promise);
    window.vaulta = api;

    render(<App />);

    expect(await screen.findByText('Loading Kryptris …')).toBeInTheDocument();
    await act(async () => {
      failure.reject(mainError('The profile file is locked.', 'Close other programs.'));
      await Promise.resolve();
    });
    expect(
      await screen.findByRole('heading', { name: 'Kryptris could not be started' }),
    ).toBeInTheDocument();
    expect(screen.getByText('What you can do: Close other programs.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
    expect(screen.getByLabelText('Window controls')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close Kryptris' })).toBeInTheDocument();
  });

  it('bleibt deutsch, wenn Main die Sprache nicht nennen kann', async () => {
    const api = createApi(setupState);
    vi.mocked(api.system.getLanguage).mockRejectedValue(mainError('Kaputt.'));
    window.vaulta = api;

    render(<App />);

    expect(await vaultNameField()).toHaveValue('Privat');
    expect(document.documentElement.lang).toBe('de');
    expect(api.system.getState).toHaveBeenCalled();
  });

  it('fragt bei ausgeschaltetem Schalter nicht und zeigt keine Auswahl', async () => {
    features.languageChoice = false;
    const api = createApi(setupState);
    window.vaulta = api;

    render(<App />);

    expect(await vaultNameField()).toHaveValue('Privat');
    expect(api.system.getLanguage).not.toHaveBeenCalled();
    expect(screen.queryByRole('combobox', { name: PICKER })).not.toBeInTheDocument();
  });
});

describe('Sprachauswahl auf dem ersten Bildschirm', () => {
  it('nennt jede Sprache in ihr selbst und schaltet nach dem Speichern um', async () => {
    const api = createApi(setupState);
    window.vaulta = api;
    render(<App />);
    const picker = await screen.findByRole('combobox', { name: PICKER });
    expect(
      within(picker)
        .getAllByRole('option')
        .map((option) => [option.textContent, option.getAttribute('lang')]),
    ).toEqual([
      ['Deutsch', 'de'],
      ['English', 'en'],
    ]);
    expect(await vaultNameField()).toHaveValue('Privat');

    fireEvent.change(picker, { target: { value: 'en' } });

    await waitFor(() => expect(document.documentElement.lang).toBe('en'));
    expect(api.system.setLanguage).toHaveBeenCalledExactlyOnceWith({ language: 'en' });
    expect(await vaultNameField()).toHaveValue('Private');
    expect(picker).toHaveValue('en');
  });

  it('lässt einen selbst eingegebenen Tresornamen beim Umschalten stehen', async () => {
    const api = createApi(setupState);
    window.vaulta = api;
    render(<App />);
    const field = await vaultNameField();
    fireEvent.change(field, { target: { value: 'Familie' } });

    fireEvent.change(screen.getByRole('combobox', { name: PICKER }), { target: { value: 'en' } });

    await waitFor(() => expect(document.documentElement.lang).toBe('en'));
    expect(field).toHaveValue('Familie');
  });

  it('wartet auf Main und bleibt bei einem Fehler in der alten Sprache', async () => {
    const api = createApi(setupState);
    const reply = deferred<AppState>();
    vi.mocked(api.system.setLanguage).mockReturnValueOnce(reply.promise);
    window.vaulta = api;
    render(<App />);
    const picker = await screen.findByRole('combobox', { name: PICKER });

    picker.focus();
    fireEvent.change(picker, { target: { value: 'en' } });
    // Busy, but enabled: a disabled select would lose the keyboard focus in Chromium.
    await waitFor(() => expect(picker).toHaveAttribute('aria-busy', 'true'));
    expect(picker).toBeEnabled();
    expect(picker).toHaveFocus();
    expect(document.documentElement.lang).toBe('de');
    // A second change while main saves is ignored, and the select shows the language again.
    fireEvent.change(picker, { target: { value: 'en' } });
    expect(api.system.setLanguage).toHaveBeenCalledOnce();
    expect(picker).toHaveValue('de');
    reply.reject(
      mainError(
        'Die Sprache konnte nicht gespeichert werden.',
        'Prüfe, ob Kryptris in seinen Datenordner schreiben darf, und versuche es erneut.',
      ),
    );

    expect(await screen.findByText('Sprache nicht geändert')).toBeInTheDocument();
    expect(screen.getByText('Die Sprache konnte nicht gespeichert werden.')).toBeInTheDocument();
    expect(picker).toHaveAttribute('aria-busy', 'false');
    expect(picker).toHaveFocus();
    expect(picker).toHaveValue('de');
    expect(getLanguage()).toBe('de');
    expect(await vaultNameField()).toHaveValue('Privat');
  });

  it('folgt Main, wenn der Wechsel gespeichert ist, die Antwort aber scheitert', async () => {
    const api = createApi(setupState);
    // Main stored and switched; only building the state for the answer failed.
    vi.mocked(api.system.setLanguage).mockRejectedValueOnce(mainError('Zustand nicht lesbar.'));
    vi.mocked(api.system.getLanguage).mockResolvedValueOnce('de').mockResolvedValueOnce('en');
    window.vaulta = api;
    render(<App />);
    const picker = await screen.findByRole('combobox', { name: PICKER });

    fireEvent.change(picker, { target: { value: 'en' } });

    await waitFor(() => expect(getLanguage()).toBe('en'));
    expect(picker).toHaveValue('en');
    expect(document.documentElement.lang).toBe('en');
    expect(await vaultNameField()).toHaveValue('Private');
    expect(screen.queryByText('Sprache nicht geändert')).not.toBeInTheDocument();
  });

  it('steht auch auf dem Sperrbildschirm', async () => {
    const api = createApi(lockedState);
    window.vaulta = api;
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Willkommen zurück' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: PICKER }), { target: { value: 'en' } });

    await waitFor(() => expect(getLanguage()).toBe('en'));
    expect(api.system.setLanguage).toHaveBeenCalledExactlyOnceWith({ language: 'en' });
  });
});

describe('Eigene Prüfungen des ersten Bildschirms beim Umschalten', () => {
  it('zeigt die Prüfung des Master-Passworts nach dem Wechsel in der neuen Sprache', async () => {
    window.vaulta = createApi(setupState);
    render(<App />);
    await vaultNameField();
    fireEvent.change(screen.getByLabelText('Master-Passwort'), { target: { value: 'kurz' } });
    fireEvent.change(screen.getByLabelText('Master-Passwort wiederholen'), {
      target: { value: 'kurz' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Profil sicher einrichten' }));
    expect(
      await screen.findByText('Verwende mindestens 12 Zeichen für dein Master-Passwort.'),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: PICKER }), { target: { value: 'en' } });

    expect(
      await screen.findByText('Use at least 12 characters for your master password.'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Verwende mindestens/u)).not.toBeInTheDocument();
  });

  it('zeigt die Prüfung der neuen Passwörter beim Wiederherstellungsschlüssel in der neuen Sprache', async () => {
    window.vaulta = createApi(lockedState);
    render(<App />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Wiederherstellungsschlüssel verwenden' }),
    );
    fireEvent.change(screen.getByLabelText('Wiederherstellungsschlüssel'), {
      target: { value: 'ABCD-EFGH' },
    });
    fireEvent.change(screen.getByLabelText('Neues Master-Passwort'), {
      target: { value: 'ein langes Passwort eins' },
    });
    fireEvent.change(screen.getByLabelText('Neues Master-Passwort wiederholen'), {
      target: { value: 'ein langes Passwort zwei' },
    });
    fireEvent.click(
      screen.getByRole('button', { name: 'Wiederherstellen und neues Passwort setzen' }),
    );
    expect(
      await screen.findByText('Die neuen Passwörter stimmen nicht überein.'),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: PICKER }), { target: { value: 'en' } });

    expect(await screen.findByText('The new passwords do not match.')).toBeInTheDocument();
    expect(screen.queryByText(/stimmen nicht überein/u)).not.toBeInTheDocument();
  });
});

describe('Sprache in den Einstellungen', () => {
  function renderAdvanced() {
    const api = createApi(unlockedState);
    window.vaulta = api;
    const onStateChange = vi.fn();
    render(
      <SettingsView
        state={unlockedState}
        notify={vi.fn()}
        onRefreshState={vi.fn(async () => undefined)}
        onSettingsSaved={vi.fn()}
        onStateChange={onStateChange}
        initialTab="advanced"
      />,
    );
    return { api, onStateChange };
  }

  it('steht unter „Erweitert“ direkt nach dem Fehlerprotokoll und schaltet sofort um', async () => {
    const { api, onStateChange } = renderAdvanced();
    const headings = screen.getAllByRole('heading', { level: 2 }).map((node) => node.textContent);
    expect(headings.slice(0, 2)).toEqual(['Fehlerprotokoll', 'Sprache']);
    expect(
      screen.getByText(
        'Die Datumsauswahl und andere eingebaute Steuerelemente wechseln erst beim nächsten Start von Kryptris.',
      ),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByRole('combobox', { name: PICKER }), { target: { value: 'en' } });

    const heading = await screen.findByRole('heading', { name: 'Language' });
    expect(
      screen.getByText(
        'The date picker and other built-in controls switch the next time Kryptris starts.',
      ),
    ).toBeInTheDocument();
    const section = heading.closest('section');
    if (section === null) throw new Error('Der Abschnitt „Sprache“ fehlt.');
    // The note appears after the switch, so it is already in English.
    expect(within(section).getByRole('status')).toHaveTextContent('Saved');
    expect(api.system.setLanguage).toHaveBeenCalledExactlyOnceWith({ language: 'en' });
    expect(onStateChange).toHaveBeenCalledExactlyOnceWith(unlockedState);
    expect(document.documentElement.lang).toBe('en');
  });

  it('zeigt einen Fehler am Abschnitt und lässt die Sprache stehen', async () => {
    const { api, onStateChange } = renderAdvanced();
    vi.mocked(api.system.setLanguage).mockRejectedValueOnce(
      mainError('Die Sprache konnte nicht gespeichert werden.'),
    );
    const picker = screen.getByRole('combobox', { name: PICKER });

    fireEvent.change(picker, { target: { value: 'en' } });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Die Sprache konnte nicht gespeichert werden.',
    );
    expect(picker).toHaveAccessibleDescription('Die Sprache konnte nicht gespeichert werden.');
    expect(picker).toHaveValue('de');
    expect(onStateChange).not.toHaveBeenCalled();
    expect(getLanguage()).toBe('de');
  });

  it('fehlt bei ausgeschaltetem Schalter', () => {
    features.languageChoice = false;
    renderAdvanced();
    expect(screen.getByRole('heading', { name: 'Fehlerprotokoll' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Sprache' })).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: PICKER })).not.toBeInTheDocument();
  });
});

describe('Daten nach einem Sprachwechsel', () => {
  it('holt Liste und Übersicht neu, weil Main ihre Texte in der Sprache schreibt', async () => {
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    expect(await screen.findByLabelText('Tresor durchsuchen')).toBeInTheDocument();
    await waitFor(() => expect(api.entries.list).toHaveBeenCalled());
    const lists = vi.mocked(api.entries.list).mock.calls.length;
    const folders = vi.mocked(api.vaults.listFolders).mock.calls.length;

    act(() => applyLanguage('en'));

    await waitFor(() => expect(api.entries.list).toHaveBeenCalledTimes(lists + 1));
    // Folders are the user's own names: nothing to ask for again.
    expect(api.vaults.listFolders).toHaveBeenCalledTimes(folders);
  });
});

describe('Angezeigte Zustände nach einem Sprachwechsel', () => {
  const en = catalogue('en');

  it('zeigt Live-Meldung und Fehler des Backup-Status in der neuen Sprache', async () => {
    const api = createApi(unlockedState);
    // A library error, not main's: the view shows its own fallback text.
    vi.mocked(api.backup.getHealth).mockRejectedValueOnce(new Error('library text'));
    window.vaulta = api;
    render(
      <BackupView
        state={unlockedState}
        notify={vi.fn()}
        onStateChange={vi.fn()}
        onOpenSettings={vi.fn()}
      />,
    );
    expect(
      await screen.findByText('Prüfe das Backup-Ziel und versuche es erneut.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Backup-Status konnte nicht aktualisiert werden.', { selector: '.sr-only' }),
    ).toBeInTheDocument();

    act(() => applyLanguage('en'));

    expect(screen.getByText(en.backup.health.failedLive, { selector: '.sr-only' })).toBeVisible();
    expect(screen.getByText(en.backup.checkDestination)).toBeInTheDocument();
    expect(screen.queryByText(/Backup-Status|Backup-Ziel/u)).not.toBeInTheDocument();
  });

  it('zeigt den Ladefehler des Aktivitätsprotokolls in der neuen Sprache', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.audit.list).mockRejectedValueOnce(new Error('library text'));
    window.vaulta = api;
    render(<AuditView notify={vi.fn()} />);
    expect(
      await screen.findByText('Die Aktion konnte nicht abgeschlossen werden.'),
    ).toBeInTheDocument();

    act(() => applyLanguage('en'));

    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
    expect(screen.queryByText(/nicht abgeschlossen/u)).not.toBeInTheDocument();
  });

  it('zeigt den Ladefehler der Vorlagen in der neuen Sprache', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.templates.list).mockRejectedValueOnce(new Error('library text'));
    window.vaulta = api;
    render(<TemplatesView notify={vi.fn()} onUseTemplate={vi.fn()} />);
    expect(
      await screen.findByText('Die Aktion konnte nicht abgeschlossen werden.'),
    ).toBeInTheDocument();

    act(() => applyLanguage('en'));

    expect(screen.getByText(en.errors.generic)).toBeInTheDocument();
    expect(screen.queryByText(/nicht abgeschlossen/u)).not.toBeInTheDocument();
  });
});
