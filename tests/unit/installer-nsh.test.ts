import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

import { describe, expect, it } from 'vitest';

/**
 * build/installer.nsh (ADR 0012, "Registrierung, Update und Deinstallation") against the variant
 * identities and against the NSIS templates of the installed electron-builder, whose macro names
 * and update flag it relies on.
 */

const script = readFileSync('build/installer.nsh', 'utf8');
const { featuresFor } = (await import(
  pathToFileURL(path.resolve('scripts/write-features.mjs')).href
)) as { featuresFor: (variant: string) => Record<string, string | boolean> };

/** The body of one macro of build/installer.nsh. */
function macro(name: string): string {
  const match = new RegExp(`^!macro ${name}\\r?\\n([\\s\\S]*?)^!macroend`, 'mu').exec(script);
  if (match === null) throw new Error(`macro ${name} fehlt`);
  return match[1] ?? '';
}

function templates(): string {
  const require = createRequire(import.meta.url);
  const builder = path.dirname(require.resolve('electron-builder/package.json'));
  const lib = path.dirname(
    createRequire(path.join(builder, 'package.json')).resolve('app-builder-lib/package.json'),
  );
  expect(
    (JSON.parse(readFileSync(path.join(lib, 'package.json'), 'utf8')) as { version: string })
      .version,
  ).toBe('26.18.1');
  return path.join(lib, 'templates', 'nsis');
}

describe('build/installer.nsh', () => {
  it('nennt Hostnamen und Datenordner der Varianten mit Installer', () => {
    const blocks = [
      ...script.matchAll(
        /"\$\{APP_ID\}" == "([^"]+)"\r?\n(?:\s*;.*\r?\n)*\s*!define KRYPTRIS_BROWSER_HOST "([^"]+)"\r?\n\s*!define KRYPTRIS_DATA_DIR "([^"]+)"/gu,
      ),
    ].map(([, appId, host, data]) => ({ appId, host, data }));
    const expected = ['release', 'e2e-flags'].map((variant) => {
      const values = featuresFor(variant);
      return { appId: values.APP_ID, host: values.BROWSER_HOST_NAME, data: values.DATA_DIR_NAME };
    });
    expect(blocks).toEqual(expected);
    // The experimental build has no installer (electron-builder.experimental.cjs): any other ID
    // stops the build.
    expect(script).toMatch(/^!else\r?\n\s*!error /mu);
  });

  it('beendet laufende Relays vor Update und Deinstallation', () => {
    for (const name of ['customInit', 'customUnInit']) {
      expect(macro(name).trim()).toBe('!insertmacro kryptrisStopBrowserRelays');
    }
    const stop = macro('kryptrisStopBrowserRelays');
    // Only the relays of the user who runs the installer, not those of other signed-in users.
    expect(stop).toContain('ReadEnvStr $1 USERNAME');
    expect(stop).toContain(
      `nsExec::Exec '"$SYSDIR\\taskkill.exe" /F /IM kryptris-browser-host.exe /FI "USERNAME eq $1"'`,
    );
    // The registers come back as they were.
    expect(
      stop
        .trim()
        .split(/\r?\n/u)
        .map((line) => line.trim()),
    ).toEqual([
      'Push $0',
      'Push $1',
      'ReadEnvStr $1 USERNAME',
      `nsExec::Exec '"$SYSDIR\\taskkill.exe" /F /IM kryptris-browser-host.exe /FI "USERNAME eq $1"'`,
      'Pop $0',
      'Pop $1',
      'Pop $0',
    ]);
  });

  it('entfernt Schlüssel und Manifest nur bei einer echten Deinstallation', () => {
    const body = macro('customUnInstall');
    const guarded =
      /\$\{ifNot\} \$\{isUpdated\}\r?\n\s*\$\{if\} \$installMode != "all"\r?\n([\s\S]*)\$\{endIf\}\s*\$\{endIf\}\s*$/u.exec(
        body,
      )?.[1];
    expect(guarded).toBeDefined();
    // Never the keys or the AppData of another account (an elevated uninstallation for all users).
    expect(body).not.toContain('SetShellVarContext');
    for (const line of [
      'DeleteRegKey HKCU "Software\\Google\\Chrome\\NativeMessagingHosts\\${KRYPTRIS_BROWSER_HOST}"',
      'DeleteRegKey HKCU "Software\\Microsoft\\Edge\\NativeMessagingHosts\\${KRYPTRIS_BROWSER_HOST}"',
      'Delete "$APPDATA\\${KRYPTRIS_DATA_DIR}\\browser\\${KRYPTRIS_BROWSER_HOST}.json"',
    ]) {
      expect(guarded).toContain(line);
    }
    // Nothing outside the guard.
    expect(body.replace(guarded ?? '', '')).not.toMatch(/Delete|RMDir/u);
    // The data folder itself stays.
    expect(body).not.toMatch(/RMDir \/r/u);
  });

  it('passt zu den Vorlagen von electron-builder 26.18.1', () => {
    const dir = templates();
    const read = (file: string) => readFileSync(path.join(dir, file), 'utf8');
    expect(read('installer.nsi')).toMatch(/!ifmacrodef customInit\s+!insertmacro customInit/u);
    const uninstaller = read('uninstaller.nsh');
    expect(uninstaller).toMatch(/!ifmacrodef customUnInit\s+!insertmacro customUnInit/u);
    expect(uninstaller).toMatch(/!ifmacrodef customUnInstall\s+!insertmacro customUnInstall/u);
    // The uninstall section uses ${isUpdated} itself, after customUnInstall.
    const section = uninstaller.slice(uninstaller.indexOf('!insertmacro customUnInstall'));
    expect(section).toContain('${if} ${isUpdated}');
    // An update runs the old uninstaller with --updated.
    expect(read('include/installUtil.nsh')).toContain('StrCpy $0 "$0 --updated"');
    expect(read('multiUser.nsh')).toMatch(/^Var installMode$/mu);
  });
});
