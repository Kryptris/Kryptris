/**
 * ADR 0012, stage 7-5 step 6: the browser extension in Chromium under Linux. The unpacked test
 * variant (pnpm build:extension-test) talks over Native Messaging to a Node host stub
 * (extension-host-stub.mjs) in place of the relay, and the stub passes the frames to a real
 * BrowserBridgeService on the node:net fake pipe. So pairing with the typed code, find, get and the
 * fill in a local https page run end to end with the real protocol, in German and in English.
 *
 * Chromium finds the host manifest in <user data dir>/NativeMessagingHosts on Linux; the test writes
 * it once the extension's ID is known (the test variant has no fixed key). The test pages live on
 * https://*.kryptris.test, which --host-resolver-rules maps to 127.0.0.1 with a certificate made by
 * openssl for the run.
 *
 * The pairing runs in its own extension tab (popup.html#pair), because a real popup closes as soon
 * as the browser window loses focus, which the switch to the Kryptris dialog does.
 *
 * Not covered here: a real toolbar click and the real shortcut (Playwright can do neither; the
 * popup opens as a page for a named tab and the shortcut runs through a hook of the test variant),
 * so activeTab comes from the test variant's host_permissions; Edge. Those stay owner acceptance
 * items. The Windows registry lookup, the real relay and its two launch modes are the subject of
 * extension-windows.spec.ts (step 7). The shared helpers live in extension-support.ts.
 */
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { FakeBrowserPipe, fakePipeName } from '../../src/e2e-support/fake-browser-pipe';
import {
  type Bridge,
  catalogue,
  expectState as state,
  expectTestVariant,
  type ExtensionBrowser,
  fillOnClick,
  HOST_NAME,
  hostManifest,
  launchExtension,
  pairWithCode,
  PASSWORD,
  type Servers,
  startBridge,
  startServers,
  testLogins,
  text,
} from './extension-support';

test.skip(
  process.platform !== 'linux',
  'Chromium sucht Native-Messaging-Hosts nur unter Linux im Profilordner; Windows: extension-windows.spec.ts.',
);

const HOST_STUB = path.resolve('tests/e2e/extension-host-stub.mjs');

for (const language of ['de', 'en'] as const) {
  test.describe(`Kryptris-Erweiterung (${language})`, () => {
    test.describe.configure({ mode: 'serial' });

    const messages = catalogue(language);
    let directory = '';
    let servers: Servers;
    let browser: ExtensionBrowser;
    let bridge: Bridge;
    let hostLog = '';
    let manifestPath = '';

    const origin = (host: string) => `https://${host}:${servers.httpsPort}`;
    const openPopup = (url: string) => browser.openPopup(url);

    async function hostStarts(): Promise<number> {
      const log = await readFile(hostLog, 'utf8').catch(() => '');
      return log.split('\n').filter((line) => line.startsWith('start')).length;
    }

    test.beforeAll(async () => {
      expectTestVariant();
      directory = await mkdtemp(path.join(os.tmpdir(), 'kryptris-extension-'));
      servers = await startServers(directory);
      bridge = await startBridge(
        testLogins(servers),
        new FakeBrowserPipe(),
        fakePipeName(directory),
      );
      hostLog = path.join(directory, 'host.log');

      const userData = path.join(directory, 'profile');
      browser = await launchExtension(userData, language);

      const script = path.join(directory, 'host.sh');
      await writeFile(
        script,
        `#!/bin/sh\nexec ${JSON.stringify(process.execPath)} ${JSON.stringify(HOST_STUB)} ` +
          `${JSON.stringify(bridge.name)} ${JSON.stringify(hostLog)} "$@"\n`,
      );
      await chmod(script, 0o755);
      await mkdir(path.join(userData, 'NativeMessagingHosts'), { recursive: true });
      manifestPath = path.join(userData, 'NativeMessagingHosts', `${HOST_NAME}.json`);
      await writeFile(
        manifestPath,
        hostManifest(browser.extensionId, script, 'Kryptris e2e host stub'),
      );
    });

    test.afterAll(async () => {
      await browser?.context.close();
      await bridge?.bridge.stop();
      await servers?.close();
      if (directory !== '') await rm(directory, { recursive: true, force: true });
    });

    test('spricht die Sprache des Browsers', async () => {
      const { page, popup } = await openPopup(`${origin('kryptris.test')}/login`);
      expect(await popup.evaluate(() => document.documentElement.lang)).toBe(language);
      await expect(popup.locator('#host')).toHaveText(
        `${text(messages, 'website')}: kryptris.test:${servers.httpsPort}`,
      );
      await page.close();
      await popup.close();
    });

    test('koppelt mit dem Code aus Kryptris und füllt nur auf Klick, ohne Absenden', async () => {
      await pairWithCode(browser, bridge, messages, `${origin('kryptris.test')}/login`);
      expect(bridge.pairingIds()).toHaveLength(1);
      await fillOnClick(browser, bridge, servers, messages, origin('kryptris.test'));
      expect(bridge.bridge.handovers()).toHaveLength(1);

      // One port per action: find and get each started the host, and both ended with stdin EOF.
      await expect
        .poll(async () => (await readFile(hostLog, 'utf8')).match(/^exit 0$/gmu)?.length ?? 0)
        .toBeGreaterThanOrEqual(2);
    });

    test('Tastenkürzel füllt bei genau einem Eintrag, sonst öffnet es das Fenster', async () => {
      const page = await browser.context.newPage();
      await page.goto(`${origin('kryptris.test')}/login`);
      const single = await browser.tabId(`${origin('kryptris.test')}/login`);
      expect(
        await browser.worker.evaluate(
          (id) =>
            (
              globalThis as unknown as { kryptrisShortcut: (tab: number) => Promise<string> }
            ).kryptrisShortcut(id),
          single,
        ),
      ).toBe('filled');
      expect(await page.locator('#pass').inputValue()).toBe(PASSWORD);
      await page.close();

      const several = await browser.context.newPage();
      await several.goto(`${origin('login.kryptris.test')}/login`);
      const id = await browser.tabId(`${origin('login.kryptris.test')}/login`);
      expect(
        await browser.worker.evaluate(
          (tab) =>
            (
              globalThis as unknown as { kryptrisShortcut: (tab: number) => Promise<string> }
            ).kryptrisShortcut(tab),
          id,
        ),
      ).toBe('popup');
      expect(await several.locator('#pass').inputValue()).toBe('');
      await several.close();
    });

    test('keine Subdomain-Regel: login.kryptris.test hat nur seine eigenen Einträge', async () => {
      const { page, popup } = await openPopup(`${origin('login.kryptris.test')}/login`);
      await state(popup, 'entries');
      await expect(popup.locator('li')).toHaveCount(2);
      await expect(popup.locator('#content')).not.toContainText('Kryptris Test');
      await expect(popup.locator('li').nth(1)).toContainText(text(messages, 'noUsername'));
      await page.close();
      await popup.close();

      const other = await openPopup(`${origin('www.kryptris.test')}/login`);
      await state(other.popup, 'no-entries');
      await expect(other.popup.locator('#content')).toHaveText(
        text(messages, 'noEntries', `www.kryptris.test:${servers.httpsPort}`),
      );
      await other.page.close();
      await other.popup.close();
    });

    test('füllt nie einen iframe, nie nach einem Wechsel der Origin, nie abgeschottet', async () => {
      // The login form sits in a cross-origin iframe; only the top frame counts.
      const framed = await openPopup(`${origin('kryptris.test')}/frame`);
      await state(framed.popup, 'entries');
      const handovers = bridge.bridge.handovers().length;
      await framed.popup.getByRole('button', { name: text(messages, 'fill') }).click();
      await state(framed.popup, 'no-field');
      const inner = framed.page.frameLocator('#inner');
      await expect(inner.locator('#pass')).toHaveValue('');
      expect(bridge.bridge.handovers()).toHaveLength(handovers);
      await framed.page.close();
      await framed.popup.close();

      // The tab moved to another origin after the list was shown: nothing is requested.
      const moved = await openPopup(`${origin('kryptris.test')}/login`);
      await state(moved.popup, 'entries');
      await moved.page.goto(`${origin('evil.kryptris.test')}/login`);
      await moved.popup.getByRole('button', { name: text(messages, 'fill') }).click();
      await state(moved.popup, 'origin-changed');
      expect(await moved.page.locator('#pass').inputValue()).toBe('');
      expect(bridge.bridge.handovers()).toHaveLength(handovers);
      await moved.page.close();
      await moved.popup.close();

      // A sandboxed document has an opaque origin: no request to Kryptris at all.
      const starts = await hostStarts();
      const sandboxed = await openPopup(`${origin('kryptris.test')}/sandbox`);
      await state(sandboxed.popup, 'sandboxed');
      expect(await sandboxed.page.locator('#pass').inputValue()).toBe('');
      expect(await hostStarts()).toBe(starts);
      await sandboxed.page.close();
      await sandboxed.popup.close();
    });

    test('http-Seite: nur der Hinweis, keine Anfrage an Kryptris', async () => {
      const starts = await hostStarts();
      const { page, popup } = await openPopup(`http://kryptris.test:${servers.httpPort}/login`);
      await state(popup, 'http');
      await expect(popup.locator('#content')).toContainText(text(messages, 'httpHint'));
      await expect(popup.locator('#content')).toContainText(text(messages, 'nothingFilled'));
      expect(await hostStarts()).toBe(starts);
      await page.close();
      await popup.close();
    });

    test('gesperrt, pausiert, getrennt, nicht registriert: je ein Hinweis, nichts gefüllt', async () => {
      const url = `${origin('kryptris.test')}/login`;
      bridge.state.unlocked = false;
      await bridge.bridge.stop();
      const locked = await openPopup(url);
      await state(locked.popup, 'locked');
      await expect(locked.popup.locator('#content')).toContainText(text(messages, 'locked'));
      bridge.state.unlocked = true;
      await bridge.bridge.sync();
      await locked.popup.getByRole('button', { name: text(messages, 'retry') }).click();
      await state(locked.popup, 'entries');
      await locked.page.close();
      await locked.popup.close();

      await bridge.pauseAll();
      const paused = await openPopup(url);
      await state(paused.popup, 'paused');
      await expect(paused.popup.locator('#content')).toContainText(text(messages, 'paused'));
      await paused.page.close();
      await paused.popup.close();

      for (const pairingId of bridge.pairingIds()) await bridge.bridge.revoke(pairingId);
      const revoked = await openPopup(url);
      await state(revoked.popup, 'unknown-pairing');
      await expect(revoked.popup.locator('#content')).toContainText(
        text(messages, 'unknownPairing'),
      );
      await revoked.page.close();
      await revoked.popup.close();

      await rm(manifestPath);
      const missing = await openPopup(url);
      await state(missing.popup, 'host-missing');
      await expect(missing.popup.locator('#content')).toContainText(text(messages, 'hostMissing'));
      expect(await missing.page.locator('#pass').inputValue()).toBe('');
      await missing.page.close();
      await missing.popup.close();
    });

    test('keine Netzwerkanfrage: nur chrome-extension://, connect-src none greift', async () => {
      const { page, popup } = await openPopup(`http://kryptris.test:${servers.httpPort}/login`);
      const probe = `${origin('kryptris.test')}/probe-${language}`;
      const blocked = await popup.evaluate(async (url) => {
        try {
          await fetch(url);
          return false;
        } catch {
          return true;
        }
      }, probe);
      expect(blocked).toBe(true);
      // The service worker opens the native ports and fills for the shortcut; the CSP binds it too.
      const fromWorker = await browser.worker.evaluate(async (url) => {
        try {
          await fetch(url);
          return false;
        } catch {
          return true;
        }
      }, `${probe}-sw`);
      expect(fromWorker).toBe(true);
      expect(servers.hits.filter((hit) => hit.includes('/probe'))).toEqual([]);
      expect(browser.requests.length).toBeGreaterThan(0);
      expect(browser.requests.filter((url) => !url.startsWith('chrome-extension://'))).toEqual([]);
      // The servers saw only the test pages the test opened (and the browser's favicon requests).
      expect(
        servers.hits.filter((hit) => !/\/(?:login|frame|sandbox|favicon\.ico)$/u.test(hit)),
      ).toEqual([]);
      await page.close();
      await popup.close();
    });
  });
}
