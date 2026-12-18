import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from 'vitest';

// The native workspace (ADR-0010) stays in step with the app and stays out of the package until a
// later stage wires it in on purpose.
const read = (file: string): string => readFileSync(file, 'utf8');
const project = JSON.parse(read('package.json')) as {
  version: string;
  build: { copyright: string; productName: string; [key: string]: unknown };
};

/** All files below a directory, as paths relative to the repository root. */
function filesBelow(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name));
}

describe('native workspace', () => {
  it('trägt die Version von package.json', () => {
    const workspace = read('native/Cargo.toml');
    expect(workspace).toMatch(/^\[workspace\.package\]\nversion = "([^"]+)"$/mu);
    expect(/^\[workspace\.package\]\nversion = "([^"]+)"$/mu.exec(workspace)?.[1]).toBe(
      project.version,
    );
    expect(read('native/kryptris-native/Cargo.toml')).toContain('version.workspace = true');
  });

  it('schreibt Produktname und Copyright von Kryptris in die VERSIONINFO', () => {
    const build = read('native/kryptris-native/build.rs');
    const value = (key: string) =>
      new RegExp(`\\.set\\("${key}", "([^"]+)"\\)`, 'u').exec(build)?.[1];
    expect(value('ProductName')).toBe(project.build.productName);
    expect(value('CompanyName')).toBe(project.build.productName);
    expect(value('LegalCopyright')).toBe(project.build.copyright);
    expect(value('OriginalFilename')).toBe('kryptris_native.node');
    expect(build).toContain('.set_version_info(winresource::VersionInfo::FILETYPE, 2)');
  });

  it('pinnt die Toolchain der Lizenz-Ergänzung und alle direkten Abhängigkeiten exakt', () => {
    const channel = /^channel = "([^"]+)"$/mu.exec(read('native/rust-toolchain.toml'))?.[1];
    const std = JSON.parse(read('native/rust-std-licenses.json')) as { toolchain: string };
    expect(channel).toMatch(/^\d+\.\d+\.\d+$/u);
    expect(std.toolchain).toBe(channel);

    const manifest = read('native/kryptris-native/Cargo.toml');
    const dependencies = manifest
      .split(/^\[/mu)
      .filter((section) => /^(?:build-|dev-)?dependencies\]/u.test(section))
      .flatMap((section) => section.split('\n').slice(1))
      .filter((line) => /^[a-z]/u.test(line));
    expect(dependencies.length).toBeGreaterThanOrEqual(4);
    for (const line of dependencies) expect(line).toMatch(/^[a-z0-9_-]+ = (?:\{ version = )?"=/u);
  });

  it('bleibt außerhalb des Pakets und des App-Codes', () => {
    const packaging = JSON.stringify({
      files: project.build.files,
      extraFiles: project.build.extraFiles,
      extraResources: project.build.extraResources,
      asarUnpack: project.build.asarUnpack,
    });
    expect(packaging).not.toMatch(/native|\.node\b/iu);

    const references = filesBelow('src').filter((file) =>
      /kryptris[_-]native|native\/(?:dist|target)|\.node['"]/u.test(read(file)),
    );
    expect(references).toEqual([]);
  });

  it('lässt cargo-deny vorgebaute Dateien in Crates der Bauzeit ablehnen', () => {
    // cargo-deny skips .lib/.a archives unless include-archives is set, and those are the
    // prebuilt files a build script can link into the module.
    const build = /^\[bans\.build\]\n([\s\S]*?)(?=^\[)/mu.exec(read('native/deny.toml'))?.[1];
    const settings = (build ?? '').split('\n').filter((line) => /^[a-z]/u.test(line));
    expect(settings).toEqual([
      'executables = "deny"',
      'interpreted = "deny"',
      'include-dependencies = true',
      'include-archives = true',
    ]);
  });
});
