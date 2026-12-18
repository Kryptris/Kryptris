import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

// The native workspace (ADR-0010) stays in step with the app. Since stage 7-4 the package carries
// the module in resources/native/ (build.extraResources) and nowhere else; main may only load it
// through the Windows Hello loader.
const read = (file: string): string => readFileSync(file, 'utf8');
const { featuresFor } = (await import(
  pathToFileURL(path.resolve('scripts/write-features.mjs')).href
)) as { featuresFor: (variant: string) => { PIPE_PREFIX: string } };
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
    expect(read('native/kryptris-browser-host/Cargo.toml')).toContain('version.workspace = true');
    expect(/^members = (.*)$/mu.exec(workspace)?.[1]).toBe(
      '["kryptris-browser-host", "kryptris-native"]',
    );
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

    const relay = read('native/kryptris-browser-host/build.rs');
    const relayValue = (key: string) =>
      new RegExp(`\\.set\\("${key}", "([^"]+)"\\)`, 'u').exec(relay)?.[1];
    expect(relayValue('ProductName')).toBe(project.build.productName);
    expect(relayValue('CompanyName')).toBe(project.build.productName);
    expect(relayValue('LegalCopyright')).toBe(project.build.copyright);
    expect(relayValue('OriginalFilename')).toBe('kryptris-browser-host.exe');
    // VFT_APP
    expect(relay).toContain('.set_version_info(winresource::VersionInfo::FILETYPE, 1)');
  });

  it('gibt dem Relay ohne Variante das Pipe-Präfix der Release-Variante', () => {
    const relay = read('native/kryptris-browser-host/build.rs');
    expect(/^const RELEASE_PIPE_PREFIX: &str = "([^"]+)";$/mu.exec(relay)?.[1]).toBe(
      featuresFor('release').PIPE_PREFIX,
    );
    expect(relay).toContain('println!("cargo:rerun-if-env-changed=KRYPTRIS_PIPE_PREFIX");');
  });

  it('lässt das Relay nur die Standardbibliothek linken und kein unsafe nutzen', () => {
    const manifest = read('native/kryptris-browser-host/Cargo.toml');
    expect(manifest).not.toMatch(/^\[(?:target\.'[^']+'\.)?dependencies/mu);
    // windows only for the Windows CI test of the impersonation level.
    expect(manifest).toContain("[target.'cfg(windows)'.dev-dependencies.windows]");
    for (const file of ['src/lib.rs', 'src/main.rs']) {
      const source = read(`native/kryptris-browser-host/${file}`);
      expect(source).toContain('#![forbid(unsafe_code)]');
      expect(source).not.toMatch(/\bunsafe\s*(?:\{|fn\b|impl\b|extern\b)/u);
    }
  });

  it('pinnt die Toolchain der Lizenz-Ergänzung und alle direkten Abhängigkeiten exakt', () => {
    const channel = /^channel = "([^"]+)"$/mu.exec(read('native/rust-toolchain.toml'))?.[1];
    const std = JSON.parse(read('native/rust-std-licenses.json')) as { toolchain: string };
    expect(channel).toMatch(/^\d+\.\d+\.\d+$/u);
    expect(std.toolchain).toBe(channel);

    // Plain and platform-specific sections ([target.'cfg(windows)'.dependencies]); a dependency
    // written as its own table ([...dependencies.windows]) must pin its version line exactly.
    const sections = [
      read('native/kryptris-native/Cargo.toml'),
      read('native/kryptris-browser-host/Cargo.toml'),
    ]
      .join('\n')
      .split(/^\[/mu)
      .map((section) => ({
        header: section.split('\n')[0] ?? '',
        lines: section
          .split('\n')
          .slice(1)
          .filter((line) => /^[a-z]/u.test(line)),
      }));
    const prefix = String.raw`^(?:target\.'[^']+'\.)?(?:build-|dev-)?dependencies`;
    const dependencies = sections
      .filter(({ header }) => new RegExp(`${prefix}\\]$`, 'u').test(header))
      .flatMap(({ lines }) => lines);
    const tables = sections.filter(({ header }) =>
      new RegExp(`${prefix}\\.[a-z0-9_-]+\\]$`, 'u').test(header),
    );
    expect(dependencies.length).toBeGreaterThanOrEqual(5);
    expect(tables.map(({ header }) => header)).toEqual([
      "target.'cfg(windows)'.dependencies.windows]",
      "target.'cfg(windows)'.dev-dependencies.windows]",
    ]);
    for (const line of dependencies) expect(line).toMatch(/^[a-z0-9_-]+ = (?:\{ version = )?"=/u);
    for (const { lines } of tables)
      expect(lines.filter((line) => line.startsWith('version = '))).toEqual([
        expect.stringMatching(/^version = "=/u),
      ]);
  });

  it('liegt im Paket nur in resources/native/ und im App-Code nur beim Lader', () => {
    expect(project.build.extraResources).toEqual([
      { from: 'native/dist/${arch}/kryptris_native.node', to: 'native/kryptris_native.node' },
    ]);
    const packaging = JSON.stringify({
      files: project.build.files,
      extraFiles: project.build.extraFiles,
      asarUnpack: project.build.asarUnpack,
    });
    expect(packaging).not.toMatch(/native|\.node\b/iu);

    // Since stage 7-5 only native-module.ts names the module, in resources/native/; the lazy
    // loaders of Windows Hello and of the browser pipe both load it through that file.
    const references = filesBelow('src').filter((file) =>
      /kryptris[_-]native|native\/(?:dist|target)|\.node['"]/u.test(read(file)),
    );
    expect(references).toEqual([path.join('src', 'main', 'native', 'native-module.ts')]);
    const loader = read('src/main/native/native-module.ts');
    expect(loader).toContain("export const NATIVE_MODULE_FILE = 'kryptris_native.node';");
    expect(loader).toContain("path.join(resourcesPath, 'native', NATIVE_MODULE_FILE)");
    expect(loader).not.toMatch(/\brequire\(|import\(/u);
    const users = filesBelow('src').filter((file) => read(file).includes('loadNativeModule('));
    expect(users.sort()).toEqual(
      ['browser-pipe.ts', 'native-module.ts', 'windows-hello.ts'].map((name) =>
        path.join('src', 'main', 'native', name),
      ),
    );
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
