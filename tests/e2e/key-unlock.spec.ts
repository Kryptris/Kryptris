/**
 * Stage 7-2: direct unlock with a security key (ADR 0011). The switch is on in the release build
 * since the owner's acceptance, so `pnpm test:e2e` (dist/) and `pnpm test:e2e-flags`
 * (dist-e2e-flags/) run the same flow. The key is Chromium's virtual authenticator (CDP WebAuthn
 * domain) with PRF and user verification.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import {
  closeVaulta,
  launchVaulta,
  openSettings,
  setUpProfile,
  type VaultaElectronApp,
} from './electron-app';

test.use({ trace: 'off' });

test.skip(
  process.env.CODEX_SHELL === '1',
  'Die Codex-Desktop-Sandbox darf keine echte Workspace-GUI starten; Windows CI führt diesen Test aus.',
);

const KEY_UNLOCK_BUTTON = 'Mit Sicherheitsschlüssel entsperren';
// registerKey names the key 'Blauer Schlüssel'; the switch's accessible name carries it.
const KEY_UNLOCK_TOGGLE = 'Mit „Blauer Schlüssel“ direkt entsperren';

test('richtet die Direktentsperrung ein und entsperrt mit Schlüssel und PIN ohne Passwort', async () => {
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
