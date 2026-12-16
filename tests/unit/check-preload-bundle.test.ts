import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const CHECK_PRELOAD = path.resolve('scripts/check-preload-bundle.mjs');
const BRIDGE = `contextBridge.exposeInMainWorld('vaulta', {
  system: { getState: () => ipcRenderer.invoke('system:get-state') },
});`;

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function checkPreload(body: string) {
  const root = await mkdtemp(path.join(os.tmpdir(), 'kryptris-preload-'));
  directories.push(root);
  await mkdir(path.join(root, 'dist/main/preload'), { recursive: true });
  await writeFile(
    path.join(root, 'dist/main/preload/index.js'),
    `"use strict";\nconst { contextBridge, ipcRenderer } = require('electron');\n${body}\n${BRIDGE}\n`,
  );
  return spawnSync(process.execPath, [CHECK_PRELOAD], { cwd: root, encoding: 'utf8' });
}

describe('check-preload-bundle.mjs', () => {
  it('akzeptiert ein Bundle, das nur Electron lädt und Namen nur als Teil anderer Namen enthält', async () => {
    const result = await checkPreload(
      'function installBackgroundWarningBuffer() {}\nconst view = new Uint8Array(1);\nvoid view.Buffer;',
    );
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it.each([
    ['Buffer', "const bytes = Buffer.from('x');"],
    ['setImmediate', 'setImmediate(() => undefined);'],
    ['clearImmediate', 'clearImmediate(undefined);'],
  ])('lehnt das in Electron 45 entfernte Globale %s ab', async (name, body) => {
    const result = await checkPreload(body);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain(`entfernte Globale: ${name}`);
  });

  it('lehnt weiterhin jedes andere require als electron ab', async () => {
    const result = await checkPreload("const { EventEmitter } = require('events');");
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unerlaubte Laufzeitabhängigkeiten: events');
  });
});
