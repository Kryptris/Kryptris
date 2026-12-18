/** Starting, driving and closing Kryptris in the Electron end-to-end specs. */
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { _electron as electron, expect, type Page } from '@playwright/test';

export type VaultaElectronApp = Awaited<ReturnType<typeof electron.launch>>;

/**
 * Set by `pnpm test:e2e-flags`: the specs run the e2e-flags build in dist-e2e-flags/, where every
 * stage-7 switch is on. Otherwise they run the release build in dist/ (`pnpm test:e2e`).
 */
export const E2E_FLAGS_BUILD = process.env.KRYPTRIS_E2E_BUILD === 'e2e-flags';
const E2E_FLAGS_ENTRY = path.resolve('dist-e2e-flags/main/main/index.js');

export async function openSidebarNavigation(page: Page): Promise<void> {
  const openButton = page.getByRole('button', { name: 'Navigation öffnen' });
  if (await openButton.isVisible()) await openButton.click();
}

export async function fillInitialSetup(page: Page, masterPassword: string): Promise<void> {
  await page.getByLabel('Name des ersten Tresors').fill('Privat');
  await page.getByLabel('Master-Passwort', { exact: true }).fill(masterPassword);
  await page.getByLabel('Master-Passwort wiederholen').fill(masterPassword);
}

/** The headings waitForSetupScreen expects. Only language.spec.ts starts in English (ADR 0013). */
const SETUP_HEADINGS = {
  de: { setup: 'Dein sicherer, lokaler Tresor', fatal: 'Kryptris konnte nicht gestartet werden' },
  en: { setup: 'Your secure, local vault', fatal: 'Kryptris could not be started' },
} as const;

export async function waitForSetupScreen(
  page: Page,
  language: keyof typeof SETUP_HEADINGS = 'de',
): Promise<void> {
  try {
    await page.waitForURL((url) => url.protocol === 'http:' && url.hostname === 'localhost', {
      timeout: 30_000,
      waitUntil: 'domcontentloaded',
    });
    const setupHeading = page.getByRole('heading', { name: SETUP_HEADINGS[language].setup });
    const fatalHeading = page.getByRole('heading', { name: SETUP_HEADINGS[language].fatal });
    await expect(setupHeading.or(fatalHeading)).toBeVisible({ timeout: 30_000 });
    if (await fatalHeading.isVisible()) {
      throw new Error(await page.locator('main').innerText());
    }
  } catch (error) {
    const body = await page
      .locator('body')
      .innerText()
      .then((value) => value.replace(/\s+/gu, ' ').slice(0, 500))
      .catch(() => '<nicht lesbar>');
    throw new Error(
      `Vaulta erreichte den Setup-Screen nicht. URL: ${page.url()}; Inhalt: ${body}`,
      { cause: error },
    );
  }
}

/** A new profile without a recovery key, past the onboarding, unlocked. */
export async function setUpProfile(page: Page, masterPassword: string): Promise<void> {
  await waitForSetupScreen(page);
  await fillInitialSetup(page, masterPassword);
  await page.getByRole('checkbox', { name: /Wiederherstellungsschlüssel erzeugen/u }).uncheck();
  await page.getByRole('button', { name: 'Profil sicher einrichten' }).click();
  const onboarding = page.getByRole('dialog', { name: 'Willkommen bei Kryptris' });
  await expect(onboarding).toBeVisible({ timeout: 45_000 });
  await onboarding.getByRole('button', { name: 'Einführung überspringen' }).click();
  await expect(page.getByLabel('Tresor durchsuchen')).toBeVisible({ timeout: 45_000 });
}

/** The settings with the security tab, where "Zugang & Faktoren" lies. */
export async function openSettings(page: Page): Promise<void> {
  await openSidebarNavigation(page);
  await page.getByRole('button', { name: 'Einstellungen' }).click();
  await expect(page.getByRole('heading', { name: 'Zugang & Faktoren' })).toBeVisible();
}

/**
 * ADR 0013: the CI runners have an English Windows, and a first start would pick English. The
 * specs expect German, so every test folder starts with a stored German interface. A language a
 * spec stored itself, or one it switched to, stays for the next launch.
 */
async function seedLanguage(userData: string): Promise<void> {
  await writeFile(path.join(userData, 'preferences.json'), '{"version":1,"language":"de"}\n', {
    flag: 'wx',
  }).catch((error: unknown) => {
    if ((error as { code?: unknown }).code !== 'EEXIST') throw error;
  });
}

export async function launchVaulta(userData: string): Promise<VaultaElectronApp> {
  await mkdir(userData, { recursive: true });
  await seedLanguage(userData);
  const packagedExecutable =
    process.env.VAULTA_E2E_MODE === 'workspace' ? undefined : process.env.VAULTA_E2E_EXECUTABLE;
  const executablePath =
    packagedExecutable === undefined ? undefined : path.resolve(packagedExecutable);
  return electron.launch({
    timeout: 30_000,
    ...(executablePath === undefined ? {} : { executablePath }),
    args: [
      '--disable-gpu',
      `--user-data-dir=${path.join(userData, 'chromium')}`,
      ...(executablePath === undefined ? [E2E_FLAGS_BUILD ? E2E_FLAGS_ENTRY : process.cwd()] : []),
    ],
    env: createLaunchEnvironment(userData),
  });
}

function createLaunchEnvironment(userData: string): Record<string, string> {
  const inheritedPath = process.env.Path ?? process.env.PATH ?? '';
  const launchPath =
    process.platform === 'win32'
      ? `${process.env.SystemRoot ?? 'C:\\Windows'}\\System32;${inheritedPath}`
      : inheritedPath;
  const environment: Record<string, string> = {
    APPDATA: userData,
    LOCALAPPDATA: userData,
    KRYPTRIS_E2E_DATA_DIR: userData,
    NODE_ENV: 'test',
    Path: launchPath,
    PATH: launchPath,
  };
  for (const name of ['SystemRoot', 'WINDIR', 'ComSpec', 'TEMP', 'TMP', 'USERPROFILE', 'HOME']) {
    const value = process.env[name];
    if (value !== undefined) environment[name] = value;
  }
  return environment;
}

export async function closeVaulta(app: VaultaElectronApp): Promise<void> {
  const electronProcess = app.process();
  let timeout: NodeJS.Timeout | undefined;
  try {
    await app.evaluate(({ app: electronApp }) => electronApp.exit(0)).catch(() => undefined);
    await Promise.race([
      app.close().catch(() => undefined),
      new Promise<void>((resolve) => {
        timeout = setTimeout(resolve, 5_000);
      }),
    ]);
  } finally {
    if (timeout !== undefined) clearTimeout(timeout);
    if (electronProcess.exitCode === null && electronProcess.signalCode === null) {
      electronProcess.kill();
    }
  }
}
