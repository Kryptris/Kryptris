import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('electron', () => ({ app: { getPath: () => os.tmpdir() } }));

import {
  INSTALLER_TEST_ARGUMENT,
  runInstallerRegistrationTest,
} from '../../src/e2e-support/installer-registration';
import { FAKE_ADAPTER_MARKER } from '../../src/e2e-support';

const directories: string[] = [];

afterEach(async () => {
  vi.unstubAllEnvs();
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('installer-registration (e2e-flags only)', () => {
  it('does nothing without its argument', () => {
    expect(runInstallerRegistrationTest(['Kryptris E2E.exe'])).toBeNull();
    expect(runInstallerRegistrationTest(['x', `${INSTALLER_TEST_ARGUMENT}=1`])).toBeNull();
  });

  it('exits with 1 and reports the state when the relay cannot be registered', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-installer-test-'));
    directories.push(dir);
    const report = path.join(dir, 'report.json');
    vi.stubEnv('KRYPTRIS_E2E_REGISTRATION_REPORT', report);
    const platform = Object.getOwnPropertyDescriptor(process, 'platform');
    Object.defineProperty(process, 'platform', { value: 'linux' });
    Object.defineProperty(process, 'resourcesPath', { value: dir, configurable: true });
    try {
      await expect(
        runInstallerRegistrationTest(['Kryptris E2E.exe', INSTALLER_TEST_ARGUMENT]),
      ).resolves.toBe(1);
    } finally {
      if (platform !== undefined) Object.defineProperty(process, 'platform', platform);
      Reflect.deleteProperty(process, 'resourcesPath');
    }
    const written = JSON.parse(await readFile(report, 'utf8')) as Record<string, unknown>;
    expect(written.marker).toBe(FAKE_ADAPTER_MARKER);
    // The release features file has the switch off; e2e-flags reaches 'not-windows' instead.
    expect(written.state).toMatchObject({ state: 'unavailable' });
    expect(String(written.manifestPath)).toMatch(/browser[\\/][^\\/]+\.json$/u);
  });

  it('exits with 1 and reports the error when registering throws', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-installer-test-'));
    directories.push(dir);
    const report = path.join(dir, 'report.json');
    vi.stubEnv('KRYPTRIS_E2E_REGISTRATION_REPORT', report);
    // Outside Electron there is no process.resourcesPath: the registration cannot be built.
    await expect(runInstallerRegistrationTest([INSTALLER_TEST_ARGUMENT])).resolves.toBe(1);
    const written = JSON.parse(await readFile(report, 'utf8')) as Record<string, unknown>;
    expect(written).toMatchObject({ marker: FAKE_ADAPTER_MARKER });
    expect(String(written.error)).toContain('TypeError');
  });
});
