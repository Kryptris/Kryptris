/**
 * ADR 0013: the language of the interface. `pnpm test:e2e` runs the release build, where the
 * switch is off; `pnpm test:e2e-flags` runs dist-e2e-flags/ with the picker on the first screen
 * and in Settings › Erweitert. Not every text is in the catalogues yet: the first screen and the
 * settings section show the switch, <html lang> and preferences.json show the rest.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import {
  closeVaulta,
  E2E_FLAGS_BUILD,
  launchVaulta,
  openSettings,
  setUpProfile,
  waitForSetupScreen,
  type VaultaElectronApp,
} from './electron-app';

test.use({ trace: 'off' });

test.skip(
  process.env.CODEX_SHELL === '1',
  'Die Codex-Desktop-Sandbox darf keine echte Workspace-GUI starten; Windows CI führt diesen Test aus.',
);

const PICKER = 'Sprache / Language';
/** Texts of the setup screen in both languages; the locator follows a switch. */
const VAULT_NAME = /^(?:Name des ersten Tresors|Name of the first vault)$/u;
const SET_UP = /^(?:Profil sicher einrichten|Set up profile securely)$/u;

async function storedLanguage(userData: string): Promise<unknown> {
  return JSON.parse(await readFile(path.join(userData, 'preferences.json'), 'utf8')) as unknown;
}

async function storeLanguage(userData: string, language: string): Promise<void> {
  await mkdir(userData, { recursive: true });
  await writeFile(
    path.join(userData, 'preferences.json'),
    `${JSON.stringify({ version: 1, language })}\n`,
  );
}

async function pageLanguage(page: Page): Promise<string> {
  return page.evaluate(() => document.documentElement.lang);
}

test('zeigt im Release-Build keine Sprachauswahl und lehnt einen Wechsel ab', async () => {
  test.skip(E2E_FLAGS_BUILD, 'Nur im Release-Build (Schalter aus).');
  test.setTimeout(120_000);
  const testRoot = await mkdtemp(path.join(os.tmpdir(), 'kryptris-language-off-'));
  const userData = path.join(testRoot, 'user-data');
  let app: VaultaElectronApp | undefined;
  try {
    // A stored English choice is ignored while the switch is off.
    await storeLanguage(userData, 'en');
    app = await launchVaulta(userData);
    const page = await app.firstWindow();
    await waitForSetupScreen(page);

    await expect(page.getByRole('combobox', { name: PICKER })).toHaveCount(0);
    await expect(page.getByLabel('Name des ersten Tresors')).toHaveValue('Privat');
    expect(await pageLanguage(page)).toBe('de');
    expect(
      await page.evaluate(async () => ({
        language: await window.vaulta.system.getLanguage(),
        switched: await window.vaulta.system.setLanguage({ language: 'en' }).then(
          () => 'ok',
          (error: unknown) => (error as { code?: string }).code,
        ),
      })),
    ).toEqual({ language: 'de', switched: 'FEATURE_DISABLED' });
    expect(await storedLanguage(userData)).toEqual({ version: 1, language: 'en' });
  } finally {
    if (app) await closeVaulta(app);
    await rm(testRoot, { recursive: true, force: true });
  }
});

test('wählt die Sprache auf dem ersten Bildschirm und in den Einstellungen und behält sie', async () => {
  test.skip(!E2E_FLAGS_BUILD, 'Nur im e2e-flags-Build (pnpm test:e2e-flags).');
  test.setTimeout(180_000);
  const testRoot = await mkdtemp(path.join(os.tmpdir(), 'kryptris-language-on-'));
  const userData = path.join(testRoot, 'user-data');
  const masterPassword = `Kryptris-E2E-Master-${randomUUID()}!Aa1`;
  let app: VaultaElectronApp | undefined;
  try {
    await storeLanguage(userData, 'en');
    app = await launchVaulta(userData);
    let page = await app.firstWindow();
    await waitForSetupScreen(page, 'en');

    // The stored language holds before the first state: the page and the prefilled name.
    const picker = page.getByRole('combobox', { name: PICKER });
    await expect(picker).toHaveValue('en');
    expect(await pageLanguage(page)).toBe('en');
    await expect(page.getByRole('heading', { name: 'Your secure, local vault' })).toBeVisible();
    const vaultName = page.getByLabel(VAULT_NAME);
    await expect(vaultName).toHaveValue('Private');
    await expectSetupLayout(app, page);

    await picker.selectOption('de');
    await expect(vaultName).toHaveValue('Privat');
    expect(await pageLanguage(page)).toBe('de');
    expect(await storedLanguage(userData)).toEqual({ version: 1, language: 'de' });

    // Settings › Erweitert: the section's own texts switch at once.
    await setUpProfile(page, masterPassword);
    await openSettings(page);
    await page.getByRole('tab', { name: 'Erweitert' }).click();
    const settingsPicker = page.getByRole('combobox', { name: PICKER });
    await expect(page.getByRole('heading', { name: 'Sprache', exact: true })).toBeVisible();
    // By keyboard (Windows commits an arrow key on a closed select): the focus stays on the picker.
    await settingsPicker.focus();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('heading', { name: 'Language', exact: true })).toBeVisible();
    await expect(settingsPicker).toHaveValue('en');
    await expect(settingsPicker).toBeFocused();
    expect(await pageLanguage(page)).toBe('en');
    expect(await storedLanguage(userData)).toEqual({ version: 1, language: 'en' });

    // A restart starts in the stored language, already on the lock screen.
    await closeVaulta(app);
    app = await launchVaulta(userData);
    page = await app.firstWindow();
    const lockPicker = page.getByRole('combobox', { name: PICKER });
    await expect(lockPicker).toHaveValue('en', { timeout: 30_000 });
    expect(await pageLanguage(page)).toBe('en');

    await lockPicker.focus();
    await page.keyboard.press('ArrowUp');
    await expect.poll(() => pageLanguage(page)).toBe('de');
    await expect(lockPicker).toHaveAttribute('aria-busy', 'false');
    await expect(lockPicker).toBeFocused();
    await closeVaulta(app);
    app = await launchVaulta(userData);
    page = await app.firstWindow();
    await expect(page.getByRole('combobox', { name: PICKER })).toHaveValue('de', {
      timeout: 30_000,
    });
    expect(await storedLanguage(userData)).toEqual({ version: 1, language: 'de' });
  } finally {
    if (app) await closeVaulta(app);
    await rm(testRoot, { recursive: true, force: true });
  }
});

/** The rules of visual-smoke.spec.ts for the setup, with the picker in the title bar. */
async function expectSetupLayout(app: VaultaElectronApp, page: Page): Promise<void> {
  const submit = page.getByRole('button', { name: SET_UP });
  const picker = page.getByRole('combobox', { name: PICKER });
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 1080, height: 680 },
  ]) {
    await app.evaluate(({ BrowserWindow }, { width, height }) => {
      BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
    }, size);
    await expect
      .poll(() => page.evaluate(() => [window.innerWidth, window.innerHeight]))
      .toEqual([size.width, size.height]);
    const label = `${String(size.width)}×${String(size.height)}`;
    const card = await page.locator('.auth-card--setup').boundingBox();
    const button = await submit.boundingBox();
    const select = await picker.boundingBox();
    expect(card?.width, label).toBeLessThanOrEqual(560);
    expect((button?.y ?? Infinity) + (button?.height ?? 0), label).toBeLessThanOrEqual(
      size.height - 24,
    );
    // In the title bar, inside the window and above the card.
    expect(select, label).not.toBeNull();
    expect((select?.x ?? Infinity) + (select?.width ?? 0), label).toBeLessThanOrEqual(size.width);
    expect((select?.y ?? Infinity) + (select?.height ?? 0), label).toBeLessThanOrEqual(
      card?.y ?? 0,
    );
  }
}
