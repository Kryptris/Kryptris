import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

interface PackageManifest {
  name?: string;
  version?: string;
  author?: string;
  build?: {
    appId?: string;
    productName?: string;
    artifactName?: string;
    win?: { signExecutable?: unknown };
    nsis?: Record<string, unknown>;
  };
}

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as PackageManifest;

describe('release metadata', () => {
  it('releases version 2.0.0 as Kryptris by Kryptris', () => {
    // electron-builder writes these into the VersionInfo of Kryptris.exe and the Setup exes:
    // ProductName/FileDescription = productName, CompanyName = author,
    // FileVersion/ProductVersion = version.
    expect(manifest.version).toBe('2.0.0');
    expect(manifest.build?.productName).toBe('Kryptris');
    expect(manifest.author).toBe('Kryptris');
    expect(manifest.build?.appId).toBe('de.kryptris.desktop');
    expect(manifest.build?.win?.signExecutable).toBe(false);
  });

  it('keeps the release artefact names', () => {
    expect(manifest.build?.artifactName).toBe('Kryptris-${version}-${arch}.${ext}');
    expect(manifest.build?.nsis?.artifactName).toBe('Kryptris-${version}-${arch}-Setup.${ext}');
  });
});
