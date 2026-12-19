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
 * so activeTab comes from the test variant's host_permissions; the Windows registry lookup, the
 * real relay and the launch modes (step 7); Edge. Those stay owner acceptance items.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';

import {
  type BrowserContext,
  chromium,
  expect,
  type Page,
  test,
  type Worker,
} from '@playwright/test';

import { FakeBrowserPipe, fakePipeName } from '../../src/e2e-support/fake-browser-pipe';
import {
  BROWSER_PAIRINGS_NAMESPACE,
  BrowserBridgeService,
} from '../../src/main/services/browser-bridge-service';

/** What the evaluated functions use in the service worker (no @types/chrome in the project). */
declare const chrome: {
  tabs: { query(filter: object): Promise<Array<{ id?: number; url?: string }>> };
};

test.skip(
  process.platform !== 'linux',
  'Chromium sucht Native-Messaging-Hosts nur unter Linux im Profilordner; Windows: Schritt 7.',
);

const EXTENSION = path.resolve('dist-extension-test');
const HOST_STUB = path.resolve('tests/e2e/extension-host-stub.mjs');
/** The host of the e2e-flags variant (scripts/write-features.mjs), which the test variant uses. */
const HOST_NAME = 'org.kryptris.browser.e2e';
const PASSWORD = 'Erweiterung-Test-7f3a';

type Messages = Record<string, { message: string }>;

function catalogue(language: string): Messages {
  return JSON.parse(
    readFileSync(path.join(EXTENSION, '_locales', language, 'messages.json'), 'utf8'),
  ) as Messages;
}

/** A text of the extension's catalogue with its $1 placeholder filled in. */
function text(messages: Messages, key: string, value = ''): string {
  const entry = messages[key];
  if (entry === undefined) throw new Error(`missing ${key}`);
  return entry.message.replace(/\$[A-Z]+\$/gu, value);
}

const LOGIN_PAGE = `<!doctype html><title>Login</title>
<form action="/submitted" method="post">
  <input id="search" type="search" />
  <input id="user" type="text" name="user" />
  <input id="pass" type="password" name="pass" />
  <button>Anmelden</button>
</form>
<script>
  window.events = [];
  for (const id of ['user', 'pass']) {
    for (const type of ['input', 'change']) {
      document.getElementById(id).addEventListener(type, () => window.events.push(id + ':' + type));
    }
  }
  // Any key the fill would send, Enter above all, would show up here.
  for (const type of ['keydown', 'keypress', 'keyup']) {
    document.addEventListener(type, (event) => window.events.push(type + ':' + event.key), true);
  }
  document.querySelector('form').addEventListener('submit', () => window.events.push('submit'));
</script>`;

interface Servers {
  httpsPort: number;
  httpPort: number;
  /** Path of every request, by host. */
  hits: string[];
  close(): Promise<void>;
}

async function startServers(directory: string): Promise<Servers> {
  const key = path.join(directory, 'key.pem');
  const cert = path.join(directory, 'cert.pem');
  execFileSync(
    'openssl',
    [
      'req',
      '-x509',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-keyout',
      key,
      '-out',
      cert,
      '-days',
      '1',
      '-subj',
      '/CN=kryptris.test',
      '-addext',
      'subjectAltName=DNS:kryptris.test,DNS:*.kryptris.test',
    ],
    { stdio: 'ignore' },
  );
  const hits: string[] = [];
  let httpsPort = 0;
  const handler: http.RequestListener = (request, response) => {
    const host = (request.headers.host ?? '').replace(/:\d+$/u, '');
    const url = request.url ?? '/';
    hits.push(`${host}${url}`);
    if (url === '/sandbox') {
      response.writeHead(200, {
        'content-type': 'text/html',
        'content-security-policy': 'sandbox allow-scripts allow-forms',
      });
      response.end(LOGIN_PAGE);
      return;
    }
    if (url === '/frame') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(
        `<!doctype html><title>Frame</title><p>Kein Formular</p>` +
          `<iframe id="inner" src="https://other.kryptris.test:${httpsPort}/login"></iframe>`,
      );
      return;
    }
    if (url === '/login') {
      response.writeHead(200, { 'content-type': 'text/html' });
      response.end(LOGIN_PAGE);
      return;
    }
    response.writeHead(404);
    response.end();
  };
  const secure = https.createServer(
    { key: await readFile(key), cert: await readFile(cert) },
    handler,
  );
  const plain = http.createServer(handler);
  await new Promise<void>((resolve) => secure.listen(0, '127.0.0.1', resolve));
  await new Promise<void>((resolve) => plain.listen(0, '127.0.0.1', resolve));
  httpsPort = (secure.address() as AddressInfo).port;
  return {
    httpsPort,
    httpPort: (plain.address() as AddressInfo).port,
    hits,
    close: async () => {
      secure.closeAllConnections();
      plain.closeAllConnections();
      await new Promise((resolve) => secure.close(resolve));
      await new Promise((resolve) => plain.close(resolve));
    },
  };
}

interface Login {
  entryId: string;
  title: string;
  username: string;
  website: string;
  password: string;
}

/** A BrowserBridgeService as main runs it, with the fake pipe and an in-memory profile. */
async function startBridge(directory: string, logins: Login[]) {
  const stored = new Map<string, unknown>();
  const state = { unlocked: true, pendingCode: null as string | null };
  const notifications: string[] = [];
  const pipe = new FakeBrowserPipe();
  const name = fakePipeName(directory);
  let decide: ((value: { browserName: string } | null) => void) | null = null;
  const bridge = new BrowserBridgeService({
    store: {
      getProtectedMetadata: <T>(namespace: string) =>
        Promise.resolve(
          stored.has(namespace) ? (structuredClone(stored.get(namespace)) as T) : null,
        ),
      setProtectedMetadata: (namespace, value) => {
        stored.set(namespace, structuredClone(value));
        return Promise.resolve();
      },
    },
    logins: {
      candidates: () =>
        Promise.resolve(
          logins.map(({ entryId, title, username, website }) => ({
            entryId,
            title,
            username,
            website,
          })),
        ),
      get: (entryId) => {
        const login = logins.find((candidate) => candidate.entryId === entryId);
        return Promise.resolve(
          login === undefined
            ? null
            : { website: login.website, username: login.username, password: login.password },
        );
      },
    },
    loadTransport: () => pipe,
    pipeName: () => name,
    isUnlocked: () => state.unlocked,
    verifyMasterPassword: () => Promise.resolve(),
    // The dialog "Browser-Erweiterung verbinden?": the test reads the code and clicks later.
    confirmPairing: ({ code }) => {
      state.pendingCode = code;
      return new Promise((resolve) => {
        decide = resolve;
      });
    },
    notify: (message) => notifications.push(message),
    recordHandover: () => Promise.resolve(),
  });
  await bridge.setEnabled(true, 'master');
  return {
    bridge,
    pipe,
    name,
    state,
    notifications,
    /** "Verbinden" in the Kryptris dialog. */
    connect: () => decide?.({ browserName: 'Chromium' }),
    /** Pauses every pairing in the stored profile, as a breached limit does. */
    pauseAll: async () => {
      const current = stored.get(BROWSER_PAIRINGS_NAMESPACE) as {
        pairings: Array<{ paused: boolean }>;
      };
      for (const pairing of current.pairings) pairing.paused = true;
      await bridge.sync();
    },
    pairingIds: () =>
      (
        stored.get(BROWSER_PAIRINGS_NAMESPACE) as { pairings: Array<{ pairingId: string }> }
      ).pairings.map((pairing) => pairing.pairingId),
  };
}

for (const language of ['de', 'en'] as const) {
  test.describe(`Kryptris-Erweiterung (${language})`, () => {
    test.describe.configure({ mode: 'serial' });

    const messages = catalogue(language);
    let directory = '';
    let servers: Servers;
    let context: BrowserContext;
    let worker: Worker;
    let extensionId = '';
    let bridge: Awaited<ReturnType<typeof startBridge>>;
    let hostLog = '';
    let manifestPath = '';
    /** Every request of the popup pages. */
    const extensionRequests: string[] = [];

    const origin = (host: string) => `https://${host}:${servers.httpsPort}`;

    async function tabId(url: string): Promise<number> {
      return worker.evaluate(async (prefix) => {
        const tabs = await chrome.tabs.query({});
        const tab = tabs.find((candidate) => candidate.url?.startsWith(prefix) === true);
        if (tab?.id === undefined) throw new Error(`no tab ${prefix}`);
        return tab.id;
      }, url);
    }

    /** Opens the test page and the popup for its tab (instead of a click on the toolbar). */
    async function openPopup(url: string): Promise<{ page: Page; popup: Page }> {
      const page = await context.newPage();
      await page.goto(url);
      const popup = await context.newPage();
      popup.on('request', (request) => extensionRequests.push(request.url()));
      await popup.goto(`chrome-extension://${extensionId}/popup.html?tab=${await tabId(url)}`);
      return { page, popup };
    }

    async function state(popup: Page, expected: string): Promise<void> {
      await expect(popup.locator('#content')).toHaveAttribute('data-state', expected);
    }

    async function hostStarts(): Promise<number> {
      const log = await readFile(hostLog, 'utf8').catch(() => '');
      return log.split('\n').filter((line) => line.startsWith('start')).length;
    }

    test.beforeAll(async () => {
      expect(
        readdirSync(path.join(EXTENSION, 'assets')).some((file) =>
          readFileSync(path.join(EXTENSION, 'assets', file), 'utf8').includes(HOST_NAME),
        ),
        'pnpm build:extension-test',
      ).toBe(true);
      directory = await mkdtemp(path.join(os.tmpdir(), 'kryptris-extension-'));
      servers = await startServers(directory);
      const logins: Login[] = [
        {
          entryId: randomUUID(),
          title: 'Kryptris Test',
          username: 'alice',
          website: `kryptris.test:${servers.httpsPort}/login`,
          password: PASSWORD,
        },
        {
          entryId: randomUUID(),
          title: 'Konto A',
          username: 'anna',
          website: `https://login.kryptris.test:${servers.httpsPort}`,
          password: 'A-geheim',
        },
        {
          entryId: randomUUID(),
          title: 'Konto B',
          username: '',
          website: `https://login.kryptris.test:${servers.httpsPort}/`,
          password: 'B-geheim',
        },
        {
          entryId: randomUUID(),
          title: 'Rahmen',
          username: 'frame',
          website: `https://other.kryptris.test:${servers.httpsPort}`,
          password: 'Rahmen-geheim',
        },
        {
          entryId: randomUUID(),
          title: 'Unverschlüsselt',
          username: 'plain',
          website: `http://kryptris.test:${servers.httpPort}`,
          password: 'Klartext',
        },
      ];
      bridge = await startBridge(directory, logins);
      hostLog = path.join(directory, 'host.log');

      const userData = path.join(directory, 'profile');
      context = await chromium.launchPersistentContext(userData, {
        channel: 'chromium',
        headless: true,
        ignoreHTTPSErrors: true,
        locale: language,
        args: [
          `--disable-extensions-except=${EXTENSION}`,
          `--load-extension=${EXTENSION}`,
          `--lang=${language}`,
          '--no-proxy-server',
          '--host-resolver-rules=MAP kryptris.test 127.0.0.1, MAP *.kryptris.test 127.0.0.1',
        ],
      });
      worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
      extensionId = new URL(worker.url()).host;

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
        JSON.stringify({
          name: HOST_NAME,
          description: 'Kryptris e2e host stub',
          path: script,
          type: 'stdio',
          allowed_origins: [`chrome-extension://${extensionId}/`],
        }),
      );
    });

    test.afterAll(async () => {
      await context?.close();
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
      const first = await openPopup(`${origin('kryptris.test')}/login`);
      await state(first.popup, 'not-paired');
      await expect(first.popup.locator('#content')).toContainText(text(messages, 'pairIntro'));
      // The pairing runs in its own tab, which survives the switch to Kryptris; a real popup
      // closes as soon as the browser window loses focus.
      const opened = context.waitForEvent('page', (candidate) =>
        candidate.url().endsWith('/popup.html#pair'),
      );
      await first.popup.getByRole('button', { name: text(messages, 'pairStart') }).click();
      const pairing = await opened;
      await first.popup.close();
      await state(pairing, 'pairing');
      await expect.poll(() => bridge.state.pendingCode).not.toBeNull();
      const code = bridge.state.pendingCode ?? '';
      const field = pairing.getByLabel(text(messages, 'pairCodePrompt'));

      // A wrong code is refused by the extension itself and may be typed again.
      await field.fill(code === '000000' ? '111111' : '000000');
      await pairing.getByRole('button', { name: text(messages, 'pairConfirm') }).click();
      await expect(pairing.getByRole('status')).toHaveText(text(messages, 'pairCodeMismatch'));

      await field.fill(code);
      await pairing.getByRole('button', { name: text(messages, 'pairConfirm') }).click();
      await expect(pairing.getByRole('status')).toHaveText(text(messages, 'pairWaiting'));
      // Stands in for the switch to the Kryptris window and the click on "Verbinden" there.
      await first.page.bringToFront();
      bridge.connect();
      await state(pairing, 'paired');
      await expect(pairing.locator('#content')).toContainText(text(messages, 'pairNext'));
      expect(bridge.pairingIds()).toHaveLength(1);
      await pairing.close();
      await first.page.close();

      const { page, popup } = await openPopup(`${origin('kryptris.test')}/login`);
      await state(popup, 'entries');

      // Only the entry of exactly this origin, with title and username.
      const items = popup.locator('li');
      await expect(items).toHaveCount(1);
      await expect(items).toContainText('Kryptris Test');
      await expect(items).toContainText('alice');
      expect(await page.locator('#pass').inputValue()).toBe('');

      await popup
        .getByRole('button', { name: text(messages, 'fillEntry', 'Kryptris Test') })
        .click();
      await state(popup, 'filled');
      await expect(popup.locator('#content')).toHaveText(text(messages, 'filled'));
      expect(await page.locator('#user').inputValue()).toBe('alice');
      expect(await page.locator('#pass').inputValue()).toBe(PASSWORD);
      expect(await page.locator('#search').inputValue()).toBe('');
      expect(await page.evaluate(() => (window as unknown as { events: string[] }).events)).toEqual(
        ['user:input', 'user:change', 'pass:input', 'pass:change'],
      );
      // Never submitted: no key event (no Enter), no submit event, no request to the action.
      expect(page.url()).toBe(`${origin('kryptris.test')}/login`);
      expect(servers.hits.filter((hit) => hit.includes('/submitted'))).toEqual([]);
      expect(bridge.bridge.handovers()).toHaveLength(1);
      expect(bridge.notifications).toHaveLength(1);

      // One port per action: find and get each started the host, and both ended with stdin EOF.
      await expect
        .poll(async () => (await readFile(hostLog, 'utf8')).match(/^exit 0$/gmu)?.length ?? 0)
        .toBeGreaterThanOrEqual(2);
      await page.close();
      await popup.close();
    });

    test('Tastenkürzel füllt bei genau einem Eintrag, sonst öffnet es das Fenster', async () => {
      const page = await context.newPage();
      await page.goto(`${origin('kryptris.test')}/login`);
      const single = await tabId(`${origin('kryptris.test')}/login`);
      expect(
        await worker.evaluate(
          (id) =>
            (
              globalThis as unknown as { kryptrisShortcut: (tab: number) => Promise<string> }
            ).kryptrisShortcut(id),
          single,
        ),
      ).toBe('filled');
      expect(await page.locator('#pass').inputValue()).toBe(PASSWORD);
      await page.close();

      const several = await context.newPage();
      await several.goto(`${origin('login.kryptris.test')}/login`);
      const id = await tabId(`${origin('login.kryptris.test')}/login`);
      expect(
        await worker.evaluate(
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
      const fromWorker = await worker.evaluate(async (url) => {
        try {
          await fetch(url);
          return false;
        } catch {
          return true;
        }
      }, `${probe}-sw`);
      expect(fromWorker).toBe(true);
      expect(servers.hits.filter((hit) => hit.includes('/probe'))).toEqual([]);
      expect(extensionRequests.length).toBeGreaterThan(0);
      expect(extensionRequests.filter((url) => !url.startsWith('chrome-extension://'))).toEqual([]);
      // The servers saw only the test pages the test opened (and the browser's favicon requests).
      expect(
        servers.hits.filter((hit) => !/\/(?:login|frame|sandbox|favicon\.ico)$/u.test(hit)),
      ).toEqual([]);
      await page.close();
      await popup.close();
    });
  });
}
