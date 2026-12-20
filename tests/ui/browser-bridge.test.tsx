// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- mocks answer like main (async); vi.mocked(api.group.method) reads mocks, not methods. */
/** Step 8: the setting, the pairing dialog and „Verbundene Browser“ (ADR 0012). */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../src/renderer/App';
import { BrowserPairingDialog } from '../../src/renderer/components/BrowserPairingDialog';
import { SettingsView } from '../../src/renderer/components/SettingsView';
import type * as FeaturesModule from '../../src/shared/features.generated';
import type { BrowserBridgeStatusDto } from '../../src/shared/models';
import { DISABLED_BROWSER_BRIDGE, createApi, main, mainError, unlockedState } from './helpers/api';

const features = vi.hoisted(() => ({ browserBridge: true }));
vi.mock('../../src/shared/features.generated', async (importOriginal) => {
  const actual = await importOriginal<typeof FeaturesModule>();
  return {
    ...actual,
    // A getter: the mocked module is evaluated once, the cases switch the flag.
    get BROWSER_BRIDGE_AVAILABLE() {
      return features.browserBridge;
    },
  };
});

const TITLE = 'Browser-Anbindung (Chrome und Edge)';
const TOGGLE = 'Browser-Anbindung';
const REQUEST_ID = '6f1d2c3b-4a5e-4f60-8b7a-9c8d7e6f5a4b';
const PAIRING_ID = 'AAECAwQFBgcICQoLDA0ODw';
const OTHER_PAIRING_ID = 'EBESExQVFhcYGRobHB0eHw';

const enabled: BrowserBridgeStatusDto = {
  ...DISABLED_BROWSER_BRIDGE,
  enabled: true,
  listening: true,
  registration: 'registered',
};

beforeEach(() => {
  features.browserBridge = true;
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

function renderSettings(status: BrowserBridgeStatusDto = DISABLED_BROWSER_BRIDGE) {
  const api = createApi(unlockedState);
  vi.mocked(api.browser.status).mockResolvedValue(status);
  window.vaulta = api;
  const notify = vi.fn();
  render(
    <SettingsView
      state={unlockedState}
      notify={notify}
      onRefreshState={vi.fn(async () => undefined)}
      onSettingsSaved={vi.fn()}
    />,
  );
  return { api, notify };
}

describe('Einstellung „Browser-Anbindung (Chrome und Edge)“', () => {
  it('fehlt, solange der Build die Browser-Anbindung nicht erlaubt', async () => {
    features.browserBridge = false;
    const { api } = renderSettings();
    expect(await screen.findByRole('heading', { name: 'Zugang & Faktoren' })).toBeVisible();
    expect(screen.queryByText(TITLE)).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: TOGGLE })).not.toBeInTheDocument();
    expect(api.browser.status).not.toHaveBeenCalled();
    expect(api.events.onBrowserBridgeChanged).not.toHaveBeenCalled();
  });

  it('erklärt die Funktion und zeigt sie ausgeschaltet', async () => {
    renderSettings();
    expect(await screen.findByRole('heading', { name: TITLE })).toBeVisible();
    expect(screen.getByText(/Kryptris baut dafür keine Netzwerkverbindung auf/u)).toBeVisible();
    const toggle = await screen.findByRole('checkbox', { name: TOGGLE });
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeEnabled();
    expect(screen.queryByRole('heading', { name: 'Verbundene Browser' })).not.toBeInTheDocument();
  });

  it('nennt in der ZIP-Version den Grund und lässt den Schalter aus', async () => {
    renderSettings({
      ...DISABLED_BROWSER_BRIDGE,
      registration: 'unavailable',
      blocker: 'not-installed',
    });
    const toggle = await screen.findByRole('checkbox', { name: TOGGLE });
    expect(toggle).toBeDisabled();
    expect(toggle).toHaveAccessibleDescription(/^Nur in der installierten Version/u);
  });

  it('verlangt zum Einschalten das Master-Passwort und zeigt ein falsches im Dialog', async () => {
    const { api, notify } = renderSettings();
    vi.mocked(api.browser.setEnabled)
      .mockRejectedValueOnce(mainError('Das Master-Passwort ist falsch.', null, 'AUTH_FAILED'))
      .mockResolvedValueOnce(enabled);
    fireEvent.click(await screen.findByRole('checkbox', { name: TOGGLE }));
    const dialog = await screen.findByRole('dialog', { name: 'Browser-Anbindung einschalten?' });
    expect(api.browser.setEnabled).not.toHaveBeenCalled();
    expect(dialog).toHaveTextContent('Das schwächt den Schutz');

    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'falsch' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Einschalten' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Das Master-Passwort ist falsch.',
    );
    expect(screen.getByRole('checkbox', { name: TOGGLE })).not.toBeChecked();

    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'richtig' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Einschalten' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.browser.setEnabled).toHaveBeenLastCalledWith({
      enabled: true,
      masterPassword: 'richtig',
    });
    expect(screen.getByRole('checkbox', { name: TOGGLE })).toBeChecked();
    expect(notify).toHaveBeenCalledWith('success', 'Browser-Anbindung eingeschaltet');
    expect(screen.getByText(/Ausschalten trennt alle verbundenen Browser/u)).toBeVisible();
  });

  it('schaltet ohne Passwort aus', async () => {
    const { api } = renderSettings(enabled);
    fireEvent.click(await screen.findByRole('checkbox', { name: TOGGLE }));
    await waitFor(() => expect(api.browser.setEnabled).toHaveBeenCalledWith({ enabled: false }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('checkbox', { name: TOGGLE })).not.toBeChecked());
  });

  it('warnt vor Einträgen eines anderen Kryptris und ersetzt sie nur nach Bestätigung', async () => {
    const { api, notify } = renderSettings({ ...enabled, registration: 'stale' });
    expect(
      await screen.findByText('Chrome und Edge sind mit einem anderen Kryptris verbunden'),
    ).toBeVisible();
    expect(api.browser.confirmReregistration).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Prüfen' }));
    let dialog = await screen.findByRole('dialog', {
      name: 'Browser-Anbindung auf diese Installation umstellen?',
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abbrechen' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(api.browser.confirmReregistration).not.toHaveBeenCalled();

    vi.mocked(api.browser.confirmReregistration).mockResolvedValueOnce(enabled);
    fireEvent.click(screen.getByRole('button', { name: 'Prüfen' }));
    dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Umstellen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.browser.confirmReregistration).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(
      'success',
      'Chrome und Edge sind jetzt mit dieser Installation verbunden.',
    );
    expect(
      screen.queryByText('Chrome und Edge sind mit einem anderen Kryptris verbunden'),
    ).not.toBeInTheDocument();
  });

  it('listet verbundene Browser und die Übergaben seit dem Entsperren', async () => {
    const status: BrowserBridgeStatusDto = {
      ...enabled,
      pairings: [
        {
          pairingId: PAIRING_ID,
          browserName: 'Chrome privat',
          createdAt: '2026-12-18T10:00:00.000Z',
          paused: false,
          lastUsedAt: '2026-12-18T11:00:00.000Z',
        },
        {
          pairingId: OTHER_PAIRING_ID,
          browserName: 'Edge Arbeit',
          createdAt: '2026-12-17T10:00:00.000Z',
          paused: true,
          lastUsedAt: null,
        },
      ],
      handovers: [
        {
          at: '2026-12-18T11:00:00.000Z',
          pairingId: PAIRING_ID,
          browserName: 'Chrome privat',
          host: 'login.example.invalid',
        },
      ],
    };
    const { api, notify } = renderSettings(status);
    const list = await screen.findByRole('list', { name: 'Verbundene Browser' });
    const [chrome, edge] = within(list).getAllByRole('listitem');
    expect(chrome).toHaveTextContent('Chrome privat');
    expect(chrome).not.toHaveTextContent('Pausiert');
    expect(
      within(chrome as HTMLElement).queryByRole('button', { name: /wieder aktivieren/u }),
    ).not.toBeInTheDocument();
    expect(edge).toHaveTextContent('Pausiert');
    expect(edge).toHaveTextContent(/mehr Anfragen gestellt hat als erlaubt/u);
    const handovers = screen.getByRole('list', { name: 'Letzte Übergaben' });
    expect(handovers).toHaveTextContent('Chrome privat · login.example.invalid');
    expect(screen.getByText(/nur im Arbeitsspeicher/u)).toBeVisible();

    vi.mocked(api.browser.resume).mockResolvedValueOnce({
      ...status,
      pairings: status.pairings.map((pairing) => ({ ...pairing, paused: false })),
    });
    fireEvent.click(screen.getByRole('button', { name: 'Edge Arbeit wieder aktivieren' }));
    await waitFor(() =>
      expect(api.browser.resume).toHaveBeenCalledWith({ pairingId: OTHER_PAIRING_ID }),
    );
    expect(notify).toHaveBeenCalledWith('success', 'Edge Arbeit wieder aktiviert.');
    await waitFor(() => expect(screen.queryByText('Pausiert')).not.toBeInTheDocument());

    vi.mocked(api.browser.revoke).mockResolvedValueOnce({ ...enabled });
    fireEvent.click(screen.getByRole('button', { name: 'Chrome privat trennen' }));
    await waitFor(() => expect(api.browser.revoke).toHaveBeenCalledWith({ pairingId: PAIRING_ID }));
    expect(await screen.findByText('Noch kein Browser verbunden.')).toBeVisible();
    expect(screen.getByText('Seit dem Entsperren keine Übergabe.')).toBeVisible();
  });

  it('liest den Status neu, wenn Main eine Änderung meldet', async () => {
    const { api } = renderSettings(enabled);
    expect(await screen.findByText('Noch kein Browser verbunden.')).toBeVisible();
    vi.mocked(api.browser.status).mockResolvedValueOnce({
      ...enabled,
      pairings: [
        {
          pairingId: PAIRING_ID,
          browserName: 'Chrome',
          createdAt: '2026-12-18T10:00:00.000Z',
          paused: false,
          lastUsedAt: null,
        },
      ],
    });
    act(() => main(api).emit('onBrowserBridgeChanged'));
    expect(await screen.findByRole('button', { name: 'Chrome trennen' })).toBeVisible();
  });
});

describe('Dialog „Browser-Erweiterung verbinden?“', () => {
  function renderDialog() {
    const api = createApi(unlockedState);
    window.vaulta = api;
    const notify = vi.fn();
    render(<BrowserPairingDialog notify={notify} />);
    return { api, notify };
  }

  async function subscribed(api: ReturnType<typeof createApi>) {
    await waitFor(() => expect(api.events.onBrowserPairingRequest).toHaveBeenCalled());
    // The status read of the mount has answered, so it cannot replace the request below.
    await waitFor(() => expect(api.browser.status).toHaveBeenCalled());
    await act(async () => undefined);
  }

  async function openRequest(api: ReturnType<typeof createApi>, faked = false) {
    await subscribed(api);
    if (faked) vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    act(() => {
      main(api).emit('onBrowserPairingRequest', {
        requestId: REQUEST_ID,
        code: '482913',
        entered: false,
      });
    });
    return screen.getByRole('dialog', { name: 'Browser-Erweiterung verbinden?' });
  }

  /** Main shows the same request again once the extension has sent the code back. */
  function codeEntered(api: ReturnType<typeof createApi>) {
    act(() => {
      main(api).emit('onBrowserPairingRequest', {
        requestId: REQUEST_ID,
        code: '482913',
        entered: true,
      });
    });
  }

  it('zeigt Code und Namensfeld, hat keinen Standardknopf, wartet auf den Code und 1,5 s', async () => {
    const { api, notify } = renderDialog();
    const dialog = await openRequest(api, true);
    expect(dialog).toHaveTextContent('482913');
    expect(dialog).toHaveTextContent('Gib diesen Code in der Kryptris-Erweiterung ein:');
    const name = within(dialog).getByLabelText('Name dieses Browsers');
    expect(name).toHaveFocus();
    // No form and no submit button: nothing confirms by itself.
    expect(dialog.querySelector('form')).toBeNull();
    expect(dialog.querySelector('button[type="submit"]')).toBeNull();
    const connect = within(dialog).getByRole('button', { name: 'Verbinden' });
    expect(connect).toBeDisabled();
    const enterFirst =
      '„Verbinden“ ist möglich, sobald du den Code in der Erweiterung eingegeben und dort auf „Bestätigen“ geklickt hast.';
    expect(within(dialog).getByText(enterFirst)).toBeVisible();

    fireEvent.change(name, { target: { value: 'Chrome privat' } });
    // Enter and Space in the first 1.5 s do nothing, wherever the focus is.
    for (const key of ['Enter', ' ']) {
      expect(fireEvent.keyDown(name, { key })).toBe(false);
      expect(
        fireEvent.keyDown(within(dialog).getByRole('button', { name: 'Ablehnen' }), { key }),
      ).toBe(false);
    }
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(connect).toBeDisabled();
    // The code arrives: same dialog, same name, and the 1.5 s keep running.
    codeEntered(api);
    expect(screen.getByRole('dialog', { name: 'Browser-Erweiterung verbinden?' })).toBe(dialog);
    expect(name).toHaveValue('Chrome privat');
    expect(within(dialog).queryByText(enterFirst)).not.toBeInTheDocument();
    expect(within(dialog).getByText('„Verbinden“ ist in einem Moment möglich.')).toBeVisible();
    act(() => {
      vi.advanceTimersByTime(499);
    });
    expect(connect).toBeDisabled();
    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(connect).toBeEnabled();
    vi.useRealTimers();
    // Enter in the name field still connects nothing: there is no default button.
    expect(fireEvent.keyDown(name, { key: 'Enter' })).toBe(true);
    expect(api.browser.answerPairing).not.toHaveBeenCalled();

    fireEvent.click(connect);
    await waitFor(() =>
      expect(api.browser.answerPairing).toHaveBeenCalledWith({
        requestId: REQUEST_ID,
        accept: true,
        browserName: 'Chrome privat',
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(notify).toHaveBeenCalledWith('success', 'Browser verbunden.');
  });

  it('lehnt mit „Ablehnen“ und mit Escape ab', async () => {
    const { api, notify } = renderDialog();
    let dialog = await openRequest(api);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ablehnen' }));
    await waitFor(() =>
      expect(api.browser.answerPairing).toHaveBeenCalledWith({
        requestId: REQUEST_ID,
        accept: false,
      }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(notify).toHaveBeenCalledWith('info', 'Verbindung abgelehnt.');

    dialog = await openRequest(api);
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(api.browser.answerPairing).toHaveBeenCalledTimes(2));
    expect(api.browser.answerPairing).toHaveBeenLastCalledWith({
      requestId: REQUEST_ID,
      accept: false,
    });
  });

  it('schließt, wenn Main die Anfrage beendet, und meldet eine schon beendete', async () => {
    const { api, notify } = renderDialog();
    await openRequest(api);
    act(() => main(api).emit('onBrowserPairingRequest', null));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const dialog = await openRequest(api);
    vi.mocked(api.browser.answerPairing).mockRejectedValueOnce(
      mainError('Diese Anfrage zum Verbinden ist nicht mehr offen.', null, 'NOT_FOUND'),
    );
    fireEvent.click(within(dialog).getByRole('button', { name: 'Ablehnen' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(notify).toHaveBeenCalledWith(
      'info',
      'Diese Anfrage zum Verbinden ist nicht mehr offen.',
    );
  });

  it('zeigt eine Anfrage, die schon vor dem Laden der Seite offen war', async () => {
    const api = createApi(unlockedState);
    vi.mocked(api.browser.status).mockResolvedValue({
      ...enabled,
      pairingRequest: { requestId: REQUEST_ID, code: '135790', entered: false },
    });
    window.vaulta = api;
    render(<BrowserPairingDialog notify={vi.fn()} />);
    expect(
      await screen.findByRole('dialog', { name: 'Browser-Erweiterung verbinden?' }),
    ).toHaveTextContent('135790');
  });

  it('gibt es in der App nur, wenn der Build die Browser-Anbindung erlaubt', async () => {
    features.browserBridge = false;
    const api = createApi(unlockedState);
    window.vaulta = api;
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Navigation öffnen' })).toBeVisible();
    expect(api.events.onBrowserPairingRequest).not.toHaveBeenCalled();
    expect(api.browser.status).not.toHaveBeenCalled();
  });
});
