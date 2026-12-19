/**
 * ADR 0012, stage 7-5 step 7: the browser extension on Windows with the real pieces. Chromium (the
 * Chrome for Testing build of Playwright) finds the host through the registry, starts the real
 * kryptris-browser-host.exe of the e2e-flags variant, and the relay reaches a BrowserBridgeService
 * on the pipe server of the native module. Pairing with the typed code, find, get and the fill in
 * a local https page run once in each launch mode of NativeHostsExecutablesLaunchDirectly: 0
 * (through cmd.exe) and 1 (directly). The registry keys and the policy are explained in
 * windows-native-host.ts.
 *
 * That the relay really started in the mode under test is seen from outside, so the shipped relay
 * carries nothing for the test (R13): the pipe server reports every connection, and on the first
 * frame of each connection, while the relay waits for the answer, a process snapshot shows its
 * parent (cmd.exe below chrome.exe, or chrome.exe) and its command line with the extension's
 * origin. A failed test prints the pipe name, the registry, Chromium's policy page, the relays
 * and the pipe events.
 *
 * Runs only on Windows with KRYPTRIS_E2E_WINDOWS_HOST=1 (the native-x64 job of ci.yml), because it
 * writes HKCU keys and policies, which would also reach a real Chrome of the user. It refuses to
 * overwrite entries it did not write and removes its own in afterAll; the CI job removes them
 * once more at the end. KRYPTRIS_E2E_NATIVE_MODULE and KRYPTRIS_E2E_RELAY name the built files.
 */
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { chromium, expect, test } from '@playwright/test';

import {
  browserPipeName,
  createBrowserPipeLoader,
  type PipeHandler,
  type PipeTransport,
} from '../../src/main/native/browser-pipe';
import {
  type Bridge,
  catalogue,
  expectTestVariant,
  type ExtensionBrowser,
  fillOnClick,
  HOST_NAME,
  hostManifest,
  launchExtension,
  pairWithCode,
  type Servers,
  startBridge,
  startServers,
  testLogins,
} from './extension-support';
import {
  hostKeys,
  LAUNCH_POLICY,
  launchModeOf,
  type LaunchMode,
  policyKeys,
  RegistryChanges,
  type RelayProcess,
  relayProcesses,
} from './windows-native-host';

test.skip(
  process.platform !== 'win32',
  'Registry, Relay und Pipe-Server gibt es nur unter Windows.',
);
test.skip(
  process.env.KRYPTRIS_E2E_WINDOWS_HOST !== '1',
  'Schreibt Schlüssel und Richtlinien in HKCU; nur mit KRYPTRIS_E2E_WINDOWS_HOST=1 (CI).',
);

/** The pipe prefix of the e2e-flags variant (scripts/write-features.mjs), as the relay has it. */
const E2E_PIPE_PREFIX = 'kryptris-browser-e2e-';
const LANGUAGE = 'de';

const MODES: Array<{ mode: LaunchMode; policy: number; title: string }> = [
  { mode: 'cmd', policy: 0, title: 'über cmd.exe (Richtlinie 0)' },
  { mode: 'direct', policy: 1, title: 'direkt (Richtlinie 1)' },
];

function required(name: string): string {
  const value = process.env[name];
  if (value === undefined || value === '') throw new Error(`${name} fehlt.`);
  return value;
}

/** The transport of the native module, loaded once per worker like main loads it. */
const loadNativeTransport = createBrowserPipeLoader({
  available: true,
  platform: 'win32',
  resourcesPath: '',
  dlopen: (module) => {
    process.dlopen(module, required('KRYPTRIS_E2E_NATIVE_MODULE'));
  },
});

/**
 * Passes everything to the native transport and records what the relays do: connections,
 * close reasons, and the relay processes seen on the first frame of each connection, which waits
 * for the snapshot (the relay is blocked on its answer then, so it is alive).
 */
class ObservedTransport implements PipeTransport {
  public opens = 0;
  public readonly closes: string[] = [];
  public readonly errors: string[] = [];
  public readonly relays: RelayProcess[] = [];
  private readonly inspected = new Set<number>();

  public constructor(private readonly inner: PipeTransport) {}

  public start(name: string, handler: PipeHandler): Promise<void> {
    return this.inner.start(name, {
      onOpen: (connId) => {
        this.opens += 1;
        handler.onOpen(connId);
      },
      onFrame: (connId, payload) => {
        if (this.inspected.has(connId)) {
          handler.onFrame(connId, payload);
          return;
        }
        this.inspected.add(connId);
        void relayProcesses()
          .then(
            (relays) => this.relays.push(...relays),
            (error: unknown) => this.errors.push(`snapshot: ${String(error)}`),
          )
          .finally(() => {
            try {
              handler.onFrame(connId, payload);
            } catch (error) {
              this.errors.push(`handler: ${String(error)}`);
            }
          });
      },
      onClose: (connId, reason) => {
        this.closes.push(reason);
        handler.onClose(connId, reason);
      },
      onError: (reason) => {
        this.errors.push(`server: ${reason}`);
        handler.onError(reason);
      },
    });
  }

  public send(connId: number, payload: Buffer): void {
    this.inner.send(connId, payload);
  }

  public close(connId: number): void {
    this.inner.close(connId);
  }

  public stop(): Promise<void> {
    return this.inner.stop();
  }
}

/** The lines of chrome://policy around the launch policy (custom elements, so shadow roots too). */
async function policyPage(browser: ExtensionBrowser): Promise<string> {
  const page = await browser.context.newPage();
  try {
    await page.goto('chrome://policy');
    await page
      .getByText(LAUNCH_POLICY)
      .first()
      .waitFor({ timeout: 5_000 })
      .catch(() => undefined);
    const lines = await page.evaluate(() => {
      const parts: string[] = [];
      const walk = (node: Node): void => {
        if (node.nodeType === Node.TEXT_NODE) parts.push((node.textContent ?? '').trim());
        if (node instanceof Element && node.shadowRoot !== null) walk(node.shadowRoot);
        for (const child of Array.from(node.childNodes)) walk(child);
      };
      walk(document.body);
      return parts.filter((part) => part !== '').map((part) => part.slice(0, 120));
    });
    const at = lines.findIndex((line) => line.includes('NativeHosts'));
    return at === -1
      ? `chrome://policy nennt ${LAUNCH_POLICY} nicht. Anfang: ${lines.slice(0, 30).join(' | ')}`
      : lines.slice(at, at + 8).join(' | ');
  } catch (error) {
    return `chrome://policy nicht lesbar: ${String(error)}`;
  } finally {
    await page.close();
  }
}

for (const { mode, policy, title } of MODES) {
  test.describe(`Kryptris-Erweiterung mit echtem Relay, Start ${title}`, () => {
    test.describe.configure({ mode: 'serial' });

    const messages = catalogue(LANGUAGE);
    const registry = new RegistryChanges();
    let browserExe = '';
    let directory = '';
    let chromeLog = '';
    let relay = '';
    let pipeName = '';
    let manifestPath = '';
    let servers: Servers;
    let transport: ObservedTransport;
    let bridge: Bridge;
    let browser: ExtensionBrowser;

    const origin = () => `https://kryptris.test:${servers.httpsPort}`;

    /** Every relay seen so far was started in `mode` by Chromium for this extension. */
    function expectRelaysInMode(): void {
      const ours = transport.relays.filter(
        (relayProcess) => relayProcess.path?.toLowerCase() === relay.toLowerCase(),
      );
      console.log(
        `Relays (${mode}): ` +
          ours.map((one) => `${one.pid} <- ${one.parent} <- ${one.grandparent}`).join(', '),
      );
      expect(ours.length, 'Relay-Prozesse beim ersten Rahmen').toBeGreaterThan(0);
      for (const relayProcess of ours) {
        expect(launchModeOf(relayProcess, browserExe), JSON.stringify(relayProcess)).toBe(mode);
        expect(relayProcess.commandLine ?? '').toContain(
          `chrome-extension://${browser.extensionId}/`,
        );
      }
    }

    /** Chromium's own lines about Native Messaging (--enable-logging), for a failed run. */
    async function chromeLogLines(): Promise<string> {
      const log = await readFile(chromeLog, 'utf8').catch((error: unknown) => String(error));
      return log
        .split(/\r?\n/u)
        .filter((line) => /native|messaging|polic/iu.test(line))
        .slice(-40)
        .join('\n')
        .replace(/^$/u, '(keine Zeile zu Native Messaging oder Richtlinien)');
    }

    test.beforeAll(async () => {
      expectTestVariant();
      relay = path.resolve(required('KRYPTRIS_E2E_RELAY'));
      browserExe = path.basename(chromium.executablePath());
      directory = await mkdtemp(path.join(os.tmpdir(), 'kryptris-extension-windows-'));
      // Before the start: Chromium reads the policy once (dynamic_refresh: false).
      for (const key of policyKeys()) registry.setDword(key, LAUNCH_POLICY, policy);

      servers = await startServers(directory);
      // Warms up PowerShell and CIM, so the first snapshot during a test is not the slowest.
      console.log(`Relays vor dem Start: ${JSON.stringify(await relayProcesses())}`);
      const native = loadNativeTransport();
      if (native === null) throw new Error('Das native Modul ließ sich nicht laden.');
      transport = new ObservedTransport(native);
      // The relay derives the name from %APPDATA%, which it inherits from Chromium.
      pipeName = browserPipeName(required('APPDATA'), E2E_PIPE_PREFIX);
      try {
        bridge = await startBridge(testLogins(servers), transport, pipeName);
      } catch (error) {
        throw new Error(`Kein Pipe-Server auf ${pipeName}: ${String(error)}`, { cause: error });
      }
      expect(bridge.bridge.isListening).toBe(true);

      chromeLog = path.join(directory, 'chrome.log');
      browser = await launchExtension(path.join(directory, 'profile'), LANGUAGE, [
        '--enable-logging',
        `--log-file=${chromeLog}`,
      ]);
      manifestPath = path.join(directory, `${HOST_NAME}.json`);
      await writeFile(manifestPath, hostManifest(browser.extensionId, relay, 'Kryptris e2e relay'));
      for (const key of hostKeys(HOST_NAME)) registry.setDefault(key, manifestPath);
      console.log(
        [
          `Start ${mode}: Pipe ${pipeName}`,
          `Relay ${relay}`,
          `Manifest ${manifestPath}`,
          `Browser ${chromium.executablePath()}`,
          `Richtlinie laut chrome://policy: ${await policyPage(browser)}`,
        ].join('\n'),
      );
    });

    test.afterEach(async () => {
      const info = test.info();
      if (info.status === info.expectedStatus) return;
      const now = await relayProcesses().catch((error: unknown) => String(error));
      console.log(
        [
          `--- Diagnose (${mode}, Richtlinie ${policy}) ---`,
          `Pipe ${pipeName}, lauscht: ${String(bridge?.bridge.isListening)}`,
          `Verbindungen ${transport?.opens}, Enden ${JSON.stringify(transport?.closes)}`,
          `Fehler ${JSON.stringify(transport?.errors)}`,
          `Relays beim ersten Rahmen ${JSON.stringify(transport?.relays)}`,
          `Relays jetzt ${JSON.stringify(now)}`,
          `Registry:\n${registry.dump([...hostKeys(HOST_NAME), ...policyKeys()])}`,
          browser === undefined ? '' : `chrome://policy: ${await policyPage(browser)}`,
          `Chromium-Protokoll:\n${await chromeLogLines()}`,
        ].join('\n'),
      );
    });

    test.afterAll(async () => {
      // The registry is restored whatever fails before, or the next launch mode would refuse to
      // write over these entries. Chromium may hold its log or profile files a moment longer.
      try {
        await browser?.context.close();
        await bridge?.bridge.stop();
        await servers?.close();
      } finally {
        try {
          registry.restore();
        } finally {
          if (directory !== '') {
            await rm(directory, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
          }
        }
      }
    });

    test('koppelt über das Relay, das Chromium in dieser Startart startet', async () => {
      await pairWithCode(browser, bridge, messages, `${origin()}/login`);
      expect(transport.opens).toBeGreaterThan(0);
      expectRelaysInMode();
    });

    test('sucht und füllt über das echte Relay und den nativen Pipe-Server', async () => {
      const before = transport.opens;
      await fillOnClick(browser, bridge, servers, messages, origin());
      // One port for find and one for get, each a relay of its own.
      expect(transport.opens - before).toBeGreaterThanOrEqual(2);
      expectRelaysInMode();
    });
  });
}
