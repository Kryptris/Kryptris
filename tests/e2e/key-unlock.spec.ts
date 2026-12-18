/**
 * Stage 7-2: direct unlock with a security key (ADR 0011). `pnpm test:e2e` runs the release build,
 * where the switch is off; `pnpm test:e2e-flags` runs dist-e2e-flags/ with the switch on. The key
 * is Chromium's virtual authenticator (CDP WebAuthn domain) with PRF and user verification.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import {
  closeVaulta,
  E2E_FLAGS_BUILD,
  fillInitialSetup,
  launchVaulta,
  openSidebarNavigation,
  type VaultaElectronApp,
  waitForSetupScreen,
} from './electron-app';

test.use({ trace: 'off' });

test.skip(
  process.env.CODEX_SHELL === '1',
  'Die Codex-Desktop-Sandbox darf keine echte Workspace-GUI starten; Windows CI führt diesen Test aus.',
);

const KEY_UNLOCK_BUTTON = 'Mit Sicherheitsschlüssel entsperren';
// registerKey names the key 'Blauer Schlüssel'; the switch's accessible name carries it.
const KEY_UNLOCK_TOGGLE = 'Mit „Blauer Schlüssel“ direkt entsperren';

test('zeigt im Release-Build keine Direktentsperrung und lehnt jeden Kanal ab', async () => {
  test.skip(E2E_FLAGS_BUILD, 'Nur im Release-Build (Schalter aus).');
  test.setTimeout(120_000);
  const testRoot = await mkdtemp(path.join(os.tmpdir(), 'kryptris-key-unlock-off-'));
  const masterPassword = `Kryptris-E2E-Master-${randomUUID()}!Aa1`;
  let app: VaultaElectronApp | undefined;
  try {
    app = await launchVaulta(path.join(testRoot, 'user-data'));
    const page = await app.firstWindow();
    await setUpProfile(page, masterPassword);
    await addVirtualKey(page);
    await registerKey(page, masterPassword);

    // A registered PRF key gets no switch while the feature is off.
    await expect(page.getByText('Blauer Schlüssel')).toBeVisible();
    await expect(page.getByRole('checkbox', { name: KEY_UNLOCK_TOGGLE })).toHaveCount(0);

    const keyId = await page.evaluate(
      async () => (await window.vaulta.factors.status()).securityKeys[0]?.id ?? '',
    );
    expect(await callEveryChannel(page, keyId, masterPassword)).toEqual({
      authBegin: 'FEATURE_DISABLED',
      authComplete: 'FEATURE_DISABLED',
      factorBegin: 'FEATURE_DISABLED',
      factorComplete: 'FEATURE_DISABLED',
      factorDisable: 'FEATURE_DISABLED',
      status: { keyUnlock: false, directUnlock: false },
    });

    await page.getByRole('button', { name: 'Kryptris sperren' }).click();
    await expect(page.getByRole('heading', { name: 'Willkommen zurück' })).toBeVisible();
    await expect(page.getByRole('button', { name: KEY_UNLOCK_BUTTON })).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        window.vaulta.auth.beginKeyUnlock().then(
          () => 'ok',
          (error: unknown) => (error as { code?: string }).code,
        ),
      ),
    ).toBe('FEATURE_DISABLED');
    // The refusal is no failed attempt: the password still unlocks at once.
    await page.getByLabel('Master-Passwort').fill(masterPassword);
    await page.getByRole('button', { name: 'Kryptris entsperren' }).click();
    // The PRF key is asked for after the password.
    await expect(page.getByLabel('Tresor durchsuchen')).toBeVisible({ timeout: 30_000 });
  } finally {
    if (app) await closeVaulta(app);
    await rm(testRoot, { recursive: true, force: true });
  }
});

test('richtet die Direktentsperrung ein und entsperrt mit Schlüssel und PIN ohne Passwort', async () => {
  test.skip(!E2E_FLAGS_BUILD, 'Nur im e2e-flags-Build (pnpm test:e2e-flags).');
  test.setTimeout(180_000);
  const testRoot = await mkdtemp(path.join(os.tmpdir(), 'kryptris-key-unlock-on-'));
  const masterPassword = `Kryptris-E2E-Master-${randomUUID()}!Aa1`;
  let app: VaultaElectronApp | undefined;
  try {
    app = await launchVaulta(path.join(testRoot, 'user-data'));
    const page = await app.firstWindow();
    await setUpProfile(page, masterPassword);
    const key = await addVirtualKey(page);
    await registerKey(page, masterPassword);

    // Enabling: master password again, then two touches with the key's PIN.
    const toggle = page.getByRole('checkbox', { name: KEY_UNLOCK_TOGGLE });
    await expect(toggle).not.toBeChecked();
    await toggle.click({ force: true });
    const dialog = page.getByRole('dialog', { name: 'Direktentsperrung einrichten' });
    await expect(
      dialog.getByText(/Wer die Direktentsperrung einmal erfolgreich nutzt/u),
    ).toBeVisible();
    await dialog.getByLabel('Master-Passwort').fill(masterPassword);
    await dialog.getByRole('button', { name: 'Direktentsperrung einrichten' }).click();
    await expect(page.locator('.toast', { hasText: 'Direktentsperrung eingerichtet' })).toBeVisible(
      {
        timeout: 30_000,
      },
    );
    await expect(toggle).toBeChecked();

    await page.getByRole('button', { name: 'Kryptris sperren' }).click();
    await expect(page.getByRole('heading', { name: 'Willkommen zurück' })).toBeVisible();
    // Locked, the state only says that some key opens directly.
    expect(
      await page.evaluate(async () => {
        const status = (await window.vaulta.system.getState()).factorStatus;
        return {
          keyUnlock: status.keyUnlock,
          perKey: status.securityKeys.map((entry) => entry.directUnlock ?? null),
        };
      }),
    ).toEqual({ keyUnlock: true, perKey: [null] });

    // An answer without user verification (no PIN) is a failed attempt; Kryptris stays locked.
    await key.answerWithoutPin(true);
    await page.getByRole('button', { name: KEY_UNLOCK_BUTTON }).click();
    await expect(
      page.getByText('Der Sicherheitsschlüssel wurde ohne seine PIN bestätigt.'),
    ).toBeVisible({
      timeout: 30_000,
    });
    expect(await page.evaluate(async () => (await window.vaulta.system.getState()).locked)).toBe(
      true,
    );

    await key.answerWithoutPin(false);
    await page.getByRole('button', { name: 'Erneut versuchen' }).click();
    await expect(page.getByLabel('Tresor durchsuchen')).toBeVisible({ timeout: 30_000 });
    const audit = await page.evaluate(async () =>
      (await window.vaulta.audit.list({ limit: 20 })).map((event) => event.type),
    );
    expect(audit[0]).toBe('unlocked-with-key');
    expect(audit).toContain('key-unlock-enabled');
    expect(audit).toContain('unlock-failed');

    // Turning it off needs no password.
    await openSettings(page);
    await page.getByRole('checkbox', { name: KEY_UNLOCK_TOGGLE }).click({ force: true });
    await expect(
      page.locator('.toast', { hasText: 'Direktentsperrung ausgeschaltet' }),
    ).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.getByRole('button', { name: 'Kryptris sperren' }).click();
    await expect(page.getByRole('heading', { name: 'Willkommen zurück' })).toBeVisible();
    await expect(page.getByRole('button', { name: KEY_UNLOCK_BUTTON })).toHaveCount(0);
  } finally {
    if (app) await closeVaulta(app);
    await rm(testRoot, { recursive: true, force: true });
  }
});

async function setUpProfile(page: Page, masterPassword: string): Promise<void> {
  await waitForSetupScreen(page);
  await fillInitialSetup(page, masterPassword);
  await page.getByRole('checkbox', { name: /Wiederherstellungsschlüssel erzeugen/u }).uncheck();
  await page.getByRole('button', { name: 'Profil sicher einrichten' }).click();
  const onboarding = page.getByRole('dialog', { name: 'Willkommen bei Kryptris' });
  await expect(onboarding).toBeVisible({ timeout: 45_000 });
  await onboarding.getByRole('button', { name: 'Einführung überspringen' }).click();
  await expect(page.getByLabel('Tresor durchsuchen')).toBeVisible({ timeout: 45_000 });
}

/**
 * A FIDO2 key with PRF (hmac-secret) and a PIN, answering at once. Whether it derives different
 * PRF outputs with and without UV, as CTAP 2.1 §12.5 requires, is not known: that binding is
 * tested with a fake key in tests/integration/key-unlock.test.ts.
 */
async function addVirtualKey(page: Page) {
  const session = await page.context().newCDPSession(page);
  await session.send('WebAuthn.enable', { enableUI: false });
  const { authenticatorId } = await session.send('WebAuthn.addVirtualAuthenticator', {
    options: {
      protocol: 'ctap2',
      ctap2Version: 'ctap2_1',
      transport: 'usb',
      hasResidentKey: false,
      hasUserVerification: true,
      isUserVerified: true,
      hasPrf: true,
      automaticPresenceSimulation: true,
    },
  });
  return {
    /** Clears the UV flag in the key's answers, as a key would that skipped its PIN. */
    answerWithoutPin: async (on: boolean) => {
      await session.send('WebAuthn.setResponseOverrideBits', { authenticatorId, isBadUV: on });
    },
  };
}

async function openSettings(page: Page): Promise<void> {
  await openSidebarNavigation(page);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('heading', { name: 'Zugang & Faktoren' })).toBeVisible();
}

async function registerKey(page: Page, masterPassword: string): Promise<void> {
  await openSettings(page);
  await page.getByRole('button', { name: 'Schlüssel registrieren' }).click();
  const dialog = page.getByRole('dialog', { name: 'Sicherheitsschlüssel registrieren' });
  await dialog.getByLabel('Anzeigename').fill('Blauer Schlüssel');
  await dialog.getByLabel('Master-Passwort').fill(masterPassword);
  await dialog.getByRole('button', { name: 'Registrierung starten' }).click();
  await expect(
    page.locator('.toast', { hasText: 'Sicherheitsschlüssel kryptografisch registriert' }),
  ).toBeVisible({ timeout: 30_000 });
}

/** Every direct-unlock channel with input its schema accepts; each answer's error code. */
async function callEveryChannel(page: Page, keyId: string, masterPassword: string) {
  return page.evaluate(
    async ({ id, password }) => {
      const codeOf = (call: () => Promise<unknown>) =>
        call().then(
          () => 'ok',
          (error: unknown) => (error as { code?: string }).code ?? 'unknown',
        );
      const challengeId = '7c1f3c55-4f0e-4d43-9a0b-2b0f6c1a9e10';
      const assertion = {
        id: 'Y3JlZGVudGlhbA',
        rawId: 'Y3JlZGVudGlhbA',
        type: 'public-key',
        clientExtensionResults: {},
        response: { clientDataJSON: 'e30', authenticatorData: 'AAAA', signature: 'c2ln' },
      };
      const step = { response: assertion, prfResult: 'AAAA' };
      const status = await window.vaulta.factors.status();
      return {
        authBegin: await codeOf(() => window.vaulta.auth.beginKeyUnlock()),
        authComplete: await codeOf(() =>
          window.vaulta.auth.completeKeyUnlock({ challengeId, ...step }),
        ),
        factorBegin: await codeOf(() =>
          window.vaulta.factors.beginKeyUnlock({ keyId: id, masterPassword: password }),
        ),
        factorComplete: await codeOf(() =>
          window.vaulta.factors.completeKeyUnlock({
            enrolmentId: challengeId,
            first: step,
            second: step,
          }),
        ),
        factorDisable: await codeOf(() => window.vaulta.factors.disableKeyUnlock({ keyId: id })),
        status: {
          keyUnlock: 'keyUnlock' in status,
          directUnlock: status.securityKeys.some((key) => 'directUnlock' in key),
        },
      };
    },
    { id: keyId, password: masterPassword },
  );
}
