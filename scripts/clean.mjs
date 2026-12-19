import { rm } from 'node:fs/promises';

await Promise.all(
  [
    'dist',
    'dist-e2e-flags',
    'dist-extension',
    'dist-extension-test',
    'coverage',
    'playwright-report',
    'test-results',
  ].map((path) => rm(path, { recursive: true, force: true })),
);
