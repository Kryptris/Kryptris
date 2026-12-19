import { writeFile } from 'node:fs/promises';
import path from 'node:path';

import { app } from 'electron';

import { BrowserHostRegistration, createRegExe } from '../main/browser-registration';
import { DATA_DIR_NAME } from '../shared/features.generated';
import { FAKE_ADAPTER_MARKER } from './index';

/** The argument the installer test of windows-release.yml starts the installed app with. */
export const INSTALLER_TEST_ARGUMENT = '--kryptris-e2e-register-browser-host';

/**
 * The installer test of windows-release.yml (ADR 0012, R6 and R7): the e2e-flags build, installed
 * by its own NSIS installer, registers its packaged relay with the real BrowserHostRegistration
 * and reg.exe, exactly as main does on unlock with the switch on, and ends without opening a
 * window or a vault. Only the e2e-flags build has it (src/main/e2e-adapters.generated.ts); a
 * release build never contains it (FAKE_ADAPTER_MARKER). Returns null without the argument.
 *
 * The exit code is 0 for `registered` and 1 otherwise; with KRYPTRIS_E2E_REGISTRATION_REPORT set,
 * the state and both paths are written there as JSON for the workflow's diagnostics.
 */
export function runInstallerRegistrationTest(argv: readonly string[]): Promise<number> | null {
  if (!argv.includes(INSTALLER_TEST_ARGUMENT)) return null;
  return register().catch(async (error: unknown) => {
    await report({ marker: FAKE_ADAPTER_MARKER, error: String(error) });
    return 1;
  });
}

async function register(): Promise<number> {
  const appData = app.getPath('appData');
  const registration = new BrowserHostRegistration({
    execPath: process.execPath,
    resourcesPath: process.resourcesPath,
    appData,
    localAppData: process.env.LOCALAPPDATA,
    dataFolder: path.join(appData, DATA_DIR_NAME),
    registry: createRegExe(),
  });
  const state = await registration.register(false);
  await report({
    marker: FAKE_ADAPTER_MARKER,
    state,
    relayPath: registration.relayPath,
    manifestPath: registration.manifestPath,
  });
  return state.state === 'registered' ? 0 : 1;
}

async function report(value: Record<string, unknown>): Promise<void> {
  const file = process.env.KRYPTRIS_E2E_REGISTRATION_REPORT;
  if (file !== undefined && path.isAbsolute(file)) {
    await writeFile(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  }
}
