/**
 * ADR 0013: the language of the interface. `pnpm test:e2e` runs the release build, where the
 * switch is on since 19 Dec 2026: the picker on the first screen switches and keeps the language.
 * `pnpm test:e2e-flags` runs dist-e2e-flags/ with the picker on the first screen, on the lock
 * screen and in Settings › Erweitert. There one walk visits the views in English (the
 * lists, details, editor, generator, batch toolbar, quick access, Security, every tool and every
 * settings tab) and finds no German-looking text (the heuristic of tests/unit/german-text.ts), then
 * switches back to German and keeps the choice over restarts. tests/ui/english-smoke.test.tsx
 * renders the rest, such as folder lists and the filter menus.
 */
import { randomUUID } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { expect, type Locator, type Page, test } from '@playwright/test';

import { de } from '../../src/shared/i18n/de';
import { en } from '../../src/shared/i18n/en';
import { looksGermanInEnglish } from '../unit/german-text';
import {
  closeVaulta,
  E2E_FLAGS_BUILD,
  launchVaulta,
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

/** The entries of the walk are English, so that only the interface can look German. */
const UI_ENTRY = 'Mail account';
const USERNAME = 'alex@example.com';
const SHOP = 'https://shop.example.com';
/**
 * The seeded entries: a pair of duplicates with a weak, reused password, the second with a
 * website twice (a data quality finding), an open Wi-Fi network and a note.
 */
const SEEDED_ENTRIES = [
  ...[[SHOP], [SHOP, SHOP]].map((websites) => ({
    title: 'Shop account',
    folderId: null,
    tags: ['work'],
    favorite: false,
    note: '',
    customFields: [],
    data: {
      type: 'credential',
      value: { username: USERNAME, password: 'password123', websites, appNames: [] },
    },
  })),
  {
    title: 'Guest network',
    folderId: null,
    tags: [],
    favorite: true,
    note: '',
    customFields: [],
    data: {
      type: 'wifi',
      // A stored value of main (ADR 0013): the page shows it translated.
      value: {
        ssid: 'guest',
        password: '',
        security: 'Offen',
        hidden: false,
        routerAddress: '',
        routerUsername: '',
      },
    },
  },
  {
    title: 'Router note',
    folderId: null,
    tags: ['home'],
    favorite: false,
    note: '',
    customFields: [],
    data: { type: 'secure-note', value: { markdown: 'Router in the hall' } },
  },
];
/** What the walk typed itself; it is English too and only left out to be sure. */
const USER_DATA = [
  UI_ENTRY,
  USERNAME,
  'Shop account',
  SHOP,
  'Guest network',
  'guest',
  'Router note',
  'Router in the hall',
  'work',
  'home',
];

/** Parts of the page that hold no interface text. */
const NOT_INTERFACE = [
  // The picker names every language in that language (ADR 0013).
  '.language-picker',
  // A generated value: passphrases are made of German words (ADR 0013, D10).
  '.generator-result code',
].join(', ');

/**
 * Every text shown in `root`: text nodes, the attributes shown or read out and the values of
 * text fields (a prefilled default is interface text too); for the whole window also its title.
 */
async function shownTexts(root: Locator): Promise<string[]> {
  return root.evaluate((rootElement, skipped) => {
    const attributes = [
      'aria-label',
      'aria-description',
      'title',
      'placeholder',
      'alt',
      'aria-valuetext',
    ];
    // An option is shown with its select.
    const shown = (element: Element) => {
      const box = element.closest('select') ?? element;
      return box.getClientRects().length > 0 && getComputedStyle(box).visibility !== 'hidden';
    };
    const texts = rootElement === document.body ? [document.title] : [];
    const walker = document.createTreeWalker(
      rootElement,
      NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    );
    for (let node: Node | null = rootElement; node; node = walker.nextNode()) {
      const element = node instanceof Element ? node : node.parentElement;
      if (!element || element.closest(`script, style, ${skipped}`) || !shown(element)) continue;
      if (node instanceof Element) {
        for (const name of attributes) {
          const value = node.getAttribute(name);
          if (value) texts.push(value);
        }
        const field =
          node instanceof HTMLTextAreaElement ||
          (node instanceof HTMLInputElement &&
            ['text', 'search', 'url', 'email', 'tel', ''].includes(node.type));
        if (field && (node as HTMLInputElement).value.trim()) {
          texts.push((node as HTMLInputElement).value.trim());
        }
      } else if (node.textContent?.trim()) {
        texts.push(node.textContent.trim());
      }
    }
    return texts;
  }, NOT_INTERFACE);
}

/** A catalogue text as a whole-text pattern; its numbers may be any number. */
function catalogueText(text: string): RegExp {
  const escaped = text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&').replace(/\d+/gu, '\\d+');
  return new RegExp(`^${escaped}$`, 'u');
}

/** Whole words and paths of `texts`, for leaving them out of the page's texts. */
function wordsOf(texts: readonly string[]): RegExp {
  const escaped = texts.map((text) => text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&'));
  return new RegExp(`(?<![\\p{L}\\p{N}_])(?:${escaped.join('|')})(?![\\p{L}\\p{N}_])`, 'gu');
}

/**
 * The view has loaded and shows no German-looking text; `own` is left out. `root` narrows the
 * check, for a dialog whose page was checked before.
 */
async function expectEnglish(
  page: Page,
  view: string,
  own: RegExp,
  root: Locator = page.locator('body'),
): Promise<void> {
  await expect(
    page.locator('.loading-state:visible, .skeleton-rows:visible, [aria-busy="true"]:visible'),
  ).toHaveCount(0, { timeout: 30_000 });
  const german = (await shownTexts(root))
    .map((text) => text.replace(own, ' '))
    .filter(looksGermanInEnglish);
  expect(german, `Deutsch wirkender Text: ${view}`).toEqual([]);
}

test('zeigt im Release-Build die Sprachauswahl, wechselt die Sprache und behält sie', async () => {
  test.skip(
    E2E_FLAGS_BUILD,
    'Nur im Release-Build; der e2e-flags-Build durchläuft unten alle Ansichten.',
  );
  test.setTimeout(120_000);
  const testRoot = await mkdtemp(path.join(os.tmpdir(), 'kryptris-language-release-'));
  const userData = path.join(testRoot, 'user-data');
  let app: VaultaElectronApp | undefined;
  try {
    // A stored English choice holds in the release build since the switch-on of 19 Dec 2026.
    await storeLanguage(userData, 'en');
    app = await launchVaulta(userData);
    let page = await app.firstWindow();
    await waitForSetupScreen(page, 'en');

    const picker = page.getByRole('combobox', { name: PICKER });
    await expect(picker).toHaveValue('en');
    expect(await pageLanguage(page)).toBe('en');
    const vaultName = page.getByLabel(VAULT_NAME);
    await expect(vaultName).toHaveValue(en.setup.defaultVaultName);
    await expectSetupLayout(app, page);
    expect(await page.evaluate(() => window.vaulta.system.getLanguage())).toBe('en');

    // The first screen switches to German, live, and stores the choice.
    await picker.selectOption('de');
    await expect(page.getByRole('heading', { name: de.setup.title })).toBeVisible();
    await expect(vaultName).toHaveValue(de.setup.defaultVaultName);
    expect(await pageLanguage(page)).toBe('de');
    expect(await storedLanguage(userData)).toEqual({ version: 1, language: 'de' });

    // After a restart the choice holds, and main takes a switch instead of FEATURE_DISABLED.
    await closeVaulta(app);
    app = await launchVaulta(userData);
    page = await app.firstWindow();
    await waitForSetupScreen(page);
    await expect(page.getByRole('combobox', { name: PICKER })).toHaveValue('de');
    expect(
      await page.evaluate(() =>
        window.vaulta.system.setLanguage({ language: 'en' }).then(
          (state) => ({ hasProfile: state.hasProfile }),
          (error: unknown) => ({ code: (error as { code?: string }).code }),
        ),
      ),
    ).toEqual({ hasProfile: false });
    expect(await storedLanguage(userData)).toEqual({ version: 1, language: 'en' });
  } finally {
    if (app) await closeVaulta(app);
    await rm(testRoot, { recursive: true, force: true });
  }
});

test('zeigt jede Ansicht auf Englisch, wechselt zurück zu Deutsch und behält die Sprache', async () => {
  test.skip(!E2E_FLAGS_BUILD, 'Nur im e2e-flags-Build (pnpm test:e2e-flags).');
  test.setTimeout(300_000);
  const testRoot = await mkdtemp(path.join(os.tmpdir(), 'kryptris-language-on-'));
  const userData = path.join(testRoot, 'user-data');
  const masterPassword = `Kryptris-E2E-Master-${randomUUID()}!Aa1`;
  // What this test typed itself, and the folders of the run, are no interface text.
  const own = wordsOf([testRoot, ...USER_DATA]);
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
    await expect(page.getByRole('heading', { name: en.setup.title })).toBeVisible();
    const vaultName = page.getByLabel(VAULT_NAME);
    await expect(vaultName).toHaveValue(en.setup.defaultVaultName);
    await expectSetupLayout(app, page);
    await expectEnglish(page, 'Einrichtung', own);

    // The first screen switches to German and back, live.
    await picker.selectOption('de');
    await expect(page.getByRole('heading', { name: de.setup.title })).toBeVisible();
    await expect(vaultName).toHaveValue(de.setup.defaultVaultName);
    expect(await pageLanguage(page)).toBe('de');
    expect(await storedLanguage(userData)).toEqual({ version: 1, language: 'de' });
    await picker.selectOption('en');
    await expect(page.getByRole('heading', { name: en.setup.title })).toBeVisible();
    await expect(vaultName).toHaveValue(en.setup.defaultVaultName);
    expect(await storedLanguage(userData)).toEqual({ version: 1, language: 'en' });

    // The rest of the walk in English, in a window wide enough for the docked navigation.
    await resizeWindow(app, page, { width: 1440, height: 900 });
    await page.getByLabel(en.common.masterPassword, { exact: true }).fill(masterPassword);
    await page.getByLabel(en.setup.repeatPassword).fill(masterPassword);
    await page.getByRole('checkbox', { name: en.setup.createRecovery }).uncheck();
    await page.getByRole('button', { name: en.setup.submit }).click();
    const onboarding = page.getByRole('dialog', { name: en.onboarding.title });
    await expect(onboarding).toBeVisible({ timeout: 45_000 });
    await expectEnglish(page, 'Einführung', own);
    await onboarding.getByRole('button', { name: en.onboarding.skip }).click();
    await expect(onboarding).toHaveCount(0);
    await expect(page.getByLabel(en.workspace.search.label)).toBeVisible({ timeout: 45_000 });

    // Entries with findings (weak, reused, a duplicate pair) and an open Wi-Fi network.
    await page.evaluate(async (entries) => {
      const { activeVaultId } = await window.vaulta.system.getState();
      for (const entry of entries) {
        await window.vaulta.entries.create({ vaultId: activeVaultId ?? '', entry } as never);
      }
    }, SEEDED_ENTRIES);

    // Editor and generator; saving reloads the list with the seeded entries.
    await page.getByRole('button', { name: en.workspace.newEntry, exact: true }).click();
    const editor = page.getByRole('dialog', { name: en.entryEditor.createTitle });
    await expect(editor).toBeVisible();
    await editor.getByLabel(en.entryEditor.title, { exact: true }).fill(UI_ENTRY);
    await editor.locator('input[name="username"]').fill(USERNAME);
    await expectEnglish(page, 'Editor', own);
    await editor.getByRole('button', { name: en.entryEditor.fields.generate }).click();
    const generator = page.getByRole('dialog', { name: en.generator.title });
    await expect(generator.locator('.generator-score')).toBeVisible({ timeout: 30_000 });
    await expectEnglish(page, 'Generator', own);
    await generator.getByRole('button', { name: en.generator.use, exact: true }).click();
    await expect(generator).toHaveCount(0);
    await editor.getByRole('button', { name: en.common.save, exact: true }).click();
    await expect(editor).toHaveCount(0);

    // List and details, with the field labels and subtitles main sends.
    for (const [title, fromMain] of [
      [UI_ENTRY, en.entryDetail.labels.username],
      ['Shop account', en.entryDetail.labels.username],
      // The stored value "Offen" (ADR 0013), shown translated.
      ['Guest network', en.wifiSecurity.Offen],
      ['Router note', en.entryEditor.fields.content],
    ] as const) {
      const option = page.getByRole('option', { name: new RegExp(title, 'u') }).first();
      await option.click();
      await expect(option).toHaveAttribute('aria-current', 'true', { timeout: 30_000 });
      const detail = page.getByRole('region', { name: en.entryDetail.label(title) });
      await expect(detail.getByText(fromMain, { exact: true }).first()).toBeVisible();
      await expectEnglish(page, `Details: ${title}`, own);
    }

    // Two entries checked by keyboard: the batch toolbar.
    for (const title of [UI_ENTRY, 'Router note']) {
      const option = page.getByRole('option', { name: new RegExp(title, 'u') }).first();
      await option.focus();
      await page.keyboard.press('Space');
      await expect(option).toHaveAttribute('aria-selected', 'true');
    }
    const batch = page.getByRole('region', { name: en.batch.label });
    await expect(batch.getByText(en.batch.selected(2), { exact: true })).toBeVisible();
    await expectEnglish(page, en.batch.label, own);
    await batch.getByRole('button', { name: en.batch.clear, exact: true }).click();
    await expect(batch).toHaveCount(0);

    // Quick access over the list.
    await page.keyboard.press('Control+K');
    const switcher = page.getByRole('dialog', { name: en.switcher.title });
    await expect(switcher.getByLabel(en.switcher.searchLabel)).toBeVisible();
    await expectDialogEnglish(page, en.switcher.title, own);

    // The other lists: recently used from the view menu, favourites (the network) and the empty
    // trash from the navigation.
    const listTitle = page.locator('.entry-list-panel .list-title__text');
    await expect(listTitle).toHaveText(en.nav.allEntries);
    await page.getByRole('button', { name: en.entryList.view(en.nav.allEntries) }).click();
    const viewMenu = page.getByRole('menu');
    const recent = viewMenu.getByRole('menuitemradio', { name: en.nav.recent });
    await expect(recent).toBeVisible();
    await expectEnglish(page, en.entryList.view(en.nav.allEntries), own, viewMenu);
    await recent.click();
    await expect(listTitle).toHaveText(en.nav.recent);
    await expect(
      page
        .getByText(en.entryList.empty.recentTitle, { exact: true })
        .or(page.getByRole('option'))
        .first(),
    ).toBeVisible({ timeout: 30_000 });
    await expectEnglish(page, en.nav.recent, own);
    for (const [item, ready] of [
      [en.nav.favorites, page.getByRole('option', { name: /Guest network/u })],
      [en.nav.trash, page.getByText(en.entryList.empty.trashHint, { exact: true })],
    ] as const) {
      await openNavigationItem(page, new RegExp(`^${item}(,|$)`, 'u'));
      await expect(listTitle).toHaveText(item);
      await expect(ready.first()).toBeVisible({ timeout: 30_000 });
      await expectEnglish(page, item, own);
    }

    // Security with its tabs; the checks run, so their findings show.
    await openNavigationItem(page, new RegExp(`^${en.nav.security}(,|$)`, 'u'));
    await expect(page.getByRole('heading', { level: 1, name: en.nav.security })).toBeVisible();
    await expect(page.getByLabel(catalogueText(en.security.score.label(0, 100)))).toBeVisible({
      timeout: 30_000,
    });
    await expectEnglish(page, 'Sicherheit', own);
    for (const tab of [
      en.workspace.securityPage.duplicates,
      en.workspace.securityPage.dataQuality,
    ]) {
      await openTab(page, tab);
      const checkNow = page.getByRole('button', { name: en.dataQuality.checkNow, exact: true });
      const refresh = page.getByRole('button', { name: en.dataQuality.refresh, exact: true });
      await expect(checkNow.or(refresh).first()).toBeVisible({ timeout: 30_000 });
      if (await checkNow.isVisible()) await checkNow.click();
      await expect(refresh).toBeVisible({ timeout: 30_000 });
      await expectEnglish(page, `Sicherheit › ${tab}`, own);
    }
    await openTab(page, en.workspace.securityPage.report);
    await expect(page.getByText(en.report.metrics.entries, { exact: true })).toBeVisible({
      timeout: 30_000,
    });
    await expectEnglish(page, `Sicherheit › ${en.workspace.securityPage.report}`, own);

    // Every tool: pages and dialogs.
    await openTool(page, null);
    await expectEnglish(page, 'Werkzeuge', own);
    for (const { card, heading, ready } of [
      { card: en.common.import, heading: en.transfer.import.title },
      { card: en.templates.title, heading: en.templates.title },
      // The log of this walk, with the summaries main sends.
      { card: en.auditLog.title, heading: en.auditLog.title, ready: '.audit-row' },
      { card: en.nav.help, heading: en.nav.help },
      { card: en.about.title, heading: en.about.title },
    ]) {
      await openTool(page, card);
      await expect(page.getByRole('heading', { level: 1, name: heading })).toBeVisible();
      if (ready !== undefined) await expect(page.locator(ready).first()).toBeVisible();
      await expectEnglish(page, card, own);
    }
    await openTool(page, en.workspace.transferPage.title);
    for (const tab of [
      en.workspace.transferPage.backup,
      en.workspace.transferPage.export,
      en.workspace.transferPage.package,
    ]) {
      await openTab(page, tab);
      await expectEnglish(page, `${en.workspace.transferPage.title} › ${tab}`, own);
    }
    for (const card of [
      en.vaultManager.title,
      en.nav.manageFolders,
      en.entryList.filters.manageTags,
      en.listViews.saved,
    ]) {
      await openTool(page, card);
      await expectDialogEnglish(page, card, own);
    }
    await openTool(page, en.tools.link(en.nav.help, en.commands.labels.shortcuts));
    await expectDialogEnglish(page, en.commands.labels.shortcuts, own);

    // Settings, every tab; the language section switches live and keeps the focus.
    await openNavigationItem(page, en.nav.settings);
    await expect(page.getByRole('heading', { level: 1, name: en.settings.title })).toBeVisible();
    for (const tab of Object.values(en.settingsTabs)) {
      await page.getByRole('tab', { name: tab, exact: true }).click();
      await expect(page.getByRole('tab', { name: tab, exact: true })).toHaveAttribute(
        'aria-selected',
        'true',
      );
      await expectEnglish(page, `Einstellungen › ${tab}`, own);
    }
    const settingsPicker = page.getByRole('combobox', { name: PICKER });
    await expect(page.getByRole('heading', { name: en.language.label, exact: true })).toBeVisible();
    // By keyboard (Windows commits an arrow key on a closed select): the focus stays on the picker.
    await settingsPicker.focus();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('heading', { name: de.language.label, exact: true })).toBeVisible();
    await expect(page.getByRole('tab', { name: de.settingsTabs.advanced })).toBeVisible();
    await expect(settingsPicker).toHaveValue('de');
    await expect(settingsPicker).toBeFocused();
    expect(await pageLanguage(page)).toBe('de');
    expect(await storedLanguage(userData)).toEqual({ version: 1, language: 'de' });
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('heading', { name: en.language.label, exact: true })).toBeVisible();
    await expect(settingsPicker).toHaveValue('en');
    await expect(settingsPicker).toBeFocused();
    expect(await storedLanguage(userData)).toEqual({ version: 1, language: 'en' });

    // A restart starts in the stored language, already on the lock screen.
    await closeVaulta(app);
    app = await launchVaulta(userData);
    page = await app.firstWindow();
    const lockPicker = page.getByRole('combobox', { name: PICKER });
    await expect(lockPicker).toHaveValue('en', { timeout: 30_000 });
    await expect(page.getByRole('heading', { name: en.unlock.titles.password })).toBeVisible();
    expect(await pageLanguage(page)).toBe('en');
    await expectEnglish(page, 'Entsperren', own);

    // Back to German on the lock screen; it holds after a restart, in main's texts too.
    await lockPicker.focus();
    await page.keyboard.press('ArrowUp');
    await expect(page.getByRole('heading', { name: de.unlock.titles.password })).toBeVisible();
    expect(await pageLanguage(page)).toBe('de');
    await expect(lockPicker).toHaveAttribute('aria-busy', 'false');
    await expect(lockPicker).toBeFocused();
    await closeVaulta(app);
    app = await launchVaulta(userData);
    page = await app.firstWindow();
    await expect(page.getByRole('combobox', { name: PICKER })).toHaveValue('de', {
      timeout: 30_000,
    });
    expect(await storedLanguage(userData)).toEqual({ version: 1, language: 'de' });
    await page.getByLabel(de.common.masterPassword, { exact: true }).fill(masterPassword);
    await page.getByRole('button', { name: de.unlock.submit }).click();
    await expect(page.getByLabel(de.workspace.search.label)).toBeVisible({ timeout: 45_000 });
    const option = page.getByRole('option', { name: /Shop account/u }).first();
    await option.click();
    const detail = page.getByRole('region', { name: de.entryDetail.label('Shop account') });
    await expect(detail.getByText(de.entryDetail.labels.username, { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: de.workspace.newEntry, exact: true }),
    ).toBeVisible();
  } finally {
    if (app) await closeVaulta(app);
    await rm(testRoot, { recursive: true, force: true });
  }
});

/** Opens an item of the navigation, docked or as a drawer. */
async function openNavigationItem(page: Page, name: string | RegExp): Promise<void> {
  const open = page.getByRole('button', { name: en.workspace.openNavigation });
  if (await open.isVisible()) await open.click();
  await page
    .getByRole('complementary', { name: en.nav.main })
    .getByRole('button', { name, ...(typeof name === 'string' ? { exact: true } : {}) })
    .first()
    .click();
}

/** Opens Tools, then the card or link with this name (`null`: Tools only). */
async function openTool(page: Page, name: string | null): Promise<void> {
  await openNavigationItem(page, en.nav.tools);
  const tools = page.locator('.tools-page');
  await expect(tools.getByRole('heading', { level: 1, name: en.nav.tools })).toBeVisible();
  if (name !== null) await tools.getByRole('button', { name, exact: true }).click();
}

async function openTab(page: Page, name: string): Promise<void> {
  const tab = page.getByRole('tab', { name: new RegExp(`^${name}(,|$)`, 'u') });
  await tab.click();
  await expect(tab).toHaveAttribute('aria-selected', 'true');
}

/** Checks the dialog with this name and closes it with Escape. */
async function expectDialogEnglish(page: Page, name: string, own: RegExp): Promise<void> {
  const dialog = page.getByRole('dialog', { name });
  await expect(dialog).toBeVisible();
  await expectEnglish(page, name, own, dialog);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
}

/** The rules of visual-smoke.spec.ts for the setup, with the picker in the title bar. */
async function expectSetupLayout(app: VaultaElectronApp, page: Page): Promise<void> {
  const submit = page.getByRole('button', { name: SET_UP });
  const picker = page.getByRole('combobox', { name: PICKER });
  for (const size of [
    { width: 1440, height: 900 },
    { width: 1280, height: 720 },
    { width: 1080, height: 680 },
  ]) {
    await resizeWindow(app, page, size);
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

async function resizeWindow(
  app: VaultaElectronApp,
  page: Page,
  size: { width: number; height: number },
): Promise<void> {
  await app.evaluate(({ BrowserWindow }, { width, height }) => {
    BrowserWindow.getAllWindows()[0]?.setContentSize(width, height);
  }, size);
  await expect
    .poll(() => page.evaluate(() => [window.innerWidth, window.innerHeight]))
    .toEqual([size.width, size.height]);
}
