import { readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

// The workflows run only on GitHub's Windows runners. These checks pin the release rules of
// stage 6 so that a workflow edit cannot silently drop one of them.
const ci = readFileSync('.github/workflows/ci.yml', 'utf8');
const release = readFileSync('.github/workflows/windows-release.yml', 'utf8');

function step(workflow: string, name: string): string {
  const start = workflow.indexOf(`- name: ${name}`);
  expect(start, `step "${name}"`).toBeGreaterThanOrEqual(0);
  const next = workflow.indexOf('\n      - ', start + 1);
  return workflow.slice(start, next === -1 ? undefined : next);
}

/** One job of a workflow, up to the next job. */
function job(workflow: string, name: string): string {
  const start = workflow.indexOf(`\n  ${name}:\n`);
  expect(start, `job "${name}"`).toBeGreaterThanOrEqual(0);
  const next = workflow.slice(start + 1).search(/\n {2}[a-z0-9-]+:\n/u);
  return workflow.slice(start, next === -1 ? undefined : start + 1 + next);
}

describe('release workflows', () => {
  it('run the same shipped-set audit and licence gate in CI and in the release build', () => {
    for (const workflow of [ci, release]) {
      expect(workflow).toContain('- run: pnpm audit:prod');
      expect(workflow).toContain('- run: pnpm licenses:prod');
    }
  });

  it('check the real AppData folder instead of redirecting $env:APPDATA', () => {
    // NSIS $APPDATA and Electron's appData come from the shell folder API, so a redirected
    // APPDATA variable made the data-preservation check vacuous.
    expect(release).not.toMatch(/\$env:APPDATA\s*=/u);
    expect(release).not.toContain('vaulta-nsis-appdata');
    const isolation = step(ci, 'E2E-Läufe ließen den echten AppData-Ordner unberührt');
    expect(isolation).toContain("[Environment]::GetFolderPath('ApplicationData')");
    // The e2e-flags run names its folders 'Kryptris E2E' and 'Kryptris-E2E'.
    expect(isolation).toContain("$_.Name -like 'Vaulta' -or $_.Name -like 'Kryptris*'");
    expect(isolation).not.toContain("-in @('Vaulta', 'Kryptris')");
    const variantNames = [
      ...readFileSync('scripts/write-features.mjs', 'utf8').matchAll(
        /(?:PRODUCT_NAME|DATA_DIR_NAME): '([^']+)'/gu,
      ),
    ].map((match) => match[1]);
    expect(variantNames.length).toBeGreaterThanOrEqual(6);
    for (const name of variantNames) expect(name).toMatch(/^Kryptris/u);
    const seed = step(release, 'Echten AppData-Ordner prüfen und Datenordner einer 1.x anlegen');
    expect(seed).toContain("[Environment]::GetFolderPath('ApplicationData')");
    expect(seed).toContain("@('Vaulta', 'Kryptris')");
    expect(seed).toContain("Join-Path $legacy 'preserve.sentinel'");
  });

  it('moves the seeded Vaulta folder with the installed app and keeps it on uninstall', () => {
    const move = step(release, 'Umzug des Datenordners mit der installierten App prüfen');
    expect(move).toContain('[System.IO.FileShare]::Read');
    expect(move).toContain('"area":"startup.data-folder","reason":"rename-failed"');
    expect(move).toContain('"area":"startup.data-folder","reason":"moved"');
    expect(move).toContain("-cne 'Kryptris'");
    expect(move).toContain(
      'Remove-Item -LiteralPath Env:VAULTA_E2E_MODE, Env:KRYPTRIS_E2E_DATA_DIR',
    );
    const uninstall = step(release, 'NSIS deinstallieren und Datenerhalt prüfen');
    expect(uninstall).toContain(
      "Join-Path $env:KRYPTRIS_REAL_APPDATA 'Kryptris\\preserve.sentinel'",
    );
    expect(release.indexOf('Umzug des Datenordners')).toBeLessThan(
      release.indexOf('Installiertes x64-Paket offline durchtesten'),
    );
  });

  it('checks both unpacked trees, the installers and the install folder', () => {
    expect(release).toContain('- run: pnpm security:check-fuses');
    expect(release).toContain('- run: pnpm security:check-asar');
    expect(release).toContain('- run: pnpm security:check-notices');
    expect(release).toContain('node scripts/check-shipped-notices.mjs $installDir');
    const metadata = step(release, 'Windows-Metadaten, WER-Hilfsdatei und NSIS-Nutzlast prüfen');
    expect(metadata).toContain("'Kryptris_wer.dll'");
    expect(metadata).toContain("'electron_wer.dll'");
    for (const key of ['ProductName', 'CompanyName', 'FileDescription', 'LegalCopyright']) {
      expect(metadata).toContain(key);
    }
    expect(metadata).toContain("foreach ($arch in @('x64', 'arm64'))");
    expect(metadata).toContain("'^(BCJ|Copy|LZMA2(:\\S+)?)$'");
  });

  it('fails a pwsh step when a native check fails', () => {
    // GitHub's pwsh wrapper only looks at the exit code of the last command.
    const lines = release.split('\n');
    const calls = lines.flatMap((line, index) =>
      /^\s+(node|& \$sevenZip) /u.test(line) ? [index] : [],
    );
    expect(calls.length).toBeGreaterThanOrEqual(5);
    for (const index of calls) {
      expect(lines[index + 1], lines[index]).toContain('$LASTEXITCODE');
    }
  });

  it('requires the CHANGELOG date for a tag push or a draft, before the long build', () => {
    const dated = step(release, 'Veröffentlichungsdatum im CHANGELOG prüfen');
    expect(dated).toContain(
      "RELEASE_PUBLISH: ${{ startsWith(github.ref, 'refs/tags/v') || inputs.publish }}",
    );
    expect(dated).toContain("if ($env:RELEASE_PUBLISH -eq 'true') { '--strict' }");
    expect(dated).toContain('node scripts/check-release-changelog.mjs $mode');
    expect(release.indexOf('Veröffentlichungsdatum im CHANGELOG prüfen')).toBeLessThan(
      release.indexOf('- run: pnpm verify'),
    );
  });

  it('uploads kryptris-windows-<tag> and publishes only a draft with curated notes', () => {
    expect(release).not.toContain('vaulta-windows-');
    expect(release.match(/name: kryptris-windows-\$\{\{/gu)).toHaveLength(2);
    const publish = step(release, 'Release-Entwurf mit kuratierten Release Notes anlegen');
    expect(publish).toContain('--verify-tag');
    expect(publish).toContain('--draft');
    expect(publish).toContain('--notes-file "$notes"');
    expect(publish).toContain('notes="docs/release-notes/v$version.md"');
    expect(release).not.toContain('--generate-notes');
  });

  it('assert in CI that the default variant builds every stage-7 feature switched off', () => {
    const verify = job(ci, 'verify');
    const check = step(verify, 'Standardvariante schaltet keine Funktion frei');
    expect(check).toContain(
      'run: node scripts/check-build-variant.cjs --variant=release --features-off dist',
    );
    expect(verify.indexOf('- run: pnpm build')).toBeLessThan(verify.indexOf(check));
    // The e2e-flags build proves that the marker scan finds the fakes; it replaces dist/.
    const fakes = step(verify, 'Testvariante e2e-flags enthält die Testattrappen');
    expect(fakes).toContain('run: pnpm build:e2e-flags');
    expect(verify.indexOf(fakes)).toBeGreaterThan(
      verify.indexOf('- run: pnpm security:scan-artifacts'),
    );
  });

  it('run the e2e specs in CI once switched off and once with every switch on', () => {
    const e2e = job(ci, 'e2e');
    const flags = step(e2e, 'E2E mit eingeschalteten Stufe-7-Funktionen (e2e-flags)');
    expect(flags).toContain('run: pnpm test:e2e-flags');
    expect(e2e.indexOf('- run: pnpm test:e2e\n')).toBeLessThan(e2e.indexOf(flags));
    // The real AppData folder is checked after both runs.
    expect(e2e.indexOf(flags)).toBeLessThan(
      e2e.indexOf('E2E-Läufe ließen den echten AppData-Ordner unberührt'),
    );
    const scripts = (
      JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
    ).scripts;
    expect(scripts['test:e2e-flags']).toContain('npm run build:e2e-flags');
    expect(scripts['test:e2e-flags']).toContain('KRYPTRIS_E2E_BUILD=e2e-flags');
  });

  it('build the release variant only, without fakes, from a tag push or a release dispatch', () => {
    expect(release).toMatch(
      /variant:\n {8}description: .+\n {8}required: true\n {8}default: release\n {8}type: choice\n {8}options: \[release, experimental\]\n/u,
    );
    const build = job(release, 'build');
    expect(build).toContain("if: inputs.variant != 'experimental'");
    expect(build).not.toContain('KRYPTRIS_BUILD_VARIANT');
    expect(build).not.toContain('electron-builder.experimental.cjs');
    const variant = step(build, 'Release-Variante ohne Testattrappen prüfen');
    expect(variant).toContain(
      'run: node scripts/check-build-variant.cjs --variant=release dist release/win-unpacked/resources/app.asar release/win-arm64-unpacked/resources/app.asar',
    );
    expect(build.indexOf('- run: pnpm make')).toBeLessThan(build.indexOf(variant));
    // The publish job only ever sees the build job's artefact.
    const publish = job(release, 'publish');
    expect(publish).toContain('needs: build\n');
    expect(publish).toContain("if: needs.build.result == 'success' &&");
  });

  it('build an experimental test build as ZIP only, never from a tag and never published', () => {
    const experimental = job(release, 'experimental');
    expect(experimental).toContain(
      "if: github.event_name == 'workflow_dispatch' && inputs.variant == 'experimental'",
    );
    const guard = step(experimental, 'Testbuild weder aus einem Tag noch zur Veröffentlichung');
    expect(guard).toContain("if ('${{ github.ref }}' -like 'refs/tags/*') {");
    expect(guard).toContain('RELEASE_PUBLISH: ${{ inputs.publish }}');
    expect(guard).toContain("if ($env:RELEASE_PUBLISH -eq 'true') {");
    expect(experimental.indexOf(guard)).toBeLessThan(experimental.indexOf('actions/checkout@'));

    const make = step(experimental, 'Experimentellen Testbuild bauen');
    expect(make).toContain('KRYPTRIS_BUILD_VARIANT: experimental');
    expect(make).toContain(
      'pnpm exec electron-builder --win --publish never --config electron-builder.experimental.cjs',
    );
    expect(release.match(/KRYPTRIS_BUILD_VARIANT/gu)).toHaveLength(1);
    const checks = step(experimental, 'Testbuild-Variante, Fuses, app.asar und Hinweise prüfen');
    expect(checks).toContain(
      'node scripts/check-build-variant.cjs --variant=experimental dist release/win-unpacked/resources/app.asar release/win-arm64-unpacked/resources/app.asar',
    );
    expect(checks).toContain("'release/win-unpacked/Kryptris Experimentell.exe'");

    const seed = step(
      experimental,
      'Echten AppData-Ordner prüfen und Datenordner einer installierten Version anlegen',
    );
    expect(seed).toContain("[Environment]::GetFolderPath('ApplicationData')");
    expect(seed).toContain("foreach ($name in @('Vaulta', 'Kryptris'))");
    const smoke = step(experimental, 'Testbuild aus dem ZIP starten und Datenordner prüfen');
    expect(smoke).toContain("Join-Path $realAppData 'Kryptris-Experimentell'");
    expect(smoke).toContain("Join-Path $own 'lockfile'");
    expect(smoke).toContain(
      'Remove-Item -LiteralPath Env:VAULTA_E2E_MODE, Env:KRYPTRIS_E2E_DATA_DIR',
    );
    expect(smoke).toContain("-cne 'Kryptris,Kryptris-Experimentell,Vaulta'");

    const sums = step(experimental, 'SHA-256-Prüfsummen des Testbuilds erzeugen');
    expect(sums).toContain(
      '$expected = @("Kryptris-experimentell-$version-x64.zip", "Kryptris-experimentell-$version-arm64.zip")',
    );
    expect(experimental).toContain('name: kryptris-windows-experimentell-${{ github.sha }}');
    expect(experimental).toContain('retention-days: 3');
    expect(release.match(/retention-days:/gu)).toHaveLength(1);
    expect(experimental).not.toMatch(/gh release|contents: write|pnpm make/u);
  });

  it('build, lint, check and load the native module on x64 and on arm64 (stage 7-3)', () => {
    const x64 = job(ci, 'native-x64');
    const arm64 = job(ci, 'native-arm64');
    expect(x64).toContain('runs-on: windows-2025\n');
    expect(arm64).toContain('runs-on: windows-11-arm\n');
    for (const [native, arch, triple] of [
      [x64, 'x64', 'x86_64-pc-windows-msvc'],
      [arm64, 'arm64', 'aarch64-pc-windows-msvc'],
    ] as const) {
      // The pinned toolchain only, installed explicitly from native/rust-toolchain.toml.
      expect(native).toContain("RUSTUP_AUTO_INSTALL: '0'");
      const toolchain = step(native, 'Rust-Toolchain aus native/rust-toolchain.toml installieren');
      expect(toolchain).toContain('working-directory: native');
      expect(toolchain).toContain('rustup toolchain install\n');
      const fmt = step(native, 'Rust-Formatierung');
      expect(fmt).toContain('cargo fmt --all --check');
      expect(native).toContain(`cargo clippy --locked --release --target `);
      expect(native).toContain('-- -D warnings');
      expect(native).toMatch(new RegExp(`\\b${triple}\\b`, 'u'));
      expect(native).toContain('node-version: 24');
      const build = step(native, `Natives Modul für ${arch} bauen und prüfen`);
      expect(build).toContain(`run: node scripts/build-native.mjs --arch=${arch}`);
      const load = step(native, `Natives Modul in Node 24 ${arch} laden`);
      expect(load).toContain(`native/dist/${arch}/kryptris_native.node`);
      // Stage 7-4: the smoke script checks every export; a hung WinRT call cannot hang CI.
      expect(load).toContain(`node scripts/native-smoke.mjs --arch=${arch} $module\n`);
      expect(load).toContain('timeout-minutes: 5\n');
      expect(load).toContain('$LASTEXITCODE');
      const std = step(native, 'Lizenzergänzung der Rust-Standardbibliothek passt zur Toolchain');
      expect(std).toContain('run: node scripts/rust-std-notices.mjs --check');
      const versionInfo = step(native, `VERSIONINFO des nativen Moduls (${arch}) prüfen`);
      expect(versionInfo).toContain(`native/dist/${arch}/kryptris_native.node`);
      expect(versionInfo).toContain('$package.build.copyright');
      expect(versionInfo).toContain(
        'FileVersion = $package.version; ProductVersion = $package.version',
      );
      expect(versionInfo).toContain('throw "VERSIONINFO weicht ab');
      const order = [toolchain, fmt, std, build, versionInfo, load].map((part) =>
        native.indexOf(part),
      );
      expect(order).toEqual([...order].sort((a, b) => a - b));
      expect(native).not.toMatch(/pnpm make|electron-builder|upload-artifact|cargo-xwin/u);
    }
    expect(arm64).toContain('architecture: arm64');
    // rustup fallback: a pinned rustup-init whose SHA-256 is part of the workflow. A hash fetched
    // from the download host proves nothing, and its .sha256 body arrives as bytes in pwsh.
    const rustup = step(arm64, 'rustup installieren, falls das Runner-Image keines mitbringt');
    expect(rustup).toMatch(/^ {10}\$version = '\d+\.\d+\.\d+'$/mu);
    expect(rustup).toMatch(/^ {10}\$expected = '[0-9a-f]{64}'$/mu);
    expect(rustup).toContain(
      '$url = "https://static.rust-lang.org/rustup/archive/$version/aarch64-pc-windows-msvc/rustup-init.exe"',
    );
    expect(rustup).not.toMatch(/\.sha256|rustup\/dist\//u);
    expect(rustup).toContain('if ($actual -ne $expected) { throw');

    // cargo-deny: exact version, built from source with its lockfile, cached per runner arch.
    const deny = step(x64, 'cargo-deny 0.22.3 bauen');
    expect(deny).toContain('cargo install --locked cargo-deny@0.22.3');
    expect(x64).toContain('key: cargo-deny-0.22.3-rust-1.100.1-');
    const check = step(x64, 'cargo-deny (Advisories, Lizenzen, Verbote, Quellen)');
    expect(check).toContain('& $deny --locked check');
    expect(x64.indexOf(check)).toBeLessThan(x64.indexOf('Natives Modul für x64 bauen'));
    const toml = readFileSync('native/rust-toolchain.toml', 'utf8');
    expect(toml).toMatch(/^channel = "1\.100\.1"$/mu);
    expect(x64).toContain('rust-1.100.1');

    // Licence gate and notices with the native crates, on the x64 runner only (pnpm, cargo).
    expect(x64).toContain('run: pnpm install --frozen-lockfile');
    const licenses = step(x64, 'Lizenz-Allowlist einschließlich der Rust-Crates');
    expect(licenses).toContain('run: node scripts/check-licenses.mjs --include-native');
    const notices = step(x64, 'Drittanbieterhinweise mit nativem Modul erzeugen');
    expect(notices).toContain(
      'node scripts/generate-third-party-notices.mjs --include-native "--file=$notices"',
    );
    expect(notices).toContain("Join-Path $env:RUNNER_TEMP 'THIRD_PARTY_NOTICES-native.txt'");
    expect(notices).toContain('node scripts/generate-third-party-notices.mjs --check');
    expect(x64.indexOf(notices)).toBeLessThan(x64.indexOf('Natives Modul für x64 bauen'));
    expect(arm64).not.toContain('pnpm');

    // Every action is pinned to a commit.
    for (const workflow of [ci, release]) {
      for (const [, action] of workflow.matchAll(/uses: (\S+)/gu)) {
        expect(action).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/u);
      }
    }
  });
});
