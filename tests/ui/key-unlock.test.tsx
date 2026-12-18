// @vitest-environment jsdom
/* eslint-disable @typescript-eslint/require-await, @typescript-eslint/unbound-method -- mocks answer like main (async); vi.mocked(api.group.method) reads mocks, not methods. */
/** Stage 7-2: direct unlock with a security key in the lock screen and the factor settings. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { App } from '../../src/renderer/App';
import { SettingsView } from '../../src/renderer/components/SettingsView';
import type * as FeaturesModule from '../../src/shared/features.generated';
import type { AppState, FactorStatus } from '../../src/shared/models';
import { createApi, mainError, unlockedState } from './helpers/api';

const features = vi.hoisted(() => ({ keyUnlock: true }));
vi.mock('../../src/shared/features.generated', async (importOriginal) => {
  const actual = await importOriginal<typeof FeaturesModule>();
  return {
    ...actual,
    // A getter: the mocked module is evaluated once, the cases switch the flag.
    get KEY_UNLOCK_AVAILABLE() {
      return features.keyUnlock;
    },
  };
});

const browser = vi.hoisted(() => ({
  startAuthentication: vi.fn<(input: { optionsJSON: unknown }) => Promise<unknown>>(),
  startRegistration: vi.fn(),
}));
vi.mock('@simplewebauthn/browser', () => browser);

const CHALLENGE_ID = '7c1f3c55-4f0e-4d43-9a0b-2b0f6c1a9e10';
const KEY_ID = '0b9e2f43-6a51-4c2e-8f6d-3c1d2e4f5a60';
const PRESENCE_KEY_ID = '5d4c3b2a-1f0e-4a9b-8c7d-6e5f4a3b2c1d';
const PLAN_TEXT =
  'Dieser Sicherheitsschlüssel entsperrt Kryptris zusammen mit seiner eigenen PIN (oder seinem Fingerabdruck) ohne Master-Passwort – auf jedem PC, auf dem dieses Profil oder ein Backup davon liegt. Bewahre den Schlüssel sicher auf. Das Master-Passwort funktioniert weiterhin.';
// The accessible name carries the key's name, so that several switches stay apart.
const TOGGLE = 'Mit „Blauer Schlüssel“ direkt entsperren';
const REACH_TEXT =
  'Wer die Direktentsperrung einmal erfolgreich nutzt, kann alle Daten dieses Profils lesen – auch Backups. Ein späterer Passwortwechsel macht das nicht rückgängig.';

const lockedWithSlot: AppState = {
  ...unlockedState,
  locked: true,
  factorStatus: { ...unlockedState.factorStatus, keyUnlock: true },
};

/** An assertion as @simplewebauthn/browser returns it, with the PRF output as an ArrayBuffer. */
function assertionWithPrf(byte: number) {
  return {
    id: 'Y3JlZGVudGlhbA',
    rawId: 'Y3JlZGVudGlhbA',
    type: 'public-key',
    response: { clientDataJSON: 'e30', authenticatorData: 'AAAA', signature: 'c2ln' },
    clientExtensionResults: { prf: { results: { first: new Uint8Array(32).fill(byte).buffer } } },
  };
}

/** What the renderer sends for an output of 32 equal bytes. */
function prfBase64Url(byte: number): string {
  return window
    .btoa(String.fromCharCode(...new Uint8Array(32).fill(byte)))
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/u, '');
}

function prfOf(call: number): unknown {
  const input = browser.startAuthentication.mock.calls[call]?.[0];
  return (input?.optionsJSON as { extensions?: { prf?: unknown } }).extensions?.prf;
}

beforeEach(() => {
  features.keyUnlock = true;
  browser.startAuthentication.mockReset();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Direktentsperrung auf dem Sperrbildschirm', () => {
  it('entsperrt mit Schlüssel und PIN ohne Master-Passwort', async () => {
    const api = createApi(lockedWithSlot);
    vi.mocked(api.auth.beginKeyUnlock).mockResolvedValue({
      challengeId: CHALLENGE_ID,
      options: { challenge: 'Y2hhbGxlbmdl', allowCredentials: [{ id: 'Y3JlZGVudGlhbA' }] },
      prfSalts: { Y3JlZGVudGlhbA: 'BwcH' },
    });
    browser.startAuthentication.mockResolvedValue(assertionWithPrf(9));
    vi.mocked(api.system.getState)
      .mockResolvedValueOnce(lockedWithSlot)
      .mockResolvedValue(unlockedState);
    window.vaulta = api;
    render(<App />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Mit Sicherheitsschlüssel entsperren' }),
    );

    expect(await screen.findByLabelText('Tresor durchsuchen')).toBeInTheDocument();
    // One slot: plain eval with that slot's salt.
    const prf = prfOf(0) as { eval: { first: ArrayBuffer } };
    expect([...new Uint8Array(prf.eval.first)]).toEqual([7, 7, 7]);
    expect(api.auth.completeKeyUnlock).toHaveBeenCalledWith({
      challengeId: CHALLENGE_ID,
      response: expect.objectContaining({ id: 'Y3JlZGVudGlhbA' }) as unknown,
      prfResult: prfBase64Url(9),
    });
    expect(api.auth.unlock).not.toHaveBeenCalled();
    expect(api.auth.cancelSecurityKey).not.toHaveBeenCalled();
  });

  it('gibt bei mehreren Slots jedem Schlüssel seinen eigenen PRF-Eingabewert', async () => {
    const api = createApi(lockedWithSlot);
    vi.mocked(api.auth.beginKeyUnlock).mockResolvedValue({
      challengeId: CHALLENGE_ID,
      options: { challenge: 'Y2hhbGxlbmdl', allowCredentials: [] },
      prfSalts: { a2V5LWE: 'AQEB', a2V5LWI: 'AgIC' },
    });
    browser.startAuthentication.mockResolvedValue(assertionWithPrf(1));
    window.vaulta = api;
    render(<App />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Mit Sicherheitsschlüssel entsperren' }),
    );

    await waitFor(() => expect(api.auth.completeKeyUnlock).toHaveBeenCalled());
    const prf = prfOf(0) as { evalByCredential: Record<string, { first: ArrayBuffer }> };
    expect(Object.keys(prf.evalByCredential)).toEqual(['a2V5LWE', 'a2V5LWI']);
    expect([...new Uint8Array(prf.evalByCredential.a2V5LWI?.first ?? new ArrayBuffer(0))]).toEqual([
      2, 2, 2,
    ]);
  });

  it('beendet eine abgebrochene Abfrage in Main und führt zurück zum Master-Passwort', async () => {
    const api = createApi(lockedWithSlot);
    vi.mocked(api.auth.beginKeyUnlock).mockResolvedValue({
      challengeId: CHALLENGE_ID,
      options: { challenge: 'Y2hhbGxlbmdl', allowCredentials: [] },
      prfSalts: { Y3JlZGVudGlhbA: 'BwcH' },
    });
    browser.startAuthentication.mockRejectedValue(
      Object.assign(new Error('The operation either timed out or was not allowed.'), {
        name: 'NotAllowedError',
      }),
    );
    window.vaulta = api;
    render(<App />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Mit Sicherheitsschlüssel entsperren' }),
    );

    expect(
      await screen.findByText(
        'Die Anfrage an den Sicherheitsschlüssel wurde abgebrochen oder ist abgelaufen.',
      ),
    ).toBeVisible();
    expect(api.auth.cancelSecurityKey).toHaveBeenCalledWith({ challengeId: CHALLENGE_ID });
    expect(api.auth.completeKeyUnlock).not.toHaveBeenCalled();
    // Windows asks for the PIN (or a fingerprint) first and for the touch after it.
    expect(
      screen.getByText(
        'Verbinde deinen Sicherheitsschlüssel und bestätige mit seiner PIN (oder seinem Fingerabdruck) und einer Berührung. Das Master-Passwort brauchst du dafür nicht.',
      ),
    ).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Mit Master-Passwort entsperren' }));
    expect(await screen.findByLabelText('Master-Passwort')).toHaveValue('');
  });

  it('zeigt Mains Text, wenn der Schlüssel nicht direkt entsperren darf', async () => {
    const api = createApi(lockedWithSlot);
    vi.mocked(api.auth.beginKeyUnlock).mockResolvedValue({
      challengeId: CHALLENGE_ID,
      options: { challenge: 'Y2hhbGxlbmdl', allowCredentials: [] },
      prfSalts: { Y3JlZGVudGlhbA: 'BwcH' },
    });
    browser.startAuthentication.mockResolvedValue(assertionWithPrf(3));
    vi.mocked(api.auth.completeKeyUnlock).mockRejectedValue(
      mainError(
        'Dieser Schlüssel ist nicht für die direkte Entsperrung eingerichtet.',
        null,
        'AUTH_FAILED',
      ),
    );
    window.vaulta = api;
    render(<App />);

    fireEvent.click(
      await screen.findByRole('button', { name: 'Mit Sicherheitsschlüssel entsperren' }),
    );

    expect(
      await screen.findByText(
        'Dieser Schlüssel ist nicht für die direkte Entsperrung eingerichtet.',
      ),
    ).toBeVisible();
    expect(
      screen.getByRole('heading', { name: 'Mit Sicherheitsschlüssel entsperren' }),
    ).toBeVisible();
    expect(screen.getByRole('button', { name: 'Erneut versuchen' })).toBeEnabled();
  });

  it('bietet die Direktentsperrung nur mit Slot und eingeschaltetem Schalter an', async () => {
    window.vaulta = createApi({ ...unlockedState, locked: true });
    const { unmount } = render(<App />);
    await screen.findByLabelText('Master-Passwort');
    expect(
      screen.queryByRole('button', { name: 'Mit Sicherheitsschlüssel entsperren' }),
    ).toBeNull();
    unmount();

    features.keyUnlock = false;
    const api = createApi(lockedWithSlot);
    window.vaulta = api;
    render(<App />);
    await screen.findByLabelText('Master-Passwort');
    expect(
      screen.queryByRole('button', { name: 'Mit Sicherheitsschlüssel entsperren' }),
    ).toBeNull();
    expect(api.auth.beginKeyUnlock).not.toHaveBeenCalled();
  });
});

describe('Direktentsperrung in den Einstellungen', () => {
  const factors: FactorStatus = {
    totpEnabled: false,
    recoveryEnabled: true,
    securityKeys: [
      { id: KEY_ID, name: 'Blauer Schlüssel', mode: 'prf', createdAt: '2026-12-01T10:00:00.000Z' },
      {
        id: PRESENCE_KEY_ID,
        name: 'Alter Schlüssel',
        mode: 'presence',
        createdAt: '2026-12-01T10:00:00.000Z',
      },
    ],
  };

  function renderSettings(status: FactorStatus) {
    const api = createApi({ ...unlockedState, factorStatus: status });
    window.vaulta = api;
    const notify = vi.fn();
    render(
      <SettingsView
        state={{ ...unlockedState, factorStatus: status }}
        notify={notify}
        onRefreshState={vi.fn(async () => undefined)}
        onSettingsSaved={vi.fn()}
      />,
    );
    return { api, notify };
  }

  it('richtet sie je PRF-Schlüssel mit Master-Passwort und zwei Berührungen ein', async () => {
    const { api, notify } = renderSettings(factors);
    vi.mocked(api.factors.beginKeyUnlock).mockResolvedValue({
      enrolmentId: CHALLENGE_ID,
      first: { options: { challenge: 'Zmlyc3Q', allowCredentials: [] }, prfSalt: 'BQUF' },
      second: { options: { challenge: 'c2Vjb25k', allowCredentials: [] }, prfSalt: 'BgYG' },
    });
    browser.startAuthentication
      .mockResolvedValueOnce(assertionWithPrf(1))
      .mockResolvedValueOnce(assertionWithPrf(2));

    // Only the PRF key has the switch.
    const toggles = screen.getAllByRole('checkbox', {
      name: TOGGLE,
    });
    expect(toggles).toHaveLength(1);
    expect(screen.getAllByText(PLAN_TEXT).length).toBeGreaterThan(0);
    expect(screen.getByText(new RegExp(REACH_TEXT, 'u'))).toBeVisible();
    fireEvent.click(toggles[0] as HTMLElement);

    const dialog = await screen.findByRole('dialog', { name: 'Direktentsperrung einrichten' });
    expect(within(dialog).getByText(new RegExp(REACH_TEXT, 'u'))).toBeVisible();
    const submit = within(dialog).getByRole('button', { name: 'Direktentsperrung einrichten' });
    expect(submit).toBeDisabled();
    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'sehr-langes-master-passwort' },
    });
    fireEvent.click(submit);

    await waitFor(() =>
      expect(notify).toHaveBeenCalledWith('success', 'Direktentsperrung eingerichtet'),
    );
    expect(api.factors.beginKeyUnlock).toHaveBeenCalledWith({
      keyId: KEY_ID,
      masterPassword: 'sehr-langes-master-passwort',
    });
    expect([...new Uint8Array((prfOf(0) as { eval: { first: ArrayBuffer } }).eval.first)]).toEqual([
      5, 5, 5,
    ]);
    expect([...new Uint8Array((prfOf(1) as { eval: { first: ArrayBuffer } }).eval.first)]).toEqual([
      6, 6, 6,
    ]);
    expect(api.factors.completeKeyUnlock).toHaveBeenCalledWith({
      enrolmentId: CHALLENGE_ID,
      first: expect.objectContaining({
        prfResult: prfBase64Url(1),
      }) as unknown,
      second: expect.objectContaining({
        prfResult: prfBase64Url(2),
      }) as unknown,
    });
    expect(screen.queryByRole('dialog', { name: 'Direktentsperrung einrichten' })).toBeNull();
  });

  it('meldet einen Schlüssel ohne PIN mit dem Text aus dem Plan', async () => {
    const { api } = renderSettings(factors);
    browser.startAuthentication.mockRejectedValue(
      Object.assign(new Error('User verification is required.'), { name: 'ConstraintError' }),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: TOGGLE }));
    const dialog = await screen.findByRole('dialog', { name: 'Direktentsperrung einrichten' });
    fireEvent.change(within(dialog).getByLabelText('Master-Passwort'), {
      target: { value: 'sehr-langes-master-passwort' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Direktentsperrung einrichten' }));

    expect(
      await within(dialog).findByText(
        'Der Sicherheitsschlüssel hat keine PIN. Bitte richte zuerst eine PIN für den Schlüssel ein.',
      ),
    ).toBeVisible();
    expect(api.factors.completeKeyUnlock).not.toHaveBeenCalled();
  });

  it('schaltet sie ohne Master-Passwort aus', async () => {
    const { api, notify } = renderSettings({
      ...factors,
      keyUnlock: true,
      securityKeys: factors.securityKeys.map((key) =>
        key.id === KEY_ID ? { ...key, directUnlock: true as const } : key,
      ),
    });
    const toggle = screen.getByRole('checkbox', { name: TOGGLE });
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);

    await waitFor(() =>
      expect(api.factors.disableKeyUnlock).toHaveBeenCalledWith({ keyId: KEY_ID }),
    );
    expect(notify).toHaveBeenCalledWith('success', 'Direktentsperrung ausgeschaltet');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByLabelText('Master-Passwort')).toBeNull();
  });

  it('nennt in jedem Schalter den Namen seines Schlüssels', () => {
    renderSettings({
      ...factors,
      securityKeys: [
        ...factors.securityKeys,
        {
          id: CHALLENGE_ID,
          name: 'Roter Schlüssel',
          mode: 'prf',
          createdAt: '2026-12-02T10:00:00.000Z',
        },
      ],
    });
    expect(screen.getAllByRole('checkbox', { name: /direkt entsperren$/u })).toHaveLength(2);
    expect(screen.getByRole('checkbox', { name: TOGGLE })).toBeVisible();
    expect(
      screen.getByRole('checkbox', { name: 'Mit „Roter Schlüssel“ direkt entsperren' }),
    ).toBeVisible();
  });

  it('sendet das Ausschalten bei einem zweiten Klick nicht noch einmal', async () => {
    const { api, notify } = renderSettings({
      ...factors,
      keyUnlock: true,
      securityKeys: factors.securityKeys.map((key) =>
        key.id === KEY_ID ? { ...key, directUnlock: true as const } : key,
      ),
    });
    let finish: () => void = () => undefined;
    vi.mocked(api.factors.disableKeyUnlock).mockReturnValue(
      new Promise<void>((resolve) => {
        finish = resolve;
      }),
    );
    const toggle = screen.getByRole('checkbox', { name: TOGGLE });
    fireEvent.click(toggle);
    await waitFor(() => expect(toggle).toBeDisabled());
    expect(screen.getByText('Die Direktentsperrung wird ausgeschaltet …')).toBeVisible();
    fireEvent.click(toggle);
    expect(api.factors.disableKeyUnlock).toHaveBeenCalledTimes(1);

    finish();
    await waitFor(() => expect(toggle).toBeEnabled());
    expect(api.factors.disableKeyUnlock).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith('success', 'Direktentsperrung ausgeschaltet');
    expect(notify).not.toHaveBeenCalledWith('error', expect.anything(), expect.anything());
  });

  it('zeigt bei ausgeschaltetem Schalter weder Schalter noch Hinweis', () => {
    features.keyUnlock = false;
    renderSettings(factors);
    expect(screen.queryByRole('checkbox', { name: TOGGLE })).toBeNull();
    expect(screen.queryByText(new RegExp(REACH_TEXT, 'u'))).toBeNull();
  });
});
