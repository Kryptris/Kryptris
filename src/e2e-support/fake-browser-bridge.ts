import { writeFileSync } from 'node:fs';
import path from 'node:path';

import type { RegistrationBlocker, RegistrationState } from '../main/browser-registration';
import type { PipeTransport } from '../main/native/browser-pipe';
import { FakeBrowserPipe, fakePipeName } from './fake-browser-pipe';
import { FAKE_ADAPTER_MARKER } from './index';

/** The file in KRYPTRIS_E2E_DATA_DIR that names the fake pipe for the Playwright test. */
export const E2E_BROWSER_PIPE_FILE = 'browser-pipe-name.txt';

/** What main needs for the browser bridge, in place of the native pipe and reg.exe. */
export interface E2EBrowserBridge {
  readonly marker: string;
  readonly loadTransport: () => PipeTransport | null;
  readonly pipeName: () => string | null;
  readonly registration: {
    blocker(): Promise<RegistrationBlocker | null>;
    state(): Promise<RegistrationState>;
    sync(enabled: boolean): Promise<RegistrationState>;
    register(replaceStale: boolean): Promise<RegistrationState>;
    unregister(): Promise<RegistrationState>;
  };
}

const BLOCKERS: readonly RegistrationBlocker[] = [
  'feature-off',
  'not-windows',
  'not-installed',
  'legacy-data-folder',
  'no-extension-ids',
  'relay-missing',
  'relay-mismatch',
];

/**
 * The browser bridge of the e2e-flags build (ADR 0012): the node:net fake pipe in the test's data
 * folder and a registration in memory, so that the Playwright test can pair, find and get
 * through the real BrowserBridgeService and the real dialog on any platform. The test reads the
 * pipe's name from E2E_BROWSER_PIPE_FILE. KRYPTRIS_E2E_BROWSER_BLOCKER names a blocker, such as
 * `not-installed` for a ZIP copy; KRYPTRIS_E2E_BROWSER_STALE=1 starts with keys of another
 * relay. Null outside a test run. Never part of a release build (FAKE_ADAPTER_MARKER).
 */
export function createE2EBrowserBridge(): E2EBrowserBridge | null {
  const directory = process.env.KRYPTRIS_E2E_DATA_DIR;
  if (directory === undefined || !path.isAbsolute(directory)) return null;
  const pipe = new FakeBrowserPipe();
  const name = fakePipeName(directory);
  writeFileSync(path.join(directory, E2E_BROWSER_PIPE_FILE), name, 'utf8');
  const requested = process.env.KRYPTRIS_E2E_BROWSER_BLOCKER;
  const blocker = BLOCKERS.find((candidate) => candidate === requested) ?? null;
  let found: 'registered' | 'unregistered' | 'stale' =
    process.env.KRYPTRIS_E2E_BROWSER_STALE === '1' ? 'stale' : 'unregistered';
  const unavailable = (reason: RegistrationBlocker): RegistrationState => ({
    state: 'unavailable',
    reason,
  });
  const register = (replaceStale: boolean): Promise<RegistrationState> => {
    if (blocker !== null) return Promise.resolve(unavailable(blocker));
    if (found === 'stale' && !replaceStale) return Promise.resolve({ state: 'stale' });
    found = 'registered';
    return Promise.resolve({ state: 'registered' });
  };
  const unregister = (): Promise<RegistrationState> => {
    if (found === 'registered') found = 'unregistered';
    return Promise.resolve({ state: found });
  };
  return {
    marker: FAKE_ADAPTER_MARKER,
    loadTransport: () => pipe,
    pipeName: () => name,
    registration: {
      blocker: () => Promise.resolve(blocker),
      state: () =>
        Promise.resolve(
          found === 'stale'
            ? { state: 'stale' }
            : blocker !== null
              ? unavailable(blocker)
              : { state: found },
        ),
      sync: (enabled) => (enabled ? register(false) : unregister()),
      register,
      unregister,
    },
  };
}
