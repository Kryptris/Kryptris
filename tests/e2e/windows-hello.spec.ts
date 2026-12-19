/**
 * Stage 7-4: quick unlock with Windows Hello (ADR 0011). The switch is on in both builds since the
 * owner's acceptance. `pnpm test:e2e` runs the release build, where main would load the native
 * module but finds no Windows Hello here and offers none; `pnpm test:e2e-flags` runs
 * dist-e2e-flags/, where main uses the software Windows Hello of src/e2e-support instead of the
 * native module. The specs drive that fake in main through `globalThis.kryptrisFakeWindowsHello`.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import {
  closeVaulta,
  E2E_FLAGS_BUILD,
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

const HELLO_BUTTON = 'Mit Windows Hello entsperren';
const HELLO_TOGGLE = 'Schnell entsperren mit Windows Hello';
const DAY_MS = 24 * 60 * 60 * 1_000;

/** The parts of the fake (src/e2e-support/fake-windows-hello.ts) the spec reads and sets. */
interface FakeWindowsHelloControl {
  nextPromptResults: string[];
  calls: string[];
  remoteSession: boolean;
}

type FakeGlobal = typeof globalThis & { kryptrisFakeWindowsHello?: FakeWindowsHelloControl };

test('zeigt im Release-Build Windows Hello ohne Hello-Unterstützung als nicht verfügbar', async () => {
  test.skip(E2E_FLAGS_BUILD, 'Nur im Release-Build (natives Modul statt Attrappe).');
  test.setTimeout(120_000);
  const testRoot = await mkdtemp(path.join(os.tmpdir(), 'kryptris-hello-release-'));
  const masterPassword = `Kryptris-E2E-Master-${randomUUID()}!Aa1`;
  let app: VaultaElectronApp | undefined;
  try {
    app = await launchVaulta(path.join(testRoot, 'user-data'));
    const page = await app.firstWindow();
    await setUpProfile(page, masterPassword);
    // The switch is on, but no Windows Hello answers here: outside Windows main never loads the
    // native module, and the unpackaged Electron of the Windows CI has none in its resources.
    await openSettings(page);
    await expect(page.getByRole('heading', { name: 'Windows Hello', exact: true })).toBeVisible();
    const toggle = page.getByRole('checkbox', { name: HELLO_TOGGLE });
    await expect(toggle).toBeDisabled();
    await expect(toggle).not.toBeChecked();
    await expect(
      page.getByText(/Windows Hello ist auf diesem PC nicht verfügbar\./u),
    ).toBeVisible();

    expect(
      await page.evaluate(async (password) => {
        const codeOf = (call: () => Promise<unknown>) =>
          call().then(
            () => 'ok',
            (error: unknown) => (error as { code?: string }).code ?? 'unknown',
          );
        return {
          enable: await codeOf(() =>
            window.vaulta.factors.enableWindowsHello({ masterPassword: password }),
          ),
          disable: await codeOf(() => window.vaulta.factors.disableWindowsHello()),
          status: (await window.vaulta.factors.status()).windowsHello,
        };
      }, masterPassword),
    ).toEqual({
      enable: 'NOT_FOUND',
      disable: 'NOT_FOUND',
      status: { supported: false, enrolled: false, validUntil: null, paused: 'none' },
    });
    // The release main never loads a fake.
    expect(
      await app.evaluate(() => (globalThis as FakeGlobal).kryptrisFakeWindowsHello === undefined),
    ).toBe(true);

    await lock(page);
    await expect(page.getByRole('button', { name: HELLO_BUTTON })).toHaveCount(0);
    expect(
      await page.evaluate(() =>
        window.vaulta.auth.unlockWithWindowsHello().then(
          () => 'ok',
          (error: unknown) => (error as { code?: string }).code,
        ),
      ),
    ).toBe('NOT_FOUND');
    // The refusal is no failed attempt: the password still unlocks at once.
    await unlockWithPassword(page, masterPassword);
  } finally {
    if (app) await closeVaulta(app);
    await rm(testRoot, { recursive: true, force: true });
  }
});

test('richtet Windows Hello ein, entsperrt ohne Passwort, pausiert und schaltet es aus', async () => {
  test.skip(!E2E_FLAGS_BUILD, 'Nur im e2e-flags-Build (pnpm test:e2e-flags).');
  test.setTimeout(240_000);
  const testRoot = await mkdtemp(path.join(os.tmpdir(), 'kryptris-hello-on-'));
  const masterPassword = `Kryptris-E2E-Master-${randomUUID()}!Aa1`;
  let app: VaultaElectronApp | undefined;
  try {
    app = await launchVaulta(path.join(testRoot, 'user-data'));
    const page = await app.firstWindow();
    await setUpProfile(page, masterPassword);
    const electronApp = app;
    const fake = {
      calls: () =>
        electronApp.evaluate(() => [
          ...((globalThis as FakeGlobal).kryptrisFakeWindowsHello?.calls ?? []),
        ]),
      answerNext: (...results: string[]) =>
        electronApp.evaluate((_electron, next) => {
          (globalThis as FakeGlobal).kryptrisFakeWindowsHello?.nextPromptResults.push(...next);
        }, results),
    };
    const prompts = async () =>
      (await fake.calls()).filter((call) => call.startsWith('create:') || call.startsWith('sign:'))
        .length;

    // Enabling: master password again, then the Hello prompt.
    await openSettings(page);
    const toggle = page.getByRole('checkbox', { name: HELLO_TOGGLE });
    await expect(toggle).not.toBeChecked();
    await toggle.click({ force: true });
    const dialog = page.getByRole('dialog', { name: 'Windows Hello einrichten' });
    await expect(
      dialog.getByText(/Windows Hello erlaubt immer auch deine Windows-PIN/u),
    ).toBeVisible();
    await dialog.getByLabel('Master-Passwort').fill(masterPassword);
    await dialog.getByRole('button', { name: 'Windows Hello einrichten' }).click();
    await expect(page.locator('.toast', { hasText: 'Windows Hello eingerichtet' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(toggle).toBeChecked();
    await expect(page.getByText(/Windows Hello gilt bis/u)).toBeVisible();
    expect(await prompts()).toBe(2);

    // Over Remote Desktop main refuses before any prompt and without counting. Back at the PC,
    // Windows unlocks the session, and the lock screen offers Windows Hello again.
    const remoteSession = (value: boolean) =>
      electronApp.evaluate((_electron, next) => {
        const hello = (globalThis as FakeGlobal).kryptrisFakeWindowsHello;
        if (hello) hello.remoteSession = next;
      }, value);
    const remoteText = 'Über Remotedesktop ist die Entsperrung mit Windows Hello nicht möglich.';
    await remoteSession(true);
    await lock(page);
    await expect(page.getByText(remoteText)).toBeVisible();
    await page.getByRole('button', { name: HELLO_BUTTON }).click();
    await expect(page.getByRole('alert')).toContainText(remoteText);
    await page.getByRole('button', { name: 'Mit Master-Passwort entsperren' }).click();
    await remoteSession(false);
    await electronApp.evaluate(({ powerMonitor }) => {
      powerMonitor.emit('lock-screen');
      powerMonitor.emit('unlock-screen');
    });
    await expect(page.getByText(remoteText)).toHaveCount(0);
    await expect(page.getByRole('button', { name: HELLO_BUTTON })).toBeEnabled();
    expect(await prompts()).toBe(2);
    await unlockWithPassword(page, masterPassword);

    // Lock and unlock with one gesture, without the master password.
    await lock(page);
    await page.getByRole('button', { name: HELLO_BUTTON }).click();
    await expect(page.getByLabel('Tresor durchsuchen')).toBeVisible({ timeout: 30_000 });
    expect(await prompts()).toBe(3);
    const audit = await page.evaluate(async () =>
      (await window.vaulta.audit.list({ limit: 20 })).map((event) => event.type),
    );
    expect(audit[0]).toBe('unlocked-with-windows-hello');
    expect(audit).toContain('windows-hello-enabled');

    // Every cancelled prompt counts; after five, only the master password helps.
    await lock(page);
    await fake.answerNext(...Array<string>(5).fill('user-canceled'));
    await page.getByRole('button', { name: HELLO_BUTTON }).click();
    await expect(page.getByText('Windows Hello wurde abgebrochen.')).toBeVisible({
      timeout: 30_000,
    });
    const retry = page.getByRole('button', { name: 'Erneut versuchen' });
    for (let attempt = 2; attempt <= 5; attempt += 1) {
      await expect(retry).toBeEnabled();
      await retry.click();
      await expect.poll(prompts).toBe(3 + attempt);
    }
    const pause =
      'Windows Hello pausiert nach 5 Versuchen ohne Erfolg. Entsperre Kryptris einmal mit dem Master-Passwort.';
    await expect(page.getByText(pause)).toBeVisible();
    await expect(retry).toBeDisabled();
    await page.getByRole('button', { name: 'Mit Master-Passwort entsperren' }).click();
    await expect(page.getByRole('button', { name: HELLO_BUTTON })).toBeDisabled();
    expect(await prompts()).toBe(8);
    await unlockWithPassword(page, masterPassword);

    // The master password ended the pause.
    await lock(page);
    await page.getByRole('button', { name: HELLO_BUTTON }).click();
    await expect(page.getByLabel('Tresor durchsuchen')).toBeVisible({ timeout: 30_000 });

    // Seven days after the last master password Windows Hello pauses as well. Main's clock runs
    // ahead for this part only.
    await electronApp.evaluate((_electron, days) => {
      const realNow = Date.now.bind(Date);
      Date.now = () => realNow() + days;
    }, 8 * DAY_MS);
    await lock(page);
    await expect(
      page.getByText(
        'Windows Hello pausiert, weil Kryptris seit 7 Tagen nicht mit dem Master-Passwort entsperrt wurde. Entsperre Kryptris einmal mit dem Master-Passwort.',
      ),
    ).toBeVisible();
    await expect(page.getByRole('button', { name: HELLO_BUTTON })).toBeDisabled();
    expect(
      await page.evaluate(() =>
        window.vaulta.auth.unlockWithWindowsHello().then(
          () => 'ok',
          (error: unknown) => (error as { code?: string }).code,
        ),
      ),
    ).toBe('AUTH_RATE_LIMITED');
    expect(await prompts()).toBe(9);
    await unlockWithPassword(page, masterPassword);

    // Turning it off needs no password.
    await openSettings(page);
    await page.getByRole('checkbox', { name: HELLO_TOGGLE }).click({ force: true });
    await expect(page.locator('.toast', { hasText: 'Windows Hello ausgeschaltet' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('checkbox', { name: HELLO_TOGGLE })).not.toBeChecked();
    expect((await fake.calls()).some((call) => call.startsWith('delete:'))).toBe(true);

    // A new master password ends it as well; the settings say so at once, not after a lock.
    const ended = page.locator('.toast', {
      hasText: 'Windows Hello entsperrt Kryptris auf diesem PC nicht mehr',
    });
    await expect(ended).toHaveCount(1);
    await expect(ended).toHaveCount(0, { timeout: 15_000 });
    await page.getByRole('checkbox', { name: HELLO_TOGGLE }).click({ force: true });
    await dialog.getByLabel('Master-Passwort').fill(masterPassword);
    await dialog.getByRole('button', { name: 'Windows Hello einrichten' }).click();
    await expect(page.getByRole('checkbox', { name: HELLO_TOGGLE })).toBeChecked({
      timeout: 30_000,
    });
    const newPassword = `${masterPassword}-neu`;
    await page.getByRole('button', { name: 'Passwort ändern' }).click();
    const change = page.getByRole('dialog', { name: 'Master-Passwort ändern' });
    await change.getByLabel('Aktuelles Master-Passwort').fill(masterPassword);
    await change.getByLabel('Neues Master-Passwort').fill(newPassword);
    await change.getByLabel('Neues Passwort wiederholen').fill(newPassword);
    await change.getByRole('button', { name: 'Passwort ändern' }).click();
    await expect(page.locator('.toast', { hasText: 'Master-Passwort geändert' })).toBeVisible({
      timeout: 30_000,
    });
    await expect(ended).toHaveCount(1);
    await expect(page.getByRole('checkbox', { name: HELLO_TOGGLE })).not.toBeChecked();
    await expect(page.getByText(/Windows Hello gilt bis/u)).toHaveCount(0);
    await lock(page);
    await expect(page.getByRole('button', { name: HELLO_BUTTON })).toHaveCount(0);
  } finally {
    if (app) await closeVaulta(app);
    await rm(testRoot, { recursive: true, force: true });
  }
});

async function lock(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Kryptris sperren' }).click();
  await expect(page.getByRole('heading', { name: 'Willkommen zurück' })).toBeVisible();
}

async function unlockWithPassword(page: Page, masterPassword: string): Promise<void> {
  await page.getByLabel('Master-Passwort').fill(masterPassword);
  await page.getByRole('button', { name: 'Kryptris entsperren' }).click();
  await expect(page.getByLabel('Tresor durchsuchen')).toBeVisible({ timeout: 30_000 });
}
