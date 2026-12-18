import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

// scripts/native-smoke.mjs runs on the Windows runners of CI; here it loads a JavaScript stand-in
// for the module, which Node's require accepts as well.
const SMOKE = path.resolve('scripts/native-smoke.mjs');

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

/** The behaviour of the real module on a runner without Windows Hello. */
const RUNNER = {
  isSupported: '() => true',
  helloIsRemoteSession: '() => false',
  helloIsSupported: 'async () => false',
  helloCancelAll: '() => undefined',
  helloOpen: "() => fail('not-supported')",
  helloCreate: "(name) => fail(valid(name) ? 'not-supported' : 'invalid-argument')",
  helloSign:
    "(name, challenge, window) => fail(valid(name) && challenge.length > 0 && [0, 8].includes(window.length) ? 'not-supported' : 'invalid-argument')",
  helloDelete: "(name) => fail(valid(name) ? 'not-found' : 'invalid-argument')",
  pipeStart: '() => undefined',
  pipeSend: '() => undefined',
  pipeClose: '() => undefined',
  pipeStop: '() => undefined',
};

async function smoke(exports: Record<string, string>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-native-smoke-'));
  directories.push(dir);
  const file = path.join(dir, 'module.cjs');
  const body = Object.entries(exports)
    .map(([name, code]) => `  ${name}: ${code},`)
    .join('\n');
  await writeFile(
    file,
    [
      'const fail = (code) => Promise.reject(new Error(code));',
      'const valid = (name) => /^[A-Za-z0-9._-]{1,128}$/.test(name);',
      `module.exports = {\n${body}\n};`,
    ].join('\n'),
  );
  const result = spawnSync(process.execPath, [SMOKE, `--arch=${process.arch}`, file], {
    encoding: 'utf8',
  });
  return { status: result.status, output: result.stdout + result.stderr };
}

describe('native smoke script', () => {
  it('passes for the exports and answers of a runner without Windows Hello', async () => {
    const result = await smoke(RUNNER);
    expect(result.output).toContain("helloOpen('kryptris-ci-missing') -> not-supported");
    expect(result.output).toContain("helloDelete('../x') -> invalid-argument");
    expect(result.status, result.output).toBe(0);
  });

  it('fails on a missing or an additional export', async () => {
    const missing = Object.fromEntries(
      Object.entries(RUNNER).filter(([name]) => name !== 'helloDelete'),
    );
    expect((await smoke(missing)).status).toBe(1);
    expect((await smoke({ ...RUNNER, extra: '() => 1' })).status).toBe(1);
  });

  it('fails on a remote session, a fulfilled open or an unexpected code', async () => {
    for (const change of [
      { helloIsRemoteSession: '() => true' },
      { helloIsSupported: "async () => 'yes'" },
      { helloCancelAll: '() => true' },
      { helloOpen: 'async () => Buffer.alloc(1)' },
      { helloOpen: "() => fail('unknown-error')" },
      { helloSign: "() => fail('not-supported')" },
    ]) {
      const result = await smoke({ ...RUNNER, ...change });
      expect(result.status, JSON.stringify(change)).toBe(1);
    }
  });

  it('fails instead of waiting when a call never answers', { timeout: 30_000 }, async () => {
    const result = await smoke({ ...RUNNER, helloIsSupported: '() => new Promise(() => {})' });
    expect(result.output).toContain('helloIsSupported() antwortet nicht binnen 10 s.');
    expect(result.status).toBe(1);
  });
});
