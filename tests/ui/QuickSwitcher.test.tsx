// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- mocks answer like main (async); vi.mocked(api.group.method) reads mocks, not methods. */
/**
 * Schnellzugriff (Strg+K): finds entries through main's list search, drops stale answers, hands
 * values on only through entries.copy and ends with the session.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../src/renderer/App';
import {
  QuickSwitcher,
  SWITCHER_SEARCH_DEBOUNCE_MS,
} from '../../src/renderer/components/QuickSwitcher';
import type { VaultaApi } from '../../src/shared/ipc';
import type { EntryListQuery, EntrySummary } from '../../src/shared/models';
import { createApi, deferred, entrySummary, main, unlockedState } from './helpers/api';
import { runCommand } from './helpers/navigation';

const switcherQuery = (search: string, view: 'all' | 'recent' = 'all'): EntryListQuery => ({
  vaultId: 'vault-1',
  view,
  search,
  types: [],
  tags: [],
  folderId: null,
  security: [],
  smartView: null,
});

/** The calls the switcher made: plain queries, as the list itself never sends them with text. */
const searchCalls = (api: VaultaApi) =>
  vi
    .mocked(api.entries.list)
    .mock.calls.map(([query]) => query)
    .filter((query) => query.search !== '');

async function openSwitcher(): Promise<{ dialog: HTMLElement; input: HTMLElement }> {
  fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
  const dialog = await screen.findByRole('dialog', { name: 'Schnellzugriff' });
  const input = within(dialog).getByRole('combobox');
  await waitFor(() => expect(input).toHaveFocus());
  return { dialog, input };
}

async function startApp(api: VaultaApi = createApi(unlockedState)): Promise<VaultaApi> {
  window.vaulta = api;
  render(<App />);
  await screen.findByLabelText('Details für GitHub');
  return api;
}

beforeEach(() => {
  vi.stubGlobal('crypto', { randomUUID: () => 'generated-id' });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Schnellzugriff', () => {
  it('findet Einträge über die Listensuche von Main und zeigt nur Titel und Untertitel', async () => {
    const api = await startApp();
    const { dialog, input } = await openSwitcher();

    fireEvent.change(input, { target: { value: 'gith' } });
    const option = await within(dialog).findByRole('option', { name: 'GitHub lauri@example.de' });

    expect(searchCalls(api)).toEqual([switcherQuery('gith')]);
    expect(within(option).getByText('GitHub')).toBeInTheDocument();
    expect(within(option).getByText('lauri@example.de')).toBeInTheDocument();
    expect(option).toHaveAttribute('aria-selected', 'true');
    expect(within(dialog).getByRole('group', { name: 'Einträge' })).toContainElement(option);
    expect(within(dialog).queryByText('nicht-protokolliertes-geheimnis')).toBeNull();
    expect(api.entries.reveal).not.toHaveBeenCalled();
  });

  it('fragt Main höchstens einmal je zur Ruhe gekommener Eingabe', async () => {
    const api = await startApp();
    const { dialog, input } = await openSwitcher();
    vi.useFakeTimers();

    for (const text of ['g', 'gi', 'git', 'gith']) {
      fireEvent.change(input, { target: { value: text } });
      await act(async () => {
        vi.advanceTimersByTime(SWITCHER_SEARCH_DEBOUNCE_MS - 1);
      });
    }
    expect(searchCalls(api)).toEqual([]);

    await act(async () => {
      vi.advanceTimersByTime(1);
    });
    expect(searchCalls(api)).toEqual([switcherQuery('gith')]);
    vi.useRealTimers();
    expect(
      await within(dialog).findByRole('option', { name: 'GitHub lauri@example.de' }),
    ).toBeInTheDocument();
    expect(searchCalls(api)).toHaveLength(1);
  });

  it('verwirft die verspätete Antwort einer früheren Eingabe', async () => {
    const api = createApi(unlockedState);
    const older = deferred<EntrySummary[]>();
    const newer = deferred<EntrySummary[]>();
    vi.mocked(api.entries.list).mockImplementation((query) => {
      if (query.search === 'alt') return older.promise;
      if (query.search === 'neu') return newer.promise;
      return Promise.resolve([entrySummary]);
    });
    await startApp(api);
    const { dialog, input } = await openSwitcher();

    fireEvent.change(input, { target: { value: 'alt' } });
    await waitFor(() => expect(searchCalls(api)).toEqual([switcherQuery('alt')]));
    fireEvent.change(input, { target: { value: 'neu' } });
    await waitFor(() => expect(searchCalls(api)).toHaveLength(2));

    await act(async () => {
      newer.resolve([{ ...entrySummary, id: 'entry-neu', title: 'Aktuelles Ergebnis' }]);
      await newer.promise;
    });
    expect(
      await within(dialog).findByRole('option', { name: 'Aktuelles Ergebnis lauri@example.de' }),
    ).toBeInTheDocument();

    await act(async () => {
      older.resolve([{ ...entrySummary, id: 'entry-alt', title: 'Veraltetes Ergebnis' }]);
      await older.promise;
    });
    expect(within(dialog).queryByText('Veraltetes Ergebnis')).toBeNull();
    expect(within(dialog).getByText('Aktuelles Ergebnis')).toBeInTheDocument();
  });

  it('kopiert mit Strg+C das Passwort und mit Strg+B den Benutzernamen nur über entries.copy', async () => {
    const api = await startApp();
    let { dialog, input } = await openSwitcher();
    fireEvent.change(input, { target: { value: 'gith' } });
    await within(dialog).findByRole('option', { name: 'GitHub lauri@example.de' });
    expect(within(dialog).getByText('Passwort kopieren')).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'c', ctrlKey: true });

    await waitFor(() =>
      expect(api.entries.copy).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        entryId: 'entry-1',
        fieldPath: 'data.password',
      }),
    );
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Schnellzugriff' })).toBeNull(),
    );
    expect(await screen.findByText('Passwort kopiert')).toBeInTheDocument();

    ({ dialog, input } = await openSwitcher());
    fireEvent.change(input, { target: { value: 'gith' } });
    await within(dialog).findByRole('option', { name: 'GitHub lauri@example.de' });
    fireEvent.keyDown(input, { key: 'b', ctrlKey: true });

    await waitFor(() =>
      expect(api.entries.copy).toHaveBeenLastCalledWith({
        vaultId: 'vault-1',
        entryId: 'entry-1',
        fieldPath: 'data.username',
      }),
    );
    expect(api.entries.copy).toHaveBeenCalledTimes(2);
    expect(api.entries.reveal).not.toHaveBeenCalled();
  });

  it('bietet das Kopieren nur für Zugangsdaten an', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      query.search === 'notiz'
        ? [{ ...entrySummary, id: 'note-1', type: 'secure-note', title: 'Notiz', subtitle: '' }]
        : [entrySummary],
    );
    await startApp(api);
    const { dialog, input } = await openSwitcher();
    fireEvent.change(input, { target: { value: 'notiz' } });
    await within(dialog).findByRole('option', { name: 'Notiz' });

    fireEvent.keyDown(input, { key: 'c', ctrlKey: true });
    fireEvent.keyDown(input, { key: 'b', ctrlKey: true });

    expect(within(dialog).queryByText('Passwort kopieren')).toBeNull();
    expect(api.entries.copy).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Schnellzugriff' })).toBeInTheDocument();
  });

  it('öffnet einen Eintrag mit Enter', async () => {
    const api = createApi(unlockedState);
    const bank = { ...entrySummary, id: 'entry-2', title: 'Bank', subtitle: 'konto@example.de' };
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      query.search === 'bank' ? [bank] : [entrySummary, bank],
    );
    await startApp(api);
    const { dialog, input } = await openSwitcher();
    fireEvent.change(input, { target: { value: 'bank' } });
    await within(dialog).findByRole('option', { name: 'Bank konto@example.de' });

    fireEvent.keyDown(input, { key: 'Enter' });

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Schnellzugriff' })).toBeNull(),
    );
    await waitFor(() =>
      expect(api.entries.getDetail).toHaveBeenCalledWith({
        vaultId: 'vault-1',
        entryId: 'entry-2',
      }),
    );
  });

  it('zeigt ohne Eingabe die zuletzt verwendeten Einträge und häufige Befehle', async () => {
    const api = createApi(unlockedState);
    const recent = Array.from({ length: 7 }, (_value, index) => ({
      ...entrySummary,
      id: `recent-${index}`,
      title: `Zuletzt ${index}`,
    }));
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      query.view === 'recent' ? recent : [entrySummary],
    );
    await startApp(api);
    const { dialog } = await openSwitcher();

    const recentGroup = await within(dialog).findByRole('group', { name: 'Zuletzt verwendet' });
    expect(within(recentGroup).getAllByRole('option')).toHaveLength(5);
    expect(api.entries.list).toHaveBeenCalledWith(switcherQuery('', 'recent'));
    const commands = within(dialog).getByRole('group', { name: 'Befehle' });
    expect(within(commands).getByRole('option', { name: 'Neuer Eintrag' })).toBeInTheDocument();
    expect(within(commands).getByText('Strg+N')).toBeInTheDocument();
    expect(within(commands).getByRole('option', { name: 'Kryptris sperren' })).toBeInTheDocument();
  });

  it('zeigt mit > nur Befehle und fragt Main nicht nach Einträgen', async () => {
    const api = await startApp();
    const { dialog, input } = await openSwitcher();
    vi.useFakeTimers();

    fireEvent.change(input, { target: { value: '>sich' } });
    await act(async () => {
      vi.advanceTimersByTime(SWITCHER_SEARCH_DEBOUNCE_MS * 2);
    });

    const commands = within(dialog).getByRole('group', { name: 'Befehle' });
    expect(within(commands).getByRole('option', { name: 'Sicherheit' })).toBeInTheDocument();
    expect(within(dialog).getAllByRole('group')).toHaveLength(1);
    expect(searchCalls(api)).toEqual([]);
  });

  it('ordnet Treffer in Einträge, Befehle, Ordner, Tags und Gespeicherte Ansichten', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.vaults.listFolders).mockResolvedValue([
      { id: 'folder-bank', name: 'Bank', color: '#25d2c8', createdAt: '2026-07-14T02:00:00.000Z' },
    ]);
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      query.search === 'bank'
        ? [{ ...entrySummary, id: 'entry-2', title: 'Bank', subtitle: '' }]
        : [entrySummary],
    );
    await startApp(api);
    const { dialog, input } = await openSwitcher();

    fireEvent.change(input, { target: { value: 'bank' } });
    await within(dialog).findByRole('group', { name: 'Einträge' });

    expect(
      within(dialog)
        .getAllByRole('group')
        .map((group) => group.getAttribute('aria-label')),
    ).toEqual(['Einträge', 'Ordner']);
    expect(within(dialog).getByRole('option', { name: 'Ordner: Bank' })).toBeInTheDocument();
  });

  it('blendet im Fokusmodus den Untertitel aus', async () => {
    const api = await startApp(
      createApi({
        ...unlockedState,
        settings: { ...unlockedState.settings!, focusMode: true },
      }),
    );
    const { dialog, input } = await openSwitcher();

    fireEvent.change(input, { target: { value: 'gith' } });

    expect(await within(dialog).findByRole('option', { name: 'GitHub' })).toBeInTheDocument();
    expect(within(dialog).queryByText('lauri@example.de')).toBeNull();
    expect(searchCalls(api)).toEqual([switcherQuery('gith')]);
  });

  it('schaltet mit Strg+K um und schließt mit Esc', async () => {
    await startApp();
    await openSwitcher();
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Schnellzugriff' })).toBeNull(),
    );

    const { input } = await openSwitcher();
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Schnellzugriff' })).toBeNull(),
    );
  });

  it('leert die Zwischenablage und öffnet das Fehlerprotokoll über Befehle', async () => {
    const api = await startApp();

    await runCommand('Zwischenablage jetzt leeren');
    await waitFor(() => expect(api.system.clearClipboard).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Zwischenablage geleert')).toBeInTheDocument();

    await runCommand('Fehlerprotokoll öffnen');
    await waitFor(() => expect(api.system.openErrorLog).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Ordner geöffnet')).toBeInTheDocument();
  });

  it('schließt sich bei der Sperre', async () => {
    const api = await startApp();
    await openSwitcher();

    act(() => main(api).emit('onLocked'));

    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Schnellzugriff' })).toBeNull(),
    );
  });

  it('meldet die Sperre selbst und verwirft eine noch laufende Antwort', async () => {
    const api = createApi(unlockedState);
    const pending = deferred<EntrySummary[]>();
    vi.mocked(api.entries.list).mockImplementation(async (query) =>
      query.search === 'gith' ? pending.promise : [],
    );
    window.vaulta = api;
    const onClose = vi.fn();
    // The host keeps it open, so that a late answer would still be shown.
    render(
      <QuickSwitcher
        open
        vaultId="vault-1"
        focusMode={false}
        commands={[]}
        notify={vi.fn()}
        onOpenEntry={vi.fn()}
        onClose={onClose}
      />,
    );
    const dialog = await screen.findByRole('dialog', { name: 'Schnellzugriff' });
    fireEvent.change(within(dialog).getByRole('combobox'), { target: { value: 'gith' } });
    await waitFor(() => expect(searchCalls(api)).toEqual([switcherQuery('gith')]));

    act(() => main(api).emit('onLocked'));
    await act(async () => {
      pending.resolve([entrySummary]);
      await pending.promise;
    });

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(within(dialog).queryByRole('option')).toBeNull();
    expect(within(dialog).queryByText('GitHub')).toBeNull();
  });
});
