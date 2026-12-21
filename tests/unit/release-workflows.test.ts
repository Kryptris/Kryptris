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
    expect(release).toContain(
      'node scripts/check-shipped-notices.mjs --include-native $installDir',
    );
    const metadata = step(release, 'Windows-Metadaten, WER-Hilfsdatei und NSIS-Nutzlast prüfen');
    expect(metadata).toContain("'Kryptris_wer.dll'");
    expect(metadata).toContain("'electron_wer.dll'");
    for (const key of ['ProductName', 'CompanyName', 'FileDescription', 'LegalCopyright']) {
      expect(metadata).toContain(key);
    }
    // One product version in all files (SignPath): exactly the version, not "<version>.0".
    expect(metadata).toContain("foreach ($key in @('FileVersion', 'ProductVersion'))");
    expect(metadata).toContain('if ($info.$key -cne $version) {');
    expect(metadata).not.toContain('"$version.0"');
    expect(metadata).toContain("Assert-VersionInfo (Join-Path $tree 'Kryptris.exe') 'Kryptris'");
    expect(metadata).toContain('Assert-VersionInfo $setup $package.description');
    expect(metadata).toContain("foreach ($arch in @('x64', 'arm64'))");
    expect(metadata).toContain("'^(BCJ|Copy|LZMA2(:\\S+)?)$'");
    // Both installers carry the checked module, also arm64, which no job installs.
    expect(metadata).toContain("$entry = 'resources\\native\\kryptris_native.node'");
    expect(metadata).toContain('& $sevenZip x $payload[0].FullName "-o$moduleDir" $entry -y');
    expect(metadata).toContain('"native/dist/$arch/kryptris_native.node"');
    expect(metadata).toContain('if ($packed -ne $built) { throw');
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

  it('refuses a wrong tag, input or CHANGELOG in preflight, before the arm64 module is built', () => {
    const preflight = job(release, 'preflight');
    expect(preflight).toContain('runs-on: ubuntu-24.04\n');
    expect(preflight).not.toContain('needs:');
    expect(preflight).toContain('release_tag: ${{ steps.release-tag.outputs.release_tag }}');
    for (const name of [
      'Testbuild weder aus einem Tag noch zur Veröffentlichung',
      'Release-Tag und Paketversion abgleichen',
      'Veröffentlichungsdatum im CHANGELOG prüfen',
    ]) {
      expect(release.match(new RegExp(`- name: ${name}\n`, 'gu')), name).toHaveLength(1);
      step(preflight, name);
    }
    expect(step(preflight, 'Release-Tag und Paketversion abgleichen')).toContain(
      "if: inputs.variant != 'experimental'\n",
    );
    expect(job(release, 'native-arm64')).toContain('needs: preflight\n');
    const build = job(release, 'build');
    expect(build).toContain('release_tag: ${{ needs.preflight.outputs.release_tag }}');
    expect(build).toContain('name: kryptris-windows-${{ needs.preflight.outputs.release_tag }}');
    // Only preflight reads the step's output; every later job takes it from there.
    expect(release.match(/steps\.release-tag\./gu)).toHaveLength(1);
  });

  it('uploads kryptris-windows-<tag> and publishes only a draft with curated notes', () => {
    expect(release).not.toContain('vaulta-windows-');
    // Upload, the arm64 packaged smoke and the publish job.
    expect(release.match(/name: kryptris-windows-\$\{\{/gu)).toHaveLength(3);
    const publish = step(release, 'Release-Entwurf mit kuratierten Release Notes anlegen');
    expect(publish).toContain('--verify-tag');
    expect(publish).toContain('--draft');
    expect(publish).toContain('--notes-file "$notes"');
    expect(publish).toContain('notes="docs/release-notes/v$version.md"');
    // Every release page names the Code signing policy (SignPath Foundation terms).
    expect(publish).toContain(
      `grep -qF '(https://github.com/Kryptris/Kryptris#code-signing-policy)' "$notes" || {`,
    );
    expect(release).not.toContain('--generate-notes');
  });

  it('assert in CI that the default variant builds only the accepted stage-7 features', () => {
    const verify = job(ci, 'verify');
    const check = step(verify, 'Standardvariante schaltet nur abgenommene Funktionen frei');
    expect(check).toContain(
      'run: node scripts/check-build-variant.cjs --variant=release --release-features dist',
    );
    expect(verify.indexOf('- run: pnpm build')).toBeLessThan(verify.indexOf(check));
    // The e2e-flags build proves that the marker scan finds the fakes; it replaces dist/.
    const fakes = step(verify, 'Testvariante e2e-flags enthält die Testattrappen');
    expect(fakes).toContain('run: pnpm build:e2e-flags');
    expect(verify.indexOf(fakes)).toBeGreaterThan(
      verify.indexOf('- run: pnpm security:scan-artifacts'),
    );
  });

  it('run the e2e specs in CI once with the release switches and once with every switch on', () => {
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

  it('run the browser extension spec in CI on Linux with the pinned Playwright Chromium', () => {
    const extension = job(ci, 'e2e-extension');
    expect(extension).toContain('runs-on: ubuntu-24.04\n');
    expect(extension).toContain('- run: pnpm exec playwright install --with-deps chromium\n');
    const spec = step(extension, 'Browser-Erweiterung in Chromium (Deutsch und Englisch)');
    expect(spec).toContain('run: pnpm test:e2e-extension');
    const scripts = (
      JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
    ).scripts;
    expect(scripts['test:e2e-extension']).toBe(
      'npm run build:extension-test && playwright test --config playwright.extension.config.ts',
    );
    // The Electron runs leave both extension specs to their jobs.
    expect(readFileSync('playwright.config.ts', 'utf8')).toContain(
      "testIgnore: ['extension.spec.ts', 'extension-windows.spec.ts']",
    );
    expect(readFileSync('playwright.extension.config.ts', 'utf8')).toContain(
      "testMatch: ['extension.spec.ts', 'extension-windows.spec.ts']",
    );
  });

  it('run the extension on Windows with the real relay in both launch modes (step 7)', () => {
    const x64 = job(ci, 'native-x64');
    const relay = step(x64, 'Relay der Testvariante e2e-flags bauen (x64)');
    expect(relay).toContain('KRYPTRIS_BUILD_VARIANT: e2e-flags\n');
    expect(relay).toContain('run: node scripts/build-native.mjs --arch=x64 --browser-host');
    const install = step(x64, 'Playwright-Chromium installieren (Erweiterung unter Windows)');
    expect(install).toContain('run: pnpm exec playwright install chromium');
    const spec = step(
      x64,
      'Browser-Erweiterung mit echtem Relay und Pipe-Server (x64, beide Startarten)',
    );
    expect(spec).toContain("KRYPTRIS_E2E_WINDOWS_HOST: '1'\n");
    expect(spec).toContain("(Resolve-Path 'native/dist/x64/kryptris_native.node').Path");
    expect(spec).toContain(
      "(Resolve-Path 'native/dist/browser-host/x64/kryptris-browser-host.exe').Path",
    );
    expect(spec).toContain('pnpm test:e2e-extension\n');
    expect(spec).toContain('if ($LASTEXITCODE -ne 0) { throw');
    expect(spec).toContain('timeout-minutes: 15\n');
    const cleanup = step(x64, 'Registry-Einträge des Erweiterungstests entfernen');
    expect(cleanup).toContain('if: always()\n');
    expect(cleanup).toContain(
      "foreach ($browser in @('Google\\Chrome', 'Chromium', 'Google\\Chrome for Testing'))",
    );
    expect(cleanup).toContain('NativeMessagingHosts\\org.kryptris.browser.e2e');
    expect(cleanup).toContain('HKCU:\\Software\\Policies\\$browser');
    expect(cleanup).toContain("-Name 'NativeHostsExecutablesLaunchDirectly'");
    expect(cleanup).toContain('throw "Nicht entfernt:');
    // The release relay is built and checked first; the test relay replaces it only afterwards,
    // and the cleanup is the last step of the job.
    const order = [
      step(x64, 'Relay für x64 bauen und prüfen'),
      step(x64, 'Pipe-Server mit dem Relay prüfen (x64)'),
      relay,
      install,
      spec,
      cleanup,
    ].map((part) => x64.indexOf(part));
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(x64.trimEnd().endsWith(cleanup.trimEnd())).toBe(true);

    // The spec, the host name, the pipe prefix and the keys agree with the variant and the step.
    const windowsSpec = readFileSync('tests/e2e/extension-windows.spec.ts', 'utf8');
    const support = readFileSync('tests/e2e/extension-support.ts', 'utf8');
    const host = readFileSync('tests/e2e/windows-native-host.ts', 'utf8');
    const variant = readFileSync('scripts/write-features.mjs', 'utf8');
    const e2e = variant.slice(variant.indexOf("'e2e-flags': {"));
    expect(e2e).toContain("BROWSER_HOST_NAME: 'org.kryptris.browser.e2e',");
    expect(support).toContain("export const HOST_NAME = 'org.kryptris.browser.e2e';");
    expect(e2e).toContain("PIPE_PREFIX: 'kryptris-browser-e2e-',");
    expect(windowsSpec).toContain("const E2E_PIPE_PREFIX = 'kryptris-browser-e2e-';");
    expect(windowsSpec).toContain("process.env.KRYPTRIS_E2E_WINDOWS_HOST !== '1'");
    expect(windowsSpec).toContain("{ mode: 'cmd', policy: 0,");
    expect(windowsSpec).toContain("{ mode: 'direct', policy: 1,");
    expect(host).toContain(
      "export const BROWSER_KEYS = ['Google\\\\Chrome', 'Chromium', 'Google\\\\Chrome for Testing'] as const;",
    );
    expect(host).toContain("export const LAUNCH_POLICY = 'NativeHostsExecutablesLaunchDirectly';");
  });

  it('build the release variant only, without fakes, from a tag push or a release dispatch', () => {
    expect(release).toMatch(
      /variant:\n {8}description: .+\n {8}required: true\n {8}default: release\n {8}type: choice\n {8}options: \[release, experimental\]\n/u,
    );
    const build = job(release, 'build');
    expect(build).toContain("if: inputs.variant != 'experimental'");
    expect(build).not.toContain('KRYPTRIS_BUILD_VARIANT');
    expect(build).not.toContain('electron-builder.experimental.cjs');
    const variant = step(
      build,
      'Release-Variante mit abgenommenen Schaltern und ohne Testattrappen prüfen',
    );
    expect(variant).toContain(
      'run: node scripts/check-build-variant.cjs --variant=release --release-features dist release/win-unpacked/resources/app.asar release/win-arm64-unpacked/resources/app.asar',
    );
    expect(build.indexOf('- run: pnpm make')).toBeLessThan(build.indexOf(variant));
    // The publish job only ever sees the build job's artefact, after the arm64 packaged smoke
    // and the installer test of the browser registration.
    const publish = job(release, 'publish');
    expect(publish).toContain('needs: [build, packaged-smoke-arm64, browser-bridge-update]\n');
    expect(publish).toContain(
      "if: needs.build.result == 'success' && needs.packaged-smoke-arm64.result == 'success' && needs.browser-bridge-update.result == 'success' &&",
    );
  });

  it('build an experimental test build as ZIP only, never from a tag and never published', () => {
    const experimental = job(release, 'experimental');
    expect(experimental).toContain(
      "if: github.event_name == 'workflow_dispatch' && inputs.variant == 'experimental'",
    );
    // The refusal runs in preflight, before native-arm64 builds anything.
    const preflight = job(release, 'preflight');
    const guard = step(preflight, 'Testbuild weder aus einem Tag noch zur Veröffentlichung');
    expect(guard).toContain("if: inputs.variant == 'experimental'\n");
    expect(guard).toContain("if ('${{ github.ref }}' -like 'refs/tags/*') {");
    expect(guard).toContain('RELEASE_PUBLISH: ${{ inputs.publish }}');
    expect(guard).toContain("if ($env:RELEASE_PUBLISH -eq 'true') {");
    expect(preflight.indexOf(guard)).toBeLessThan(preflight.indexOf('actions/checkout@'));
    expect(experimental).toContain('needs: [preflight, native-arm64]\n');

    const make = step(experimental, 'Experimentellen Testbuild bauen');
    expect(make).toContain('KRYPTRIS_BUILD_VARIANT: experimental');
    expect(make).toContain(
      'pnpm exec electron-builder --win --publish never --config electron-builder.experimental.cjs',
    );
    // The test build and its two relays (native-arm64 builds the arm64 relay only for it).
    expect(release.match(/KRYPTRIS_BUILD_VARIANT: experimental\n/gu)).toHaveLength(3);
    // The fourth: the e2e-flags relay of the installer test (job browser-bridge-update).
    expect(release.match(/KRYPTRIS_BUILD_VARIANT: e2e-flags\n/gu)).toHaveLength(1);
    expect(release.match(/KRYPTRIS_BUILD_VARIANT/gu)).toHaveLength(4);
    const checks = step(
      experimental,
      'Testbuild-Variante, Fuses, app.asar, natives Modul, Relay und Hinweise prüfen',
    );
    expect(checks).toContain(
      'node scripts/check-build-variant.cjs --variant=experimental dist release/win-unpacked/resources/app.asar release/win-arm64-unpacked/resources/app.asar',
    );
    expect(checks).toContain("'release/win-unpacked/Kryptris Experimentell.exe'");
    expect(checks).toContain('node scripts/check-shipped-notices.mjs --include-native $tree');
    expect(checks).toContain('$relay = "$tree/resources/browser-host/kryptris-browser-host.exe"');
    expect(checks).toContain('"native/dist/browser-host/$arch/kryptris-browser-host.exe").Hash');
    expect(checks).toContain("foreach ($key in @('FileVersion', 'ProductVersion'))");
    expect(checks).toContain('if ($info.$key -cne $version) { throw');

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
    // The other one keeps the arm64 module of native-arm64 as long, so that "Re-run failed jobs"
    // of a packaging job still finds it on the next days.
    expect(release.match(/retention-days:/gu)).toHaveLength(3);
    expect(job(release, 'native-arm64')).toContain('retention-days: 3');
    expect(experimental).not.toMatch(/gh release|contents: write|pnpm make/u);
  });

  it('packs the browser relay only into the test build and ships the release extension', () => {
    // ADR 0012: the relay ships only where the bridge can be switched on (step 9 moves it into
    // package.json together with BROWSER_BRIDGE_AVAILABLE).
    const builder = readFileSync('electron-builder.experimental.cjs', 'utf8');
    expect(builder).toContain(
      "from: 'native/dist/browser-host/${arch}/kryptris-browser-host.exe',",
    );
    expect(builder).toContain("to: 'browser-host/kryptris-browser-host.exe',");
    expect(readFileSync('package.json', 'utf8')).not.toContain('browser-host');

    const native = job(release, 'native-arm64');
    const relayArm64 = step(native, 'Browser-Relay für arm64 bauen und prüfen (nur Testbuild)');
    expect(relayArm64).toContain("if: inputs.variant == 'experimental'\n");
    expect(relayArm64).toContain('KRYPTRIS_BUILD_VARIANT: experimental\n');
    expect(relayArm64).toContain('run: node scripts/build-native.mjs --arch=arm64 --browser-host');
    expect(native).toContain('name: kryptris-browser-host-arm64-${{ github.sha }}');
    expect(native).toContain('native/dist/browser-host/arm64/BUILD_VARIANT');

    const experimental = job(release, 'experimental');
    const x64 = step(experimental, 'Browser-Relay für x64 bauen und prüfen');
    expect(x64).toContain('KRYPTRIS_BUILD_VARIANT: experimental\n');
    expect(x64).toContain('run: node scripts/build-native.mjs --arch=x64 --browser-host');
    const arm64 = step(experimental, 'Browser-Relay für arm64 aus dem Job native-arm64 übernehmen');
    expect(arm64).toContain('name: kryptris-browser-host-arm64-${{ github.sha }}');
    expect(arm64).toContain('path: native/dist/browser-host/arm64');
    const checks = step(experimental, 'Browser-Relays vor dem Verpacken prüfen');
    expect(checks).toContain("foreach ($arch in @('x64', 'arm64'))");
    expect(checks).toContain('"native/dist/browser-host/$arch/SHA256SUMS"');
    expect(checks).toContain("if ($variant -cne 'experimental') { throw");
    expect(checks).toContain(
      'node scripts/build-native.mjs "--check=$relay" "--arch=$arch" --browser-host',
    );
    expect(checks).toContain("FileDescription = 'Kryptris (Browser-Relay)'");
    expect(checks).toContain('FileVersion = $package.version; ProductVersion = $package.version');
    expect(checks).toContain('if ($numeric -ne $package.version)');
    // Before pnpm build embeds the relay's hash for this variant.
    const order = [x64, arm64, checks, 'Experimentellen Testbuild bauen'].map((part) =>
      experimental.indexOf(part),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));

    // The release package carries no relay while the switch is off.
    const build = job(release, 'build');
    expect(build).not.toContain('--browser-host');
    expect(step(build, 'Natives Modul in beiden Paketbäumen prüfen')).toContain(
      'if (Test-Path -LiteralPath "$tree/resources/browser-host") { throw',
    );
    expect(step(build, 'Windows-Metadaten, WER-Hilfsdatei und NSIS-Nutzlast prüfen')).toContain(
      "-like 'Path = resources\\browser-host*' }).Count -ne 0) {",
    );

    // The release extension: its own ZIP next to the installers, in SHA256SUMS and the draft.
    const pack = step(build, 'Release-Erweiterung als eigenes ZIP verpacken');
    expect(pack).toContain(
      'node scripts/pack-extension.mjs dist-extension "release/Kryptris-$version-browser-extension.zip"',
    );
    expect(pack).not.toContain('dist-extension-test');
    const sums = step(build, 'SHA-256-Prüfsummen erzeugen');
    expect(sums).toContain('"Kryptris-$version-browser-extension.zip"');
    const order2 = [pack, '- run: pnpm security:scan-artifacts', sums].map((part) =>
      build.indexOf(part),
    );
    expect(order2).toEqual([...order2].sort((a, b) => a - b));
    const verify = step(release, 'Heruntergeladene Release-Artefakte verifizieren');
    expect(verify).toContain('"Kryptris-$version-browser-extension.zip" "SHA256SUMS.txt")');
    expect(verify).toContain('-eq 6');
    expect(step(release, 'Release-Entwurf mit kuratierten Release Notes anlegen')).toContain(
      '"release/Kryptris-$version-browser-extension.zip" \\\n',
    );
    expect(release).not.toContain('extension-test.zip');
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
    const notices = step(x64, 'Drittanbieterhinweise mit nativem Modul prüfen');
    expect(notices).toContain(
      'node scripts/generate-third-party-notices.mjs --include-native --check',
    );
    expect(notices).toContain("Get-Content -LiteralPath 'THIRD_PARTY_NOTICES.txt' -Raw");
    expect(x64.indexOf(notices)).toBeLessThan(x64.indexOf('Natives Modul für x64 bauen'));
    expect(arm64).not.toContain('pnpm');

    // Every action is pinned to a commit.
    for (const workflow of [ci, release]) {
      for (const [, action] of workflow.matchAll(/uses: (\S+)/gu)) {
        expect(action).toMatch(/^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/u);
      }
    }
  });

  it('packt das native Modul beider Architekturen und lädt es im Paket (Stufe 7-4)', () => {
    const scripts = (
      JSON.parse(readFileSync('package.json', 'utf8')) as { scripts: Record<string, string> }
    ).scripts;
    expect(scripts['licenses:prod']).toBe(
      'node scripts/check-licenses.mjs --include-native && node scripts/generate-third-party-notices.mjs --include-native --check',
    );
    expect(scripts['security:check-notices']).toBe(
      'node scripts/check-shipped-notices.mjs --include-native release/win-unpacked && node scripts/check-shipped-notices.mjs --include-native release/win-arm64-unpacked',
    );

    // CI: vitest and licenses:prod read the crates with cargo metadata.
    const verify = job(ci, 'verify');
    expect(verify).toContain("RUSTUP_AUTO_INSTALL: '0'");
    const ciToolchain = step(verify, 'Rust-Toolchain aus native/rust-toolchain.toml installieren');
    expect(ciToolchain).toContain('rustup toolchain install\n');
    expect(verify.indexOf(ciToolchain)).toBeLessThan(verify.indexOf('- run: pnpm test'));

    // The arm64 module is built and loaded natively, then handed over for a day.
    const native = job(release, 'native-arm64');
    expect(native).toContain('runs-on: windows-11-arm\n');
    expect(native).toContain("RUSTUP_AUTO_INSTALL: '0'");
    expect(native).toContain('run: node scripts/build-native.mjs --arch=arm64');
    const nativeSmoke = step(native, 'Natives Modul in Node 24 arm64 laden');
    expect(nativeSmoke).toContain('node scripts/native-smoke.mjs --arch=arm64 $module\n');
    expect(nativeSmoke).toContain('timeout-minutes: 5\n');
    expect(native).toContain('name: kryptris-native-arm64-${{ github.sha }}');
    expect(native).toContain('native/dist/arm64/SHA256SUMS');

    for (const [name, before] of [
      ['build', '- run: pnpm make'],
      ['experimental', 'Experimentellen Testbuild bauen'],
    ] as const) {
      const packaging = job(release, name);
      expect(packaging).toContain('needs: [preflight, native-arm64]\n');
      expect(packaging).toContain("RUSTUP_AUTO_INSTALL: '0'");
      const toolchain = step(
        packaging,
        'Rust-Toolchain aus native/rust-toolchain.toml installieren',
      );
      const x64 = step(packaging, 'Natives Modul für x64 bauen und prüfen');
      expect(x64).toContain('run: node scripts/build-native.mjs --arch=x64');
      const arm64 = step(packaging, 'Natives Modul für arm64 aus dem Job native-arm64 übernehmen');
      expect(arm64).toContain('name: kryptris-native-arm64-${{ github.sha }}');
      expect(arm64).toContain('path: native/dist/arm64');
      const checks = step(packaging, 'Native Module vor dem Verpacken prüfen');
      expect(checks).toContain("foreach ($arch in @('x64', 'arm64'))");
      expect(checks).toContain('native/dist/$arch/SHA256SUMS');
      expect(checks).toContain('node scripts/build-native.mjs "--check=$module" "--arch=$arch"');
      expect(checks).toContain("FileDescription = 'Kryptris (natives Modul)'");
      expect(checks).toContain('throw "VERSIONINFO von $module weicht ab');
      const order = [toolchain, x64, arm64, checks, '- run: pnpm verify', before].map((part) =>
        packaging.indexOf(part),
      );
      expect(order).toEqual([...order].sort((a, b) => a - b));
    }

    const build = job(release, 'build');
    const trees = step(build, 'Natives Modul in beiden Paketbäumen prüfen');
    expect(trees).toContain('$tree/resources/native/kryptris_native.node');
    expect(build.indexOf('- run: pnpm make')).toBeLessThan(build.indexOf(trees));
    const install = step(
      build,
      'NSIS installieren, installierte App prüfen und E2E-Kopie vorbereiten',
    );
    expect(install).toContain("Join-Path $installDir 'resources\\native\\kryptris_native.node'");
    // R4 on x64: the marked e2e copy of the installed package, after the offline flow.
    const x64Smoke = step(build, 'Natives Modul im installierten x64-Paket laden');
    expect(x64Smoke).toContain('timeout-minutes: 5\n');
    expect(x64Smoke).toContain('VAULTA_E2E_MODE: packaged');
    expect(x64Smoke).toContain('run: pnpm exec playwright test tests/e2e/packaged-native.spec.ts');
    expect(build.indexOf('Installiertes x64-Paket offline durchtesten')).toBeLessThan(
      build.indexOf(x64Smoke),
    );

    // R4/R9 on arm64: the arm64 ZIP of this run, fuses as shipped except the copy's inspector.
    const arm64Smoke = job(release, 'packaged-smoke-arm64');
    expect(arm64Smoke).toContain('needs: build\n');
    expect(arm64Smoke).toContain('runs-on: windows-11-arm\n');
    expect(arm64Smoke).toContain('architecture: arm64');
    const prepare = step(arm64Smoke, 'arm64-ZIP prüfen, entpacken und E2E-Kopie vorbereiten');
    expect(prepare).toContain("Get-Content -LiteralPath 'release/SHA256SUMS.txt'");
    expect(prepare).toContain("node scripts/check-fuses.cjs (Join-Path $unpacked 'Kryptris.exe')");
    expect(prepare).toContain('--arch=arm64');
    expect(prepare).toContain(
      "New-Item -ItemType File -Path (Join-Path $e2eCopy '.vaulta-e2e-copy')",
    );
    expect(prepare).toContain('node scripts/enable-e2e-inspect.cjs $e2eExecutable');
    const load = step(arm64Smoke, 'Natives Modul im arm64-Paket laden');
    expect(load).toContain('timeout-minutes: 5\n');
    expect(load).toContain('VAULTA_E2E_MODE: packaged');
    expect(load).toContain('run: pnpm exec playwright test tests/e2e/packaged-native.spec.ts');
    expect(arm64Smoke).not.toMatch(/gh release|contents: write|upload-artifact/u);
  });
  it('test the browser registration across a silent update and the uninstall (R6, R7)', () => {
    const update = job(release, 'browser-bridge-update');
    expect(update).toContain("if: inputs.variant != 'experimental'\n");
    expect(update).toContain('needs: preflight\n');
    expect(update).toContain('runs-on: windows-2025\n');
    expect(update).toContain('KRYPTRIS_HOST_NAME: org.kryptris.browser.e2e\n');
    expect(update).toContain(
      'KRYPTRIS_TEST_ORIGIN: chrome-extension://eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee/\n',
    );
    // Test builds only: nothing of this job is uploaded or published.
    expect(update).not.toMatch(/upload-artifact|gh release|contents: write/u);

    const relay = step(update, 'Relay der Testvariante e2e-flags bauen (x64)');
    expect(relay).toContain('KRYPTRIS_BUILD_VARIANT: e2e-flags\n');
    expect(relay).toContain('run: node scripts/build-native.mjs --arch=x64 --browser-host');
    const builders = step(
      update,
      'Installer der Testvariante in einer älteren und der aktuellen Version bauen',
    );
    expect(builders).toContain("foreach ($installerVersion in @('0.9.0', $version))");
    expect(builders).toContain(
      'pnpm exec electron-builder --win --publish never --config electron-builder.e2e-flags.cjs',
    );
    const order = [relay, '- run: pnpm build:e2e-flags', builders].map((part) =>
      update.indexOf(part),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));

    const install = step(update, "'R6: ältere Version installieren und das Relay registrieren'");
    expect(install).toContain("'Programs\\Kryptris E2E'");
    expect(install).toContain(
      "-FilePath $env:KRYPTRIS_OLD_SETUP -ArgumentList @('/currentuser', '/S') -Wait -PassThru",
    );
    expect(install).not.toContain('/D=');
    // The report must reach the app in this step already; GITHUB_ENV only applies to later ones.
    expect(install.indexOf('$env:KRYPTRIS_E2E_REGISTRATION_REPORT = $report')).toBeGreaterThan(-1);
    expect(install.indexOf('$env:KRYPTRIS_E2E_REGISTRATION_REPORT = $report')).toBeLessThan(
      install.indexOf("-ArgumentList @('--kryptris-e2e-register-browser-host')"),
    );
    expect(install).toContain("-ArgumentList @('--kryptris-e2e-register-browser-host')");
    expect(install).toContain("(Get-Item -LiteralPath $key).GetValue('')");
    expect(install).toContain('$json.path -ne $relay');
    // Every process under test leaves its exit code for the diagnosis, also when a later check fails.
    expect(install).toContain("$exitCodes = Join-Path $env:RUNNER_TEMP 'kryptris-exit-codes.txt'");
    expect(install).toContain('$env:KRYPTRIS_EXIT_CODES = $exitCodes');
    const registered = install.indexOf('"Registrierung: Exitcode $($process.ExitCode)"');
    expect(registered).toBeGreaterThan(
      install.indexOf("-ArgumentList @('--kryptris-e2e-register-browser-host')"),
    );
    expect(registered).toBeLessThan(install.indexOf('throw "Die Registrierung endete'));
    expect(install).toContain('"Älterer Installer: Exitcode $($process.ExitCode)"');

    const upgrade = step(
      update,
      "'R6: mit laufendem Relay still auf die aktuelle Version aktualisieren'",
    );
    expect(upgrade).toContain('$pipe = "kryptris-browser-e2e-$($digest.Substring(0, 32))"');
    // Two pipe instances: the installed relay and a copy outside the installation folder, which
    // only the taskkill of build/installer.nsh ends (electron-builder ends what lies in $INSTDIR).
    expect(upgrade).toContain(
      '[IO.Pipes.NamedPipeServerStream]::new($pipe, [IO.Pipes.PipeDirection]::InOut, 2,',
    );
    expect(upgrade).toContain(
      "$outside = Join-Path $env:RUNNER_TEMP 'relay-outside\\kryptris-browser-host.exe'",
    );
    expect(upgrade).toContain('Copy-Item -LiteralPath $relay -Destination $outside -Force');
    expect(upgrade).toContain('[Diagnostics.ProcessStartInfo]::new(@($relay, $outside)[$index])');
    expect(upgrade).toContain('$start.RedirectStandardInput = $true');
    expect(upgrade).toContain('if (!$connected.Wait(15000))');
    expect(upgrade).toContain('if ($running.HasExited)');
    expect(upgrade).toContain(
      "-FilePath $env:KRYPTRIS_NEW_SETUP -ArgumentList @('/currentuser', '/S') -Wait -PassThru",
    );
    expect(upgrade).toContain('if (!$relayProcess.WaitForExit(10000))');
    expect(upgrade).toContain(
      "if (!$outsideProcess.WaitForExit(10000)) { throw 'customInit hat das Relay außerhalb",
    );
    expect(upgrade).toContain('if ($installed -cne $version)');
    expect(upgrade).toContain('throw "Das Update hat $key entfernt."');
    expect(upgrade).toContain('$env:KRYPTRIS_MANIFEST_SHA256');
    expect(upgrade.indexOf('$relays += [Diagnostics.Process]::Start($start)')).toBeLessThan(
      upgrade.indexOf('$env:KRYPTRIS_NEW_SETUP'),
    );
    expect(upgrade).toContain('$state = if ($relays[-1].HasExited)');
    expect(upgrade).toContain('"Exitcode $($relays[-1].ExitCode)"');
    expect(upgrade).toContain('$running.WaitForExit(5000)');
    expect(upgrade).toContain('"Update: Exitcode $($process.ExitCode)"');

    const uninstall = step(update, "'R7: still deinstallieren und Registrierung entfernt prüfen'");
    expect(uninstall).toContain("Join-Path $env:KRYPTRIS_INSTALL_DIR 'Uninstall Kryptris E2E.exe'");
    expect(uninstall).toContain(
      '$leftovers = @($env:KRYPTRIS_INSTALL_DIR, $env:KRYPTRIS_MANIFEST, (Split-Path -Parent $env:KRYPTRIS_MANIFEST)) + $keys',
    );
    expect(uninstall).toContain('"Uninstaller: Exitcode $($process.ExitCode)"');
    const diagnostics = step(update, 'Diagnose der Installer-Prüfung');
    expect(diagnostics).toContain('if: failure()\n');
    expect(diagnostics).toContain('$env:KRYPTRIS_E2E_REGISTRATION_REPORT');
    expect(diagnostics).toContain('NativeMessagingHosts" /s');
    expect(diagnostics).toContain('Get-Content -LiteralPath $env:KRYPTRIS_EXIT_CODES');
    expect(diagnostics).toContain('"reg.exe query $($browser): Exitcode $LASTEXITCODE"');
    // A missing key makes reg.exe end with 1; the diagnosis must not end red because of it.
    expect(diagnostics.trimEnd().endsWith('exit 0')).toBe(true);
    // A cancelled job skips `if: failure()` steps: a hang must fail the step, not the job.
    for (const part of [install, upgrade, uninstall]) {
      expect(part).toContain('timeout-minutes: 10\n');
    }
    expect(diagnostics).toContain('timeout-minutes: 5\n');
    for (const part of update.split('\n      - ')) {
      if (part.includes('-Wait -PassThru') || part.includes('if: failure()')) {
        expect(part).toMatch(/\n {8}timeout-minutes: \d+\n/u);
      }
    }
    const steps = [install, upgrade, uninstall, diagnostics].map((part) => update.indexOf(part));
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
  });
});
