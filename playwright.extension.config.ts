import { defineConfig } from '@playwright/test';

/**
 * The browser extension (ADR 0012) in Chromium with the unpacked test variant (pnpm
 * build:extension-test): tests/e2e/extension.spec.ts under Linux with a Node host stub in place of
 * the relay, tests/e2e/extension-windows.spec.ts under Windows with the real relay and native pipe
 * server (each skips itself on the other system). Run by pnpm test:e2e-extension; the Electron
 * specs use playwright.config.ts.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: ['extension.spec.ts', 'extension-windows.spec.ts'],
  timeout: 120_000,
  // On Windows the first frame of every relay connection waits for a process snapshot
  // (PowerShell and CIM, a few seconds on a busy runner) before Kryptris answers it.
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    trace: 'retain-on-failure',
  },
});
