/**
 * What the browser extension specs share (ADR 0012): the test pages on an https server, a
 * BrowserBridgeService as main runs it over any PipeTransport, Chromium with the unpacked test
 * variant, and the pairing and fill walks. tests/e2e/extension.spec.ts runs them on Linux with a
 * Node host stub and the node:net fake pipe, tests/e2e/extension-windows.spec.ts on Windows with
 * the real relay and the pipe server of the native module.
 */
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import { type BrowserContext, chromium, expect, type Page, type Worker } from '@playwright/test';

import type { PipeTransport } from '../../src/main/native/browser-pipe';
import {
  BROWSER_PAIRINGS_NAMESPACE,
  BrowserBridgeService,
} from '../../src/main/services/browser-bridge-service';

/** What the evaluated functions use in the service worker (no @types/chrome in the project). */
declare const chrome: {
  tabs: { query(filter: object): Promise<Array<{ id?: number; url?: string }>> };
};

export const EXTENSION = path.resolve('dist-extension-test');
/** The host of the e2e-flags variant (scripts/write-features.mjs), which the test variant uses. */
export const HOST_NAME = 'org.kryptris.browser.e2e';
export const PASSWORD = 'Erweiterung-Test-7f3a';

export type Messages = Record<string, { message: string }>;

export function catalogue(language: string): Messages {
  return JSON.parse(
    readFileSync(path.join(EXTENSION, '_locales', language, 'messages.json'), 'utf8'),
  ) as Messages;
}

/** A text of the extension's catalogue with its $1 placeholder filled in. */
export function text(messages: Messages, key: string, value = ''): string {
  const entry = messages[key];
  if (entry === undefined) throw new Error(`missing ${key}`);
  return entry.message.replace(/\$[A-Z]+\$/gu, value);
}

/** The test variant is built (pnpm build:extension-test) and asks for the e2e host. */
export function expectTestVariant(): void {
  expect(
    readdirSync(path.join(EXTENSION, 'assets')).some((file) =>
      readFileSync(path.join(EXTENSION, 'assets', file), 'utf8').includes(HOST_NAME),
    ),
    'pnpm build:extension-test',
  ).toBe(true);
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

export interface Servers {
  httpsPort: number;
  httpPort: number;
  /** Path of every request, by host. */
  hits: string[];
  close(): Promise<void>;
}

export async function startServers(directory: string): Promise<Servers> {
  const key = path.join(directory, 'key.pem');
  const cert = path.join(directory, 'cert.pem');
  // OpenSSL 3 `req` fails when it cannot open its default config file, which a Windows build
  // may not have; this minimal config makes the image's default irrelevant.
  const config = path.join(directory, 'req.cnf');
  writeFileSync(config, '[req]\ndistinguished_name = dn\n[dn]\n');
  execFileSync(
    'openssl',
    [
      'req',
      '-config',
      config,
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
    // An MSYS build of openssl (Git for Windows) would turn /CN=... into a path. stderr is kept,
    // so a failure shows openssl's own message.
    {
      stdio: ['ignore', 'ignore', 'pipe'],
      env: { ...process.env, MSYS2_ARG_CONV_EXCL: '*' },
    },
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

export interface Login {
  entryId: string;
  title: string;
  username: string;
  website: string;
  password: string;
}

/** The entries of the profile: one for kryptris.test, two for login., one each for other. and http. */
export function testLogins(servers: Servers): Login[] {
  return [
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
}

/**
 * A BrowserBridgeService as main runs it, with an in-memory profile, listening on `pipeName`
 * through `transport` (the fake pipe or the native one).
 */
export async function startBridge(logins: Login[], transport: PipeTransport, pipeName: string) {
  const stored = new Map<string, unknown>();
  const state = { unlocked: true, pendingCode: null as string | null };
  const notifications: string[] = [];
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
            websites: [website],
          })),
        ),
      get: (entryId) => {
        const login = logins.find((candidate) => candidate.entryId === entryId);
        return Promise.resolve(
          login === undefined
            ? null
            : { websites: [login.website], username: login.username, password: login.password },
        );
      },
    },
    loadTransport: () => transport,
    pipeName: () => pipeName,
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
    name: pipeName,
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
        (stored.get(BROWSER_PAIRINGS_NAMESPACE) as
          { pairings: Array<{ pairingId: string }> } | undefined) ?? { pairings: [] }
      ).pairings.map((pairing) => pairing.pairingId),
  };
}

export type Bridge = Awaited<ReturnType<typeof startBridge>>;

/** Chromium with the unpacked test variant, and the pages of the extension. */
export interface ExtensionBrowser {
  context: BrowserContext;
  worker: Worker;
  extensionId: string;
  /** Every request of the popup pages. */
  requests: string[];
  tabId(url: string): Promise<number>;
  /** Opens the test page and the popup for its tab (instead of a click on the toolbar). */
  openPopup(url: string): Promise<{ page: Page; popup: Page }>;
}

export async function launchExtension(
  userData: string,
  language: string,
  extraArgs: string[] = [],
): Promise<ExtensionBrowser> {
  const context = await chromium.launchPersistentContext(userData, {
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
      ...extraArgs,
    ],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;
  const requests: string[] = [];
  const tabId = (url: string) =>
    worker.evaluate(async (prefix) => {
      const tabs = await chrome.tabs.query({});
      const tab = tabs.find((candidate) => candidate.url?.startsWith(prefix) === true);
      if (tab?.id === undefined) throw new Error(`no tab ${prefix}`);
      return tab.id;
    }, url);
  return {
    context,
    worker,
    extensionId,
    requests,
    tabId,
    openPopup: async (url) => {
      const page = await context.newPage();
      await page.goto(url);
      const popup = await context.newPage();
      popup.on('request', (request) => requests.push(request.url()));
      await popup.goto(`chrome-extension://${extensionId}/popup.html?tab=${await tabId(url)}`);
      return { page, popup };
    },
  };
}

/** The host manifest Chromium reads (Native Messaging), for `hostPath`. */
export function hostManifest(extensionId: string, hostPath: string, description: string): string {
  return JSON.stringify({
    name: HOST_NAME,
    description,
    path: hostPath,
    type: 'stdio',
    allowed_origins: [`chrome-extension://${extensionId}/`],
  });
}

export async function expectState(popup: Page, expected: string): Promise<void> {
  await expect(popup.locator('#content')).toHaveAttribute('data-state', expected);
}

/**
 * Pairs with the code from Kryptris, starting from the popup for `url`: a wrong code first, which
 * the extension refuses itself, then the right one, then "Verbinden" in Kryptris. The pairing
 * runs in its own tab, which survives the switch to Kryptris; a real popup closes as soon as the
 * browser window loses focus.
 */
export async function pairWithCode(
  browser: ExtensionBrowser,
  bridge: Bridge,
  messages: Messages,
  url: string,
): Promise<void> {
  const pairingsBefore = bridge.pairingIds().length;
  const first = await browser.openPopup(url);
  await expectState(first.popup, 'not-paired');
  await expect(first.popup.locator('#content')).toContainText(text(messages, 'pairIntro'));
  const opened = browser.context.waitForEvent('page', (candidate) =>
    candidate.url().endsWith('/popup.html#pair'),
  );
  await first.popup.getByRole('button', { name: text(messages, 'pairStart') }).click();
  const pairing = await opened;
  await first.popup.close();
  await expectState(pairing, 'pairing');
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
  await expectState(pairing, 'paired');
  await expect(pairing.locator('#content')).toContainText(text(messages, 'pairNext'));
  expect(bridge.pairingIds()).toHaveLength(pairingsBefore + 1);
  await pairing.close();
  await first.page.close();
}

/**
 * The popup for the login page of `origin` lists exactly the entry "Kryptris Test"; a click
 * fills username and password with input and change events, never a key and never a submit.
 */
export async function fillOnClick(
  browser: ExtensionBrowser,
  bridge: Bridge,
  servers: Servers,
  messages: Messages,
  origin: string,
): Promise<void> {
  const handovers = bridge.bridge.handovers().length;
  const notifications = bridge.notifications.length;
  const { page, popup } = await browser.openPopup(`${origin}/login`);
  await expectState(popup, 'entries');

  // Only the entry of exactly this origin, with title and username.
  const items = popup.locator('li');
  await expect(items).toHaveCount(1);
  await expect(items).toContainText('Kryptris Test');
  await expect(items).toContainText('alice');
  expect(await page.locator('#pass').inputValue()).toBe('');

  await popup.getByRole('button', { name: text(messages, 'fillEntry', 'Kryptris Test') }).click();
  await expectState(popup, 'filled');
  await expect(popup.locator('#content')).toHaveText(text(messages, 'filled'));
  expect(await page.locator('#user').inputValue()).toBe('alice');
  expect(await page.locator('#pass').inputValue()).toBe(PASSWORD);
  expect(await page.locator('#search').inputValue()).toBe('');
  expect(await page.evaluate(() => (window as unknown as { events: string[] }).events)).toEqual([
    'user:input',
    'user:change',
    'pass:input',
    'pass:change',
  ]);
  // Never submitted: no key event (no Enter), no submit event, no request to the action.
  expect(page.url()).toBe(`${origin}/login`);
  expect(servers.hits.filter((hit) => hit.includes('/submitted'))).toEqual([]);
  expect(bridge.bridge.handovers()).toHaveLength(handovers + 1);
  expect(bridge.notifications).toHaveLength(notifications + 1);
  await page.close();
  await popup.close();
}
