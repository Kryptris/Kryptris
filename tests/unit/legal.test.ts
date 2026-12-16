import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { COPYRIGHT } from '../../src/renderer/components/AboutView';

// The canonical GNU GPL-3.0 text as published by the FSF (gnu.org, gnulib and Debian agree
// byte for byte). The SPDX license-list-data copy is reflowed and must never replace it.
const GPL_3_SHA256 = '3972dc9744f6499f0f9b2dbf76696f2ae7ad8af9b23dde66d6af86c9dfb36986';
const GPL_3_BYTES = 35_149;

interface PackageManifest {
  license?: string;
  author?: string;
  homepage?: string;
  repository?: { type?: string; url?: string };
  bugs?: string;
  build?: { copyright?: string; extraFiles?: unknown };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as PackageManifest;

describe('licence', () => {
  it('ships the unmodified canonical GPL-3.0 text as LICENSE', () => {
    const license = readFileSync('LICENSE');
    expect(license.byteLength).toBe(GPL_3_BYTES);
    expect(createHash('sha256').update(license).digest('hex')).toBe(GPL_3_SHA256);
  });

  it('declares GPL-3.0-or-later and the public repository in package.json', () => {
    expect(manifest.license).toBe('GPL-3.0-or-later');
    expect(manifest.author).toBe('Kryptris');
    expect(manifest.homepage).toBe('https://github.com/Kryptris/Kryptris');
    expect(manifest.repository).toEqual({
      type: 'git',
      url: 'git+https://github.com/Kryptris/Kryptris.git',
    });
    expect(manifest.bugs).toBe('https://github.com/Kryptris/Kryptris/issues');
  });

  it('pins the copyright line of the binaries to the project contributors', () => {
    expect(manifest.build?.copyright).toBe('Copyright © 2026 Kryptris contributors');
  });

  it('shows the same copyright line in Über Kryptris as in the binaries', () => {
    expect(COPYRIGHT).toBe(manifest.build?.copyright);
  });

  it('ships LICENSE.txt and THIRD_PARTY_NOTICES.txt next to Kryptris.exe', () => {
    expect(manifest.build?.extraFiles).toEqual([
      { from: 'LICENSE', to: 'LICENSE.txt' },
      { from: 'THIRD_PARTY_NOTICES.txt', to: 'THIRD_PARTY_NOTICES.txt' },
    ]);
  });

  it('keeps licence-named files out of build/, so NSIS shows no licence acceptance page', () => {
    // electron-builder turns build/license.*, build/license_*.* and build/eula.* into an
    // "I accept" page; the GPL needs no acceptance to run the program.
    for (const file of readdirSync('build')) {
      expect(file).not.toMatch(/^(?:licen[cs]e|eula)/iu);
    }
  });
});
