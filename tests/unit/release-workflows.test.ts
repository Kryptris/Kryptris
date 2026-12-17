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
    expect(isolation).toContain("@('Vaulta', 'Kryptris')");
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
});
