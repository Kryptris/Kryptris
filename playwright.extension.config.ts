import { defineConfig } from '@playwright/test';

/**
 * The browser extension (ADR 0012) in Chromium under Linux: tests/e2e/extension.spec.ts with the
 * unpacked test variant (pnpm build:extension-test) and a Node host stub in place of the relay.
 * Run by pnpm test:e2e-extension; the Electron specs use playwright.config.ts.
 */
export default defineConfig({
  testDir: 'tests/e2e',
  testMatch: 'extension.spec.ts',
  timeout: 120_000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    trace: 'retain-on-failure',
  },
});
