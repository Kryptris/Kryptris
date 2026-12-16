import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { afterEach, describe, expect, it } from 'vitest';

const CHECK_LICENSES = path.resolve('scripts/check-licenses.mjs');
const SHIPPED_PACKAGES = path.resolve('scripts/shipped-packages.mjs');

const directories: string[] = [];

afterEach(async () => {
  await Promise.all(directories.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('check-licenses.mjs', () => {
  it('prüft das ausgelieferte Paketset einschließlich der gebündelten Oberflächenpakete', () => {
    const shipped = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const { shippedPackages } = await import(${JSON.stringify(pathToFileURL(SHIPPED_PACKAGES).href)});
         const set = await shippedPackages(process.cwd());
         console.log(JSON.stringify({ size: set.size, names: [...set.values()].map((p) => p.name) }));`,
      ],
      { encoding: 'utf8' },
    );
    expect(shipped.status).toBe(0);
    const { size, names } = JSON.parse(shipped.stdout) as { size: number; names: string[] };
    // Bundled by vite only, no longer in the production closure.
    expect(names).toEqual(
      expect.arrayContaining(['react', 'react-dom', 'lucide-react', '@simplewebauthn/browser']),
    );

    const result = spawnSync(process.execPath, [CHECK_LICENSES], { encoding: 'utf8' });
    expect(result.stderr).toBe('');
    expect(result.status).toBe(0);
    expect(result.stdout).toContain(`Lizenz-Allowlist bestanden: ${size} ausgelieferte Pakete`);
  }, 60_000);

  it('verlangt GPL-3.0-or-later als Lizenz von Kryptris', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'kryptris-licenses-'));
    directories.push(dir);
    await writeFile(path.join(dir, 'package.json'), JSON.stringify({ license: 'MIT' }));
    const result = spawnSync(process.execPath, [CHECK_LICENSES], { cwd: dir, encoding: 'utf8' });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('package.json muss die Lizenz GPL-3.0-or-later tragen.');
  });
});
