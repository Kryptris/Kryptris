import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

const CHECK = path.resolve('scripts/check-release-changelog.mjs');
const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

async function release(heading: string, ...args: string[]) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-changelog-'));
  directories.push(dir);
  await writeFile(path.join(dir, 'package.json'), JSON.stringify({ version: '2.0.0' }));
  await writeFile(
    path.join(dir, 'CHANGELOG.md'),
    `# Änderungen\n\n## [Unreleased]\n\n${heading}\n\n### Hinzugefügt\n`,
  );
  return spawnSync(process.execPath, [CHECK, ...args], { cwd: dir, encoding: 'utf8' });
}

describe('check-release-changelog.mjs', () => {
  it('lässt einen Tag mit datiertem Abschnitt der Paketversion zu', async () => {
    const result = await release('## [2.0.0] – 2026-12-18', '--strict');
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
  });

  it('verweigert Tag und Entwurf, solange das Datum noch ein Platzhalter ist', async () => {
    const result = await release('## [2.0.0] – JJJJ-MM-TT', '--strict');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Der Abschnitt [2.0.0] braucht das Veröffentlichungsdatum');
  });

  it('verweigert einen Abschnitt einer anderen Version oder ein unmögliches Datum', async () => {
    expect((await release('## [1.1.0] – 2026-08-13', '--strict')).status).toBe(1);
    expect((await release('## [2.0.0] – 2026-13-40', '--strict')).status).toBe(1);
  });

  it('warnt im Probebau nur', async () => {
    const result = await release('## [2.0.0] – JJJJ-MM-TT', '--warn');
    expect(result.status).toBe(0);
    expect(result.stdout).toMatch(/^::warning::CHANGELOG\.md: Der Abschnitt \[2\.0\.0\]/u);
  });
});
