import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const AUDIT_SHIPPED = path.resolve('scripts/audit-shipped.mjs');

function installedVersion(name: string): string {
  const manifest = JSON.parse(
    readFileSync(path.resolve('node_modules', name, 'package.json'), 'utf8'),
  ) as { version: string };
  return manifest.version;
}

function advisory(id: number, moduleName: string, version: string, severity: string) {
  return {
    id,
    module_name: moduleName,
    severity,
    findings: [{ version, paths: [`.>${moduleName}`] }],
  };
}

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function audit(advisories: ReturnType<typeof advisory>[]) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-audit-'));
  directories.push(dir);
  const report = path.join(dir, 'audit.json');
  await writeFile(
    report,
    JSON.stringify({ advisories: Object.fromEntries(advisories.map((a) => [a.id, a])) }),
  );
  return spawnSync(process.execPath, [AUDIT_SHIPPED, '--report', report], { encoding: 'utf8' });
}

describe('audit-shipped.mjs', () => {
  it('meldet high/critical in ausgelieferten Paketen und in Electron, nicht in Werkzeugen', async () => {
    const result = await audit([
      advisory(1, 'electron', installedVersion('electron'), 'high'),
      advisory(2, 'zod', installedVersion('zod'), 'critical'),
      advisory(3, 'react-dom', installedVersion('react-dom'), 'moderate'),
      advisory(4, 'zod', '0.0.1', 'critical'),
      advisory(5, 'concurrently', installedVersion('concurrently'), 'critical'),
    ]);

    expect(result.status).toBe(1);
    expect(result.stdout.trim().split('\n')).toEqual([
      `electron@${installedVersion('electron')} 1 high`,
      `react-dom@${installedVersion('react-dom')} 3 moderate`,
      `zod@${installedVersion('zod')} 2 critical`,
    ]);
    expect(result.stderr).toContain('2 Sicherheitshinweis(e) der Stufe high/critical');
  }, 60_000);

  it('besteht, wenn nur Werkzeuge oder niedrigere Stufen betroffen sind', async () => {
    const result = await audit([
      advisory(3, 'react-dom', installedVersion('react-dom'), 'moderate'),
      advisory(5, 'concurrently', installedVersion('concurrently'), 'critical'),
    ]);

    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('keine Hinweise der Stufe high/critical');
  }, 60_000);
});
