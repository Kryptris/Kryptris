import { spawnSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

import { browserPipeName } from '../../src/main/native/browser-pipe';

// scripts/pipe-smoke.mjs drives the native pipe server and the real relay on the Windows runners
// of CI (ADR 0012). Here only what can be checked without Windows.
const SMOKE = path.resolve('scripts/pipe-smoke.mjs');

describe('pipe smoke script', () => {
  it('läuft nur unter Windows', () => {
    if (process.platform === 'win32') return;
    const result = spawnSync(process.execPath, [SMOKE, '--arch=x64', 'a.node', 'b.exe'], {
      encoding: 'utf8',
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('nur unter Windows');
  });

  it('leitet den Namen mit dem Präfix des Release-Relays wie Main ab', async () => {
    const source = await readFile(SMOKE, 'utf8');
    const { featuresFor } = (await import(
      pathToFileURL(path.resolve('scripts/write-features.mjs')).href
    )) as { featuresFor: (variant: string) => { PIPE_PREFIX: string } };
    const prefix = featuresFor('release').PIPE_PREFIX;
    expect(source).toContain(`const RELAY_PREFIX = '${prefix}';`);
    // The same steps as browserPipeName: only A-Z lowered, SHA-256 over UTF-8, 32 hex digits.
    expect(source).toContain('.replace(/[A-Z]/gu, (letter) => letter.toLowerCase())');
    expect(source).toContain(".update(lower, 'utf8').digest('hex').slice(0, 32)");
    expect(browserPipeName('C:\\x', prefix)).toMatch(
      /^\\\\\.\\pipe\\kryptris-browser-[0-9a-f]{32}$/u,
    );
  });
});
