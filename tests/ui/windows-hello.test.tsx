// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- mocks answer like main (async); vi.mocked(api.group.method) reads mocks, not methods. */
/** Stage 7-4: Windows Hello in the lock screen and the factor settings (ADR 0011). */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../src/renderer/App';
import { SettingsView } from '../../src/renderer/components/SettingsView';
import type * as FeaturesModule from '../../src/shared/features.generated';
import type {
  AppState,
  FactorStatus,
  UnlockResult,
  WindowsHelloStatus,
} from '../../src/shared/models';
import { createApi, deferred, main, mainError, unlockedState } from './helpers/api';

const features = vi.hoisted(() => ({ windowsHello: true }));
vi.mock('../../src/shared/features.generated', async (importOriginal) => {
  const actual = await importOriginal<typeof FeaturesModule>();
  return {
    ...actual,
    // A getter: the mocked module is evaluated once, the cases switch the flag.
    get WINDOWS_HELLO_AVAILABLE() {
      return features.windowsHello;
    },
  };
});

const browser = vi.hoisted(() => ({
  startAuthentication: vi.fn<(input: { optionsJSON: unknown }) => Promise<unknown>>(),
  startRegistration: vi.fn(),
}));
vi.mock('@simplewebauthn/browser', () => browser);

const HELLO_BUTTON = 'Mit Windows Hello entsperren';
const TOGGLE = 'Schnell entsperren mit Windows Hello';
const PENDING_ID = '3b2e9d4c-1a7f-4e6b-9c8d-5f4e3a2b1c0d';
const CHALLENGE_ID = '7c1f3c55-4f0e-4d43-9a0b-2b0f6c1a9e10';
const PIN_TEXT =
  'Wichtig: Windows Hello erlaubt immer auch deine Windows-PIN – wer sie kennt und an diesem PC in deinem Windows-Konto angemeldet ist, kann Kryptris entsperren, sofern weder Authenticator-Code noch Sicherheitsschlüssel eingerichtet sind.';
const REACH_TEXT =
  'Wer die Schnellentsperrung einmal erfolgreich nutzt, kann alle Daten dieses Profils lesen – auch Backups. Ein späterer Passwortwechsel macht das nicht rückgängig.';

const enrolled: WindowsHelloStatus = {
  supported: true,
  enrolled: true,
  validUntil: '2099-01-08T10:00:00.000Z',
  paused: 'none',
};

function lockedWith(windowsHello: WindowsHelloStatus | undefined): AppState {
  const factorStatus: FactorStatus = { ...unlockedState.factorStatus };
  if (windowsHello !== undefined) factorStatus.windowsHello = windowsHello;
  return { ...unlockedState, locked: true, factorStatus };
}

beforeEach(() => {
  features.windowsHello = true;
  browser.startAuthentication.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Windows Hello auf dem Sperrbildschirm', () => {
  it('entsperrt mit einer Hello-Geste und schickt bei einem Doppelklick nur eine Anfrage', async () => {
    const api = createApi(lockedWith(enrolled));
    let answer: (value: { status: 'unlocked' }) => void = () => undefined;
    vi.mocked(api.auth.unlockWithWindowsHello).mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(lockedWith(enrolled))
      .mockResolvedValue(unlockedState);
    window.vaulta = api;
    render(<App />);

    const button = await screen.findByRole('button', { name: HELLO_BUTTON });
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole('heading', { name: HELLO_BUTTON })).toBeVisible();
    expect(
      screen.getByText(
        'Bestätige die Abfrage von Windows Hello mit Gesicht, Fingerabdruck oder deiner Windows-PIN. Einen eingerichteten Authenticator-Code oder Sicherheitsschlüssel fragt Kryptris danach weiter ab.',
      ),
    ).toBeVisible();
    answer({ status: 'unlocked' });

    expect(await screen.findByLabelText('Tresor durchsuchen')).toBeInTheDocument();
    expect(api.auth.unlockWithWindowsHello).toHaveBeenCalledTimes(1);
    expect(api.auth.unlock).not.toHaveBeenCalled();
  });

  it('fragt nach Windows Hello den TOTP-Code im offenen Codeschritt ab', async () => {
    const api = createApi(lockedWith(enrolled));
    vi.mocked(api.auth.unlockWithWindowsHello).mockResolvedValue({
      status: 'totp-required',
      pendingId: PENDING_ID,
    });
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(lockedWith(enrolled))
      .mockResolvedValue(unlockedState);
    window.vaulta = api;
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: HELLO_BUTTON }));
    const code = await screen.findByLabelText('6- oder 8-stelliger TOTP-Code');
    fireEvent.change(code, { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Code bestätigen' }));

    expect(await screen.findByLabelText('Tresor durchsuchen')).toBeInTheDocument();
    expect(api.auth.completeTotp).toHaveBeenCalledWith({
      pendingId: PENDING_ID,
      totpCode: '123456',
    });
    expect(api.auth.unlock).not.toHaveBeenCalled();
  });

  it('verlangt nach Windows Hello den registrierten Sicherheitsschlüssel', async () => {
    const api = createApi(lockedWith(enrolled));
    vi.mocked(api.auth.unlockWithWindowsHello).mockResolvedValue({
      status: 'security-key-required',
      challengeId: CHALLENGE_ID,
      securityKeyOptions: {
        options: { challenge: 'Y2hhbGxlbmdl', allowCredentials: [] },
        prfSalt: 'BwcH',
      },
    });
    browser.startAuthentication.mockResolvedValue({
      id: 'Y3JlZGVudGlhbA',
      rawId: 'Y3JlZGVudGlhbA',
      type: 'public-key',
      response: { clientDataJSON: 'e30', authenticatorData: 'AAAA', signature: 'c2ln' },
      clientExtensionResults: {},
    });
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(lockedWith(enrolled))
      .mockResolvedValue(unlockedState);
    window.vaulta = api;
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: HELLO_BUTTON }));

    expect(await screen.findByLabelText('Tresor durchsuchen')).toBeInTheDocument();
    expect(browser.startAuthentication).toHaveBeenCalledTimes(1);
    expect(api.auth.completeSecurityKey).toHaveBeenCalledWith(
      expect.objectContaining({ challengeId: CHALLENGE_ID }),
    );
  });

  it('zeigt Mains Ablehnung, aktualisiert den Zustand und führt zurück zum Passwort', async () => {
    const paused = { ...enrolled, paused: 'too-many-attempts' as const };
    const api = createApi(lockedWith(enrolled));
    vi.mocked(api.auth.unlockWithWindowsHello).mockRejectedValue(
      mainError('Windows Hello wurde abgebrochen.', null, 'CANCELLED'),
    );
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(lockedWith(enrolled))
      .mockResolvedValue(lockedWith(paused));
    window.vaulta = api;
    render(<App />);

    fireEvent.click(await screen.findByRole('button', { name: HELLO_BUTTON }));

    expect(await screen.findByText('Windows Hello wurde abgebrochen.')).toBeVisible();
    // The refreshed state says the pause; a new try is not offered.
    const pause =
      'Windows Hello pausiert nach 5 Versuchen ohne Erfolg. Entsperre Kryptris einmal mit dem Master-Passwort.';
    expect(await screen.findByText(pause)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Mit Master-Passwort entsperren' }));
    expect(await screen.findByLabelText('Master-Passwort')).toHaveValue('');
    expect(screen.getByRole('button', { name: HELLO_BUTTON })).toBeDisabled();
    expect(screen.getByRole('button', { name: HELLO_BUTTON })).toHaveAccessibleDescription(pause);
  });

  it('sagt die Pause nach 7 Tagen, bevor eine Abfrage einen Versuch zählt', async () => {
    const api = createApi(lockedWith({ ...enrolled, paused: 'expired' }));
    window.vaulta = api;
    render(<App />);

    const button = await screen.findByRole('button', { name: HELLO_BUTTON });
    expect(button).toBeDisabled();
    expect(
      screen.getByText(
        'Windows Hello pausiert, weil Kryptris seit 7 Tagen nicht mit dem Master-Passwort entsperrt wurde. Entsperre Kryptris einmal mit dem Master-Passwort.',
      ),
    ).toBeVisible();
    fireEvent.click(button);
    expect(api.auth.unlockWithWindowsHello).not.toHaveBeenCalled();
  });

  it('lässt nach einer beendeten Remotesitzung neu fragen; Main lehnt eine laufende ab', async () => {
    const text = 'Über Remotedesktop ist die Entsperrung mit Windows Hello nicht möglich.';
    const remote = lockedWith({ ...enrolled, paused: 'remote-session' });
    const api = createApi(remote);
    vi.mocked(api.auth.unlockWithWindowsHello).mockRejectedValueOnce(
      mainError(text, null, 'CONFLICT'),
    );
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(remote)
      .mockResolvedValueOnce(remote)
      .mockResolvedValue(unlockedState);
    window.vaulta = api;
    render(<App />);

    // Main refuses a running remote session before counting an attempt: the click is free.
    const button = await screen.findByRole('button', { name: HELLO_BUTTON });
    expect(button).toBeEnabled();
    expect(button).toHaveAccessibleDescription(text);
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toHaveTextContent(text);
    fireEvent.click(await screen.findByRole('button', { name: 'Erneut versuchen' }));
    expect(await screen.findByLabelText('Tresor durchsuchen')).toBeInTheDocument();
    expect(api.auth.unlockWithWindowsHello).toHaveBeenCalledTimes(2);
  });

  it('fragt Main beim Zurückkehren ins Fenster, ob Windows Hello jetzt geht', async () => {
    const unavailable = { ...enrolled, supported: false };
    const api = createApi(lockedWith(unavailable));
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(lockedWith(unavailable))
      .mockResolvedValue(lockedWith(enrolled));
    window.vaulta = api;
    render(<App />);

    expect(await screen.findByRole('button', { name: HELLO_BUTTON })).toBeDisabled();
    fireEvent.focus(window);
    await waitFor(() => expect(screen.getByRole('button', { name: HELLO_BUTTON })).toBeEnabled());
  });

  it('führt den Fokus nach Abfrage und Abbruch zur nächsten Schaltfläche', async () => {
    const paused = { ...enrolled, paused: 'too-many-attempts' as const };
    const api = createApi(lockedWith(enrolled));
    const prompt = deferred<UnlockResult>();
    vi.mocked(api.auth.unlockWithWindowsHello)
      .mockImplementationOnce(() => prompt.promise)
      .mockRejectedValueOnce(mainError('Windows Hello wurde abgebrochen.', null, 'CANCELLED'));
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(lockedWith(enrolled))
      .mockResolvedValueOnce(lockedWith(enrolled))
      .mockResolvedValue(lockedWith(paused));
    window.vaulta = api;
    render(<App />);

    const button = await screen.findByRole('button', { name: HELLO_BUTTON });
    button.focus();
    fireEvent.click(button);
    // While Windows asks, the focus stays in the new stage instead of falling to the page.
    await waitFor(() => expect(document.activeElement).not.toBe(document.body));
    prompt.reject(mainError('Windows Hello wurde abgebrochen.', null, 'CANCELLED'));
    const retry = await screen.findByRole('button', { name: 'Erneut versuchen' });
    await waitFor(() => expect(retry).toHaveFocus());

    // After the fifth attempt only the master password helps; the focus goes there.
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Mit Master-Passwort entsperren' })).toHaveFocus(),
    );
    expect(retry).toBeDisabled();
  });

  it('bietet Windows Hello nur mit Einrichtung und eingeschaltetem Schalter an', async () => {
    window.vaulta = createApi(lockedWith({ ...enrolled, enrolled: false, validUntil: null }));
    const { unmount } = render(<App />);
    await screen.findByLabelText('Master-Passwort');
    expect(screen.queryByRole('button', { name: HELLO_BUTTON })).toBeNull();
    unmount();

    features.windowsHello = false;
    const api = createApi(lockedWith(enrolled));
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Master-Passwort');
    expect(screen.queryByRole('button', { name: HELLO_BUTTON })).toBeNull();
    expect(api.auth.unlockWithWindowsHello).not.toHaveBeenCalled();
  });
});

describe('Windows Hello endet in der entsperrten Sitzung', () => {
  const ENDED_TEXT =
    'Windows Hello entsperrt Kryptris auf diesem PC nicht mehr. Du kannst es in den Einstellungen unter „Zugang & Faktoren“ neu einrichten.';

  function unlockedWith(windowsHello: WindowsHelloStatus): AppState {
    return { ...lockedWith(windowsHello), locked: false };
  }

  it('sagt es einmal, wenn Main eine beendete Einrichtung schickt, gleich aus welcher Ansicht', async () => {
    const api = createApi(unlockedWith(enrolled));
    const push = (state: AppState) => act(() => main(api).emit('onStateChanged', state));
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Tresor durchsuchen');
    expect(screen.queryByText(ENDED_TEXT)).toBeNull();

    // A TOTP set up elsewhere ended it: main pushes the state, twice for good measure.
    const ended = unlockedWith({ ...enrolled, enrolled: false, validUntil: null });
    push(ended);
    push({ ...ended });
    expect(await screen.findByText(ENDED_TEXT)).toBeVisible();
    expect(screen.getAllByText('Windows Hello ausgeschaltet')).toHaveLength(1);
  });

  it('schweigt beim Sperren und beim Entsperren', async () => {
    const api = createApi(unlockedWith(enrolled));
    const push = (state: AppState) => act(() => main(api).emit('onStateChanged', state));
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Tresor durchsuchen');

    // Locked, then unlocked with the master password, which ended a stale enrolment.
    push(lockedWith(enrolled));
    await screen.findByLabelText('Master-Passwort');
    push(unlockedWith({ ...enrolled, enrolled: false, validUntil: null }));
    await screen.findByLabelText('Tresor durchsuchen');
    expect(screen.queryByText(ENDED_TEXT)).toBeNull();
  });
});

describe('Windows Hello in den Einstellungen', () => {
  function renderSettings(windowsHello: WindowsHelloStatus | undefined) {
    const state = lockedWith(windowsHello);
    const unlocked = { ...state, locked: false };
    const api = createApi(unlocked);
    vi.mocked(api.factors.status).mockResolvedValue(unlocked.factorStatus);
    window.vaulta = api;
    const notify = vi.fn();
    render(
      <SettingsView
        state={unlocked}
        notify={notify}
        onRefreshState={vi.fn(async () => undefined)}
        onSettingsSaved={vi.fn()}
      />,
    );
    return { api, notify };
  }

  it('richtet Windows Hello mit dem Master-Passwort ein und sendet es nur einmal', async () => {
    const { api, notify } = renderSettings({ ...enrolled, enrolled: false, validUntil: null });
    let answer: () => void = () => undefined;
    vi.mocked(api.factors.enableWindowsHello).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
    );

    const toggle = screen.getByRole('checkbox', { name: TOGGLE });
    expect(toggle).not.toBeChecked();
    expect(screen.getByText(new RegExp(PIN_TEXT, 'u'))).toBeVisible();
    fireEvent.click(toggle);

    const dialog = await screen.findByRole('dialog', { name: 'Windows Hello einrichten' });
    expect(within(dialog).getByText(new RegExp(REACH_TEXT, 'u'))).toBeVisible();
    const submit = within(dialog).getByRole('button', { name: 'Windows Hello einrichten' });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'sehr-langes-master-passwort' },
    });
    const form = submit.closest('form') as HTMLFormElement;
    fireEvent.submit(form);
    fireEvent.submit(form);
    answer();

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith('success', 'Windows Hello eingerichtet'),
    );
    expect(api.factors.enableWindowsHello).toHaveBeenCalledTimes(1);
    expect(api.factors.enableWindowsHello).toHaveBeenCalledWith({
      masterPassword: 'sehr-langes-master-passwort',
    });
    expect(screen.queryByRole('dialog', { name: 'Windows Hello einrichten' })).toBeNull();
  });

  it('zeigt Mains Ablehnung der Einrichtung im Dialog', async () => {
    const { api } = renderSettings({ ...enrolled, enrolled: false, validUntil: null });
    const text =
      'Windows Hello ist auf diesem Gerät nicht nachweisbar an einen Sicherheitschip (TPM) gebunden und wird deshalb nicht unterstützt.';
    vi.mocked(api.factors.enableWindowsHello).mockRejectedValue(mainError(text, null, 'CONFLICT'));
    fireEvent.click(screen.getByRole('checkbox', { name: TOGGLE }));
    const dialog = await screen.findByRole('dialog', { name: 'Windows Hello einrichten' });
    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'sehr-langes-master-passwort' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Windows Hello einrichten' }));
    expect(await within(dialog).findByText(text)).toBeVisible();
  });

  it('schaltet Windows Hello ohne Master-Passwort aus, auch bei einem zweiten Klick nur einmal', async () => {
    const { api, notify } = renderSettings(enrolled);
    let answer: () => void = () => undefined;
    vi.mocked(api.factors.disableWindowsHello).mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          answer = resolve;
        }),
    );
    const toggle = screen.getByRole('checkbox', { name: TOGGLE });
    expect(toggle).toBeChecked();
    expect(screen.getByText(/Windows Hello gilt bis/u)).toBeVisible();
    fireEvent.click(toggle);
    expect(await screen.findByText('Windows Hello wird ausgeschaltet …')).toBeVisible();
    expect(toggle).toBeDisabled();
    fireEvent.click(toggle);
    answer();

    await waitFor(() => expect(api.factors.status).toHaveBeenCalled());
    // The App says "Windows Hello ausgeschaltet", for this and every other way it ends.
    expect(notify).not.toHaveBeenCalledWith('error', expect.anything(), expect.anything());
    expect(api.factors.disableWindowsHello).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('zeigt Windows Hello nach einem Passwortwechsel als ausgeschaltet', async () => {
    const { api } = renderSettings(enrolled);
    const ended = { ...enrolled, enrolled: false, validUntil: null };
    vi.mocked(api.factors.status).mockResolvedValue({
      ...unlockedState.factorStatus,
      windowsHello: ended,
    });
    expect(screen.getByRole('checkbox', { name: TOGGLE })).toBeChecked();
    fireEvent.click(screen.getByRole('button', { name: 'Passwort ändern' }));
    const dialog = await screen.findByRole('dialog', { name: 'Master-Passwort ändern' });
    for (const [label, value] of [
      ['Aktuelles Master-Passwort', 'altes-langes-master-passwort'],
      ['Neues Master-Passwort', 'neues-langes-master-passwort'],
      ['Neues Passwort wiederholen', 'neues-langes-master-passwort'],
    ] as const)
      fireEvent.change(within(dialog).getByLabelText(label), { target: { value } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Passwort ändern' }));

    await waitFor(() => expect(screen.getByRole('checkbox', { name: TOGGLE })).not.toBeChecked());
    expect(api.auth.changeMasterPassword).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/Windows Hello gilt bis/u)).toBeNull();
  });

  it('übernimmt den Faktorstatus, den Main nach einer Änderung schickt', () => {
    const state = { ...lockedWith(enrolled), locked: false };
    window.vaulta = createApi(state);
    const props = {
      notify: vi.fn(),
      onRefreshState: vi.fn(async () => undefined),
      onSettingsSaved: vi.fn(),
    };
    const { rerender } = render(<SettingsView state={state} {...props} />);
    expect(screen.getByRole('checkbox', { name: TOGGLE })).toBeChecked();
    const ended = { ...enrolled, enrolled: false, validUntil: null };
    rerender(
      <SettingsView
        state={{ ...state, factorStatus: { ...state.factorStatus, windowsHello: ended } }}
        {...props}
      />,
    );
    expect(screen.getByRole('checkbox', { name: TOGGLE })).not.toBeChecked();
  });

  it('sperrt den Schalter, solange Windows Hello auf diesem PC fehlt', () => {
    renderSettings({ supported: false, enrolled: false, validUntil: null, paused: 'none' });
    expect(screen.getByRole('checkbox', { name: TOGGLE })).toBeDisabled();
    expect(
      screen.getByText(
        'Windows Hello ist auf diesem PC nicht verfügbar. Prüfe in den Windows-Einstellungen unter „Konten“ > „Anmeldeoptionen“, ob es für dein Windows-Konto eingerichtet ist.',
      ),
    ).toBeVisible();
  });

  it('zeigt keinen Abschnitt bei ausgeschaltetem Schalter oder ohne Status', () => {
    features.windowsHello = false;
    renderSettings(enrolled);
    expect(screen.queryByRole('checkbox', { name: TOGGLE })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Windows Hello' })).toBeNull();
    cleanup();

    features.windowsHello = true;
    renderSettings(undefined);
    expect(screen.queryByRole('checkbox', { name: TOGGLE })).toBeNull();
  });
});
