import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { expect, test } from '@playwright/test';

import { closeVaulta, launchVaulta, waitForSetupScreen } from './electron-app';

// Stage 7-4, packaged smoke (ADR 0010): the module that electron-builder put into
// resources/native/ loads in the packaged Kryptris under the shipped fuses (only the inspector
// fuse of the marked e2e copy is on) and answers without a user. It is loaded directly, without
// WINDOWS_HELLO_AVAILABLE, so the release build is checked while its switch is still off.
// windows-release.yml runs this on x64 and on arm64 with VAULTA_E2E_MODE=packaged.

const EXPORTS = [
  'helloCancelAll',
  'helloCreate',
  'helloDelete',
  'helloIsRemoteSession',
  'helloIsSupported',
  'helloOpen',
  'helloSign',
  'isSupported',
];

test.skip(
  process.env.VAULTA_E2E_MODE !== 'packaged' ||
    process.env.VAULTA_E2E_EXECUTABLE === undefined ||
    process.platform !== 'win32',
  'Nur gegen ein installiertes oder entpacktes Windows-Paket (windows-release.yml).',
);

test('lädt resources/native/kryptris_native.node im verpackten Kryptris', async () => {
  const userData = await mkdtemp(path.join(os.tmpdir(), 'kryptris-native-smoke-'));
  const app = await launchVaulta(userData);
  try {
    const page = await app.firstWindow();
    await waitForSetupScreen(page);
    const result = await app.evaluate(async () => {
      const file = `${process.resourcesPath}\\native\\kryptris_native.node`;
      const addon = { exports: {} as Record<string, unknown> };
      process.dlopen(addon, file);
      const native = addon.exports as {
        isSupported: () => unknown;
        helloOpen: (name: string) => Promise<unknown>;
      };
      // A WinRT call that never returns must not hold the test until its own limit.
      const outcome = await Promise.race([
        native.helloOpen('kryptris-ci-missing').then(
          () => 'erfüllt',
          (error: unknown) => (error instanceof Error ? error.message : String(error)),
        ),
        new Promise<string>((resolve) => {
          setTimeout(() => resolve('keine Antwort binnen 10 s'), 10_000);
        }),
      ]);
      return {
        arch: process.arch,
        exports: Object.keys(native).sort(),
        isSupported: native.isSupported(),
        helloOpen: outcome,
      };
    });
    expect(result.arch).toBe(process.arch);
    expect(result.exports).toEqual(EXPORTS);
    expect(result.isSupported).toBe(true);
    expect(['not-found', 'not-supported']).toContain(result.helloOpen);
  } finally {
    await closeVaulta(app);
    await rm(userData, { recursive: true, force: true });
  }
});
